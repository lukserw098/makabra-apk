# MAKABRA Threat Model (RC2)

## Security goal

A message body should be readable only on the sender's authorized device(s) and the intended recipient's authorized device(s), subject to the trust placed in each endpoint and its software supply chain.

## In-scope adversaries

- Passive network observer.
- Database reader or backup operator who does not possess user device keys.
- Homeserver operator attempting to inspect stored event payloads.
- Unverified or newly added Matrix device.

## Core controls

1. Client-side encryption by the Matrix Rust Crypto stack.
2. Private direct rooms created with Matrix room encryption enabled from creation; only the creator has invite/state-management power, and the client blocks sends if a third member or pending invite exists.
3. Only-signed-device isolation plus global blacklisting of unverified devices for sending and receiving room keys.
4. Cross-signing and SAS verification before the UI enables sending.
5. Creator-only invite permissions and a two-member / zero-pending-invite check before each send.
5. Local encrypted crypto store and separate local storage password.
6. Private Synapse server with federation and public registration disabled.
7. Same-origin API routing, TLS at the public edge and a restrictive Content Security Policy.

## Out of scope / not solved

- Compromised endpoints or malicious browser extensions.
- A maliciously replaced web client or build pipeline.
- Recipient intentionally copying or disclosing messages.
- Traffic analysis and all Matrix metadata: IP addresses, account identifiers, membership, timestamps and packet sizes remain observable to infrastructure.
- Denial of service, device seizure, physical coercion or a fully compromised server host.
- Certification for classified, government or military use.

## Security invariants

- Never send a room event unless Rust Crypto confirms encryption is enabled.
- Never replace `OnlySignedDevicesIsolationMode` with permissive isolation as a fallback.
- Never send messages while a peer identity is unverified or requests user approval.
- Never log plaintext, credentials, access tokens, recovery keys or cryptographic key material.
- A lost recovery key must not be silently replaced or treated as a successful restore.
