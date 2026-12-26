import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  decodeBase64,
  decodeBase64Url,
  encodeBase64,
  encodeBase64Url,
  extractSecretFromInput,
  generateSecret,
  parseSecretFromHash,
} from '../secret';
import { deriveListKeys } from '../keys';
import {
  compressDeflateRaw,
  decompressDeflateRaw,
  decryptPayload,
  encryptPayload,
  packSnapshot,
  unpackSnapshot,
} from '../payload';

describe('secret helpers', () => {
  it('generates 32-byte base64url secrets that are unique', () => {
    const a = generateSecret();
    const b = generateSecret();

    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(decodeBase64Url(a).byteLength).toBe(32);
  });

  it('round-trips base64url and base64 including empty and large buffers', () => {
    const empty = new Uint8Array(0);
    expect(decodeBase64Url(encodeBase64Url(empty))).toEqual(empty);
    expect(decodeBase64(encodeBase64(empty))).toEqual(empty);

    const large = new Uint8Array(40_000);
    for (let i = 0; i < large.length; i++) large[i] = i % 256;
    expect(decodeBase64Url(encodeBase64Url(large))).toEqual(large);
    expect(decodeBase64(encodeBase64(large))).toEqual(large);
  });

  it('parses secrets from location hash and user input URLs', () => {
    const secret = generateSecret();
    expect(parseSecretFromHash(`#${secret}`)).toBe(secret);
    expect(parseSecretFromHash(`  #  ${secret}  `)).toBe(secret);
    expect(parseSecretFromHash('#')).toBeNull();
    expect(parseSecretFromHash('')).toBeNull();

    expect(extractSecretFromInput(`https://unlisted.example/#${secret}`)).toBe(secret);
    expect(extractSecretFromInput(`#${secret}`)).toBe(secret);
    expect(extractSecretFromInput(secret)).toBe(secret);
    expect(extractSecretFromInput('   ')).toBeNull();
    expect(extractSecretFromInput('https://unlisted.example/')).toBeNull();
  });
});

describe('HKDF key derivation', () => {
  it('deterministically derives identical keys from the same secret', async () => {
    const secret = generateSecret();
    const k1 = await deriveListKeys(secret);
    const k2 = await deriveListKeys(secret);

    expect(k1.listId).toMatch(/^[0-9a-f]{32}$/);
    expect(k1.listId).toBe(k2.listId);
    expect(k1.nostrPrivateKey.byteLength).toBe(32);
    expect(k1.nostrPrivateKey).toEqual(k2.nostrPrivateKey);
    expect(k1.nostrPublicKey).toMatch(/^[0-9a-f]{64}$/);
    expect(k1.nostrPublicKey).toBe(k2.nostrPublicKey);
    expect(k1.webrtcRoomId).toBe(k2.webrtcRoomId);
    expect(k1.webrtcPassword).toBe(k2.webrtcPassword);

    // AES key is non-extractable and cross-decrypts across derivations
    expect(k1.aesKey.extractable).toBe(false);
    const message = new TextEncoder().encode('buy oat milk');
    const encrypted = await encryptPayload(message, k1.aesKey);
    const decrypted = await decryptPayload(encrypted, k2.aesKey);
    expect(decrypted).toEqual(message);
  });

  it('produces independent, domain-separated outputs across secrets and fields', async () => {
    const kA = await deriveListKeys(generateSecret());
    const kB = await deriveListKeys(generateSecret());

    expect(kA.listId).not.toBe(kB.listId);
    expect(kA.nostrPrivateKey).not.toEqual(kB.nostrPrivateKey);
    expect(kA.nostrPublicKey).not.toBe(kB.nostrPublicKey);
    expect(kA.webrtcRoomId).not.toBe(kB.webrtcRoomId);
    expect(kA.webrtcPassword).not.toBe(kB.webrtcPassword);

    // Domain separation within the same secret
    expect(kA.webrtcRoomId).not.toBe(kA.webrtcPassword);
    expect(kA.webrtcRoomId).not.toBe(encodeBase64Url(kA.nostrPrivateKey));
    expect(kA.webrtcPassword).not.toBe(encodeBase64Url(kA.nostrPrivateKey));
  });
});

describe('deflate-raw compression and AES-256-GCM encryption', () => {
  it('round-trips empty, small, and large repetitive payloads with size reduction', async () => {
    for (const input of [
      new Uint8Array(0),
      new TextEncoder().encode('hello unlisted'),
    ]) {
      const compressed = await compressDeflateRaw(input);
      const decompressed = await decompressDeflateRaw(compressed);
      expect(decompressed).toEqual(input);
    }

    const repetitive = new TextEncoder().encode('oat milk, coffee beans, sourdough. '.repeat(200));
    const compressed = await compressDeflateRaw(repetitive);
    expect(compressed.byteLength).toBeLessThan(repetitive.byteLength / 5);
    expect(await decompressDeflateRaw(compressed)).toEqual(repetitive);
  });

  it('uses a fresh random 12-byte IV on every encryption', async () => {
    const { aesKey } = await deriveListKeys(generateSecret());
    const plaintext = new TextEncoder().encode('same plaintext');

    const c1 = await encryptPayload(plaintext, aesKey);
    const c2 = await encryptPayload(plaintext, aesKey);

    expect(c1[0]).toBe(0x01);
    expect(c2[0]).toBe(0x01);
    const iv1 = c1.slice(1, 13);
    const iv2 = c2.slice(1, 13);
    expect(iv1).not.toEqual(iv2);
    expect(c1).not.toEqual(c2);
  });

  it('round-trips a real Y.Doc state update through packSnapshot/unpackSnapshot', async () => {
    const secret = generateSecret();
    const sender = await deriveListKeys(secret);
    const receiver = await deriveListKeys(secret);

    const src = new Y.Doc();
    src.getMap('meta').set('title', 'Groceries');
    const tasks = src.getMap<Y.Map<unknown>>('tasks');
    const t = new Y.Map<unknown>();
    t.set('title', 'Oat milk');
    t.set('completed', false);
    t.set('createdAt', 1000);
    t.set('updatedAt', 1000);
    tasks.set('task-1', t);

    const update = Y.encodeStateAsUpdate(src);
    const packed = await packSnapshot(update, sender.aesKey);
    expect(typeof packed).toBe('string');

    const unpacked = await unpackSnapshot(packed, receiver.aesKey);
    const dst = new Y.Doc();
    Y.applyUpdate(dst, unpacked);

    expect(dst.getMap('meta').get('title')).toBe('Groceries');
    expect(dst.getMap<Y.Map<unknown>>('tasks').get('task-1')?.get('title')).toBe('Oat milk');
  });

  it('rejects tampered ciphertext, wrong key, truncated buffers, and bad version bytes', async () => {
    const k1 = await deriveListKeys(generateSecret());
    const k2 = await deriveListKeys(generateSecret());
    const plaintext = new TextEncoder().encode('secret checklist');
    const envelope = await encryptPayload(plaintext, k1.aesKey);

    // Wrong key
    await expect(decryptPayload(envelope, k2.aesKey)).rejects.toThrow();

    // Tampered ciphertext byte
    const tampered = envelope.slice();
    tampered[tampered.length - 1] ^= 0xff;
    await expect(decryptPayload(tampered, k1.aesKey)).rejects.toThrow();

    // Bad version byte (AAD mismatch + header check)
    const badVersion = envelope.slice();
    badVersion[0] = 0x02;
    await expect(decryptPayload(badVersion, k1.aesKey)).rejects.toThrow();

    // Truncated envelope
    await expect(decryptPayload(envelope.slice(0, 20), k1.aesKey)).rejects.toThrow();
  });
});
