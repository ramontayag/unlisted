import { getPublicKey } from 'nostr-tools/pure';
import { encodeBase64Url, toOwnedBytes } from './secret';

export interface DerivedListKeys {
  /** Local IndexedDB identifier derived from the secret (never leaks the secret). */
  listId: string;
  /** Ephemeral secp256k1 private key kept strictly in memory. */
  nostrPrivateKey: Uint8Array;
  /** Corresponding hex x-only Nostr public key kept strictly in memory. */
  nostrPublicKey: string;
  /** Non-extractable AES-256-GCM symmetric key. */
  aesKey: CryptoKey;
  /** Domain-separated WebRTC room ID for Trystero signaling. */
  webrtcRoomId: string;
  /** Domain-separated password for Trystero encrypted signaling. */
  webrtcPassword: string;
}

const encoder = new TextEncoder();
const HKDF_SALT = toOwnedBytes(encoder.encode('unlisted-v1-hkdf-salt'));

const INFO_NOSTR_KEY = 'unlisted/v1/nostr-secp256k1-key';
const INFO_AES_KEY = 'unlisted/v1/aes-256-gcm-key';
const INFO_WEBRTC_ROOM = 'unlisted/v1/webrtc-room-id';
const INFO_WEBRTC_PASSWORD = 'unlisted/v1/webrtc-signaling-password';
const INFO_LIST_ID = 'unlisted/v1/local-list-id';

// Order n of secp256k1 curve
const SECP256K1_N = BigInt(
  '0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141',
);

function isValidSecp256k1Key(bytes: Uint8Array): boolean {
  if (bytes.byteLength !== 32) return false;
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return value >= 1n && value < SECP256K1_N;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function deriveRawBits(
  ikm: CryptoKey,
  info: string,
  byteLength: number,
): Promise<Uint8Array> {
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: toOwnedBytes(encoder.encode(info)),
    },
    ikm,
    byteLength * 8,
  );
  return new Uint8Array(bits);
}

async function deriveNostrPrivateKey(ikm: CryptoKey): Promise<Uint8Array> {
  for (let counter = 0; counter < 16; counter++) {
    const info = counter === 0 ? INFO_NOSTR_KEY : `${INFO_NOSTR_KEY}/${counter}`;
    const candidate = await deriveRawBits(ikm, info, 32);
    if (isValidSecp256k1Key(candidate)) {
      return candidate;
    }
  }
  throw new Error('Failed to derive a valid secp256k1 private key from secret');
}

export async function deriveListKeys(secret: string): Promise<DerivedListKeys> {
  if (!secret || secret.trim().length === 0) {
    throw new Error('Secret must be a non-empty string');
  }

  const baseKey = await crypto.subtle.importKey(
    'raw',
    toOwnedBytes(encoder.encode(secret)),
    'HKDF',
    false,
    ['deriveBits', 'deriveKey'],
  );

  const [nostrPrivateKey, aesKey, roomBytes, passwordBytes, listIdBytes] =
    await Promise.all([
      deriveNostrPrivateKey(baseKey),
      crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: HKDF_SALT,
          info: toOwnedBytes(encoder.encode(INFO_AES_KEY)),
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      ),
      deriveRawBits(baseKey, INFO_WEBRTC_ROOM, 32),
      deriveRawBits(baseKey, INFO_WEBRTC_PASSWORD, 32),
      deriveRawBits(baseKey, INFO_LIST_ID, 16),
    ]);

  return {
    listId: bytesToHex(listIdBytes),
    nostrPrivateKey,
    nostrPublicKey: getPublicKey(nostrPrivateKey),
    aesKey,
    webrtcRoomId: encodeBase64Url(roomBytes),
    webrtcPassword: encodeBase64Url(passwordBytes),
  };
}
