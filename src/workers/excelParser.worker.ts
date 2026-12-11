import * as fflate from 'fflate';
import * as XLSX from 'xlsx';
import { DatabaseCategory } from '../types/database';

export interface WorkerParseRequest {
  id: string;
  mode: 'initial' | 'sheet';
  file: File;
  category?: DatabaseCategory;
  sheetName?: string;
}

export interface WorkerProgressEvent {
  id: string;
  type: 'progress';
  stage: string;
  percent: number;
  rowsParsed?: number;
}

export interface WorkerSuccessEvent {
  id: string;
  type: 'success';
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: Record<string, any>[];
  sampleRows: Record<string, any>[];
  totalRows: number;
}

export interface WorkerErrorEvent {
  id: string;
  type: 'error';
  message: string;
}

export type WorkerResponse = WorkerProgressEvent | WorkerSuccessEvent | WorkerErrorEvent;

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerParseRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB sequential file slices

const BUILTIN_DATE_NUMFMTS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22,
  27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function decodeXmlEntities(str: string): string {
  if (!str || !str.includes('&')) {
    return str.includes('_x000')
      ? str.replace(/_x000D_\n?/gi, '\n').replace(/_x000A_/gi, '\n')
      : str;
  }
  const decoded = str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/g, '&');

  return decoded.includes('_x000')
    ? decoded.replace(/_x000D_\n?/gi, '\n').replace(/_x000A_/gi, '\n')
    : decoded;
}

function getAttr(tagText: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tagText.match(regex);
  if (!m) return '';
  return m[1] !== undefined ? m[1] : (m[2] ?? '');
}

function colRefToIndex(ref: string): number {
  let col = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      col = col * 26 + (code - 64);
    } else if (code >= 97 && code <= 122) {
      col = col * 26 + (code - 96);
    } else {
      break;
    }
  }
  return col - 1;
}

function isDateFormatCode(formatCode: string): boolean {
  if (!formatCode) return false;
  // Remove quoted text, escaped chars, and bracketed conditions/colors
  const stripped = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase();
  // If it contains day or year tokens alongside separators or month tokens, treat as date
  if (/[yd]/.test(stripped)) return true;
  if (/m{2,4}/.test(stripped) && !/h/.test(stripped)) return true;
  return false;
}

function excelSerialToDate(serial: number, is1904: boolean): Date {
  const epochOffset = is1904 ? 24107 : 25569;
  const utcMs = Math.round((serial - epochOffset) * 86400 * 1000);
  return new Date(utcMs);
}

function findHeaderRowIndex(matrix: any[][]): number {
  if (!matrix || matrix.length === 0) return 0;

  const KEYWORDS = [
    'KODE', 'OUTLET', 'SALESMAN', 'SLS', 'KD', 'NAMA', 'TGL', 'DATE', 'VALUE', 'NETT',
    'FAKTUR', 'TARGET', 'STATUS', 'CHANNEL', 'RAYON', 'AREA', 'QTY', 'CB', 'PMA',
  ];

  let bestIndex = 0;
  let bestScore = -1;
  const maxSearchRows = Math.min(matrix.length, 15);

  for (let r = 0; r < maxSearchRows; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    let score = 0;
    let nonBlankCells = 0;

    for (const cell of row) {
      if (cell !== undefined && cell !== null && String(cell).trim() !== '') {
        nonBlankCells++;
        const cellStr = String(cell).toUpperCase();
        for (const kw of KEYWORDS) {
          if (cellStr.includes(kw)) {
            score += 2;
          }
        }
      }
    }

    const finalScore = score + (nonBlankCells > 3 ? 2 : 0);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestIndex = r;
    }
  }

  return bestIndex;
}

function pickDefaultSheet(sheetNames: string[], category?: DatabaseCategory): string {
  let selectedSheet = sheetNames[0];
  const preferredSheet = sheetNames.find((s) => {
    const upper = s.toUpperCase();
    if (category === 'target_salesman') return upper.includes('TARGET') || upper.includes('SC');
    if (category === 'master_cb') return upper.includes('MASTER') || upper.includes('CB') || upper.includes('ROA');
    if (category === 'previous_month' || category === 'current_month') {
      return upper.includes('DBASE') || upper.includes('DATA') || upper.includes('TRANS');
    }
    return false;
  });
  if (preferredSheet) {
    selectedSheet = preferredSheet;
  }
  return selectedSheet;
}

function normalizeZipPath(target: string): string {
  let clean = target.replace(/\\/g, '/').trim();
  if (clean.startsWith('/')) {
    clean = clean.slice(1);
  }
  if (!clean.toLowerCase().startsWith('xl/')) {
    clean = `xl/${clean.replace(/^\.\.\//, '')}`;
  }
  return clean.toLowerCase();
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function parseWorkbookAndRels(workbookXml: string, relsXml: string) {
  const is1904 = /date1904\s*=\s*["'](?:1|true)["']/i.test(workbookXml);

  // Build rId -> target zip path
  const relMap = new Map<string, string>();
  const relRegex = /<(?:[a-z0-9_-]+:)?Relationship\b([^>]*?)\/?>/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = relMatch[1];
    const id = getAttr(attrs, 'Id');
    const target = getAttr(attrs, 'Target');
    if (id && target) {
      relMap.set(id, normalizeZipPath(target));
    }
  }

  const sheets: { name: string; path: string }[] = [];
  const sheetRegex = /<(?:[a-z0-9_-]+:)?sheet\b([^>]*?)\/?>/gi;
  let sheetMatch: RegExpExecArray | null;
  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = sheetMatch[1];
    const name = decodeXmlEntities(getAttr(attrs, 'name'));
    const rId = getAttr(attrs, 'r:id') || getAttr(attrs, 'id');
    const path = rId ? relMap.get(rId) : undefined;
    if (name && path) {
      sheets.push({ name, path });
    }
  }

  return { sheets, is1904 };
}

function parseDateStyleIndices(stylesXml: string): Set<number> {
  const dateXfIndices = new Set<number>();
  if (!stylesXml) return dateXfIndices;

  const customDateNumFmtIds = new Set<number>();
  const numFmtRegex = /<(?:[a-z0-9_-]+:)?numFmt\b([^>]*?)\/?>/gi;
  let nfMatch: RegExpExecArray | null;
  while ((nfMatch = numFmtRegex.exec(stylesXml)) !== null) {
    const attrs = nfMatch[1];
    const idStr = getAttr(attrs, 'numFmtId');
    const code = decodeXmlEntities(getAttr(attrs, 'formatCode'));
    const id = parseInt(idStr, 10);
    if (!isNaN(id) && isDateFormatCode(code)) {
      customDateNumFmtIds.add(id);
    }
  }

  const cellXfsMatch = stylesXml.match(/<(?:[a-z0-9_-]+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?cellXfs>/i);
  if (cellXfsMatch) {
    const xfRegex = /<(?:[a-z0-9_-]+:)?xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9_-]+:)?xf>)/gi;
    let xfMatch: RegExpExecArray | null;
    let xfIdx = 0;
    while ((xfMatch = xfRegex.exec(cellXfsMatch[1])) !== null) {
      const attrs = xfMatch[1];
      const numFmtIdStr = getAttr(attrs, 'numFmtId');
      const numFmtId = parseInt(numFmtIdStr, 10);
      if (!isNaN(numFmtId)) {
        if (BUILTIN_DATE_NUMFMTS.has(numFmtId) || customDateNumFmtIds.has(numFmtId)) {
          dateXfIndices.add(xfIdx);
        }
      }
      xfIdx++;
    }
  }

  return dateXfIndices;
}

function extractSharedStringsFromXmlFragment(siXml: string): string {
  // Strip phonetic run blocks if present
  const cleaned = siXml.includes('rPh') ? siXml.replace(/<(?:[a-z0-9_-]+:)?rPh\b[\s\S]*?<\/(?:[a-z0-9_-]+:)?rPh>/gi, '') : siXml;
  let out = '';
  const tRegex = /<(?:[a-z0-9_-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?t>/gi;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(cleaned)) !== null) {
    out += decodeXmlEntities(match[1]);
  }
  return out;
}

function extractInlineText(cellInnerXml: string): string {
  const cleaned = cellInnerXml.includes('rPh')
    ? cellInnerXml.replace(/<(?:[a-z0-9_-]+:)?rPh\b[\s\S]*?<\/(?:[a-z0-9_-]+:)?rPh>/gi, '')
    : cellInnerXml;
  let out = '';
  const tRegex = /<(?:[a-z0-9_-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?t>/gi;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(cleaned)) !== null) {
    out += decodeXmlEntities(match[1]);
  }
  return out;
}

function parseRowXmlToArray(
  rowXml: string,
  sharedStrings: string[],
  dateXfIndices: Set<number>,
  is1904: boolean
): any[] {
  const rowValues: any[] = [];
  let cursor = 0;
  let colCursor = 0;

  while (cursor < rowXml.length) {
    const cStart = rowXml.indexOf('<c', cursor);
    if (cStart === -1) break;

    const nextChar = rowXml.charCodeAt(cStart + 2);
    // Must be space (32), tab (9), newline (10/13), or '>' (62)
    if (nextChar !== 32 && nextChar !== 62 && nextChar !== 9 && nextChar !== 10 && nextChar !== 13) {
      cursor = cStart + 2;
      continue;
    }

    const openEnd = rowXml.indexOf('>', cStart);
    if (openEnd === -1) break;

    const tagHeader = rowXml.slice(cStart + 2, openEnd);
    const isSelfClosing = rowXml.charCodeAt(openEnd - 1) === 47; // '/'

    const rAttr = getAttr(tagHeader, 'r');
    const colIdx = rAttr ? colRefToIndex(rAttr) : colCursor;
    colCursor = colIdx + 1;

    if (isSelfClosing) {
      cursor = openEnd + 1;
      continue;
    }

    const cEnd = rowXml.indexOf('</c>', openEnd);
    if (cEnd === -1) break;

    const cellInner = rowXml.slice(openEnd + 1, cEnd);
    cursor = cEnd + 4;

    const tAttr = getAttr(tagHeader, 't');
    const sAttr = getAttr(tagHeader, 's');

    let cellValue: any = '';

    if (tAttr === 'inlineStr') {
      cellValue = extractInlineText(cellInner);
    } else {
      const vStart = cellInner.indexOf('<v>');
      let vText = '';
      if (vStart !== -1) {
        const vEnd = cellInner.indexOf('</v>', vStart + 3);
        if (vEnd !== -1) {
          vText = cellInner.slice(vStart + 3, vEnd);
        }
      } else {
        const vTagStart = cellInner.indexOf('<v ');
        if (vTagStart !== -1) {
          const vOpenEnd = cellInner.indexOf('>', vTagStart);
          const vEnd = vOpenEnd !== -1 ? cellInner.indexOf('</v>', vOpenEnd + 1) : -1;
          if (vOpenEnd !== -1 && vEnd !== -1) {
            vText = cellInner.slice(vOpenEnd + 1, vEnd);
          }
        }
      }

      if (tAttr === 's') {
        const ssIdx = parseInt(vText, 10);
        cellValue = !isNaN(ssIdx) && ssIdx >= 0 && ssIdx < sharedStrings.length ? sharedStrings[ssIdx] : '';
      } else if (tAttr === 'str') {
        cellValue = decodeXmlEntities(vText);
      } else if (tAttr === 'b') {
        cellValue = vText === '1' || vText.toLowerCase() === 'true';
      } else if (tAttr === 'e') {
        cellValue = vText;
      } else if (vText !== '') {
        const num = Number(vText);
        if (!isNaN(num)) {
          const styleIdx = sAttr ? parseInt(sAttr, 10) : -1;
          if (!isNaN(styleIdx) && styleIdx >= 0 && dateXfIndices.has(styleIdx) && num > 0 && num < 2958466) {
            cellValue = excelSerialToDate(num, is1904);
          } else {
            cellValue = num;
          }
        } else {
          cellValue = decodeXmlEntities(vText);
        }
      }
    }

    if (colIdx >= 0) {
      rowValues[colIdx] = cellValue;
    }
  }

  return rowValues;
}

function buildRecordFromRowValues(
  rowValues: any[],
  rawHeaders: string[],
  includeEmptyKeys: boolean
): Record<string, any> | null {
  let hasAnyContent = false;
  for (let i = 0; i < rowValues.length; i++) {
    const val = rowValues[i];
    if (val !== undefined && val !== null && (typeof val !== 'string' || val.trim() !== '')) {
      hasAnyContent = true;
      break;
    }
  }
  if (!hasAnyContent) return null;

  const record: Record<string, any> = {};
  for (let colIdx = 0; colIdx < rawHeaders.length; colIdx++) {
    const val = rowValues[colIdx];
    if (val !== undefined && val !== null && val !== '') {
      record[rawHeaders[colIdx]] = val;
    } else if (includeEmptyKeys) {
      record[rawHeaders[colIdx]] = '';
    }
  }
  return record;
}

async function streamFileIntoUnzip(
  file: File,
  unzip: fflate.Unzip,
  onSliceProgress?: (ratio: number) => void
): Promise<void> {
  const totalSize = file.size;
  let offset = 0;
  while (offset < totalSize) {
    const end = Math.min(offset + CHUNK_SIZE, totalSize);
    const sliceBuf = await file.slice(offset, end).arrayBuffer();
    const isFinal = end >= totalSize;
    unzip.push(new Uint8Array(sliceBuf), isFinal);
    offset = end;
    if (onSliceProgress && totalSize > 0) {
      onSliceProgress(offset / totalSize);
    }
  }
}

async function parseXlsxStreaming(
  file: File,
  category: DatabaseCategory | undefined,
  requestedSheetName: string | undefined,
  reportProgress: (stage: string, percent: number, rowsParsed?: number) => void
): Promise<{
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: Record<string, any>[];
  sampleRows: Record<string, any>[];
  totalRows: number;
}> {
  // PASS 1: Metadata (workbook.xml, rels, styles.xml) + sharedStrings.xml streamed
  reportProgress('Membaca struktur workbook & tabel teks...', 5);

  const workbookChunks: Uint8Array[] = [];
  const relsChunks: Uint8Array[] = [];
  const stylesChunks: Uint8Array[] = [];
  const sharedStrings: string[] = [];

  let ssBuffer = '';
  const ssDecoder = new TextDecoder('utf-8');
  let streamError: Error | null = null;
  let lastProgressTick = Date.now();

  const unzipPass1 = new fflate.Unzip();
  unzipPass1.register(fflate.UnzipPassThrough);
  unzipPass1.register(fflate.UnzipInflate);
  unzipPass1.onfile = (entry) => {
    const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

    if (
      norm !== 'xl/workbook.xml' &&
      norm !== 'xl/_rels/workbook.xml.rels' &&
      norm !== 'xl/styles.xml' &&
      norm !== 'xl/sharedstrings.xml'
    ) {
      return; // Skip worksheets and media completely in Pass 1
    }

    entry.ondata = (err, data, final) => {
      if (err) {
        streamError = err instanceof Error ? err : new Error(String(err));
        return;
      }

      if (norm === 'xl/workbook.xml') {
        if (data.length > 0) workbookChunks.push(data);
      } else if (norm === 'xl/_rels/workbook.xml.rels') {
        if (data.length > 0) relsChunks.push(data);
      } else if (norm === 'xl/styles.xml') {
        if (data.length > 0) stylesChunks.push(data);
      } else if (norm === 'xl/sharedstrings.xml') {
        ssBuffer += ssDecoder.decode(data, { stream: !final });

        let searchFrom = 0;
        while (true) {
          const siStart = ssBuffer.indexOf('<si', searchFrom);
          if (siStart === -1) {
            if (searchFrom > 0) ssBuffer = ssBuffer.slice(searchFrom);
            break;
          }
          const openEnd = ssBuffer.indexOf('>', siStart);
          if (openEnd === -1) {
            if (siStart > 0) ssBuffer = ssBuffer.slice(siStart);
            break;
          }
          if (ssBuffer.charCodeAt(openEnd - 1) === 47) {
            sharedStrings.push('');
            searchFrom = openEnd + 1;
            continue;
          }
          const siEnd = ssBuffer.indexOf('</si>', openEnd);
          if (siEnd === -1) {
            if (siStart > 0) ssBuffer = ssBuffer.slice(siStart);
            break;
          }
          const siContent = ssBuffer.slice(openEnd + 1, siEnd);
          sharedStrings.push(extractSharedStringsFromXmlFragment(siContent));
          searchFrom = siEnd + 5;
        }

        if (final) {
          ssBuffer = '';
        }
      }
    };

    entry.start();
  };

  await streamFileIntoUnzip(file, unzipPass1, (ratio) => {
    const now = Date.now();
    if (now - lastProgressTick > 140) {
      lastProgressTick = now;
      reportProgress(
        sharedStrings.length > 0
          ? `Membaca kamus teks (${sharedStrings.length.toLocaleString('id-ID')} entri)...`
          : 'Membaca metadata workbook...',
        5 + Math.round(ratio * 25)
      );
    }
  });

  if (streamError) {
    throw streamError;
  }

  const utf8Decoder = new TextDecoder('utf-8');
  const workbookXml = utf8Decoder.decode(concatUint8Arrays(workbookChunks));
  const relsXml = utf8Decoder.decode(concatUint8Arrays(relsChunks));
  const stylesXml = stylesChunks.length > 0 ? utf8Decoder.decode(concatUint8Arrays(stylesChunks)) : '';

  const { sheets, is1904 } = parseWorkbookAndRels(workbookXml, relsXml);
  if (sheets.length === 0) {
    throw new Error('FALLBACK_TO_SHEETJS');
  }

  const sheetNames = sheets.map((s) => s.name);
  const selectedSheetName =
    requestedSheetName && sheetNames.includes(requestedSheetName)
      ? requestedSheetName
      : pickDefaultSheet(sheetNames, category);

  const selectedSheetObj = sheets.find((s) => s.name === selectedSheetName) || sheets[0];
  const targetSheetPath = selectedSheetObj.path;
  const dateXfIndices = parseDateStyleIndices(stylesXml);

  // PASS 2: Stream ONLY the selected worksheet XML row-by-row
  reportProgress(`Mengekstrak sheet "${selectedSheetObj.name}"...`, 32, 0);

  let sheetBuffer = '';
  const sheetDecoder = new TextDecoder('utf-8');
  const firstRowsBuffer: any[][] = [];
  let headersResolved = false;
  let headerRowIdx = 0;
  let rawHeaders: string[] = [];
  const dataRows: Record<string, any>[] = [];
  const sampleRows: Record<string, any>[] = [];
  let rowIndexCounter = 0;
  let foundTargetSheet = false;
  let sawColonTag = false;

  const finalizeHeaderIfReady = () => {
    if (headersResolved || firstRowsBuffer.length === 0) return;
    headerRowIdx = findHeaderRowIndex(firstRowsBuffer);
    const headerRow = firstRowsBuffer[headerRowIdx] || [];
    rawHeaders = headerRow.map((h: any, idx: number) => {
      const str = String(h ?? '').trim();
      return str || `KOLOM_${idx + 1}`;
    });
    if (rawHeaders.length === 0) {
      rawHeaders = ['KOLOM_1'];
    }
    headersResolved = true;

    for (let r = headerRowIdx + 1; r < firstRowsBuffer.length; r++) {
      const rec = buildRecordFromRowValues(firstRowsBuffer[r], rawHeaders, sampleRows.length < 100);
      if (rec) {
        dataRows.push(rec);
        if (sampleRows.length < 100) sampleRows.push(rec);
      }
    }
    firstRowsBuffer.length = 0;
  };

  const processRowFragment = (rowInnerXml: string) => {
    const rowValues = parseRowXmlToArray(rowInnerXml, sharedStrings, dateXfIndices, is1904);
    if (!headersResolved) {
      firstRowsBuffer.push(rowValues);
      if (firstRowsBuffer.length >= 15) {
        finalizeHeaderIfReady();
      }
    } else {
      const rec = buildRecordFromRowValues(rowValues, rawHeaders, sampleRows.length < 100);
      if (rec) {
        dataRows.push(rec);
        if (sampleRows.length < 100) sampleRows.push(rec);
      }
    }
    rowIndexCounter++;
  };

  const unzipPass2 = new fflate.Unzip();
  unzipPass2.register(fflate.UnzipPassThrough);
  unzipPass2.register(fflate.UnzipInflate);
  unzipPass2.onfile = (entry) => {
    const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (norm !== targetSheetPath) {
      return;
    }

    foundTargetSheet = true;
    entry.ondata = (err, data, final) => {
      if (err) {
        streamError = err instanceof Error ? err : new Error(String(err));
        return;
      }

      sheetBuffer += sheetDecoder.decode(data, { stream: !final });
      if (!sawColonTag && (sheetBuffer.includes(':row') || sheetBuffer.includes(':c '))) {
        sawColonTag = true;
      }

      let scanPos = 0;
      while (true) {
        const rStart = sheetBuffer.indexOf('<row', scanPos);
        if (rStart === -1) {
          if (scanPos > 0) sheetBuffer = sheetBuffer.slice(scanPos);
          break;
        }
        const nextChar = sheetBuffer.charCodeAt(rStart + 4);
        if (nextChar !== 32 && nextChar !== 62 && nextChar !== 9 && nextChar !== 10 && nextChar !== 13) {
          scanPos = rStart + 4;
          continue;
        }

        const rOpenEnd = sheetBuffer.indexOf('>', rStart);
        if (rOpenEnd === -1) {
          if (rStart > 0) sheetBuffer = sheetBuffer.slice(rStart);
          break;
        }

        // Self-closing empty <row .../>
        if (sheetBuffer.charCodeAt(rOpenEnd - 1) === 47) {
          processRowFragment('');
          scanPos = rOpenEnd + 1;
          continue;
        }

        const rEnd = sheetBuffer.indexOf('</row>', rOpenEnd);
        if (rEnd === -1) {
          if (rStart > 0) sheetBuffer = sheetBuffer.slice(rStart);
          break;
        }

        const rowInner = sheetBuffer.slice(rOpenEnd + 1, rEnd);
        processRowFragment(rowInner);
        scanPos = rEnd + 6;
      }

      if (final) {
        sheetBuffer = '';
        finalizeHeaderIfReady();
      }
    };

    entry.start();
  };

  await streamFileIntoUnzip(file, unzipPass2, (ratio) => {
    const now = Date.now();
    if (now - lastProgressTick > 140) {
      lastProgressTick = now;
      reportProgress(
        `Memproses sheet "${selectedSheetObj.name}" (${dataRows.length.toLocaleString('id-ID')} baris)...`,
        32 + Math.round(ratio * 63),
        dataRows.length
      );
    }
  });

  if (streamError) {
    throw streamError;
  }

  if (!foundTargetSheet) {
    throw new Error('FALLBACK_TO_SHEETJS');
  }

  finalizeHeaderIfReady();

  if (rawHeaders.length === 0 && dataRows.length === 0 && rowIndexCounter === 0) {
    if (sawColonTag) {
      throw new Error('FALLBACK_TO_SHEETJS');
    }
    throw new Error(`Sheet "${selectedSheetObj.name}" dalam file ${file.name} kosong.`);
  }

  reportProgress(
    `Selesai membaca ${dataRows.length.toLocaleString('id-ID')} baris`,
    98,
    dataRows.length
  );

  return {
    sheetNames,
    selectedSheet: selectedSheetObj.name,
    headers: rawHeaders,
    rows: dataRows,
    sampleRows,
    totalRows: dataRows.length,
  };
}

function detectCsvDelimiter(sampleText: string): string {
  const candidates = [',', ';', '\t', '|'];
  const lines = sampleText.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  if (lines.length === 0) return ',';

  let bestDelim = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    let count = 0;
    for (const line of lines) {
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && ch === delim) count++;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

async function parseCsvStreaming(
  file: File,
  reportProgress: (stage: string, percent: number, rowsParsed?: number) => void
): Promise<{
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: Record<string, any>[];
  sampleRows: Record<string, any>[];
  totalRows: number;
}> {
  reportProgress('Membaca file CSV secara streaming...', 10, 0);

  const headText = await file.slice(0, Math.min(64 * 1024, file.size)).text();
  const cleanHead = headText.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(cleanHead);

  const decoder = new TextDecoder('utf-8');
  const firstRowsBuffer: any[][] = [];
  let headersResolved = false;
  let rawHeaders: string[] = [];
  const dataRows: Record<string, any>[] = [];
  const sampleRows: Record<string, any>[] = [];

  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let isFirstChar = true;
  let lastProgressTick = Date.now();

  const finalizeHeaderIfReady = () => {
    if (headersResolved || firstRowsBuffer.length === 0) return;
    const headerRowIdx = findHeaderRowIndex(firstRowsBuffer);
    const headerRow = firstRowsBuffer[headerRowIdx] || [];
    rawHeaders = headerRow.map((h: any, idx: number) => {
      const str = String(h ?? '').trim();
      return str || `KOLOM_${idx + 1}`;
    });
    headersResolved = true;

    for (let r = headerRowIdx + 1; r < firstRowsBuffer.length; r++) {
      const rec = buildRecordFromRowValues(firstRowsBuffer[r], rawHeaders, sampleRows.length < 100);
      if (rec) {
        dataRows.push(rec);
        if (sampleRows.length < 100) sampleRows.push(rec);
      }
    }
    firstRowsBuffer.length = 0;
  };

  const emitRow = () => {
    currentRow.push(currentField);
    currentField = '';
    if (!headersResolved) {
      firstRowsBuffer.push(currentRow);
      if (firstRowsBuffer.length >= 15) finalizeHeaderIfReady();
    } else {
      const rec = buildRecordFromRowValues(currentRow, rawHeaders, sampleRows.length < 100);
      if (rec) {
        dataRows.push(rec);
        if (sampleRows.length < 100) sampleRows.push(rec);
      }
    }
    currentRow = [];
  };

  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE, file.size);
    const buf = await file.slice(offset, end).arrayBuffer();
    const isFinal = end >= file.size;
    let text = decoder.decode(new Uint8Array(buf), { stream: !isFinal });

    if (isFirstChar) {
      text = text.replace(/^\uFEFF/, '');
      isFirstChar = false;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < text.length && text[i + 1] === '"') {
            currentField += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(currentField);
          currentField = '';
        } else if (ch === '\r') {
          if (i + 1 < text.length && text[i + 1] === '\n') {
            i++;
          }
          emitRow();
        } else if (ch === '\n') {
          emitRow();
        } else {
          currentField += ch;
        }
      }
    }

    offset = end;
    const now = Date.now();
    if (now - lastProgressTick > 140) {
      lastProgressTick = now;
      reportProgress(
        `Membaca baris CSV (${dataRows.length.toLocaleString('id-ID')} baris)...`,
        10 + Math.round((offset / Math.max(1, file.size)) * 85),
        dataRows.length
      );
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    emitRow();
  }
  finalizeHeaderIfReady();

  if (rawHeaders.length === 0) {
    throw new Error(`File CSV "${file.name}" kosong atau tidak valid.`);
  }

  reportProgress(`Selesai membaca ${dataRows.length.toLocaleString('id-ID')} baris`, 98, dataRows.length);

  return {
    sheetNames: ['Sheet1'],
    selectedSheet: 'Sheet1',
    headers: rawHeaders,
    rows: dataRows,
    sampleRows,
    totalRows: dataRows.length,
  };
}

async function parseWithSheetJsDense(
  file: File,
  category: DatabaseCategory | undefined,
  requestedSheetName: string | undefined,
  reportProgress: (stage: string, percent: number, rowsParsed?: number) => void
): Promise<{
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: Record<string, any>[];
  sampleRows: Record<string, any>[];
  totalRows: number;
}> {
  reportProgress('Membaca workbook Excel (mode hemat memori)...', 20);
  const arrayBuffer = await file.arrayBuffer();

  reportProgress('Mendekode lembar kerja Excel...', 45);
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    dense: true,
    cellDates: true,
    cellFormula: false,
    cellHTML: false,
    cellText: false,
    cellStyles: false,
    cellNF: false,
  });

  const sheetNames = workbook.SheetNames;
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki sheet yang valid.');
  }

  const selectedSheet =
    requestedSheetName && sheetNames.includes(requestedSheetName)
      ? requestedSheetName
      : pickDefaultSheet(sheetNames, category);

  const worksheet = workbook.Sheets[selectedSheet];
  if (!worksheet) {
    throw new Error(`Sheet "${selectedSheet}" tidak ditemukan dalam file.`);
  }

  const denseRows = (worksheet as any)['!data'] as any[][] | undefined;
  let matrix: any[][] = [];

  if (Array.isArray(denseRows)) {
    matrix = denseRows.map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell ? cell.v ?? '' : '')) : []
    );
  } else {
    matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
  }

  if (matrix.length === 0) {
    throw new Error(`Sheet "${selectedSheet}" dalam file ${file.name} kosong.`);
  }

  const headerRowIdx = findHeaderRowIndex(matrix);
  const rawHeaders = (matrix[headerRowIdx] || []).map((h: any, idx: number) => {
    const str = String(h ?? '').trim();
    return str || `KOLOM_${idx + 1}`;
  });

  const dataRows: Record<string, any>[] = [];
  const sampleRows: Record<string, any>[] = [];

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const rec = buildRecordFromRowValues(row, rawHeaders, sampleRows.length < 100);
    if (rec) {
      dataRows.push(rec);
      if (sampleRows.length < 100) sampleRows.push(rec);
    }
  }

  reportProgress(`Selesai membaca ${dataRows.length.toLocaleString('id-ID')} baris`, 98, dataRows.length);

  return {
    sheetNames,
    selectedSheet,
    headers: rawHeaders,
    rows: dataRows,
    sampleRows,
    totalRows: dataRows.length,
  };
}

workerScope.onmessage = async (event: MessageEvent<WorkerParseRequest>) => {
  const { id, mode, file, category, sheetName } = event.data;
  const safeFileName = file.name.replace(/[/\\?%*:|"<>]/g, '_').trim();

  const reportProgress = (stage: string, percent: number, rowsParsed?: number) => {
    const msg: WorkerProgressEvent = {
      id,
      type: 'progress',
      stage,
      percent: Math.min(99, Math.max(0, percent)),
      rowsParsed,
    };
    workerScope.postMessage(msg);
  };

  try {
    const headerSlice = new Uint8Array(await file.slice(0, Math.min(8, file.size)).arrayBuffer());
    const isZipXlsx =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0x50 &&
      headerSlice[1] === 0x4b &&
      headerSlice[2] === 0x03 &&
      headerSlice[3] === 0x04;
    const isOle2Xls =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0xd0 &&
      headerSlice[1] === 0xcf &&
      headerSlice[2] === 0x11 &&
      headerSlice[3] === 0xe0;

    const lowerName = file.name.toLowerCase();
    const isCsv = lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt');

    let parsed: {
      sheetNames: string[];
      selectedSheet: string;
      headers: string[];
      rows: Record<string, any>[];
      sampleRows: Record<string, any>[];
      totalRows: number;
    };

    const requestedSheet = mode === 'sheet' ? sheetName : undefined;

    if (isZipXlsx) {
      try {
        parsed = await parseXlsxStreaming(file, category, requestedSheet, reportProgress);
      } catch (streamErr: any) {
        if (streamErr?.message === 'FALLBACK_TO_SHEETJS') {
          parsed = await parseWithSheetJsDense(file, category, requestedSheet, reportProgress);
        } else {
          // If streaming XML parser encountered a non-standard ZIP structure, try dense SheetJS fallback
          try {
            parsed = await parseWithSheetJsDense(file, category, requestedSheet, reportProgress);
          } catch {
            throw streamErr;
          }
        }
      }
    } else if (isCsv && !isOle2Xls) {
      parsed = await parseCsvStreaming(file, reportProgress);
    } else {
      parsed = await parseWithSheetJsDense(file, category, requestedSheet, reportProgress);
    }

    const successMsg: WorkerSuccessEvent = {
      id,
      type: 'success',
      ...parsed,
    };
    workerScope.postMessage(successMsg);
  } catch (err: any) {
    const errorMsg: WorkerErrorEvent = {
      id,
      type: 'error',
      message:
        err?.message && !String(err.message).includes('FALLBACK')
          ? err.message
          : `File "${safeFileName}" gagal dibaca. Pastikan format Excel (.xlsx / .xls / .csv) valid dan tidak terproteksi password.`,
    };
    workerScope.postMessage(errorMsg);
  }
};
