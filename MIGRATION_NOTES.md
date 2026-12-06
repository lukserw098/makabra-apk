# Przebudowa z SejfChat / MKabra do MAKABRA 2.0

## Zachowane założenia

- prywatna komunikacja tekstowa 1:1;
- szyfrowanie po stronie klienta przed przekazaniem zdarzenia do serwera;
- lokalny magazyn kluczy chroniony osobnym hasłem;
- weryfikacja tożsamości przed wysyłaniem;
- blokowanie wysyłki, kiedy nie można potwierdzić szyfrowania lub zaufania.

## Zmiany architektury

- Firebase Realtime Database i własny transport ofert/inboxów zastąpiono prywatnym Synapse/Matrix.
- Własne ECDH/HKDF/AES-GCM i autorski łańcuch HMAC z poprzedniego `crypto.js` zastąpiono silnikiem Matrix Rust Crypto z `matrix-js-sdk`.
- Włączono `OnlySignedDevicesIsolationMode` oraz globalne blokowanie urządzeń niezweryfikowanych.
- Pokoje są tworzone jako szyfrowane od początku, z uprawnieniami zapraszania tylko dla twórcy.
- Aplikacja odrzuca wysyłanie, jeżeli pokój nie jest E2E, rozmówca nie jest zweryfikowany, tożsamość lokalna nie jest gotowa albo pokój przestaje być ścisłą rozmową dwóch osób.
- Ciche wymazywanie sejfu hasłem przymusu i destrukcyjne kasowanie danych po błędnych próbach nie zostały przeniesione.
- Usunięto wysyłanie lokalizacji GPS i funkcje, które nie są potrzebne do prywatnego czatu tekstowego.
- Wyłączono federację, publiczną rejestrację, katalog użytkowników, wyszukiwanie zdarzeń, podgląd URL i upload mediów w dostarczonym profilu serwera.

## Ważne ograniczenia

Nowa wersja jest kandydatem do testów. Nie ma jeszcze pełnego interfejsu odzyskiwania na nowym urządzeniu, zarządzania dodatkowymi urządzeniami, załączników ani grup. Nie została poddana niezależnemu audytowi ani testowi penetracyjnemu. Administrator serwera nadal widzi metadane Matrix, a kontrola nad plikami WWW może umożliwić podmianę klienta, dlatego wymagane są dalsze prace nad podpisanymi wydaniami i niezależną dystrybucją klienta.

## RC3 - publiczny serwer na komputerze uzytkownika

- Dodano `ops/init-public-server.ps1`: wybiera trwaly hostname Matrix i generuje nowe sekrety oraz nowa instancje publiczna.
- Dodano `ops/open-windows-firewall.ps1` i `ops/check-public-network.ps1`.
- `ops/start-production.ps1` sprawdza DNS, Docker i konfiguracje przed uruchomieniem profilu produkcyjnego.
- Compose ma rozdzielone sieci `edge` i wewnetrzna `database`; PostgreSQL nie jest wystawiony na hoście.
- Publicznie mapowane sa tylko TCP 80/443 Caddy. Synapse pozostaje na 127.0.0.1:8008 dla lokalnego proxy developerskiego, a PostgreSQL nie ma mapowania portu.
- Dev Vite nadal jest na `localhost:5173`; nie wystawiaj go do Internetu.
- Nazwa `server_name` Matrix jest niezmienna. Migracja z `localhost` tworzy nowa tozsamosc i nie przenosi automatycznie kont ani historii. Stare pliki sa archiwizowane; stare woluminy Docker nie sa usuwane.
