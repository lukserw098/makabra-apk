# MAKABRA RC3 WASM HOTFIX 1

## Problem

Rust Crypto failed during `initRustCrypto()` with `Incorrect response MIME type. Expected application/wasm`. The Vite development server was not explicitly serving the wasm-bindgen binary with the required MIME type, so the SPA fallback could respond with HTML.

## Changes

- Added a Vite middleware for `matrix_sdk_crypto_wasm_bg.wasm` that serves the dependency file with `Content-Type: application/wasm`.
- Added an explicit production asset emission for the Rust Crypto WASM file.
- Added an Nginx MIME override for `.wasm` assets.
- Improved the client error message so a WASM delivery problem is not mislabeled as a wrong local storage password.
- No account data, Matrix database, Synapse signing key, or local crypto IndexedDB store is cleared by this patch.

## Apply to an existing RC3 checkout

Replace these files in the existing `MAKABRA-2.0.0` folder:

- `vite.config.js`
- `src/matrix-client.js`
- `ops/nginx.conf`

Then stop Vite with Ctrl+C and run:

```powershell
cd "$HOME\Desktop\MAKABRA-2.0.0"
Test-Path .\node_modules\@matrix-org\matrix-sdk-crypto-wasm\pkg\matrix_sdk_crypto_wasm_bg.wasm
npm.cmd run dev -- --force
```

Expected asset check: `True`. In the browser, reload the page and retry login. If the check is `False`, run `npm.cmd install` and check again. Do not delete `node_modules`, IndexedDB, `.env`, or Docker volumes as a first troubleshooting step.

## Validation scope

The changed JavaScript files pass Node syntax checks. This environment did not have the full RC3 npm dependency tree available, so a Vite production build and live browser test were not run here. Verify in DevTools Network that the WASM request returns HTTP 200 and `Content-Type: application/wasm`.
