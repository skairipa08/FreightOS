import type { AllowedDocumentMimeType } from '@freightos/contracts';

export interface MagicByteValidationResult {
  valid: boolean;
  detectedMimeType: AllowedDocumentMimeType | null;
  reason: string | null;
}

export const MAX_DOCUMENT_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

function startsWithBytes(buf: Uint8Array, sig: readonly number[]): boolean {
  if (buf.length < sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (buf[i] !== sig[i]) return false;
  }
  return true;
}

export function detectMimeTypeFromMagicBytes(bytes: Uint8Array): AllowedDocumentMimeType | null {
  if (bytes.length === 0) return null;

  // PDF: "%PDF-"
  if (startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12
    && startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46])
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // Plain UTF-8 text (no NUL bytes anywhere in payload, valid UTF-8)
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x00) return null;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'text/plain';
  } catch {
    return null;
  }
}

// Bound raster dimensions without decoding attacker-controlled pixels.
function boundedStructure(bytes: Uint8Array, mime: AllowedDocumentMimeType): boolean {
  const n = bytes.length;
  const view = new DataView(bytes.buffer, bytes.byteOffset, n);
  const pixels = (w: number, h: number) => w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= 40_000_000;
  if (mime === 'text/plain') return true;
  if (mime === 'application/pdf') {
    const text = new TextDecoder('latin1').decode(bytes);
    return /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(text) && /%%EOF\s*$/.test(text)
      && /\bobj\b/.test(text) && /\bendobj\b/.test(text)
      && !/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction|RichMedia|XFA)\b/i.test(
        text.replace(/#([a-fA-F0-9]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
  }
  if (mime === 'image/png') {
    if (n < 57 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452
      || !pixels(view.getUint32(16), view.getUint32(20))) return false;
    let data = false;
    for (let i = 33, count = 0; i + 12 <= n && count++ < 4096;) {
      const size = view.getUint32(i), tag = view.getUint32(i + 4);
      if (tag === 0x49454e44) return data && !size && i + 12 === n;
      if (tag === 0x49444154 && size) data = true;
      if (tag === 0x6163544c || tag === 0x49484452) return false;
      i += size + 12;
    }
    return false;
  }
  if (mime === 'image/jpeg') {
    if (n < 20 || view.getUint16(n - 2) !== 0xffd9) return false;
    let frame = false;
    for (let i = 2, count = 0; i + 4 < n && count++ < 1024;) {
      if (bytes[i] !== 255) return false;
      const marker = bytes[i + 1], length = view.getUint16(i + 2);
      if (length < 2 || i + length + 2 > n) return false;
      if (marker === 0xda) return frame && length >= 6 && i + length + 4 < n;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (frame || length < 8 || !pixels(view.getUint16(i + 7), view.getUint16(i + 5))) return false;
        frame = true;
      }
      i += length + 2;
    }
    return false;
  }
  if (n < 26 || view.getUint32(4, true) !== n - 8) return false;
  let seen = false, canvas = false, offset = 12;
  for (let count = 0; offset + 8 <= n && count++ < 512;) {
    const tag = view.getUint32(offset), size = view.getUint32(offset + 4, true);
    const p = offset + 8;
    if (p + size > n || tag === 0x414e494d || tag === 0x414e4d46) return false;
    if (tag === 0x56503858) {
      if (canvas || size !== 10 || (bytes[p] & 2) || !pixels(1 + (view.getUint32(p + 4, true) & 0xffffff),
        1 + (view.getUint32(p + 6, true) >>> 8))) return false;
      canvas = true;
    }
    if (tag === 0x56503820 || tag === 0x5650384c) {
      if (seen || size < 5) return false;
      const bits = view.getUint32(p + 1, true);
      if (tag === 0x5650384c ? bytes[p] !== 47 || !pixels(1 + (bits & 16383), 1 + ((bits >>> 14) & 16383))
        : size < 10 || (view.getUint32(p + 2) & 0xffffff) !== 0x9d012a
          || !pixels(view.getUint16(p + 6, true) & 16383, view.getUint16(p + 8, true) & 16383)) return false;
      seen = true;
    }
    offset = p + size + (size & 1);
  }
  return seen && offset === n;
}

export function validateFileMagicBytes(
  bytes: Uint8Array,
  declaredMimeType: string,
): MagicByteValidationResult {
  if (bytes.length === 0) {
    return { valid: false, detectedMimeType: null, reason: 'EMPTY_FILE_CONTENT' };
  }
  if (bytes.length > MAX_DOCUMENT_UPLOAD_BYTES) {
    return { valid: false, detectedMimeType: null, reason: 'FILE_EXCEEDS_10MB_LIMIT' };
  }
  const detected = detectMimeTypeFromMagicBytes(bytes);
  if (!detected) {
    return { valid: false, detectedMimeType: null, reason: 'UNRECOGNIZED_OR_BINARY_SIGNATURE' };
  }
  if (detected !== declaredMimeType) {
    return {
      valid: false,
      detectedMimeType: detected,
      reason: `MIME_MAGIC_MISMATCH:declared=${declaredMimeType},detected=${detected}`,
    };
  }
  if (!boundedStructure(bytes, detected)) {
    return { valid: false, detectedMimeType: detected, reason: 'INVALID_OR_UNSAFE_DOCUMENT' };
  }
  return { valid: true, detectedMimeType: detected, reason: null };
}
