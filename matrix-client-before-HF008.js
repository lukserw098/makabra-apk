import {
  ClientEvent,
  RoomEvent,
  SyncState,
  MsgType,
  createClient
} from 'matrix-js-sdk';
import { OnlySignedDevicesIsolationMode, CryptoEvent, decodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/index.js';
import { makeCryptoDatabasePrefix, normalizeHomeserver, validateMatrixUserId } from './security.js';

let activeClient = null;
let activeCrypto = null;
let activeRoomId = null;
let eventCallbacks = {};
let verificationPollTimer = null;
let verificationPollRunning = false;
// One maintenance operation per client; no backup resets or trust overrides.
let backupStatus = { state: 'unchecked' };
let sessionEpoch = 0;
const backupJobs = new WeakMap();

function maintainExistingBackup(client, api) {
  if (backupJobs.has(client)) return backupJobs.get(client);
  const current = () => activeClient === client && activeCrypto === api;
  const publish = (state, details = {}) => {
    const result = { state, ...details };
    if (current()) {
      backupStatus = result;
      console.info('[MAKABRA HF008] Backup:', result);
    }
    return result;
  };
  const job = (async () => {
    if (!current()) return { state: 'session-ended' };
    let stage = 'identity';
    try {
      if (!(await api.isCrossSigningReady()) || !current()) {
        return publish('identity-required');
      }
      stage = 'backup-info';
      const info = await api.getKeyBackupInfo();
      if (!current()) return { state: 'session-ended' };
      if (!info) return publish('no-existing-backup');
      stage = 'trust-check';
      let trust = await api.isKeyBackupTrusted(info);
      if (!current()) return { state: 'session-ended' };
      // Load only via validated Secret Storage callback; never transmit the
      // recovery key or substitute a freshly generated backup key.
      if (!trust.matchesDecryptionKey) {
        stage = 'load-recovery-key';
        await api.loadSessionBackupPrivateKeyFromSecretStorage();
      }
      if (!current()) return { state: 'session-ended' };
      stage = 'verify-recovery-key';
      trust = await api.isKeyBackupTrusted(info);
      if (!current()) return { state: 'session-ended' };
      if (!trust.matchesDecryptionKey) return publish('recovery-key-mismatch');
      // Let the SDK validate signatures and decide whether uploading is allowed.
      stage = 'enable-backup';
      const check = await api.checkKeyBackupAndEnable();
      if (!current()) return { state: 'session-ended' };
      if (!check || check.backupInfo.version !== info.version) {
        return publish('backup-changed');
      }
      if (!check.trustInfo.trusted || !check.trustInfo.matchesDecryptionKey) {
        return publish('backup-not-trusted', { version: info.version });
      }
      stage = 'active-version';
      const activeVersion = await api.getActiveSessionBackupVersion();
      if (!current()) return { state: 'session-ended' };
      if (activeVersion !== info.version) {
        return publish('backup-not-active', { version: info.version });
      }
      // Loading the matching decryption key enables SDK's automatic,
      // on-demand restoration on Unable-to-decrypt events.
      return publish('active', { version: activeVersion, serverKeyCount: check.backupInfo.count });
    } catch {
      // Never print exception details that may contain sensitive SDK data.
      return publish('backup-check-failed', { stage });
    }
  })();
  backupJobs.set(client, job);
  void job.finally(() => backupJobs.delete(client));
  return job;
}

// Secret-storage keys are kept only in memory for the active browser session.
// They are never written to localStorage or sent to the homeserver.
const secretStorageKeyCache = new Map();

function clearSecretStorageKeyCache() {
  for (const key of secretStorageKeyCache.values()) key.fill(0);
  secretStorageKeyCache.clear();
}

function deviceStorageKey(userId) {
  return `makabra.v2.device-id.${String(userId).toLowerCase().replace(/[^a-z0-9._:-]/g, '_')}`;
}

function forgetDeviceId(userId, deviceId) {
  const key = deviceStorageKey(userId);
  if (localStorage.getItem(key) === deviceId) localStorage.removeItem(key);
}

// Read-only key query. Do not log request/response, tokens, or key bytes.
async function queryOwnPublishedKeys(baseUrl, login) {
  const response = await fetch(`${baseUrl}/_matrix/client/v3/keys/query`, {
    method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { Authorization: `Bearer ${login.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_keys: { [login.user_id]: [login.device_id] } }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`Kontrola kluczy urządzenia: HTTP ${response.status}.`);
  const result = await response.json();
  if (!result?.device_keys || typeof result.device_keys !== 'object' || Array.isArray(result.device_keys) || Object.keys(result.failures || {}).length) {
    throw new Error('Serwer nie potwierdził listy kluczy.');
  }
  const device = result.device_keys?.[login.user_id]?.[login.device_id];
  if (!device) return null;
  if (device.user_id !== login.user_id || device.device_id !== login.device_id ||
      !device.keys?.[`ed25519:${login.device_id}`] || !device.keys?.[`curve25519:${login.device_id}`]) {
    throw new Error('Serwer zwrócił niekompletne klucze urządzenia.');
  }
  return device.keys;
}

async function waitForPublishedKeys(baseUrl, login, api) {
  const own = await api.getOwnDeviceKeys();
  if (!own?.ed25519 || !own?.curve25519) throw new Error('Rust Crypto nie zwrócił lokalnych kluczy publicznych.');
  for (let attempt = 0; attempt < 20; attempt++) {
    const remote = await queryOwnPublishedKeys(baseUrl, login);
    if (remote) {
      if (remote[`ed25519:${login.device_id}`] !== own.ed25519 || remote[`curve25519:${login.device_id}`] !== own.curve25519) {
        throw new Error('Klucze urządzenia na serwerze różnią się od lokalnych. Sesja zablokowana.');
      }
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Serwer nadal nie ma kluczy tego urządzenia (KEY_UPLOAD_MISSING). Nie można uruchomić bezpiecznej sesji.');
}

async function getStoredDeviceId(userId) {
  // Device IDs are per-account. If the browser still remembers an ID but its
  // Rust Crypto IndexedDB store disappeared, never reuse that server device:
  // doing so could leave an identity pointing at missing private session keys.
  const key = deviceStorageKey(userId);
  let value = localStorage.getItem(key);

  if (value && typeof indexedDB.databases === 'function') {
    try {
      const prefix = makeCryptoDatabasePrefix(userId, value).toLowerCase();
      const databases = await indexedDB.databases();
      const storeExists = databases.some((item) => String(item.name || '').toLowerCase().includes(prefix));
      if (!storeExists) {
        // Missing local crypto state means this must be a fresh Matrix device.
        localStorage.removeItem(key);
        value = null;
      }
    } catch {
      // Some browsers do not expose database enumeration. Keep the existing ID
      // rather than rotate it on every launch when existence is unknowable.
    }
  }

  const reused = Boolean(value);
  if (!value) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    value = `MK-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    bytes.fill(0);
    localStorage.setItem(key, value);
  }
  return { deviceId: value, reused };
}

function assertSecureRuntime() {
  if (!window.isSecureContext || !globalThis.crypto?.subtle) {
    throw new Error('MAKABRA wymaga bezpiecznego kontekstu HTTPS. HTTP jest dozwolone wyłącznie na localhost.');
  }
  if (!('indexedDB' in window)) throw new Error('Ta przeglądarka nie obsługuje IndexedDB.');
}

export async function connectMatrix({ homeserver, username, accountPassword, storagePassword, onSync, onTimeline, onVerificationRequest, onGetSecretStorageKey }) {
  assertSecureRuntime();
  await disconnectMatrix();
  const connectEpoch = sessionEpoch;

  const baseUrl = normalizeHomeserver(homeserver);
  if (baseUrl !== window.location.origin) {
    throw new Error('Ta kompilacja MAKABRA łączy się wyłącznie z własnym serwerem pod tym samym adresem HTTPS.');
  }
  const userId = validateMatrixUserId(username);
  if (String(storagePassword).length < 16) throw new Error('Lokalne hasło magazynu kluczy musi mieć co najmniej 16 znaków.');

  const loginClient = createClient({ baseUrl });
  let device = await getStoredDeviceId(userId);
  const doLogin = (deviceId) => loginClient.loginRequest({
    type: 'm.login.password',
    identifier: { type: 'm.id.user', user: userId },
    password: accountPassword,
    device_id: deviceId,
    initial_device_display_name: 'MAKABRA / Secure Browser'
  });
  let login = await doLogin(device.deviceId);
  if (device.reused) {
    let keys;
    try { keys = await queryOwnPublishedKeys(baseUrl, login); }
    catch (error) {
      // Do not rotate on an indeterminate response or network error.
      throw error;
    }
    if (!keys) {
      // The old local store may remember a completed upload even though the
      // server removed the device. Retire only that missing-key device.
      // Keep old IndexedDB stores and account-wide Secret Storage untouched.
      forgetDeviceId(userId, device.deviceId);
      const stale = createClient({ baseUrl, userId: login.user_id, deviceId: login.device_id, accessToken: login.access_token });
      await stale.logout(false);
      device = await getStoredDeviceId(userId);
      login = await doLogin(device.deviceId);
      console.info('[MAKABRA HF007] Replaced a device with missing server keys.');
    }
  }

  const client = createClient({
    baseUrl,
    userId: login.user_id,
    deviceId: login.device_id,
    accessToken: login.access_token,
    verificationMethods: ['m.sas.v1'],
    cryptoCallbacks: {
      cacheSecretStorageKey: (keyId, _keyInfo, keyBytes) => {
        if (sessionEpoch !== connectEpoch) return;
        const previous = secretStorageKeyCache.get(keyId);
        previous?.fill(0);
        secretStorageKeyCache.set(keyId, new Uint8Array(keyBytes));
      },
      getSecretStorageKey: async ({ keys }, secretName) => {
        if (sessionEpoch !== connectEpoch) return null;
        const candidates = Object.entries(keys || {});

        // Reuse a key only while this client session is alive.
        for (const [keyId] of candidates) {
          const cached = secretStorageKeyCache.get(keyId);
          if (cached) return [keyId, new Uint8Array(cached)];
        }

        if (typeof onGetSecretStorageKey !== 'function') return null;
        const encodedKey = await onGetSecretStorageKey(keys, secretName);
        if (!encodedKey || sessionEpoch !== connectEpoch) return null;

        let decodedKey;
        try {
          decodedKey = decodeRecoveryKey(String(encodedKey).trim());
        } catch {
          throw new Error('Klucz odzyskiwania ma nieprawidłowy format. Sprawdź zapisany klucz Matrix.');
        }

        try {
          // Check the entered key against each supported Matrix Secret Storage
          // key description before returning it to the SDK.
          for (const [keyId, keyInfo] of candidates) {
            if (keyInfo?.algorithm !== 'm.secret_storage.v1.aes-hmac-sha2') continue;
            const matches = await client.secretStorage.checkKey(decodedKey, keyInfo);
            if (sessionEpoch !== connectEpoch) return null;
            if (matches) {
              const cached = new Uint8Array(decodedKey);
              const previous = secretStorageKeyCache.get(keyId);
              previous?.fill(0);
              secretStorageKeyCache.set(keyId, cached);
              return [keyId, new Uint8Array(cached)];
            }
          }
          throw new Error('Podany klucz odzyskiwania nie pasuje do kluczy Secret Storage tego konta.');
        } finally {
          decodedKey.fill(0);
        }
      }
    }
  });

  try {
    await client.initRustCrypto({
      useIndexedDB: true,
      cryptoDatabasePrefix: makeCryptoDatabasePrefix(login.user_id, login.device_id),
      storagePassword
    });
  } catch (error) {
    // Avoid deleting an existing healthy server device because the local
    // password was wrong. On a fresh failed setup, retire the unused device.
    if (!device.reused) {
      forgetDeviceId(userId, login.device_id);
      try { await client.logout(false); } catch { /* token discarded */ }
    }
    const detail = error instanceof Error ? error.message : String(error);
    if (/incorrect response mime type|application\/wasm|webassembly|matrix_sdk_crypto_wasm_bg\.wasm/i.test(detail)) {
      throw new Error(`Nie udało się załadować silnika Rust Crypto (WASM). To błąd dostarczenia pliku kryptograficznego przez serwer deweloperski, a nie informacja o błędnym haśle. Szczegóły: ${detail}`);
    }
    throw new Error(`Nie można zainicjalizować lokalnego magazynu kryptograficznego. Sprawdź lokalne hasło. Szczegóły: ${detail}`);
  }

  const cryptoApi = client.getCrypto();
  if (!cryptoApi) throw new Error('Silnik E2E nie został zainicjalizowany. Sesja została przerwana.');

  // Fail-closed: room keys are shared only with devices cross-signed by their owner.
  // Unverified sender devices are not accepted as authenticated message sources.
  cryptoApi.setTrustCrossSignedDevices(true);
  cryptoApi.globalBlacklistUnverifiedDevices = true;
  cryptoApi.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());

  activeClient = client;
  activeCrypto = cryptoApi;
  backupStatus = { state: 'unchecked' };
  eventCallbacks = { onSync, onTimeline, onVerificationRequest };

  client.on(ClientEvent.Sync, (state) => {
    eventCallbacks.onSync?.(state, SyncState);
  });
  client.on(RoomEvent.Timeline, (event, room, toStartOfTimeline) => {
    if (!toStartOfTimeline) eventCallbacks.onTimeline?.(event, room);
  });
  client.on(CryptoEvent.VerificationRequestReceived, (request) => {
    if (activeClient === client && !request.initiatedByMe) eventCallbacks.onVerificationRequest?.(request);
  });

  try {
    await client.startClient({ initialSyncLimit: 50, lazyLoadMembers: true });
    await waitForPublishedKeys(baseUrl, login, cryptoApi);
    console.info('[MAKABRA HF007] Own public device keys confirmed.');
  } catch (error) {
    // Fail closed; do not delete the store or account identity on a timeout.
    try { client.stopClient(); } catch { /* best effort */ }
    activeClient = null; activeCrypto = null; activeRoomId = null;
    eventCallbacks = {}; clearSecretStorageKeyCache();
    throw error;
  }
  // Reconcile SDK verification state even if the notification was missed.
  verificationPollTimer = setInterval(async () => {
    if (activeClient !== client || verificationPollRunning) return;
    verificationPollRunning = true;
    try {
      for (const request of await getIncomingVerificationRequests()) {
        if (activeClient !== client) break;
        eventCallbacks.onVerificationRequest?.(request);
      }
    } catch (error) {
      console.warn('[MAKABRA HF006] Verification reconciliation failed:', error?.name || 'Error');
    } finally { verificationPollRunning = false; }
  }, 2500);

  // Run after connection returns; identity setup also provides a retry.
  // Do not make a backup failure prevent the existing encrypted chat.
  setTimeout(() => {
    if (activeClient === client) void maintainExistingBackup(client, cryptoApi);
  }, 1000);

  return {
    userId: login.user_id,
    deviceId: login.device_id,
    cryptoVersion: cryptoApi.getVersion()
  };
}

export function getMatrixClient() { return activeClient; }
export function getCryptoApi() { return activeCrypto; }
export async function refreshKeyBackup() {
  if (!activeClient || !activeCrypto) return { state: 'session-ended' };
  return maintainExistingBackup(activeClient, activeCrypto);
}
export function getActiveRoomId() { return activeRoomId; }

export function setActiveRoomId(roomId) { activeRoomId = roomId; }

export function getJoinedRooms() {
  if (!activeClient) return [];
  return activeClient.getRooms().filter((room) => room.getMyMembership() === 'join');
}

export function getInvitedRooms() {
  if (!activeClient) return [];
  return activeClient.getRooms().filter((room) => room.getMyMembership() === 'invite');
}

export async function acceptEncryptedInvite(roomId) {
  if (!activeClient || !activeCrypto) throw new Error('Brak aktywnej sesji.');
  const invite = activeClient.getRoom(roomId);
  if (!invite || invite.getMyMembership() !== 'invite') {
    throw new Error('Zaproszenie nie jest już dostępne. Odśwież listę.');
  }

  // Joining does not unlock the composer. The room must be confirmed encrypted
  // immediately after the server accepts the membership event.
  await activeClient.joinRoom(roomId);
  let encrypted = false;
  // The join response and the subsequent sync are separate operations. Give
  // the room-state event a short bounded window to reach the local crypto API.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    encrypted = await activeCrypto.isEncryptionEnabledInRoom(roomId);
    if (encrypted) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!encrypted) {
    try { await activeClient.leave(roomId); } catch { /* fail closed */ }
    throw new Error('Nie otrzymano potwierdzenia szyfrowania pokoju. Opuszczono go bez odblokowania wysyłania.');
  }
  return roomId;
}

export async function isRoomEncrypted(roomId) {
  if (!activeCrypto || !roomId) return false;
  return activeCrypto.isEncryptionEnabledInRoom(roomId);
}

function assertSameHomeserverUser(userId) {
  const target = validateMatrixUserId(userId);
  const ownId = activeClient?.getUserId() || '';
  const targetServer = target.slice(target.indexOf(':') + 1).toLowerCase();
  const ownServer = ownId.slice(ownId.indexOf(':') + 1).toLowerCase();
  if (!targetServer || targetServer !== ownServer) {
    throw new Error('MAKABRA działa na jednej prywatnej instancji. Odbiorca musi mieć konto na tym samym serwerze.');
  }
  return target;
}

function isStrictOneToOneRoom(room) {
  if (!room) return false;
  return room.getJoinedMemberCount() === 2 && room.getInvitedMemberCount() === 0;
}

export async function createEncryptedDirectRoom(targetUserId) {
  if (!activeClient || !activeCrypto) throw new Error('Brak aktywnej sesji.');
  const target = assertSameHomeserverUser(targetUserId);
  const result = await activeClient.createRoom({
    invite: [target],
    preset: 'private_chat',
    visibility: 'private',
    is_direct: true,
    initial_state: [
      {
        type: 'm.room.power_levels',
        state_key: '',
        content: {
          // Synapse assigns the room creator PL 100 automatically.
          // Do not list the creator in content.users (Synapse rejects it).
          users_default: 0,
          events_default: 0,
          state_default: 50,
          events: {
            'm.room.encryption': 100,
            'm.room.power_levels': 100
          },
          invite: 100,
          kick: 100,
          ban: 100,
          redact: 100
        }
      },
      {
        type: 'm.room.encryption',
        state_key: '',
        content: { algorithm: 'm.megolm.v1.aes-sha2' }
      }
    ]
  });
  if (!result?.room_id) throw new Error('Serwer nie zwrócił identyfikatora pokoju.');
  const encrypted = await activeCrypto.isEncryptionEnabledInRoom(result.room_id);
  if (!encrypted) throw new Error('Pokój nie został potwierdzony jako szyfrowany. Wiadomości pozostają zablokowane.');
  return result.room_id;
}

export async function sendEncryptedText(roomId, text) {
  if (!activeClient || !activeCrypto) throw new Error('Brak aktywnej sesji.');
  if (!(await activeCrypto.isEncryptionEnabledInRoom(roomId))) {
    throw new Error('Wysyłanie zablokowane: pokój nie ma potwierdzonego szyfrowania E2E.');
  }
  const room = activeClient.getRoom(roomId);
  if (!isStrictOneToOneRoom(room)) {
    throw new Error('Wysyłanie zablokowane: MAKABRA dopuszcza wyłącznie rozmowę dwóch użytkowników bez dodatkowych zaproszeń.');
  }
  const peer = await getRoomPeer(room);
  const trust = peer && await activeCrypto.getUserVerificationStatus(peer.userId);
  if (!(await activeCrypto.isCrossSigningReady()) || !trust?.isVerified() || trust.needsUserApproval) {
    throw new Error('Wysyłanie zablokowane: tożsamość nie została potwierdzona.');
  }
  const body = String(text || '').trim();
  if (!body) return;
  return activeClient.sendMessage(roomId, { msgtype: MsgType.Text, body });
}

export async function getRoomPeer(room) {
  if (!activeClient || !room) return null;
  const ownId = activeClient.getUserId();
  const members = room.getJoinedMembers().filter((member) => member.userId !== ownId);
  return members[0] || null;
}

export async function getRoomPeerTrust(room) {
  if (!activeCrypto) return { verified: false, needsApproval: true, known: false };
  const peer = await getRoomPeer(room);
  const joinedCount = room.getJoinedMemberCount();
  const invitedCount = room.getInvitedMemberCount();
  const oneToOne = joinedCount === 2 && invitedCount === 0;
  if (!peer) return { verified: false, needsApproval: false, known: false, oneToOne, participantCount: joinedCount + invitedCount };
  const trust = await activeCrypto.getUserVerificationStatus(peer.userId);
  return {
    verified: trust.isVerified(),
    needsApproval: Boolean(trust.needsUserApproval),
    known: Boolean(trust.known),
    oneToOne,
    participantCount: joinedCount + invitedCount,
    userId: peer.userId
  };
}

// SDK owns the verification state. No synthetic requests or trust overrides.
export async function getIncomingVerificationRequests() {
  const client = activeClient;
  const api = activeCrypto;
  if (!client || !api) return [];
  const results = new Map();
  for (const room of getJoinedRooms()) {
    if (!isStrictOneToOneRoom(room) || !(await api.isEncryptionEnabledInRoom(room.roomId))) continue;
    const peer = await getRoomPeer(room);
    if (!peer || activeClient !== client) continue;
    const dm = api.findVerificationRequestDMInProgress(room.roomId, peer.userId);
    const direct = api.getVerificationRequestsToDeviceInProgress(peer.userId);
    for (const request of [dm, ...direct]) {
      if (request?.pending && !request.initiatedByMe && request.otherUserId === peer.userId) {
        results.set(`${request.otherUserId}:${request.transactionId}`, request);
      }
    }
  }
  return [...results.values()];
}

export async function startPeerVerification(room, { directDevice = false } = {}) {
  const client = activeClient;
  const api = activeCrypto;
  if (!api || !room) throw new Error('Wybierz aktywną rozmowę.');
  const peer = await getRoomPeer(room);
  if (!peer) throw new Error('Rozmówca nie dołączył jeszcze do pokoju.');
  if (!isStrictOneToOneRoom(room) || !(await isRoomEncrypted(room.roomId))) {
    throw new Error('Weryfikacja wymaga zaszyfrowanej rozmowy 1:1.');
  }
  const dm = api.findVerificationRequestDMInProgress(room.roomId, peer.userId);
  const direct = api.getVerificationRequestsToDeviceInProgress(peer.userId);
  const incoming = [dm, ...direct].find(r => r?.pending && !r.initiatedByMe);
  if (incoming) return incoming;
  const outgoing = [dm, ...direct].filter(r => r?.pending && r.initiatedByMe);
  if (outgoing.length) {
    if (!window.confirm('Istnieje już oczekująca weryfikacja. Anulować ją i wysłać nową?')) return null;
    for (const request of outgoing) await request.cancel();
  }
  if (activeClient !== client) throw new Error('Sesja zmieniła się.');
  if (!directDevice) return api.requestVerificationDM(peer.userId, room.roomId);
  // Alternative SDK transport, targeted to a device explicitly selected by the user.
  // This never marks a device trusted without an actual successful SAS exchange.
  const devices = (await api.getUserDeviceInfo([peer.userId], true)).get(peer.userId);
  if (!devices?.size) throw new Error('Brak urządzeń rozmówcy. Sprawdź logowanie i konfigurację tożsamości na drugim koncie.');
  const ids = [...devices.keys()];
  const chosen = window.prompt('Porównaj identyfikator z drugim urządzeniem (Centrum bezpieczeństwa / panel konta). Wpisz jego dokładny identyfikator z listy:\n' + ids.join('\n'), ids.length === 1 ? ids[0] : '');
  if (chosen === null) return null;
  if (!devices.has(chosen.trim())) throw new Error('Nie wybrano znanego urządzenia rozmówcy.');
  if (activeClient !== client) throw new Error('Sesja zmieniła się.');
  return api.requestDeviceVerification(peer.userId, chosen.trim());
}

export async function bootstrapIdentity({ onRecoveryKey, onAuthenticate }) {
  if (!activeClient || !activeCrypto) throw new Error('Brak aktywnej sesji.');

  const crossSigningStatus = await activeCrypto.getCrossSigningStatus();
  if (await activeCrypto.isCrossSigningReady()) {
    const backup = await maintainExistingBackup(activeClient, activeCrypto);
    return { alreadyReady: true, backup };
  }

  // Do not generate a replacement recovery key when this account already has
  // a default Secret Storage key. The first setup attempt may have uploaded
  // that key before a later step failed. In that case the SDK callback asks
  // for the previously saved recovery key and validates it against server
  // metadata before using it.
  const secretStorageStatus = await activeCrypto.getSecretStorageStatus();
  const existingDefaultKeyId = secretStorageStatus?.defaultKeyId || null;

  let recovery = null;
  try {
    if (!existingDefaultKeyId) {
      recovery = await activeCrypto.createRecoveryKeyFromPassphrase();
      if (!recovery?.encodedPrivateKey) {
        throw new Error('SDK nie wygenerował klucza odzyskiwania.');
      }

      const approved = await onRecoveryKey(recovery.encodedPrivateKey);
      if (!approved) {
        throw new Error('Konfiguracja anulowana. Klucz nie został przesłany.');
      }

      await activeCrypto.bootstrapSecretStorage({
        createSecretStorageKey: async () => recovery,
        setupNewKeyBackup: true
      });
    } else {
      // Secret Storage already exists: preserve its key and let getSecretStorageKey
      // request the user's existing recovery key only if the SDK needs it.
      await activeCrypto.bootstrapSecretStorage();
    }

    await activeCrypto.bootstrapCrossSigning({
      authUploadDeviceSigningKeys: async (makeRequest) => {
        const password = await onAuthenticate();
        if (!password) throw new Error('Anulowano potwierdzenie hasłem.');
        return makeRequest({
          type: 'm.login.password',
          identifier: { type: 'm.id.user', user: activeClient.getUserId() },
          password
        });
      }
    });

    const ready = await activeCrypto.isCrossSigningReady();
    if (!ready) {
      throw new Error('Konfiguracja cross-signing nie została potwierdzona.');
    }

    const backup = await maintainExistingBackup(activeClient, activeCrypto);
    return {
      backup,
      alreadyReady: false,
      ready,
      previousStatus: crossSigningStatus,
      reusedExistingSecretStorage: Boolean(existingDefaultKeyId)
    };
  } finally {
    // Raw recovery key bytes are not retained after the one-time setup step.
    recovery?.privateKey?.fill?.(0);
  }
}

export async function getSecuritySnapshot(room = null) {
  if (!activeClient || !activeCrypto) return null;
  const crossSigningReady = await activeCrypto.isCrossSigningReady();
  let peerTrust = null;
  let encrypted = false;
  if (room) {
    encrypted = await activeCrypto.isEncryptionEnabledInRoom(room.roomId);
    peerTrust = await getRoomPeerTrust(room);
  }
  return {
    userId: activeClient.getUserId(),
    deviceId: activeClient.getDeviceId(),
    cryptoVersion: activeCrypto.getVersion(),
    crossSigningReady,
    encrypted,
    peerTrust,
    strictMode: true,
    backup: { ...backupStatus }
  };
}

export async function disconnectMatrix() {
  sessionEpoch++;
  const oldClient = activeClient;
  if (verificationPollTimer !== null) clearInterval(verificationPollTimer);
  verificationPollTimer = null;
  clearSecretStorageKeyCache();
  activeClient = null;
  activeCrypto = null;
  activeRoomId = null;
  backupStatus = { state: 'unchecked' };
  eventCallbacks = {};
  if (!oldClient) return;
  try { oldClient.stopClient(); } catch { /* best effort */ }
  // Matrix logout deletes the server-side device keys. Never reuse its ID.
  // Old encrypted IndexedDB stores are deliberately left in place.
  forgetDeviceId(oldClient.getUserId(), oldClient.getDeviceId());
  try { await oldClient.logout(false); } catch { /* access token is discarded from memory */ }
}
