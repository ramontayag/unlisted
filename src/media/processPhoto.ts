export const MAX_PHOTO_DIMENSION = 1600;
export const PHOTO_JPEG_QUALITY = 0.82;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // 4 MB compressed cap for fast P2P sync
export const MAX_INPUT_PHOTO_BYTES = 20 * 1024 * 1024; // 20 MB raw upload guard

export interface ProcessedPhoto {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  size: number;
}

export type ProcessPhotoResult =
  | { ok: true; photo: ProcessedPhoto }
  | { ok: false; error: string };

function readBlobAsBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Could not read file bytes'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsArrayBuffer(blob);
  });
}

async function compressWithCanvas(
  file: Blob,
): Promise<ProcessedPhoto | null> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    return null;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (srcW <= 0 || srcH <= 0) return null;

    const longest = Math.max(srcW, srcH);
    const scale = longest > MAX_PHOTO_DIMENSION ? MAX_PHOTO_DIMENSION / longest : 1;
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const outBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', PHOTO_JPEG_QUALITY);
    });
    if (!outBlob) return null;

    const bytes = await readBlobAsBytes(outBlob);
    return {
      bytes,
      mimeType: outBlob.type || 'image/jpeg',
      width: targetW,
      height: targetH,
      size: bytes.byteLength,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

export async function processPhotoFile(file: Blob): Promise<ProcessPhotoResult> {
  const mimeType = file.type || '';
  if (!mimeType.startsWith('image/')) {
    return { ok: false, error: 'Choose an image file.' };
  }
  if (file.size > MAX_INPUT_PHOTO_BYTES) {
    return { ok: false, error: 'Image is too large (max 20 MB).' };
  }

  const compressed = await compressWithCanvas(file);
  if (compressed && compressed.size <= MAX_PHOTO_BYTES) {
    return { ok: true, photo: compressed };
  }

  try {
    const rawBytes = await readBlobAsBytes(file);
    if (rawBytes.byteLength === 0) {
      return { ok: false, error: 'Image file is empty.' };
    }
    if (rawBytes.byteLength > MAX_PHOTO_BYTES) {
      return {
        ok: false,
        error: 'Image is too large to sync (max 4 MB).',
      };
    }
    return {
      ok: true,
      photo: {
        bytes: rawBytes,
        mimeType,
        width: compressed?.width ?? 0,
        height: compressed?.height ?? 0,
        size: rawBytes.byteLength,
      },
    };
  } catch {
    return { ok: false, error: 'Could not read image.' };
  }
}
