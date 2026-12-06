# MAKABRA RC3 — Secret Storage callback hotfix 2

This patch fixes `No getSecretStorageKey callback supplied` in Matrix JS SDK 45.2.0.

## Files to replace

Copy the following files from this patch into the existing project root, preserving paths:

- `index.html`
- `src/main.js`
- `src/matrix-client.js`

Do **not** replace `.env`, `ops/synapse-data`, Docker volumes, database data, or Matrix signing keys.

## Apply on Windows

1. Stop Vite with `Ctrl+C` in its terminal. Leave Docker containers running.
2. Extract this patch and copy the three files above into `C:\Users\lukas\Desktop\MAKABRA-2.0.0`, allowing replacement.
3. In PowerShell:

```powershell
cd "$HOME\Desktop\MAKABRA-2.0.0"
npm.cmd run check
npm.cmd run dev
```

4. Open `http://localhost:5173` and hard-refresh with `Ctrl+Shift+R`.
5. Log in and open **Centrum bezpieczeństwa → Konfiguruj tożsamość**.

## Recovery key behavior

- When a new Matrix Secret Storage key is generated, the SDK callback caches its raw key in memory only for the active browser session.
- If a later operation needs a key that is not in memory (for example after logging out and back in), MAKABRA asks for the Matrix recovery key.
- The entered recovery key is decoded locally and checked against the server-side key metadata before being passed to Matrix SDK.
- The recovery key is not written to localStorage and is cleared from the app's in-memory cache at logout.
- This patch does not change homeserver configuration, user accounts, IndexedDB contents, Docker volumes, or signing keys.

If the previous failed attempt created a Secret Storage key and you did not save its recovery key, **stop and do not reset Secret Storage or clear browser data**. The account's existing encrypted secrets may depend on that key. Do not send the recovery key or any passwords in chat.

## Validation performed

- `node --check` for `src/main.js`, `src/matrix-client.js`, and `vite.config.js`
- Existing Node test suite: 7/7 passed
- HTML modal IDs and event wiring inspected

A full browser/device integration test has not been run in this environment. This is a development hotfix, not a security audit or production release.
