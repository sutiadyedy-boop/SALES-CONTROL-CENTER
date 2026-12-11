import * as XLSX from 'xlsx';
import { DatabaseCategory, RawUploadedFile } from '../types/database';
import { detectPeriod } from './periodDetectionService';
import type {
  WorkerParseRequest,
  WorkerResponse,
  WorkerSuccessEvent,
} from '../workers/excelParser.worker';

export interface ParsedSheetData {
  sheetName: string;
  headers: string[];
  rows: Record<string, any>[];
  sampleRows?: Record<string, any>[];
  totalRows: number;
}

export interface ExcelParseProgress {
  fileName: string;
  stage: string;
  percent: number;
  rowsParsed?: number;
}

/**
 * Heuristic to detect the header row in a raw sheet matrix:
 * Finds the row index that has the highest count of text cells matching typical business field keywords.
 */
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

/**
 * Fallback parser when Web Worker is unavailable (no artificial 50 MB size cap)
 */
async function parseWorkbookFallback(
  file: File,
  category?: DatabaseCategory,
  requestedSheetName?: string,
  onProgress?: (progress: ExcelParseProgress) => void
): Promise<Omit<WorkerSuccessEvent, 'id' | 'type'>> {
  const safeFileName = file.name.replace(/[/\\?%*:|"<>]/g, '_').trim();
  onProgress?.({ fileName: file.name, stage: 'Membaca file Excel...', percent: 20 });

  let workbook: XLSX.WorkBook;
  try {
    const arrayBuffer = await file.arrayBuffer();
    workbook = XLSX.read(arrayBuffer, {
      type: 'array',
      dense: true,
      cellDates: true,
      cellFormula: false,
      cellHTML: false,
      cellText: false,
      cellStyles: false,
      cellNF: false,
    });
  } catch {
    throw new Error(`File "${safeFileName}" rusak, korup, atau bukan format spreadsheet Excel yang valid.`);
  }

  const sheetNames = workbook.SheetNames;
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki sheet yang valid.');
  }

  let selectedSheet =
    requestedSheetName && sheetNames.includes(requestedSheetName)
      ? requestedSheetName
      : sheetNames[0];

  if (!requestedSheetName) {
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
  }

  const worksheet = workbook.Sheets[selectedSheet];
  if (!worksheet) {
    throw new Error(`Sheet "${selectedSheet}" tidak ditemukan dalam file.`);
  }

  onProgress?.({ fileName: file.name, stage: `Mengekstrak sheet "${selectedSheet}"...`, percent: 55 });

  const denseRows = (worksheet as any)['!data'] as any[][] | undefined;
  const matrix: any[][] = Array.isArray(denseRows)
    ? denseRows.map((row) => (Array.isArray(row) ? row.map((cell) => (cell ? cell.v ?? '' : '')) : []))
    : XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

  if (matrix.length === 0) {
    throw new Error(`Sheet "${selectedSheet}" dalam file ${safeFileName} kosong.`);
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
    if (!row || row.every((c: any) => c === undefined || c === null || String(c).trim() === '')) {
      continue;
    }
    const record: Record<string, any> = {};
    const includeEmpty = sampleRows.length < 100;
    for (let colIdx = 0; colIdx < rawHeaders.length; colIdx++) {
      const val = row[colIdx];
      if (val !== undefined && val !== null && val !== '') {
        record[rawHeaders[colIdx]] = val;
      } else if (includeEmpty) {
        record[rawHeaders[colIdx]] = '';
      }
    }
    dataRows.push(record);
    if (sampleRows.length < 100) {
      sampleRows.push(record);
    }
  }

  onProgress?.({
    fileName: file.name,
    stage: `Selesai membaca ${dataRows.length.toLocaleString('id-ID')} baris`,
    percent: 98,
    rowsParsed: dataRows.length,
  });

  return {
    sheetNames,
    selectedSheet,
    headers: rawHeaders,
    rows: dataRows,
    sampleRows,
    totalRows: dataRows.length,
  };
}

/**
 * Run streaming file parsing inside a dedicated Web Worker to support large files (> 40 MB)
 * without freezing the UI thread or exceeding main-thread memory limits.
 */
async function runWorkerParse(
  mode: 'initial' | 'sheet',
  file: File,
  category?: DatabaseCategory,
  sheetName?: string,
  onProgress?: (progress: ExcelParseProgress) => void
): Promise<Omit<WorkerSuccessEvent, 'id' | 'type'>> {
  if (typeof Worker === 'undefined') {
    return parseWorkbookFallback(file, category, sheetName, onProgress);
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL('../workers/excelParser.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return parseWorkbookFallback(file, category, sheetName, onProgress);
  }

  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  try {
    return await new Promise<Omit<WorkerSuccessEvent, 'id' | 'type'>>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const data = event.data;
        if (!data || data.id !== requestId) return;

        if (data.type === 'progress') {
          onProgress?.({
            fileName: file.name,
            stage: data.stage,
            percent: data.percent,
            rowsParsed: data.rowsParsed,
          });
        } else if (data.type === 'success') {
          resolve({
            sheetNames: data.sheetNames,
            selectedSheet: data.selectedSheet,
            headers: data.headers,
            rows: data.rows,
            sampleRows: data.sampleRows,
            totalRows: data.totalRows,
          });
        } else if (data.type === 'error') {
          reject(new Error(data.message));
        }
      };

      worker.onerror = (err) => {
        reject(new Error(err?.message || `Worker gagal memproses file "${file.name}".`));
      };

      const req: WorkerParseRequest = {
        id: requestId,
        mode,
        file,
        category,
        sheetName,
      };
      worker.postMessage(req);
    });
  } finally {
    worker.terminate();
  }
}

/**
 * Parse an Excel/CSV file (including large files > 40 MB) into sheet names and rows
 */
export async function parseExcelFile(
  file: File,
  category: DatabaseCategory,
  onProgress?: (progress: ExcelParseProgress) => void
): Promise<RawUploadedFile> {
  if (file.size === 0) {
    throw new Error(`File "${file.name}" kosong (0 bytes).`);
  }

  onProgress?.({
    fileName: file.name,
    stage: 'Menginisialisasi pemrosesan streaming...',
    percent: 2,
  });

  const parsed = await runWorkerParse('initial', file, category, undefined, onProgress);

  onProgress?.({
    fileName: file.name,
    stage: 'Mendeteksi periode & menyiapkan dataset...',
    percent: 99,
    rowsParsed: parsed.totalRows,
  });

  const detected = detectPeriod(file.name, parsed.sheetNames, parsed.rows, category);
  const periodGuess = detected.label;

  return {
    id: `${file.name}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    name: file.name,
    fileName: file.name,
    sheet: parsed.selectedSheet,
    rows: parsed.totalRows,
    columns: parsed.headers.length,
    period: periodGuess,
    status: 'needs_mapping',
    size: file.size,
    uploadTime: new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    category,
    sheetNames: parsed.sheetNames,
    selectedSheet: parsed.selectedSheet,
    rowCount: parsed.totalRows,
    headers: parsed.headers,
    sampleRows: parsed.sampleRows,
    allRows: parsed.rows,
    mappingConfirmed: false,
    validation: {
      isValid: true,
      missingRequiredKeys: [],
      unmappedCanonicalKeys: [],
      warnings: [],
      errors: [],
    },
  };
}

/**
 * Re-parse a specific sheet from an existing workbook file (supports > 40 MB)
 */
export async function parseSpecificSheet(
  file: File,
  sheetName: string,
  onProgress?: (progress: ExcelParseProgress) => void
): Promise<ParsedSheetData> {
  if (file.size === 0) {
    throw new Error(`File "${file.name}" kosong (0 bytes).`);
  }

  const parsed = await runWorkerParse('sheet', file, undefined, sheetName, onProgress);

  return {
    sheetName: parsed.selectedSheet,
    headers: parsed.headers,
    rows: parsed.rows,
    sampleRows: parsed.sampleRows,
    totalRows: parsed.totalRows,
  };
}
