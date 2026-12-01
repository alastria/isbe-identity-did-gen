#!/usr/bin/env node
/* Check what electron-builder actually packaged, for every app.asar under release/:
 *   - the app version is the one being released (argv[2], default: desktop/package.json);
 *   - the bundled CLI is the root package's version, with the modules core.cjs loads;
 *   - every runtime dependency of the CLI is inside the archive;
 *   - build tooling (electron, electron-builder) is not;
 *   - the Electron fuses in package.json "build.electronFuses" are flipped in the binary.
 * Reads the archives with @electron/asar and the fuses with @electron/fuses, both of
 * which electron-builder already installs.
 * Fails when no packaged app is found, so an empty release/ never passes.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');
const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');

const desktop = path.resolve(__dirname, '..');
const release = path.join(desktop, 'release');
const desktopPkg = require(path.join(desktop, 'package.json'));
const rootPkg = JSON.parse(fs.readFileSync(path.join(desktop, '..', 'package.json'), 'utf8'));
const appVersion = process.argv[2] || desktopPkg.version;
// package.json option name -> @electron/fuses option. Every configured fuse must be in effect.
const FUSE_NAMES = {
  runAsNode: 'RunAsNode',
  enableCookieEncryption: 'EnableCookieEncryption',
  enableNodeOptionsEnvironmentVariable: 'EnableNodeOptionsEnvironmentVariable',
  enableNodeCliInspectArguments: 'EnableNodeCliInspectArguments',
  enableEmbeddedAsarIntegrityValidation: 'EnableEmbeddedAsarIntegrityValidation',
  onlyLoadAppFromAsar: 'OnlyLoadAppFromAsar',
  loadBrowserProcessSpecificV8Snapshot: 'LoadBrowserProcessSpecificV8Snapshot',
  grantFileProtocolExtraPrivileges: 'GrantFileProtocolExtraPrivileges',
};
const ENABLE = 49; // FuseState.ENABLE ('1'); DISABLE is 48 ('0').
// The modules core.cjs requires from the CLI package.
const CLI_FILES = [
  'dist/signer.js', 'dist/keystore.js', 'dist/utils.js', 'dist/constants.js',
  'dist/commands/keys.js', 'dist/commands/did.js',
  'dist/commands/signTx.js', 'dist/commands/exportKey.js',
];
const APP_FILES = [
  'package.json', 'main.cjs', 'preload.cjs', 'core.cjs', 'sign-link.cjs',
  'transaction-display.cjs', 'renderer/index.html', 'renderer/app.js',
];
const FORBIDDEN = ['node_modules/electron', 'node_modules/electron-builder', 'tests', 'scripts', '.core'];

function findArchives(dir, depth = 0) {
  if (depth > 5 || !fs.existsSync(dir)) return [];
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === 'app.asar') found.push(full);
    else if (entry.isDirectory() && !entry.isSymbolicLink()) found.push(...findArchives(full, depth + 1));
  }
  return found;
}

// The binary that carries the fuse wire, for an app.asar at .../resources/app.asar.
function electronBinary(archive) {
  const resources = path.dirname(archive);
  const app = path.resolve(resources, '..', '..');
  if (app.endsWith('.app')) return app; // @electron/fuses resolves the framework itself
  const dir = path.dirname(resources);
  const names = [`${desktopPkg.build.productName}.exe`, desktopPkg.build.linux?.executableName].filter(Boolean);
  return names.map((n) => path.join(dir, n)).find((f) => fs.existsSync(f));
}

async function checkFuses(archive, problems) {
  const binary = electronBinary(archive);
  if (!binary) { problems.push('cannot find the Electron executable to read its fuses'); return; }
  const wire = await getCurrentFuseWire(binary);
  for (const [option, wanted] of Object.entries(desktopPkg.build.electronFuses ?? {})) {
    if (!(option in FUSE_NAMES)) continue; // e.g. resetAdHocDarwinSignature is not a fuse
    const state = wire[FuseV1Options[FUSE_NAMES[option]]];
    if ((state === ENABLE) !== wanted) problems.push(`fuse ${option} is ${state === ENABLE}, expected ${wanted}`);
  }
}

// Paths are compared in POSIX form ('a/b'), but @electron/asar looks entries up by
// splitting on path.sep, so extraction needs the platform form ('a\\b' on Windows).
function toArchivePath(file, pathImpl = path) {
  return pathImpl.normalize(file);
}

function readJson(archive, file) {
  return JSON.parse(asar.extractFile(archive, toArchivePath(file)).toString('utf8'));
}

function check(archive) {
  const problems = [];
  const files = new Set(asar.listPackage(archive, { isPack: false })
    .map((f) => f.replace(/\\/g, '/').replace(/^\//, '')));
  const read = (file) => readJson(archive, file);

  for (const file of APP_FILES) if (!files.has(file)) problems.push(`missing ${file}`);
  const app = files.has('package.json') ? read('package.json') : {};
  if (app.version !== appVersion) problems.push(`app version ${app.version}, expected ${appVersion}`);

  const cliDir = 'node_modules/isbe-did-gen';
  if (!files.has(`${cliDir}/package.json`)) {
    problems.push('the CLI package is not bundled');
  } else {
    const cli = read(`${cliDir}/package.json`);
    if (cli.version !== rootPkg.version) problems.push(`bundled CLI ${cli.version}, expected ${rootPkg.version}`);
    for (const file of CLI_FILES) if (!files.has(`${cliDir}/${file}`)) problems.push(`missing ${cliDir}/${file}`);
    // Every runtime dependency must resolve inside the archive (hoisted or nested), at its pinned version.
    for (const [dep, wanted] of Object.entries(rootPkg.dependencies ?? {})) {
      const candidates = [`${cliDir}/node_modules/${dep}/package.json`, `node_modules/${dep}/package.json`];
      const hit = candidates.find((c) => files.has(c));
      if (!hit) { problems.push(`runtime dependency ${dep} is not bundled`); continue; }
      const got = read(hit).version;
      if (got !== wanted) problems.push(`${dep} ${got}, expected ${wanted}`);
    }
  }
  for (const prefix of FORBIDDEN) {
    if ([...files].some((f) => f === prefix || f.startsWith(`${prefix}/`))) problems.push(`${prefix} must not be packaged`);
  }
  return { cliVersion: rootPkg.version, problems };
}

async function main() {
  const archives = findArchives(release);
  if (archives.length === 0) {
    console.error(`No packaged app (app.asar) found under ${release}.`);
    process.exit(1);
  }
  if (!desktopPkg.build.electronFuses) {
    console.error('package.json build.electronFuses is missing: packaged apps would ship with default fuses.');
    process.exit(1);
  }
  let failed = false;
  for (const archive of archives) {
    const { problems } = check(archive);
    await checkFuses(archive, problems);
    const name = path.relative(release, archive);
    if (problems.length) {
      failed = true;
      console.error(`FAIL ${name}\n  - ${problems.join('\n  - ')}`);
    } else {
      console.log(`ok   ${name}: app ${appVersion}, CLI ${rootPkg.version}, ${Object.keys(rootPkg.dependencies).length} runtime deps, fuses`);
    }
  }
  process.exit(failed ? 1 : 0);
}

if (require.main === module) {
  main().catch((error) => { console.error(error); process.exit(1); });
}

module.exports = { toArchivePath, readJson };
