# ISBE DID Generator — Desktop GUI

An **offline Electron UI** for the existing `isbe-identity-did-gen` CLI.
No modifications to the DID Registry, DID API, Evidence Gateway, or CLI are required.

## Installing (end users)

Download the installer for your system from
[GitHub Releases](https://github.com/alastria/isbe-identity-did-gen/releases/latest).
No Node.js, npm or other software is needed. The root
[README](../README.md#download-the-desktop-application) has the table of
which file to pick for each OS and architecture and how to check it against
`SHA256SUMS.txt`.

| OS | Install | Remove |
|---|---|---|
| macOS | Open the `.dmg`, drag the app to *Applications* | Move the app to the Bin |
| Windows | Run the `.exe` (per-user install, no admin needed) | *Settings → Apps → ISBE DID Generator → Uninstall* |
| Debian/Ubuntu | `sudo apt install ./isbe-did-generator-<version>-linux-<arch>.deb` | `sudo apt remove isbe-did-gen-desktop` |
| Other Linux | `chmod +x` the `.AppImage` and run it | Delete the file |

Keystores are files you choose; uninstalling never touches them. Back them up.

**3.1.0 is unsigned**, like local builds, so the OS warns on first launch.
This is expected; verify the checksum first, then:

- **macOS**: the app is ad-hoc signed (without that, Apple Silicon reports it
  as "damaged") but not notarized. macOS says Apple could not verify it is free
  of malware (older versions: "cannot be opened because Apple cannot check it
  for malicious software"). Click *Done*, then *System Settings → Privacy &
  Security → Open Anyway*, and confirm with your password. Administrators can
  instead remove the quarantine flag:
  `xattr -dr com.apple.quarantine "/Applications/ISBE DID Generator.app"`.
- **Windows**: SmartScreen shows "Windows protected your PC" with *Unknown
  publisher* → *More info → Run anyway*. The browser may first say the file
  is not commonly downloaded → *Keep*.
- **Linux**: no warning; packages are not signed.

## Development requirements

- Node.js 22.12+ (required by Electron 45) and npm 10+
- macOS, Windows, or Linux desktop

## Start from the repository root

```sh
npm ci
node desktop/scripts/bootstrap.cjs
npm --prefix desktop start
```

`bootstrap.cjs` runs the existing `npm run build`, packs the **current local
CLI code** into a temporary npm tarball, and installs that tarball as a normal
production dependency of the Electron app. This avoids fragile symlinks to
files outside the packaged application, and ensures the desktop GUI uses the
same signing implementation as the CLI. Re-run bootstrap after changing CLI
sources; it does not change root `package.json` or `package-lock.json`.

`desktop/package-lock.json` pins every registry dependency of the app
(Electron, electron-builder and the CLI's own dependencies) by hash. The one
exception is the local CLI tarball, which bootstrap rebuilds on every run, so
its hash is left out on purpose. Commit the lockfile whenever bootstrap changes
it; CI fails if it is out of date.

For standalone installers, after bootstrap:

```sh
npm --prefix desktop run dist:dir    # unpacked app for local smoke testing
npm --prefix desktop run dist:mac    # macOS DMG/ZIP, arm64 + x64, ad-hoc signed
npm --prefix desktop run dist:win    # Windows NSIS installers (x64 + arm64)
npm --prefix desktop run dist:linux  # Linux AppImage + DEB (x64 + arm64)
```

Artifacts appear in `desktop/release/`. No auto-updater is provided.

`npm --prefix desktop run verify:package` then checks every packaged app in
`release/`: app version, bundled CLI version (must equal the root
`package.json`), the CLI modules the app loads, each CLI runtime dependency at
its pinned version, and that no build tooling (Electron, electron-builder,
tests, scripts) was packaged. It fails if there is no packaged app at all.

The simplest way to get all three OSes is the **Desktop installers** GitHub
Actions workflow (`.github/workflows/desktop.yml`), which builds each OS on a
native runner. It runs on pull requests that touch the GUI, the CLI it ships
or the changelog, can be run by hand (*Actions → Desktop installers → Run
workflow*), and drafts the GitHub Release for version tags (see
[Releasing](#releasing)). Each run attaches the installers to the run as
`desktop-macOS`, `desktop-Windows` and `desktop-Linux` artifacts.
Building Windows/Linux from an Apple Silicon Mac also works, but
electron-builder's NSIS and AppImage tools are x86_64-only, so it needs Rosetta
(`softwareupdate --install-rosetta --agree-to-license`).

## Releasing

The CLI and the desktop app share one version. A release is a tag on `main`;
the workflow builds, verifies and **drafts** the GitHub Release, and a
maintainer publishes it by hand.

| Tag | Result |
|---|---|
| `vX.Y.Z-rc.N` | Draft **pre-release**; installers named `…-X.Y.Z-rc.N-…` |
| `vX.Y.Z` | Draft release |

Signing is optional for both (see [Signing in CI](#signing-in-ci)):

| Signing secrets | Result |
|---|---|
| None (3.1.0) | Unsigned build: macOS ad-hoc signed, not notarized; Windows unsigned. The release notes open with a warning that says so and how to open the app. |
| All of a platform's | That platform is signed (and notarized, on macOS) and verified. |
| Some but not all | The build **fails**. |
| Repository variable `REQUIRE_SIGNED_RELEASES=true` | A `vX.Y.Z` tag **fails** unless macOS and Windows are both signed. Turn it on once certificates exist. |

What the workflow enforces:

- `package.json`, `desktop/package.json`, the bundled CLI in
  `desktop/package-lock.json` and `CLI_VERSION` in `src/constants.ts` agree,
  on every run including pull requests.
- On a tag: the tag is `vX.Y.Z` or `vX.Y.Z-rc.N` with `X.Y.Z` equal to the
  package version, the tagged commit is contained in `main`, and
  `CHANGELOG.md` has a `## X.Y.Z` section.
- On every OS: CLI tests, type check, desktop tests, packaging, then
  `verify:package` (versions, bundled dependencies, Electron fuses); for signed builds also `codesign`/`stapler`/`spctl`
  (macOS) or `Get-AuthenticodeSignature` (Windows).
- The `release` job runs only after all three builds succeed. It checks that
  exactly the ten expected installers are present and well-formed (always,
  signed or not), writes
  `SHA256SUMS.txt`, takes the notes from the `CHANGELOG.md` section, states the
  signing status at the top, and creates the draft. It refuses to run if a
  release (draft or published) for the tag already exists, so nothing is
  ever overwritten. Only this job has `contents: write`.

Procedure:

1. On a branch from `develop`, bump the version in `package.json`,
   `desktop/package.json` and `src/constants.ts`, run `npm install
   --package-lock-only` at the root and `node desktop/scripts/bootstrap.cjs`
   (updates both lockfiles), and add a `## X.Y.Z` section to `CHANGELOG.md`.
   Open a PR to `develop`; CI must pass.
2. Merge `develop` into `main` through a PR.
3. Optional release candidate: `git tag -a vX.Y.Z-rc.1 -m "X.Y.Z-rc.1" <main commit>`
   and `git push origin vX.Y.Z-rc.1`. Test the draft pre-release's installers
   (see [Smoke test](#smoke-test-before-publishing)), then publish it as a
   pre-release, or delete it.
4. Final: `git tag -a vX.Y.Z -m "X.Y.Z" <main commit>` and
   `git push origin vX.Y.Z`. Without signing secrets the draft's notes start
   with the unsigned warning; with them, with "Signed release".
5. Review the draft: notes, ten installers plus `SHA256SUMS.txt`, download one
   and check it with `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`.
   Then *Publish release*.

To redo a failed draft, delete the draft on GitHub and re-run the workflow
for the tag. A published release is never replaced: fix forward with a new
version.

## Signing in CI

Pull requests never sign: they get no secrets. Configure these under
*Settings → Secrets and variables → Actions* (preferably as secrets of a
`release` environment restricted to tags, if you add one). With none of them
the build is unsigned; partial configuration is an error, never a silent
unsigned build.

**macOS** (Developer ID Application certificate + App Store Connect API key
for notarization):

| Secret | Value |
|---|---|
| `MACOS_CSC_LINK` | The *Developer ID Application* certificate and private key exported as `.p12`, base64-encoded (`base64 -i cert.p12`) |
| `MACOS_CSC_KEY_PASSWORD` | The `.p12` export password |
| `APPLE_API_KEY_P8` | Contents of the `AuthKey_XXXXXXXXXX.p8` file (App Store Connect → Users and Access → Integrations, role *Developer*) |
| `APPLE_API_KEY_ID` | That key's ID |
| `APPLE_API_ISSUER` | The issuer ID shown above the key list |

The job then runs `dist:mac:signed`, which signs under the hardened runtime,
notarizes and staples, and runs `verify-mac.sh` on both architectures.

**Windows**, one of:

- **Azure Trusted Signing** (recommended; publicly trusted certificates now
  require an HSM, which rules out a plain `.pfx` for new certificates):
  secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` (an app
  registration with the *Trusted Signing Certificate Profile Signer* role), and
  variables `AZURE_SIGNING_ENDPOINT` (e.g. `https://weu.codesigning.azure.net`),
  `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and `WIN_PUBLISHER_NAME`
  (exactly the certificate subject's CN).
- **A `.pfx` certificate**: secrets `WIN_CSC_LINK` (base64 of the `.pfx`) and
  `WIN_CSC_KEY_PASSWORD`.

Signed Windows builds use `forceCodeSigning`, and every `.exe` (installers and
the app inside) must report `Valid` from `Get-AuthenticodeSignature`.

**Linux** packages are not signed; `SHA256SUMS.txt` covers them.

Once both platforms are configured, set the repository variable
`REQUIRE_SIGNED_RELEASES` to `true` so a stable tag can never fall back to
unsigned installers.

### Signed macOS packages (needs Apple Developer Program)

`npm --prefix desktop run dist:mac:signed` builds arm64 and x64 DMG/ZIP, signs them
with a **Developer ID Application** certificate under the hardened runtime,
notarizes and staples the app, then runs `verify:mac` (codesign, stapler,
`spctl`). It refuses to run without both a certificate and notarization
credentials, because a signed but un-notarized app is still blocked by
Gatekeeper.

1. Certificate: install the *Developer ID Application* certificate (with its
   private key) in the login keychain, or export it as `.p12` and set
   `CSC_LINK=/path/cert.p12` and `CSC_KEY_PASSWORD`. Only the Account Holder
   of the Apple Developer team can create it.
2. Notarization credentials, once per machine (CI uses the API key, see
   [Signing in CI](#signing-in-ci)):

   ```sh
   xcrun notarytool store-credentials isbe-notary \
     --apple-id <apple-id> --team-id <TEAMID> --password <app-specific-password>
   ```

   For CI use an App Store Connect API key instead:
   `APPLE_API_KEY=/path/AuthKey_XXXX.p8 APPLE_API_KEY_ID=… APPLE_API_ISSUER=…`.
3. Build:

   ```sh
   APPLE_KEYCHAIN_PROFILE=isbe-notary npm --prefix desktop run dist:mac:signed
   ```

The only entitlement granted is `com.apple.security.cs.allow-jit`
(`build/entitlements.mac.plist`); a test pins it. Packaged builds also
disable DevTools.

### Icons

`build/isbe-logo.svg` is the ISBE brand mark. `npm --prefix desktop run icons`
regenerates `build/icon.{icns,ico,png}` from it (needs `rsvg-convert` and
ImageMagick).

The interface follows the ISBE brand guide: logos, the official arrow and the
Inter font (SIL OFL, `renderer/assets/fonts/OFL-Inter.txt`) live in
`renderer/assets/` and are bundled, so the app makes no network requests. Any new
file there must also be added to the asset allowlist in `main.cjs`.

## Operations

| UI | Existing CLI equivalent |
| --- | --- |
| Generate identity | `did-gen keys --out` |
| Generate DID and proof | `did-gen did --keystore --modelDeploy` |
| Sign unsigned JSON transaction (file or `isbe-didgen://sign` link) | `did-gen sign-tx -k -f` |
| Import raw secp256k1 key into encrypted keystore | `did-gen import-key --out` |
| Reveal raw private key (explicit confirmation) | `did-gen export-key --keystore` |

The GUI uses DEV (`uc-dev`), PRE (`uc-pre`) and PRO (`uc`) DID environments. Keystores and
transaction signing are **secp256k1 only**, matching the existing CLI. Bare
Network P-256 transaction signing is not supported.

### Transaction flow (unchanged)

1. Prepare `unsigned-tx.json` with the existing DID API (`POST /api/v1/contract/*`).
2. Select that file and a local encrypted keystore in **Sign transaction**.
3. Inspect the destination, chain, fees and calldata selector.
4. Enter your password, confirm the native signing dialog, then save or copy
   the signed transaction. You can also save an API-ready JSON body.
5. Use your existing API client to send it to `POST /api/v1/transactions/send`
   with JSON `{ "signedRawTransaction": "0x..." }`.

### Signing links

A page that prepares a transaction (for example, the evidence gateway's setup
assistant) can open it here directly with a link
`isbe-didgen://sign?tx=<base64url of the unsigned JSON>`. The installers
register the `isbe-didgen` scheme (macOS, Windows, `.deb`; not the AppImage).
The app opens **Sign transaction** with the review loaded; signing is the same
as with a file: keystore, password and the native confirmation. The signed
transaction is then copied to the clipboard, ready to paste back in that page.

Any web page can open such a link, so it is treated as untrusted input like a
file: same validation, a 16 KB limit, and it only preloads the review.

This application **does not broadcast** transactions. The raw signed payload
is not the JSON envelope: the API caller still wraps it in the documented
`{ signedRawTransaction }` property.

## Security considerations

- Only bundled UI assets are allowed. No external scripts, API calls,
  remote navigation, embedded webviews, telemetry or automatic updates.
- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, CSP,
  a whitelist of static asset paths and narrow, sender-checked IPC handlers.
- Electron fuses (`build.electronFuses` in `package.json`, checked in every
  packaged binary by `verify:package`): `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`
  and `--inspect`/`SIGUSR1` are disabled, so another local process cannot run
  code as the app or attach a debugger to the main process that holds
  decrypted keys; the app loads only from `app.asar`, whose integrity is
  validated on macOS and Windows; `file://` gets no extra privileges; cookies
  are encrypted.
- Private keys are decrypted **in the Electron main process**, not sent
  through HTTP, IPC to the renderer (except deliberate raw-key export),
  or the command line. Keystore creation uses exclusive `0600` file creation.
- Signing rechecks the unsigned file's SHA-256 after review, validates the
  transaction with existing `did-gen` code, verifies the signer address and
  requires a native confirmation that shows the chain, destination, value,
  nonce, gas and fee fields. It is **not** a smart-contract simulator:
  function selectors are shown but not ABI-decoded.
- Exporting a raw key intentionally exposes it to the UI and optionally the
  clipboard. The view is cleared after 30 seconds and the clipboard is cleared
  after 30 seconds if unchanged, or when the app quits, whichever is first. JavaScript runtimes cannot guarantee secure
  erasure of immutable strings, clipboard history, screenshots, crash dumps,
  or other applications' access to copied content.
- Passwords pass through renderer-to-main IPC as strings and are cleared from
  form inputs after operations. Neither Electron nor V8 guarantees that all
  transient copies can be securely zeroed.
- This is **local/offline signing**, not an isolated air-gapped machine by
  default. Verify installer authenticity before opening sensitive identities.

## Tests

```sh
npm --prefix desktop test
npm test           # existing CLI tests, from repository root
```

### Smoke test before publishing

CI cannot click through the GUI. On each OS/architecture you release, with an
**expendable** keystore:

1. Install from the draft release's installer (not a local build) and check
   the checksum; on signed builds, confirm there is no Gatekeeper/SmartScreen
   warning.
2. Generate an identity; check the keystore file is `0600` (macOS/Linux) and
   that choosing an existing filename is refused.
3. Generate the DID for DEV/PRE/PRO and compare it with
   `did-gen did --keystore <same file> -m <env> --json`.
4. Sign an unsigned transaction from the API: cancel once at the native
   dialog (nothing signed), then sign and compare with `did-gen sign-tx`.
5. Open an `isbe-didgen://sign?tx=…` link from a browser with the app closed
   and with it open (macOS, Windows, `.deb`); the review must load, and the
   signed transaction must land in the clipboard only after confirmation.
6. Export the key, copy it, quit the app within 30 seconds, and check the
   clipboard is empty.
7. Uninstall.

The app has no hardware wallet or HSM backend.
