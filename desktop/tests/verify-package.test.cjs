'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const asar = require('@electron/asar');
const { toArchivePath, readJson } = require('../scripts/verify-package.cjs');

// Regression: on Windows, extracting 'node_modules/isbe-did-gen/package.json' failed with
// "was not found in this archive" because @electron/asar splits lookups on path.sep.
test('archive paths are converted to the platform separator for extraction', () => {
  const file = 'node_modules/isbe-did-gen/package.json';
  assert.equal(toArchivePath(file, path.win32), 'node_modules\\isbe-did-gen\\package.json');
  assert.equal(toArchivePath(file, path.posix), file);
  assert.equal(toArchivePath('package.json', path.win32), 'package.json');
});

test('nested JSON files are read from a real archive by their POSIX path', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-package-'));
  try {
    const src = path.join(tmp, 'app');
    fs.mkdirSync(path.join(src, 'node_modules', 'isbe-did-gen'), { recursive: true });
    fs.writeFileSync(path.join(src, 'package.json'), '{"version":"9.9.9"}');
    fs.writeFileSync(path.join(src, 'node_modules', 'isbe-did-gen', 'package.json'), '{"version":"1.2.3"}');
    const archive = path.join(tmp, 'app.asar');
    await asar.createPackage(src, archive);
    assert.equal(readJson(archive, 'package.json').version, '9.9.9');
    assert.equal(readJson(archive, 'node_modules/isbe-did-gen/package.json').version, '1.2.3');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
