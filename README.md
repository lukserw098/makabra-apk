# MAKABRA 2.0.0-rc.3

**Prywatny komunikator tekstowy E2E oparty na Matrix Rust Crypto.** To jest kandydat do testów technicznych, nie certyfikowany ani niezależnie audytowany produkt bezpieczeństwa.

## Co to jest

MAKABRA 2.0 wraca do pierwotnego celu projektu: komunikacji pomiędzy dwoma użytkownikami. Klient korzysta z `matrix-js-sdk` i jego silnika Rust Crypto/WASM. Nie implementuje własnego szyfru ani własnego protokołu uzgadniania kluczy.

- wiadomości w pokojach prywatnych są szyfrowane E2E przez Matrix;
- klucze urządzeń i sesji są zarządzane przez Rust Crypto;
- wymagane jest skonfigurowanie cross-signing;
- tryb `OnlySignedDevicesIsolationMode` oraz globalna blokada urządzeń niezweryfikowanych udostępniają klucze tylko urządzeniom podpisanym przez właściciela;
- aplikacja blokuje wysyłanie, jeśli pokój nie jest zaszyfrowany, lokalna tożsamość nie jest skonfigurowana albo rozmówca nie został zweryfikowany;
- serwer nie ma kluczy deszyfrujących wiadomości, ale widzi metadane Matrix;
- lokalny magazyn kryptograficzny jest chroniony osobnym hasłem w IndexedDB;
- publiczna rejestracja i federacja są wyłączone w dostarczonym profilu Synapse;
- konta zakłada administrator, a nie formularz publicznej rejestracji.

## Funkcje dostępne w tej wersji

- logowanie do jednej, własnej instancji Matrix;
- tworzenie prywatnej rozmowy 1:1 z szyfrowaniem ustawianym od momentu utworzenia pokoju;
- blokada wysyłania, gdy pokój ma więcej niż dwóch uczestników albo oczekujące zaproszenie;
- uprawnienia pokoju 1:1 ograniczające zapraszanie kolejnych osób do twórcy pokoju;
- wymiana wiadomości tekstowych do 4000 znaków;
- synchronizacja historii przez serwer Matrix w postaci zaszyfrowanych zdarzeń;
- lista zaproszeń do rozmów i przyjmowanie wyłącznie pokoi potwierdzonych jako E2E;
- konfiguracja Secret Storage, zaszyfrowanego backupu kluczy i cross-signing;
- weryfikacja rozmówcy za pomocą SAS (emoji/liczby);
- rygorystyczna izolacja urządzeń niepodpisanych;
- blokada wysyłania, gdy nie można potwierdzić szyfrowania lub zaufania;
- automatyczne wylogowanie po 10 minutach bezczynności;
- brak zewnętrznych fontów, analityki i CDN w kodzie interfejsu;
- profil serwera bez federacji, rejestracji publicznej, podglądu URL, obecności i uploadu mediów.

## Czego jeszcze nie ma

To ważne, aby nie przypisywać tej wersji funkcji, których nie dostarcza:

- tylko czaty tekstowe 1:1; brak grup, załączników, połączeń i notyfikacji push;
- brak panelu do dodawania, blokowania i zatwierdzania kolejnych urządzeń;
- brak ekranu przywracania klucza odzyskiwania na nowym urządzeniu;
- brak QR do weryfikacji, dostępna jest weryfikacja SAS;
- brak niezależnego audytu kryptograficznego, testu penetracyjnego oraz testów długoterminowej odporności;
- brak gotowego, automatycznego narzędzia do szyfrowanych kopii zapasowych całego serwera; kopie bazy i konfiguracji wymagają osobnej procedury operacyjnej;
- nie ma jeszcze automatycznego sprawdzania podpisu wydania aplikacji po stronie klienta.

## Wymagania

- Windows 10/11 lub Linux;
- Node.js 22.12+ i npm;
- Docker Desktop z Compose v2;
- na produkcji: własna domena, rekord DNS wskazujący na serwer oraz dostępne porty TCP 80/443.

## A. Uruchomienie lokalnego serwera testowego na Windows

Otwórz PowerShell w katalogu projektu.

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\init-server.ps1
```

Wpisz `localhost`. Skrypt:

1. generuje losowe hasło bazy i tworzy `.env`;
2. generuje klucze i bazową konfigurację Synapse;
3. stosuje profil prywatny: bez federacji i publicznej rejestracji;
4. uruchamia PostgreSQL i Synapse.

Następnie w drugim oknie PowerShell:

```powershell
npm install
npm run check
npm test
npm run dev
```

Otwórz `http://localhost:5173`. Dev server przekazuje żądania Matrix do lokalnego Synapse pod `127.0.0.1:8008`.

Utwórz dwa konta, osobno uruchamiając:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\create-user.ps1
```

Powtórz skrypt dla drugiego użytkownika. Lokalny test dwóch użytkowników można przeprowadzić w dwóch profilach przeglądarki na tym samym komputerze. `localhost` nie jest publicznie dostępny, więc nie umożliwi rozmowy z innym urządzeniem poza tym komputerem.

## B. Publiczny serwer na Twoim komputerze (wariant B)

W tym wariancie **ten komputer jest jedynym hostem MAKABRA**: uruchamia stronę, Matrix Synapse i PostgreSQL. Nie jest potrzebny VPS ani zewnętrzna baza danych. Dostęp z Internetu odbywa się przez domenę i Caddy z automatycznym HTTPS.

### Ważne przed pierwszą inicjalizacją

- Nie używaj `ops/init-server.ps1` z `localhost` jako docelowej konfiguracji publicznej. Ten skrypt jest przeznaczony do lokalnych testów.
- Dla publicznego wdrożenia użyj `ops/init-public-server.ps1` i wpisz stabilny publiczny hostname, np. `makabra.twojadomena.pl`.
- `MATRIX_SERVER_NAME` jest częścią identyfikatorów Matrix (`@uzytkownik:hostname`) i po utworzeniu homeservera nie można go zmienić. Synapse potwierdza tę zasadę w swojej dokumentacji.
- Jeżeli istnieje już lokalna konfiguracja `localhost`, skrypt publiczny zapyta o jawne zarchiwizowanie plików. Stary katalog Synapse i `.env` zostaną zachowane w `backups/pre-public-*`; wolumin poprzedniej bazy nie jest usuwany. Konta i historia starej instancji nie przechodzą automatycznie na nową nazwę serwera.
- Samo `npm run dev` uruchamia wyłącznie lokalny podgląd Vite na `localhost:5173`. Nie jest publicznym serwerem i nie trzeba wystawiać portu 5173 do Internetu.

### Co musi być przygotowane

1. **Stały hostname DNS.** Potrzebujesz własnej domeny albo stabilnego hosta DDNS. Rekord A musi wskazywać na publiczny IPv4 Twojego łącza. DDNS może aktualizować adres, gdy operator go zmieni.
2. **Publiczna osiągalność.** Router musi mieć publiczny adres WAN. Jeśli łącze jest za CGNAT lub operator blokuje ruch przychodzący, zwykłe przekierowanie portów nie zadziała; trzeba uzgodnić z ISP publiczny IPv4 / odpowiednią usługę.
3. **Stały adres LAN komputera.** Ustaw rezerwację DHCP w routerze dla tego PC, aby przekierowania nie wskazywały po czasie na inne urządzenie.
4. **Docker Desktop.** Na Windows zalecany jest backend WSL 2. Docker Desktop musi być uruchomiony, gdy serwer ma działać.

### Kolejność uruchomienia

1. Ustaw rekord DNS A dla wybranego hostname. Nie dodawaj rekordu AAAA, dopóki nie masz działającego publicznego IPv6 i odpowiednich reguł zapory.
2. W PowerShell w katalogu projektu uruchom:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\init-public-server.ps1
```

3. Wpisz hostname bez `https://`, np. `makabra.twojadomena.pl`. Skrypt generuje nowe sekrety, konfigurację Synapse i klucze podpisujące, a następnie uruchamia PostgreSQL i Synapse. Zapisuje `.env` lokalnie; nie udostępniaj tego pliku.
4. Utwórz konta (uruchom osobno dla każdego użytkownika):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\create-user.ps1
```

5. Zarezerwuj stały adres LAN komputera w routerze. Przekieruj **wyłącznie TCP 80 i TCP 443** na ten adres.
6. Uruchom PowerShell jako administrator i wykonaj:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\open-windows-firewall.ps1
```

Skrypt dopuszcza przychodzący TCP 80/443 dla profili Private/Domain. Nie wyłącza Zapory Windows; reguły portowe obejmują dowolny proces nasłuchujący na tych portach, więc zamknij nieużywane usługi HTTP/HTTPS.
7. Sprawdź DNS i adresy lokalne:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\check-public-network.ps1
```

8. Gdy DNS, router i zapora są gotowe, uruchom produkcję:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ops\start-production.ps1
```

Skrypt sprawdza DNS, konfigurację Compose i stan Docker, a następnie buduje aplikację i uruchamia Caddy. Caddy pobiera i odnawia certyfikat TLS, gdy domena publiczna wskazuje na ten komputer, a porty 80/443 są osiągalne z Internetu.

### Porty i granice ekspozycji

- Publiczne: TCP **80** i TCP **443** do Caddy.
- Tylko lokalnie na hoście: TCP **8008** do testowego proxy Vite; Synapse nie jest publikowany bezpośrednio w Internecie.
- Bez mapowania na hosta: PostgreSQL **5432**.
- Nie otwieraj na routerze portów **5173**, **8008**, **5432** ani **8448**. Federacja Matrix jest wyłączona w tym prywatnym profilu.

Caddy przekazuje `/_matrix` i `/_synapse/client` do Synapse, a pozostałe ścieżki do statycznej aplikacji. To zalecany układ reverse proxy dla Synapse; proxy musi przekazywać informacje o oryginalnym połączeniu.

### Praca ciągła

- Komputer musi być włączony i nie może przechodzić w uśpienie, gdy użytkownicy mają korzystać z serwera.
- W Docker Desktop włącz uruchamianie po zalogowaniu. Kontenery mają `restart: unless-stopped`, więc wrócą po uruchomieniu silnika Docker, jeśli nie zostały ręcznie zatrzymane.
- Zabezpiecz komputer aktualizacjami, kontem Windows bez codziennej pracy na prawach administratora i kopią zapasową `.env`, `ops/synapse-data` oraz woluminu PostgreSQL. Kopie zawierają sekrety i dane kont, więc przechowuj je offline i szyfruj.
- Domowy serwer ujawnia publiczny adres IP łącza w rekordzie DNS. Oznacza też, że dostępność komunikatora zależy od prądu, komputera, routera i ISP. Konfigurację domeny, routera i zapory wykonuj z zaufanym dorosłym lub administratorem sieci; nie publikuj publicznego IP ani danych logowania do routera. Nie umieszczaj na nim danych o wysokiej wrażliwości przed audytem.

## Pierwsze uruchomienie konta

Na każdym urządzeniu:

1. Otwórz własną domenę MAKABRA.
2. Zaloguj się identyfikatorem `@użytkownik:domena` i hasłem konta.
3. Ustaw lokalne hasło magazynu kluczy o długości minimum 16 znaków. To osobne hasło; nie jest wysyłane do homeservera.
4. Otwórz Centrum bezpieczeństwa i skonfiguruj tożsamość. Aplikacja pokaże klucz odzyskiwania. Zachowaj go poza urządzeniem, najlepiej w bezpiecznym, offline miejscu.
5. Po konfiguracji własnej tożsamości utwórz rozmowę, podając dokładny identyfikator Matrix drugiej osoby.
6. Odbiorca przyjmuje zaproszenie z listy „Zaproszenia”. Aplikacja odblokuje pokój tylko wtedy, gdy po dołączeniu potwierdzi jego szyfrowanie E2E.
7. Na obu urządzeniach rozpocznij i ukończ weryfikację SAS. Porównaj wszystkie emoji/liczby niezależnym kanałem. Nie zatwierdzaj niezgodnego kodu.
8. Dopiero po potwierdzeniu tożsamości aplikacja odblokuje wysyłanie.

**Klucz odzyskiwania nie jest hasłem konta.** Jeśli go zgubisz, a lokalny magazyn przestanie być dostępny, odzyskanie tożsamości i historii może być niemożliwe. Interfejs przywracania klucza na nowym urządzeniu nie jest jeszcze gotowy w tej wersji.

## Konfiguracja serwera

Pliki operacyjne:

- `docker-compose.yml` – PostgreSQL, Synapse, aplikacja i Caddy;
- `ops/scripts/configure-synapse.py` – prywatny profil Synapse;
- `ops/Caddyfile` – terminacja TLS i routing same-origin;
- `ops/nginx.conf` – CSP i nagłówki bezpieczeństwa dla klienta;
- `ops/init-server.ps1` – inicjalizacja serwera;
- `ops/create-user.ps1` – ręczne zakładanie kont;
- `ops/start-production.ps1` – wdrożenie HTTPS.
- `ops/init-public-server.ps1` – pierwsza konfiguracja serwera hostowanego na tym komputerze.
- `ops/open-windows-firewall.ps1` – precyzyjne reguły Windows Firewall dla TCP 80/443.
- `ops/check-public-network.ps1` – kontrola DNS i adresu LAN przed wdrożeniem.

Konfiguracja Synapse używa `federation_domain_whitelist: []`, co blokuje federację z innymi homeserverami. Ustawienie to jest zgodne z oficjalną dokumentacją Synapse. Serwer obsługuje tylko użytkowników utworzonych na tej instancji.

## Bezpieczeństwo i prywatność

MAKABRA chroni treść wiadomości przez szyfrowanie E2E, ale nie ukrywa wszystkich metadanych. Homeserver nadal obsługuje konta, członkostwo w pokojach, znaczniki czasu, identyfikatory zdarzeń, adres IP/połączenia oraz rozmiary pakietów. Brak federacji ogranicza krąg serwerów, lecz nie usuwa tych metadanych.

E2E nie chroni przed przejętym lub zainfekowanym telefonem/komputerem, złośliwym rozszerzeniem przeglądarki, keyloggerem, osobą mającą odblokowane urządzenie ani zmodyfikowanym klientem. Administrator kontrolujący serwer i pliki WWW może próbować podmienić kod dostarczany użytkownikom. Dlatego długoterminowo potrzebne są podpisane wydania, kontrola integralności klienta, niezależne audyty i bezpieczna dystrybucja aplikacji.

Nie używaj tej wersji do informacji wymagających certyfikowanego systemu rządowego, wojskowego lub służbowego. To kandydat do testów, nie certyfikowany produkt.

## Testy

```powershell
npm run check
npm test
npm run build
```

Testy jednostkowe sprawdzają walidację URL i identyfikatorów, sanitację tekstu i prefiks magazynu. Nie zastępują testów integracyjnych dwóch urządzeń, audytu protokołu ani testów penetracyjnych.
