# Release Checklist

This RC is not ready for sensitive production use until all items are completed.

- [ ] Restore npm registry access, generate and commit `package-lock.json`, then use `npm ci` for a reproducible build.
- [ ] Verify `matrix-js-sdk` and WASM artifacts against the selected release and lockfile.
- [ ] Test two separate accounts on the private Synapse instance, including accept/decline invitation flows.
- [ ] Confirm encrypted room state exists before any message can be sent.
- [ ] Verify custom room power levels prevent the recipient from inviting extra participants.
- [ ] Verify the app blocks sending when extra participants or pending invites appear.
- [ ] Confirm server database stores only encrypted message events.
- [ ] Verify SAS success and mismatch flows; test identity reset and unverified devices.
- [ ] Verify keys are not shared with a newly added, unsigned device.
- [ ] Verify no plaintext or secret appears in browser console, network request bodies, server logs, crash reports or backups.
- [ ] Test lost local crypto store, lost recovery key and new-device recovery behavior.
- [ ] Test backup restore from a clean device.
- [ ] Review Synapse configuration and Docker network exposure.
- [ ] Review reverse-proxy CSP, HSTS, TLS and cookie/token handling.
- [ ] Produce reproducible builds and signed release manifests.
- [ ] Conduct independent protocol review and application penetration testing.
- [ ] Document incident response, key rotation, server upgrades and encrypted backups.

## Publiczny serwer domowy (wymagane przed udostępnieniem)

- [ ] Wybrany i utrwalony publiczny hostname Matrix (nie `localhost`).
- [ ] Rekord DNS A wskazuje na publiczny adres łącza; brak nieprawidłowego AAAA.
- [ ] ISP/router nie blokuje przychodzącego TCP 80/443 i nie ma nierozwiązanego CGNAT.
- [ ] Rezerwacja DHCP dla hosta i przekierowanie wyłącznie TCP 80/443.
- [ ] Windows Firewall dopuszcza tylko Caddy na TCP 80/443 dla zaufanego profilu.
- [ ] PostgreSQL nie ma host portu; Synapse 8008 nie jest dostępny z Internetu.
- [ ] Caddy uzyskał ważny certyfikat TLS; `_matrix/client/versions` odpowiada przez HTTPS.
- [ ] Test logowania i rozmowy E2E wykonany z dwóch niezależnych urządzeń przez sieć komórkową / poza LAN.
- [ ] Kopia `.env`, `ops/synapse-data` i woluminu PostgreSQL zaszyfrowana i sprawdzona.
- [ ] Użytkownicy rozumieją, że domowy adres IP jest ujawniony przez DNS, a host musi być włączony.
