import { decodeBase64, encodeBase64, toOwnedBytes } from './secret';

const ENVELOPE_VERSION = 0x01;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MIN_ENVELOPE_LENGTH = 1 + IV_LENGTH + TAG_LENGTH;
const AAD = toOwnedBytes(new Uint8Array([ENVELOPE_VERSION]));

async function pipeBytes(
  data: Uint8Array,
  transform: TransformStream<BufferSource, Uint8Array>,
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();

  const readAll = (async () => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  })();

  const writeAll = (async () => {
    await writer.write(toOwnedBytes(data));
    await writer.close();
  })();

  const [, output] = await Promise.all([writeAll, readAll]);
  return output;
}

export async function compressDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return pipeBytes(data, new CompressionStream('deflate-raw'));
}

export async function decompressDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return pipeBytes(data, new DecompressionStream('deflate-raw'));
}

export async function encryptPayload(
  plaintext: Uint8Array,
  aesKey: CryptoKey,
): Promise<Uint8Array> {
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(iv);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toOwnedBytes(iv),
      additionalData: AAD,
    },
    aesKey,
    toOwnedBytes(plaintext),
  );
  const ciphertext = new Uint8Array(ciphertextBuffer);

  const envelope = new Uint8Array(1 + IV_LENGTH + ciphertext.byteLength);
  envelope[0] = ENVELOPE_VERSION;
  envelope.set(iv, 1);
  envelope.set(ciphertext, 1 + IV_LENGTH);
  return envelope;
}

export async function decryptPayload(
  envelope: Uint8Array,
  aesKey: CryptoKey,
): Promise<Uint8Array> {
  if (envelope.byteLength < MIN_ENVELOPE_LENGTH) {
    throw new Error('Encrypted payload is truncated');
  }
  if (envelope[0] !== ENVELOPE_VERSION) {
    throw new Error(`Unsupported payload version: ${envelope[0]}`);
  }

  const iv = envelope.subarray(1, 1 + IV_LENGTH);
  const ciphertext = envelope.subarray(1 + IV_LENGTH);

  const plaintextBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toOwnedBytes(iv),
      additionalData: AAD,
    },
    aesKey,
    toOwnedBytes(ciphertext),
  );

  return new Uint8Array(plaintextBuffer);
}

export async function packSnapshot(
  yjsUpdate: Uint8Array,
  aesKey: CryptoKey,
): Promise<string> {
  const compressed = await compressDeflateRaw(yjsUpdate);
  const encrypted = await encryptPayload(compressed, aesKey);
  return encodeBase64(encrypted);
}

export async function unpackSnapshot(
  encoded: string,
  aesKey: CryptoKey,
): Promise<Uint8Array> {
  const envelope = decodeBase64(encoded);
  const compressed = await decryptPayload(envelope, aesKey);
  return decompressDeflateRaw(compressed);
}
