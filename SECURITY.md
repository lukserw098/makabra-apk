# Security Policy — MAKABRA 2.0.0-rc.2

## Scope

This release is a test candidate for a private, single-homeserver, text-only E2EE messenger. It is not a certified government or military communications product.

## Design controls

- Do not implement cryptographic primitives or key agreement in application code. Use the maintained Matrix Rust Crypto implementation exposed by `matrix-js-sdk`.
- Use `OnlySignedDevicesIsolationMode` and blacklist unverified devices globally; do not downgrade to an all-devices mode to make sending succeed.
- Create direct rooms with explicit creator-only invite permissions; reject sends if any pending invite exists or joined membership is not exactly two.
- Fail closed: no sending in an unencrypted room, before local cross-signing setup, or while the peer identity is unverified / needs approval.
- Keep access tokens in memory only. Do not write plaintext messages, passwords, recovery keys, access tokens or crypto material to application logs.
- Keep the Rust Crypto IndexedDB store protected with the separate local storage password.
- Disable public registration, guest accounts, public rooms, URL previews, presence, media uploads and federation in the delivered Synapse profile.
- Keep the Synapse client API behind the same-origin reverse proxy. Publish only Caddy ports 80/443; bind Synapse 8008 to loopback only.
- Keep production CSP restrictive and avoid third-party scripts, fonts, analytics or remote image sources.

## Data visible to the homeserver

The homeserver is expected to see Matrix account identifiers, room membership/state needed for routing, event identifiers, timestamps, IP/network metadata, delivery timing, and ciphertext sizes. E2EE hides supported message payload content and media keys, but this application release disables media upload and does not implement attachments.

## Endpoint and client trust assumptions

E2EE cannot protect plaintext after a client decrypts it. Malware, a compromised operating system/browser, malicious extensions, physical access to an unlocked device, a malicious or replaced app bundle, and screenshots/copying by the recipient can expose content. Because the web client and homeserver are deployed on the same origin in the supplied profile, a server operator with control of static assets could attempt to ship a modified client. A production threat model must address signed release artifacts, reproducible builds and independent client distribution.

## Known limitations in this release

- No independent cryptographic or penetration audit.
- No UI for restoring cross-signing / secret storage on a new device.
- No UI for reviewing and revoking other devices.
- No QR verification; SAS only.
- No message attachments, calls, groups or push notifications.
- No automated client release signature verification.
- The unit tests are limited and do not establish protocol correctness.

## Reporting

Do not send real secrets or real message content in bug reports. Include a minimal reproduction, browser/OS versions and sanitized logs only.
