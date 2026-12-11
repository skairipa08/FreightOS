/**
 * Pure TypeScript PDF content-stream & /ToUnicode CMap text parser.
 * Accepts an optional stream inflator (e.g., `zlib.inflateSync` in Node) so this package
 * remains 100% browser-safe and free of Node built-in imports.
 */

export interface PdfTextExtractionResult {
  pageCount: number;
  pagesText: string[];
  rawText: string;
}

export type StreamInflator = (compressed: Uint8Array) => Uint8Array;

function latin1Decode(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let out = '';
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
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

function parseToUnicodeCMap(cmapText: string, map: Map<string, string>): void {
  // Parse beginbfchar ... endbfchar
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRe.exec(cmapText)) !== null) {
    const body = m[1];
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRe.exec(body)) !== null) {
      map.set(p[1].toUpperCase(), decodeUtf16BeHex(p[2]));
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(cmapText)) !== null) {
    const body = m[1];
    const lines = body.split(/\r?\n/);
    for (const line of lines) {
      const rangeSimple = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/.exec(line);
      if (rangeSimple) {
        const startCode = Number.parseInt(rangeSimple[1], 16);
        const endCode = Number.parseInt(rangeSimple[2], 16);
        let dstCode = Number.parseInt(rangeSimple[3], 16);
        const keyWidth = rangeSimple[1].length;
        for (let c = startCode; c <= endCode && c - startCode < 4096; c += 1) {
          const key = c.toString(16).toUpperCase().padStart(keyWidth, '0');
          map.set(key, String.fromCharCode(dstCode));
          dstCode += 1;
        }
        continue;
      }
      const rangeArr = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/.exec(line);
      if (rangeArr) {
        const startCode = Number.parseInt(rangeArr[1], 16);
        const endCode = Number.parseInt(rangeArr[2], 16);
        const keyWidth = rangeArr[1].length;
        const targets = Array.from(rangeArr[3].matchAll(/<([0-9a-fA-F]+)>/g)).map(x => x[1]);
        for (let i = 0; i <= endCode - startCode && i < targets.length; i += 1) {
          const key = (startCode + i).toString(16).toUpperCase().padStart(keyWidth, '0');
          map.set(key, decodeUtf16BeHex(targets[i]));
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

function extractTextFromContentStream(streamText: string, cmap: ReadonlyMap<string, string>): string {
  const lines: string[] = [];
  let currentLine = '';

  const flushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, ' ').trim();
    if (trimmed) lines.push(trimmed);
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
    return decodeHexPdfString(hex, cmap);
  };

  while (i < len) {
    const ch = streamText[i];
    if (ch === '(') {
      const lit = readLiteral();
      // Skip whitespace to check operator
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
          // Check large negative kerning -> space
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
      (streamText.startsWith('Td', i) || streamText.startsWith('TD', i) || streamText.startsWith('T*', i) || streamText.startsWith('ET', i))
      && (i === 0 || /\s/.test(streamText[i - 1]))
    ) {
      flushLine();
      i += 2;
      continue;
    }
    i += 1;
  }
  flushLine();
  return lines.join('\n');
}

export function extractPdfText(
  pdfBytes: Uint8Array,
  inflate?: StreamInflator,
): PdfTextExtractionResult {
  const rawLatin = latin1Decode(pdfBytes);

  // Count pages via `/Type /Page` (excluding `/Type /Pages`)
  const pageMatches = rawLatin.match(/\/Type\s*\/Page\b(?!s)/g);
  const declaredPageCount = pageMatches ? pageMatches.length : 0;

  const decodedStreams: string[] = [];
  const cmap = new Map<string, string>();

  // Locate every stream ... endstream block
  let pos = 0;
  while (pos < rawLatin.length) {
    const streamKwIdx = rawLatin.indexOf('stream', pos);
    if (streamKwIdx === -1) break;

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
        try {
          const inflated = inflate(rawSlice);
          text = latin1Decode(inflated);
        } catch {
          text = '';
        }
      }
    } else {
      text = latin1Decode(rawSlice);
    }

    if (text) {
      if (text.includes('beginbfchar') || text.includes('beginbfrange')) {
        parseToUnicodeCMap(text, cmap);
      } else if (text.includes('BT') && (text.includes('Tj') || text.includes('TJ'))) {
        decodedStreams.push(text);
      }
    }
    pos = endStreamIdx + 9;
  }

  const pagesText = decodedStreams
    .map(stream => extractTextFromContentStream(stream, cmap))
    .filter(t => t.trim().length > 0);

  const pageCount = Math.max(declaredPageCount, pagesText.length, 1);
  return {
    pageCount,
    pagesText,
    rawText: pagesText.join('\n\n'),
  };
}
