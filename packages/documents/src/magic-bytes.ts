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
  return { valid: true, detectedMimeType: detected, reason: null };
}
