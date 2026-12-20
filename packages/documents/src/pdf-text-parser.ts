/**
 * Pure TypeScript PDF content-stream & /ToUnicode CMap text parser.
 * Accepts an optional stream inflator (e.g., `zlib.inflateSync` in Node) so this package
 * remains 100% browser-safe and free of Node built-in imports.
 */

export interface PdfTextExtractionResult {
  pageCount: number;
  pagesText: string[];
  rawText: string;
  truncated?: boolean;
}

export type PdfParserLimitErrorCode =
  | 'PDF_INPUT_TOO_LARGE'
  | 'PDF_DECOMPRESSION_LIMIT_EXCEEDED'
  | 'PDF_STREAM_LIMIT_EXCEEDED'
  | 'PDF_OBJECT_LIMIT_EXCEEDED'
  | 'PDF_PAGE_LIMIT_EXCEEDED'
  | 'PDF_TIMEOUT_EXCEEDED';

export class PdfParserLimitError extends Error {
  constructor(
    readonly code: PdfParserLimitErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PdfParserLimitError';
  }
}

export interface PdfParserLimits {
  maxInputBytes: number;
  maxStreamInflatedBytes: number;
  maxTotalInflatedBytes: number;
  maxStreams: number;
  maxObjects: number;
  maxPages: number;
  maxCmapEntries: number;
  maxOutputChars: number;
  maxProcessingMs: number;
}

export const DEFAULT_PDF_PARSER_LIMITS: Readonly<PdfParserLimits> = {
  maxInputBytes: 10 * 1024 * 1024, // 10 MB
  maxStreamInflatedBytes: 2 * 1024 * 1024, // 2 MB per FlateDecode stream
  maxTotalInflatedBytes: 8 * 1024 * 1024, // 8 MB cumulative inflated bytes
  maxStreams: 256,
  maxObjects: 4096,
  maxPages: 100,
  maxCmapEntries: 32_768,
  maxOutputChars: 512 * 1024,
  maxProcessingMs: 1_500,
};

export type StreamInflator = (compressed: Uint8Array, maxOutputBytes: number) => Uint8Array;

function assertWithinDeadline(startedAt: number, maxProcessingMs: number): void {
  if (Date.now() - startedAt > maxProcessingMs) {
    throw new PdfParserLimitError('PDF_TIMEOUT_EXCEEDED', `PDF text extraction exceeded ${maxProcessingMs}ms budget.`);
  }
}

function latin1Decode(bytes: Uint8Array, start = 0, end = bytes.length): string {
  const chunks: string[] = [];
  const CHUNK_SIZE = 16_384;
  for (let offset = start; offset < end; offset += CHUNK_SIZE) {
    const sliceEnd = Math.min(end, offset + CHUNK_SIZE);
    const sub = bytes.subarray(offset, sliceEnd);
    let chunk = '';
    for (let i = 0; i < sub.length; i += 1) {
      chunk += String.fromCharCode(sub[i]);
    }
    chunks.push(chunk);
  }
  return chunks.join('');
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length === 0) return '';
  if (clean.length === 2) {
    return String.fromCharCode(Number.parseInt(clean, 16));
  }
  let out = '';
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = Number.parseInt(clean.slice(i, i + 4), 16);
    if (!Number.isNaN(code)) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function parseToUnicodeCMap(
  cmapText: string,
  map: Map<string, string>,
  maxCmapEntries: number,
  startedAt: number,
  maxProcessingMs: number,
): void {
  // Parse beginbfchar ... endbfchar (supports multi-codepoint targets like <002d 003e>)
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRe.exec(cmapText)) !== null) {
    assertWithinDeadline(startedAt, maxProcessingMs);
    const body = m[1];
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F\s]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRe.exec(body)) !== null) {
      if (map.size >= maxCmapEntries) return;
      map.set(p[1].toUpperCase(), decodeUtf16BeHex(p[2]));
    }
  }

  // Parse beginbfrange ... endbfrange:
  // Supports both `<start> <end> [<dst1> <dst2> ...]` (single/multi-line, including `<002d 003e>`)
  // and `<start> <end> <dstStart>` without mis-matching entries inside `[...]`.
  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(cmapText)) !== null) {
    assertWithinDeadline(startedAt, maxProcessingMs);
    const body = m[1];
    const entryRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:\[([\s\S]*?)\]|<([0-9a-fA-F\s]+)>)/g;
    let e: RegExpExecArray | null;
    while ((e = entryRe.exec(body)) !== null) {
      if (map.size >= maxCmapEntries) return;
      const startCode = Number.parseInt(e[1], 16);
      const endCode = Number.parseInt(e[2], 16);
      const keyWidth = e[1].length;
      if (e[3] !== undefined) {
        const targets = Array.from(e[3].matchAll(/<([0-9a-fA-F\s]+)>/g)).map(x => x[1]);
        for (let i = 0; i <= endCode - startCode && i < targets.length; i += 1) {
          if (map.size >= maxCmapEntries) return;
          const key = (startCode + i).toString(16).toUpperCase().padStart(keyWidth, '0');
          map.set(key, decodeUtf16BeHex(targets[i]));
        }
      } else if (e[4] !== undefined) {
        const cleanDst = e[4].replace(/\s+/g, '');
        let dstCode = Number.parseInt(cleanDst, 16);
        for (let c = startCode; c <= endCode && c - startCode < 4096; c += 1) {
          if (map.size >= maxCmapEntries) return;
          const key = c.toString(16).toUpperCase().padStart(keyWidth, '0');
          map.set(key, String.fromCharCode(dstCode));
          dstCode += 1;
        }
      }
    }
  }
}

function decodeHexPdfString(hexRaw: string, cmap: ReadonlyMap<string, string>): string {
  const hex = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (hex.length === 0) return '';

  // Try 4-hex-digit (2-byte CID/Unicode) first if map has 4-char keys, else 2-hex-digit
  let has4Keys = false;
  for (const k of cmap.keys()) {
    if (k.length === 4) {
      has4Keys = true;
      break;
    }
  }

  let out = '';
  if (has4Keys && hex.length % 4 === 0) {
    let matchedAny = false;
    for (let i = 0; i + 3 < hex.length; i += 4) {
      const k = hex.slice(i, i + 4);
      const mapped = cmap.get(k);
      if (mapped !== undefined) {
        out += mapped;
        matchedAny = true;
      } else {
        out += decodeUtf16BeHex(k);
      }
    }
    if (matchedAny || cmap.size === 0) return out;
  }

  out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const k2 = hex.slice(i, i + 2);
    const mapped = cmap.get(k2);
    if (mapped !== undefined) {
      out += mapped;
    } else {
      const code = Number.parseInt(k2, 16);
      if (code >= 32 || code === 9 || code === 10 || code === 13) {
        out += String.fromCharCode(code);
      }
    }
  }
  return out;
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const next = raw[i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next >= '0' && next <= '7') {
      let oct = next;
      if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
        oct += raw[i + 1];
        i += 1;
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
          oct += raw[i + 1];
          i += 1;
        }
      }
      out += String.fromCharCode(Number.parseInt(oct, 8));
    } else if (next === '\r' || next === '\n') {
      if (next === '\r' && raw[i + 1] === '\n') i += 1;
    } else {
      out += next;
    }
  }
  return out;
}

function extractTextFromContentStream(
  streamText: string,
  fallbackCmap: ReadonlyMap<string, string>,
  cmapsByFontName: ReadonlyMap<string, ReadonlyMap<string, string>>,
  limits: { maxOutputChars: number; startedAt: number; maxProcessingMs: number },
): { text: string; truncated: boolean } {
  const lines: string[] = [];
  let currentLine = '';
  let emittedChars = 0;
  let truncated = false;
  let activeCmap: ReadonlyMap<string, string> = fallbackCmap;

  const flushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, ' ').trim();
    if (trimmed) {
      if (emittedChars + trimmed.length > limits.maxOutputChars) {
        const remaining = Math.max(0, limits.maxOutputChars - emittedChars);
        if (remaining > 0) lines.push(trimmed.slice(0, remaining));
        emittedChars = limits.maxOutputChars;
        truncated = true;
      } else {
        lines.push(trimmed);
        emittedChars += trimmed.length + 1;
      }
    }
    currentLine = '';
  };

  let i = 0;
  const len = streamText.length;

  const readLiteral = (): string => {
    let depth = 1;
    let buf = '';
    i += 1;
    while (i < len && depth > 0) {
      const c = streamText[i];
      if (c === '\\') {
        buf += c;
        if (i + 1 < len) {
          i += 1;
          buf += streamText[i];
        }
      } else if (c === '(') {
        depth += 1;
        buf += c;
      } else if (c === ')') {
        depth -= 1;
        if (depth > 0) buf += c;
      } else {
        buf += c;
      }
      i += 1;
    }
    return unescapePdfLiteral(buf);
  };

  const readHex = (): string => {
    i += 1;
    const start = i;
    while (i < len && streamText[i] !== '>') i += 1;
    const hex = streamText.slice(start, i);
    i += 1;
    return decodeHexPdfString(hex, activeCmap);
  };

  let stepCount = 0;
  while (i < len && !truncated) {
    stepCount += 1;
    if ((stepCount & 4095) === 0) {
      assertWithinDeadline(limits.startedAt, limits.maxProcessingMs);
    }
    const ch = streamText[i];
    if (ch === '/') {
      const tfMatch = /^\/([A-Za-z0-9_.-]+)\s+[0-9.]+\s+Tf\b/.exec(streamText.slice(i, i + 64));
      if (tfMatch) {
        const fontCmap = cmapsByFontName.get(tfMatch[1]);
        if (fontCmap) {
          activeCmap = fontCmap;
        }
        i += tfMatch[0].length;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === '(') {
      const lit = readLiteral();
      while (i < len && /\s/.test(streamText[i])) i += 1;
      if (streamText.startsWith('Tj', i) || streamText[i] === "'") {
        currentLine += lit;
        if (streamText[i] === "'") flushLine();
      }
      continue;
    }
    if (ch === '<' && streamText[i + 1] !== '<') {
      const hx = readHex();
      while (i < len && /\s/.test(streamText[i])) i += 1;
      if (streamText.startsWith('Tj', i) || streamText[i] === "'") {
        currentLine += hx;
        if (streamText[i] === "'") flushLine();
      }
      continue;
    }
    if (ch === '[') {
      i += 1;
      let arrText = '';
      while (i < len && streamText[i] !== ']') {
        if (streamText[i] === '(') {
          arrText += readLiteral();
        } else if (streamText[i] === '<' && streamText[i + 1] !== '<') {
          arrText += readHex();
        } else {
          if (streamText[i] === '-' || (streamText[i] >= '0' && streamText[i] <= '9')) {
            const numStart = i;
            while (i < len && /[-0-9.]/.test(streamText[i])) i += 1;
            const num = Number.parseFloat(streamText.slice(numStart, i));
            if (Number.isFinite(num) && num <= -180 && !arrText.endsWith(' ')) {
              arrText += ' ';
            }
            continue;
          }
          i += 1;
        }
      }
      i += 1; // skip ']'
      while (i < len && /\s/.test(streamText[i])) i += 1;
      if (streamText.startsWith('TJ', i)) {
        currentLine += arrText;
      }
      continue;
    }
    if (
      (
        streamText.startsWith('Td', i)
        || streamText.startsWith('TD', i)
        || streamText.startsWith('Tm', i)
        || streamText.startsWith('T*', i)
        || streamText.startsWith('ET', i)
      )
      && (i === 0 || /\s/.test(streamText[i - 1]))
      && (i + 2 >= len || /[\s/<([]/.test(streamText[i + 2]))
    ) {
      flushLine();
      i += 2;
      continue;
    }
    i += 1;
  }
  flushLine();
  return { text: lines.join('\n'), truncated };
}

export function extractPdfText(
  pdfBytes: Uint8Array,
  inflate?: StreamInflator,
  customLimits?: Partial<PdfParserLimits>,
): PdfTextExtractionResult {
  const limits: PdfParserLimits = {
    ...DEFAULT_PDF_PARSER_LIMITS,
    ...(customLimits ?? {}),
  };
  const startedAt = Date.now();

  if (pdfBytes.byteLength > limits.maxInputBytes) {
    throw new PdfParserLimitError(
      'PDF_INPUT_TOO_LARGE',
      `PDF input exceeds maximum allowed size of ${limits.maxInputBytes} bytes.`,
    );
  }

  const rawLatin = latin1Decode(pdfBytes);

  // Count pages via `/Type /Page` (excluding `/Type /Pages`)
  const pageMatches = rawLatin.match(/\/Type\s*\/Page\b(?!s)/g);
  const declaredPageCount = pageMatches ? pageMatches.length : 0;
  if (declaredPageCount > limits.maxPages) {
    throw new PdfParserLimitError(
      'PDF_PAGE_LIMIT_EXCEEDED',
      `PDF page count (${declaredPageCount}) exceeds limit of ${limits.maxPages}.`,
    );
  }

  const decodedStreams: string[] = [];
  const fallbackCmap = new Map<string, string>();
  const cmapsByStreamObjId = new Map<string, Map<string, string>>();
  let streamCount = 0;
  let totalInflatedBytes = 0;

  // Locate every stream ... endstream block and associate with enclosing indirect object ID
  let pos = 0;
  while (pos < rawLatin.length) {
    assertWithinDeadline(startedAt, limits.maxProcessingMs);
    const streamKwIdx = rawLatin.indexOf('stream', pos);
    if (streamKwIdx === -1) break;

    streamCount += 1;
    if (streamCount > limits.maxStreams) {
      throw new PdfParserLimitError(
        'PDF_STREAM_LIMIT_EXCEEDED',
        `PDF stream count exceeds limit of ${limits.maxStreams}.`,
      );
    }

    const headerSlice = rawLatin.slice(Math.max(0, streamKwIdx - 512), streamKwIdx);
    const objMatches = Array.from(headerSlice.matchAll(/(\d+)\s+\d+\s+obj\b/g));
    const objId = objMatches.length > 0 ? objMatches[objMatches.length - 1][1] : null;

    const dictStart = Math.max(0, rawLatin.lastIndexOf('<<', streamKwIdx));
    const dictSlice = rawLatin.slice(dictStart, streamKwIdx);
    const isFlate = /\/FlateDecode\b/.test(dictSlice);

    let dataStart = streamKwIdx + 6;
    if (rawLatin[dataStart] === '\r' && rawLatin[dataStart + 1] === '\n') dataStart += 2;
    else if (rawLatin[dataStart] === '\n' || rawLatin[dataStart] === '\r') dataStart += 1;

    const endStreamIdx = rawLatin.indexOf('endstream', dataStart);
    if (endStreamIdx === -1) break;

    let dataEnd = endStreamIdx;
    if (dataEnd > dataStart && rawLatin[dataEnd - 1] === '\n') dataEnd -= 1;
    if (dataEnd > dataStart && rawLatin[dataEnd - 1] === '\r') dataEnd -= 1;

    const rawSlice = pdfBytes.subarray(dataStart, dataEnd);
    let text = '';
    if (isFlate) {
      if (inflate) {
        const remainingBudget = limits.maxTotalInflatedBytes - totalInflatedBytes;
        if (remainingBudget <= 0) {
          throw new PdfParserLimitError(
            'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
            `PDF cumulative inflated size exceeded ${limits.maxTotalInflatedBytes} bytes.`,
          );
        }
        const streamCap = Math.min(limits.maxStreamInflatedBytes, remainingBudget);
        let inflated: Uint8Array | null = null;
        try {
          inflated = inflate(rawSlice, streamCap);
        } catch (err) {
          const code = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message : '';
          if (
            err instanceof PdfParserLimitError
            || code === 'ERR_BUFFER_TOO_LARGE'
            || /maxOutputLength|buffer length|too large/i.test(msg)
          ) {
            throw new PdfParserLimitError(
              'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
              `PDF FlateDecode stream exceeded maximum inflated size (${streamCap} bytes).`,
            );
          }
          inflated = null;
        }
        if (inflated) {
          if (inflated.byteLength > streamCap || totalInflatedBytes + inflated.byteLength > limits.maxTotalInflatedBytes) {
            throw new PdfParserLimitError(
              'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
              `PDF inflated data exceeded safety limit (${limits.maxTotalInflatedBytes} bytes).`,
            );
          }
          totalInflatedBytes += inflated.byteLength;
          text = latin1Decode(inflated);
        }
      }
    } else {
      if (rawSlice.byteLength > limits.maxStreamInflatedBytes) {
        throw new PdfParserLimitError(
          'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
          `PDF uncompressed stream exceeded ${limits.maxStreamInflatedBytes} bytes.`,
        );
      }
      totalInflatedBytes += rawSlice.byteLength;
      if (totalInflatedBytes > limits.maxTotalInflatedBytes) {
        throw new PdfParserLimitError(
          'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
          `PDF cumulative stream size exceeded ${limits.maxTotalInflatedBytes} bytes.`,
        );
      }
      text = latin1Decode(rawSlice);
    }

    if (text) {
      if (text.includes('beginbfchar') || text.includes('beginbfrange')) {
        const localCmap = new Map<string, string>();
        parseToUnicodeCMap(text, localCmap, limits.maxCmapEntries, startedAt, limits.maxProcessingMs);
        for (const [k, v] of localCmap.entries()) {
          if (fallbackCmap.size >= limits.maxCmapEntries) break;
          fallbackCmap.set(k, v);
        }
        if (objId) {
          cmapsByStreamObjId.set(objId, localCmap);
        }
      } else if (text.includes('BT') && (text.includes('Tj') || text.includes('TJ'))) {
        decodedStreams.push(text);
      }
    }
    pos = endStreamIdx + 9;
  }

  // Resolve Font resource names (e.g. /F1 -> Font obj -> /ToUnicode CMap stream obj)
  const fontObjToCmapObj = new Map<string, string>();
  const objBlockRe = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let om: RegExpExecArray | null;
  let objectCount = 0;
  while ((om = objBlockRe.exec(rawLatin)) !== null) {
    objectCount += 1;
    if (objectCount > limits.maxObjects) {
      throw new PdfParserLimitError(
        'PDF_OBJECT_LIMIT_EXCEEDED',
        `PDF object count exceeds limit of ${limits.maxObjects}.`,
      );
    }
    if ((objectCount & 255) === 0) {
      assertWithinDeadline(startedAt, limits.maxProcessingMs);
    }
    const toUni = /\/ToUnicode\s+(\d+)\s+\d+\s+R\b/.exec(om[2]);
    if (toUni) {
      fontObjToCmapObj.set(om[1], toUni[1]);
    }
  }

  const cmapsByFontName = new Map<string, ReadonlyMap<string, string>>();
  const fontDictRe = /\/Font\s*<<([^>]*)>>/g;
  let fd: RegExpExecArray | null;
  while ((fd = fontDictRe.exec(rawLatin)) !== null) {
    assertWithinDeadline(startedAt, limits.maxProcessingMs);
    const entryRe = /\/([A-Za-z0-9_.-]+)\s+(\d+)\s+\d+\s+R\b/g;
    let fe: RegExpExecArray | null;
    while ((fe = entryRe.exec(fd[1])) !== null) {
      const cmapObjId = fontObjToCmapObj.get(fe[2]);
      if (cmapObjId) {
        const cmap = cmapsByStreamObjId.get(cmapObjId);
        if (cmap) {
          cmapsByFontName.set(fe[1], cmap);
        }
      }
    }
  }

  const pagesText: string[] = [];
  let remainingChars = limits.maxOutputChars;
  let truncated = false;
  for (const stream of decodedStreams) {
    assertWithinDeadline(startedAt, limits.maxProcessingMs);
    if (remainingChars <= 0) {
      truncated = true;
      break;
    }
    const res = extractTextFromContentStream(stream, fallbackCmap, cmapsByFontName, {
      maxOutputChars: remainingChars,
      startedAt,
      maxProcessingMs: limits.maxProcessingMs,
    });
    if (res.truncated) truncated = true;
    if (res.text.trim().length > 0) {
      pagesText.push(res.text);
      remainingChars -= res.text.length + 2;
    }
  }

  const pageCount = Math.max(declaredPageCount, pagesText.length, 1);
  return {
    pageCount,
    pagesText,
    rawText: pagesText.join('\n\n'),
    ...(truncated ? { truncated: true } : {}),
  };
}
