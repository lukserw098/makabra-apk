# MAKABRA - publiczny serwer domowy (Windows)

Ten przewodnik uruchamia jeden prywatny homeserver na komputerze użytkownika. Nie używa VPS, zewnętrznej bazy danych ani zewnętrznego relay. Komputer musi być stale włączony podczas korzystania z komunikatora.

## Topologia

```text
Internet
  | TCP 80/443
Router (port forwarding)
  |
Windows PC (Docker Desktop / WSL 2)
  |-- Caddy: automatyczne HTTPS, porty 80/443
  |    |-- /, /assets/* -> web (Nginx, statyczna aplikacja)
  |    |-- /_matrix/* i /_synapse/client/* -> Synapse:8008
  |-- PostgreSQL (wewnętrzna sieć Compose, bez host portu)
```

Tylko Caddy jest wystawiony na interfejsy hosta. Synapse jest mapowany na `127.0.0.1:8008` dla lokalnego serwera developerskiego Vite; PostgreSQL nie ma mapowania portu hosta. Nie przekierowuj tych portów z routera.

## Kolejność

1. Zainstaluj Docker Desktop dla Windows i wybierz backend WSL 2. Uruchom Docker Desktop i poczekaj na status Engine running.
2. Zarejestruj domenę lub skonfiguruj stabilny hostname DDNS. W DNS ustaw A na publiczny IPv4 domowego łącza.
3. Ustal docelowy hostname zanim utworzysz konta, np. `makabra.example.net`. Nie używaj `localhost`.
4. W katalogu projektu uruchom `ops/init-public-server.ps1` i wpisz hostname. Skrypt tworzy `.env`, generuje klucze Synapse, ustawia prywatny profil bez federacji i uruchamia bazę oraz homeserver.
5. Utwórz konta przez `ops/create-user.ps1`.
6. Ustaw rezerwację DHCP dla adresu LAN komputera.
7. W routerze przekaż wyłącznie TCP 80 i TCP 443 na adres LAN komputera.
8. Uruchom `ops/open-windows-firewall.ps1` w PowerShell jako administrator.
9. Uruchom `ops/check-public-network.ps1`, sprawdź wynik DNS i adres LAN.
10. Uruchom `ops/start-production.ps1`. Caddy automatycznie uzyska certyfikat TLS, jeśli domena rozwiązuje się do tego hosta i porty są osiągalne z Internetu.
11. Otwórz `https://<hostname>` z innego urządzenia, np. przez transmisję danych komórkowych, i zaloguj się kontem `@user:<hostname>`.

## Warunki po stronie operatora

- Router WAN musi mieć publiczny adres IPv4 albo poprawnie działające publiczne IPv6. Jeśli WAN pokazuje prywatny adres lub zakres współdzielony `100.64.0.0/10`, połączenie może być za CGNAT. W takiej sytuacji skontaktuj się z ISP i zapytaj o publiczny IPv4 oraz blokady ruchu przychodzącego.
- Jeśli używasz rekordu AAAA, musi wskazywać na działający publiczny IPv6 tego komputera. Usuń nieaktualny AAAA, jeśli IPv6 nie jest skonfigurowane.
- Caddy potrzebuje publicznej osiągalności portu TCP 80 i 443 do automatycznego TLS.
- Upewnij się, że żaden IIS, Apache ani inny serwer nie zajmuje TCP 80/443.

## Zmiana z localhost

Nazwa `server_name` Synapse jest niezmienna po utworzeniu homeservera. Jeśli istnieje poprzedni plik `ops/synapse-data/homeserver.yaml`, skrypt poprosi o jawne archiwizowanie. Przenosi poprzedni `.env` i pliki Synapse do `backups/pre-public-*`, a stary wolumin bazy Docker pozostawia bez usuwania. Nowa instancja ma nową nazwę Matrix. Użytkownicy i historia starej instancji nie są automatycznie przenoszeni.

Jeśli do tej pory uruchamiałeś wyłącznie `npm run dev`, działał tylko frontend Vite na `localhost:5173`. To nie tworzyło tożsamości Synapse i nie blokuje wyboru publicznego hostname.

## Granice bezpieczeństwa

- Konfigurację domeny, routera i zapory przeprowadź z zaufanym dorosłym lub administratorem sieci. Nie publikuj tutaj swojego publicznego IP, danych logowania do routera ani zrzutów ekranu z takimi informacjami.
- Nie wyłączaj Windows Firewall. Reguły dla TCP 80/443 powinny obejmować tylko zaufany profil sieci domowej; nie przełączaj obcych/publicznych sieci na profil Private.
- Nie wystawiaj portów 5173, 8008, 5432 ani 8448 na routerze.
- Nie przechowuj `.env`, `homeserver.yaml`, kluczy podpisujących ani kopii bazy w publicznym repozytorium lub współdzielonym folderze.
- Rekord DNS ujawnia publiczny adres IP łącza. Domowy serwer może ujawnić operatora i przybliżony region oraz jest narażony na skanowanie Internetu i ataki odmowy usługi.
- CGNAT, awaria prądu, uśpienie komputera, routera lub ISP powodują niedostępność komunikatora.
- E2E chroni treść w tranzycie i na serwerze, ale nie metadane Matrix ani treść na przejętym urządzeniu. MAKABRA RC nie jest certyfikowanym ani niezależnie audytowanym systemem.
