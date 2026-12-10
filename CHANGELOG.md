# Changelog

## [Unreleased]

### Changed (breaking)

- The proof is now the EIP-712 signature of `DidCreationProof(publicKey,
  chainId)` for the target network, in the domain (name `0x15BE`, version `1`,
  diamond), as the DID Registry requires since ISBECORE-593. The chain id is in
  the message and not in the domain, so a wallet can sign it from any network
  (`eth_signTypedData_v4`). A proof, and
  so the DID, is only valid on the network it was made for: the same key gives
  one DID on PRO (chain id 33073) and another on PRE (11073). DEV and PRE share
  chain id and diamond. Proofs made by earlier versions are rejected by the
  updated registry.
- `did` requires `--modelDeploy` (`uc`, `uc-pre` or `uc-dev`): it no longer
  defaults to PRO, because a proof made for the wrong environment gives a DID
  that the registry of the intended one rejects.

### Added

- `did --chain-id` and `did --diamond`, for networks other than PRO, PRE and
  DEV. `did --json` also returns `chainId` and `diamond`.
- `keys import` also shows the DID of the old proof format, to check a key
  against an identity registered before ISBECORE-593.

## 3.1.0

First release that ships the desktop application. The CLI's cryptography,
keystore format and DID derivation are unchanged: the golden vectors from
v2.1.0 still pass, so DIDs, proofs, public keys and addresses are identical.

### Added

- **Desktop application** (`desktop/`, "ISBE DID Generator"): an offline
  Electron interface over the same compiled CLI code. It covers every CLI
  operation — generate an identity into an encrypted keystore, derive the DID
  and proof, sign an unsigned registry transaction, import a raw key into a
  keystore, and reveal the raw key with an explicit confirmation. End users do
  not need Node.js or npm.
- Installers for macOS (DMG/ZIP, Apple Silicon and Intel), Windows (NSIS, x64
  and ARM64) and Linux (AppImage and `.deb`, x64 and ARM64), built natively on
  each OS by the `Desktop installers` GitHub Actions workflow.
- `isbe-didgen://sign?tx=<base64url>` signing links: a page that prepares a
  transaction can open it in the app for review. Links are treated as untrusted
  input (same validation as a file, 16 KB limit) and only preload the review;
  signing still needs the keystore password and a native confirmation dialog.
- Release automation: tags `vX.Y.Z` (and `vX.Y.Z-rc.N` prereleases) on `main`
  produce a draft GitHub Release with every installer and a `SHA256SUMS.txt`,
  with notes taken from this file.
- Optional macOS signing/notarization and Windows code signing in CI, driven by
  repository secrets. **The 3.1.0 installers are not code-signed**: the macOS
  app is ad-hoc signed and not notarized, so Gatekeeper and SmartScreen warn on
  first launch. Verify downloads with `SHA256SUMS.txt`; the README explains
  how to open the app.
- `uc-dev` (DEV) is listed alongside `uc` (PRO) and `uc-pre` (PRE) in the
  `--modelDeploy` help of `did` and `import-key`.

### Security

- The desktop renderer runs sandboxed with context isolation, no Node
  integration, a restrictive CSP, an allowlist of bundled assets and
  sender-checked IPC. Private keys are decrypted only in the main process.
  Packaged builds disable DevTools and run as a single instance; the macOS
  hardened runtime grants only the JIT entitlement.
- Electron fuses harden the packaged app: `ELECTRON_RUN_AS_NODE`,
  `NODE_OPTIONS` and `--inspect` are disabled, the app loads only from its
  `app.asar` (integrity-checked on macOS and Windows), and `file://` gets no
  extra privileges.
- Keystores and exported files are created exclusively (`0600`) and never
  overwrite an existing file.
- A private key copied to the clipboard is cleared after 30 seconds if the
  clipboard still holds it, and also when the application quits.
- The native signing confirmation now also shows the gas price and EIP-1559
  fee fields, so an inflated fee cannot be approved unseen.

### Fixed

- Keystore file-mode assertions are skipped on Windows, which has no POSIX
  permission bits; the CLI test suite now passes there.

## 3.0.0

### Security

- **The private key is no longer passed on the command line.** `did` now takes
  `--keystore <file>` (encrypted, passphrase prompted without echo) or
  `--priv-key-stdin`. `--privKey` still works but is deprecated and warns: the
  value lands in shell history and is visible to any process through `ps`.
- **`keys` no longer prints the private key by default.** It writes a Web3
  Secret Storage v3 keystore (scrypt, AES-128-CTR, mode `0600`) and prints only
  public material. `--print-private` restores the old behaviour explicitly.
- Key material is held in `Buffer`s and wiped after use, rather than in strings
  that cannot be zeroed.
- Keystore MACs are compared with `timingSafeEqual`.
- Key generation draws from the OS CSPRNG with rejection sampling, instead of
  `elliptic`'s `genKeyPair()`.

### Added

- `sign-tx`: signs the unsigned transactions the did:isbe API builds, so the
  whole identity lifecycle works without the key ever leaving the keystore.
  Verifies `from` and the recovered address before emitting anything.
- Test suite (153 tests): golden vectors from v2.1.0, an in-TypeScript
  reimplementation of the on-chain `_validateProof` check, keystore round-trips
  and bidirectional interoperability with ethers/geth/MetaMask.
- `--json` output for `did` and `sign-tx`.

- `export-key`: decrypts a keystore back to the raw private key, for tools
  that cannot read keystores. Asks for an explicit `yes` before printing to a
  terminal; piping (e.g. `| pbcopy`) skips the question since the key never
  reaches the screen. Round-trips exactly with `import-key`.

### Changed

- The keystore is now ethers' implementation of Web3 Secret Storage v3 rather
  than one written here, cutting ~180 lines of hand-rolled scrypt/AES/MAC for
  no loss of security — same format, same work factor, far more widely
  exercised code. Files written by the previous revision still open.
- Keystores are secp256k1 only. The v3 format has no field for a curve, so a
  P-256 keystore would advertise an address its key does not control; the CLI
  now refuses rather than writing one. P-256 keys still work via
  `--priv-key-stdin`.

- `Signer` interface in `src/signer.ts`: all key use goes through it, so a
  hardware wallet or HSM backend can be added without touching the commands.
- Removed the `jose` dependency. It is ESM-only, which broke this CommonJS
  package on Node < 22.12 and under Jest; `calculateJwkThumbprint` is now a
  native RFC 7638 implementation producing identical output.
- Removed `chalk`. Human-readable output goes to stderr and data to stdout, so
  commands compose in a pipeline.
- Dependencies pinned to exact versions; use `npm ci`.
- `--version` now reflects `package.json`, enforced by a test. Previously
  hardcoded to `2.0.0` while the package said `2.1.0`.
- `tsconfig.json` no longer references a non-existent `error.js`; tests are
  excluded from the build.

### Compatibility

DIDs, proofs, public keys, EOAs and JWK thumbprints are unchanged. Identities
registered with earlier versions remain reproducible; the golden-vector suite
enforces this.
