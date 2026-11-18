# Vendored libraries

These files are copied into the tree so the demo has no npm dependencies in `package.json`.

## jsQR 1.4.0

- License: Apache-2.0 (see `LICENSE` in this directory)
- Source tarball: https://registry.npmjs.org/jsqr/-/jsqr-1.4.0.tgz
- File: `jsQR.js` taken from the official npm tarball path `package/dist/jsQR.js`
- Pinned with `npm pack jsqr@1.4.0` (not added to `package.json`)
- sha256(`jsQR.js`): `bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859`
- sha256(`jsqr-1.4.0.tgz`): `b5299b37917a1fe7a8cab9dd5cc6b8accf82663add80abe5bf7761a921cc6602`

Webcam QR uses the browser `BarcodeDetector` API when it is present and supports `qr_code`. Chromium on Linux (the Raspberry Pi 5 demo computer) does not provide that API, so the webcam path uses this vendored decoder (SPEC f4a7911). A USB scanner (keyboard input) stays the primary QR input.
