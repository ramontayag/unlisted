const textEncoder = new TextEncoder();

export const NTAG213_CAPACITY_BYTES = 144;

export function isWebNfcSupported(): boolean {
  return typeof window !== 'undefined' && 'NDEFReader' in window;
}

export function isWebShareSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export async function writeUrlToNfc(url: string): Promise<void> {
  if (!isWebNfcSupported() || !window.NDEFReader) {
    throw new Error('Web NFC is not supported on this device');
  }
  const reader = new window.NDEFReader();
  await reader.write({
    records: [{ recordType: 'url', data: url }],
  });
}
