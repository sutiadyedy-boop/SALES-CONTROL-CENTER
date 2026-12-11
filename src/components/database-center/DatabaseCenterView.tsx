import React, { useRef, useState } from 'react';
import { 
  UploadCloud, 
  FileSpreadsheet, 
  CheckCircle2, 
  AlertTriangle, 
  Trash2, 
  SlidersHorizontal, 
  Download, 
  Sparkles, 
  Eye, 
  Check, 
  FileCheck, 
  Info,
  Layers,
  Calendar,
  ShieldCheck,
  AlertCircle,
  Loader2,
  X
} from 'lucide-react';
import { DatabaseCategory, RawUploadedFile, UploadSession, AppSettings } from '../../types/database';
import { AutoMappingModal } from './AutoMappingModal';
import { SheetInspectorModal } from './SheetInspectorModal';
import { ValidationReconciliationModal } from './ValidationReconciliationModal';
import { ReconciliationDetail } from '../../services/reconciliationEngine';
import { generateOfficeExcelFiles } from '../../services/sampleDataGenerator';
import { CaptureJpgButton } from '../common/CaptureJpgButton';

interface DatabaseCenterViewProps {
  session: UploadSession;
  uploadedFiles: Record<DatabaseCategory, RawUploadedFile[]>;
  categoryMappings: Record<DatabaseCategory, Record<string, string>>;
  reconciliation: ReconciliationDetail | null;
  onFileUpload: (category: DatabaseCategory, files: FileList) => Promise<void>;
  onRemoveFile: (category: DatabaseCategory, fileId: string) => void;
  onUpdateMappings: (category: DatabaseCategory, mappings: Record<string, string>) => void;
  onSelectSheet: (category: DatabaseCategory, fileId: string, sheetName: string) => void;
  onConfirmMapping: (category: DatabaseCategory, fileId: string) => void;
  onLoadSampleData: () => void;
  onClearAllData: () => void;
  settings?: AppSettings;
  onUpdatePeriodLabel?: (category: DatabaseCategory, newPeriod: string) => void;
  isUploading?: boolean;
  uploadProgress?: {
    fileName: string;
    fileSizeBytes: number;
    stage: string;
    percent: number;
    rowsParsed?: number;
    currentIndex: number;
    totalFiles: number;
  } | null;
  uploadError?: string | null;
  onClearUploadError?: () => void;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function DatabaseCenterView({
  session,
  uploadedFiles,
  categoryMappings,
  reconciliation,
  onFileUpload,
  onRemoveFile,
  onUpdateMappings,
  onSelectSheet,
  onConfirmMapping,
  onLoadSampleData,
  onClearAllData,
  settings,
  onUpdatePeriodLabel,
  isUploading = false,
  uploadProgress = null,
  uploadError = null,
  onClearUploadError,
}: DatabaseCenterViewProps) {
  // Modal states
  const [activeMappingModal, setActiveMappingModal] = useState<{
    category: DatabaseCategory;
    title: string;
    fileId: string;
    headers: string[];
    sampleRows: Record<string, any>[];
  } | null>(null);

  const [activeInspectorFile, setActiveInspectorFile] = useState<RawUploadedFile | null>(null);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [editingPeriodCategory, setEditingPeriodCategory] = useState<DatabaseCategory | null>(null);
  const [customPeriodText, setCustomPeriodText] = useState<string>('');
  const [dragActiveCategory, setDragActiveCategory] = useState<DatabaseCategory | null>(null);

  // File input refs
  const prevInputRef = useRef<HTMLInputElement>(null);
  const currInputRef = useRef<HTMLInputElement>(null);
  const targetInputRef = useRef<HTMLInputElement>(null);
  const masterInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadOfficeSamples = () => {
    const generator = generateOfficeExcelFiles();
    generator.downloadFile(generator.wbPrev, 'Dbase BONE - SEPTEMBER.xlsx');
    generator.downloadFile(generator.wbCurr, '_dBase KSNI BNE.xlsx');
    generator.downloadFile(generator.wbTrg, 'Target SC Oktober 2026.xlsx');
    generator.downloadFile(generator.wbMaster, '_Master_CB BLK.xlsx');
  };

  const cards: {
    category: DatabaseCategory;
    title: string;
    subtitle: string;
    exampleFile: string;
    periodDefault: string;
    isMultiple: boolean;
    inputRef: React.RefObject<HTMLInputElement | null>;
    accentBorder: string;
    badgeColor: string;
  }[] = [
    {
      category: 'previous_month',
      title: 'DATABASE 1: BULAN LALU',
      subtitle: 'Database transaksi pembanding (Previous Month Transaction).',
      exampleFile: 'Dbase BONE - SEPTEMBER.xlsx',
      periodDefault: settings?.previousMonthLabel || 'SEPTEMBER 2026',
      isMultiple: true,
      inputRef: prevInputRef,
      accentBorder: 'border-l-indigo-500',
      badgeColor: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
    },
    {
      category: 'current_month',
      title: 'DATABASE 2: BULAN INI',
      subtitle: 'Database transaksi berjalan (Current Month Transaction).',
      exampleFile: '_dBase KSNI BNE.xlsx',
      periodDefault: settings?.currentMonthLabel || 'OKTOBER 2026',
      isMultiple: true,
      inputRef: currInputRef,
      accentBorder: 'border-l-cyan-500',
      badgeColor: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
    },
    {
      category: 'target_salesman',
      title: 'DATABASE 3: TARGET SALESMAN',
      subtitle: 'Target resmi penjualan per kode salesman (KD_SLS).',
      exampleFile: 'Target SC Oktober 2026.xlsx',
      periodDefault: settings?.currentMonthLabel || 'OKTOBER 2026',
      isMultiple: false,
      inputRef: targetInputRef,
      accentBorder: 'border-l-amber-500',
      badgeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    },
    {
      category: 'master_cb',
      title: 'DATABASE 4: MASTER CB / ROA',
      subtitle: 'Master data outlet, channel, rayon, dan status aktif (STATUS BLN INI = OK).',
      exampleFile: '_Master_CB BLK.xlsx',
      periodDefault: 'MASTER AKTIF',
      isMultiple: true,
      inputRef: masterInputRef,
      accentBorder: 'border-l-emerald-500',
      badgeColor: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    },
  ];

  // Overall database readiness count
  const readyCategoryCount = cards.filter(c => (uploadedFiles[c.category] || []).length > 0).length;

  return (
    <div className="space-y-6">
      {/* Session & Phase 1 Mission Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              PHASE 1 · DATABASE INGESTION ENGINE
            </span>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              SESSION: {session.sessionId}
            </span>
            <span className="text-xs text-slate-400">
              Kesiapan: <strong className="text-emerald-400">{readyCategoryCount}/4 Database Siap</strong>
            </span>
          </div>

          <h2 className="text-base font-bold text-slate-100 mt-2">
            Pusat Upload Excel, Deteksi Sheet, Header & Auto Mapping
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            Upload file Excel kantor <strong className="text-slate-200">APA ADANYA</strong>. Sistem otomatis membaca sheet, mendeteksi baris header, memetakan canonical key, dan memvalidasi struktur data tanpa mengubah file asli.
          </p>
        </div>

        {/* Global Pipeline Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <CaptureJpgButton
            targetId="main-capture-area"
            fileName={`Database_Center_${new Date().toISOString().split('T')[0]}.jpg`}
            label="Capture JPG"
          />

          <button
            onClick={handleDownloadOfficeSamples}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors shadow-sm"
            title="Download 4 file contoh (.xlsx) yang sesuai dengan struktur kantor asli"
          >
            <Download className="w-4 h-4 text-cyan-400" />
            <span>Download 4 File Contoh (.xlsx)</span>
          </button>

          <button
            onClick={onLoadSampleData}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-slate-950 text-xs font-bold transition-colors shadow-sm"
            title="Muat 4 file contoh kantor langsung ke dalam memori sesi untuk pengujian"
          >
            <Sparkles className="w-4 h-4" />
            <span>Muat Data Contoh Kantor</span>
          </button>

          {readyCategoryCount > 0 && (
            <button
              onClick={onClearAllData}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/30 transition-colors shadow-sm"
              title="Kosongkan semua file yang ada di 4 stasiun database"
            >
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Kosongkan Semua File</span>
            </button>
          )}
        </div>
      </div>

      {/* Streaming Progress Banner for Large Database Uploads (>40 MB) */}
      {uploadProgress && (
        <div className="bg-slate-900 border border-cyan-500/40 rounded-2xl p-4 shadow-sm space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-100 truncate">
                    {uploadProgress.fileName}
                  </span>
                  <span className="text-[11px] font-mono text-cyan-300 tabular-nums">
                    {formatFileSize(uploadProgress.fileSizeBytes)}
                  </span>
                  {uploadProgress.totalFiles > 1 && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 tabular-nums">
                      File {uploadProgress.currentIndex}/{uploadProgress.totalFiles}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{uploadProgress.stage}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
              {typeof uploadProgress.rowsParsed === 'number' && uploadProgress.rowsParsed > 0 && (
                <span className="text-slate-300">
                  {uploadProgress.rowsParsed.toLocaleString('id-ID')} baris
                </span>
              )}
              <span className="font-bold text-cyan-400">{uploadProgress.percent}%</span>
            </div>
          </div>

          <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-150"
              style={{ width: `${Math.min(100, Math.max(2, uploadProgress.percent))}%` }}
            />
          </div>
        </div>
      )}

      {/* Explicit Upload Error Alert Banner */}
      {uploadError && (
        <div className="bg-rose-950/50 border border-rose-500/40 rounded-2xl p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-200 space-y-0.5">
              <p className="font-bold text-rose-100">Proses Upload File Memerlukan Perhatian</p>
              <p className="leading-relaxed">{uploadError}</p>
            </div>
          </div>
          {onClearUploadError && (
            <button
              type="button"
              onClick={onClearUploadError}
              className="p-1 rounded-lg text-rose-300 hover:text-white hover:bg-rose-500/20 transition-colors shrink-0"
              aria-label="Tutup pesan error"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* 4 Database Upload Stations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {cards.map(card => {
          const files = uploadedFiles[card.category] || [];
          const isUploaded = files.length > 0;
          const totalRowsInCard = files.reduce((acc, f) => acc + f.rows, 0);

          return (
            <div
              key={card.category}
              className={`bg-slate-900 border border-slate-800 rounded-2xl p-5 border-l-4 ${card.accentBorder} flex flex-col justify-between shadow-sm`}
            >
              <div>
                {/* Station Title & Status */}
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-100">{card.title}</h3>
                      <span className={`text-[10px] font-mono px-2 py-0.2 rounded border ${card.badgeColor}`}>
                        {card.isMultiple ? 'MULTIPLE FILES' : 'SINGLE FILE'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{card.subtitle}</p>

                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-cyan-300">
                        Periode: <strong className="text-white">{card.periodDefault}</strong>
                      </span>
                      {onUpdatePeriodLabel && card.category !== 'master_cb' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingPeriodCategory(card.category);
                            setCustomPeriodText(card.periodDefault);
                          }}
                          className="text-[11px] text-cyan-400 hover:text-cyan-300 underline font-mono cursor-pointer transition-colors"
                        >
                          Ubah Periode
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {isUploaded ? (
                      <span className="text-xs font-mono text-emerald-400 flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Ready ({files.length} file)</span>
                      </span>
                    ) : (
                      <span className="text-xs font-mono text-slate-500">Belum Ada File</span>
                    )}
                  </div>
                </div>

                {/* Dropzone Upload Trigger with Drag-and-Drop Support */}
                <div
                  onClick={() => {
                    if (!isUploading) card.inputRef.current?.click();
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isUploading && dragActiveCategory !== card.category) {
                      setDragActiveCategory(card.category);
                    }
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActiveCategory((prev) => (prev === card.category ? null : prev));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActiveCategory(null);
                    if (!isUploading && e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                      onFileUpload(card.category, e.dataTransfer.files);
                    }
                  }}
                  className={`mt-3 mb-4 border-2 border-dashed rounded-xl p-4 text-center transition-all group ${
                    isUploading
                      ? 'border-slate-800 bg-slate-900/40 opacity-60 cursor-not-allowed'
                      : dragActiveCategory === card.category
                        ? 'border-cyan-400 bg-cyan-500/10 cursor-copy'
                        : 'border-slate-700/80 hover:border-cyan-500/80 hover:bg-slate-800/30 cursor-pointer'
                  }`}
                >
                  <input
                    type="file"
                    ref={card.inputRef}
                    multiple={card.isMultiple}
                    accept=".xlsx,.xls,.csv"
                    disabled={isUploading}
                    className="hidden"
                    onChange={e => {
                      if (e.target.files && e.target.files.length > 0) {
                        onFileUpload(card.category, e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                  <UploadCloud className="w-7 h-7 text-slate-400 group-hover:text-cyan-400 mx-auto mb-1.5 transition-colors" />
                  <p className="text-xs font-semibold text-slate-200 group-hover:text-cyan-300">
                    {dragActiveCategory === card.category
                      ? 'Lepaskan file untuk mulai memproses...'
                      : 'Klik atau Seret file Excel (.xlsx / .xls / .csv)'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {card.isMultiple
                      ? 'Mendukung multi-file & file berkapasitas besar (>40 MB) secara streaming'
                      : 'Upload 1 file Target SC (mendukung file besar >40 MB)'}
                  </p>
                  <p className="text-[10px] text-slate-500 font-mono mt-1">
                    Contoh file kantor: <span className="text-slate-400 font-semibold">{card.exampleFile}</span>
                  </p>
                </div>

                {/* Uploaded File Cards Displaying: file name, sheet, rows, columns, period, status */}
                {files.length > 0 && (
                  <div className="space-y-3 mb-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                      <span>Daftar File yang Terbaca:</span>
                      <span className="font-mono text-slate-300">Total {totalRowsInCard.toLocaleString('id-ID')} baris</span>
                    </div>

                    {files.map(file => {
                      const isMappingConfirmed = file.mappingConfirmed;
                      const hasMissingKeys = file.validation.missingRequiredKeys.length > 0;

                      return (
                        <div
                          key={file.id}
                          className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3"
                        >
                          {/* Top: File Name + Actions */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 truncate">
                              <FileSpreadsheet className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                              <div className="truncate">
                                <span className="text-xs font-bold text-slate-100 block truncate" title={file.fileName}>
                                  {file.fileName}
                                </span>
                                <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                                  Upload: {file.uploadTime} · {formatFileSize(file.size)}
                                </span>
                              </div>
                            </div>

                            <button
                              onClick={() => onRemoveFile(card.category, file.id)}
                              className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-900 transition-colors"
                              title="Hapus file ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Mandatory Specification Badges: sheet, rows, columns, period, status */}
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs bg-slate-900/80 border border-slate-800/80 rounded-lg p-2 font-mono">
                            {/* Sheet */}
                            <div className="text-left col-span-2 sm:col-span-1">
                              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Sheet</span>
                              {file.sheetNames.length > 1 ? (
                                <select
                                  value={file.selectedSheet}
                                  onChange={e => onSelectSheet(card.category, file.id, e.target.value)}
                                  className="bg-slate-950 border border-slate-700 text-cyan-300 text-[10px] rounded px-1 py-0.5 mt-0.5 focus:outline-none w-full truncate"
                                  title="Pilih sheet aktif"
                                >
                                  {file.sheetNames.map(s => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-[11px] font-semibold text-slate-200 truncate block mt-0.5">
                                  {file.sheet}
                                </span>
                              )}
                            </div>

                            {/* Rows */}
                            <div>
                              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Rows</span>
                              <span className="text-[11px] font-bold text-slate-200 mt-0.5 block">
                                {file.rows.toLocaleString('id-ID')}
                              </span>
                            </div>

                            {/* Columns */}
                            <div>
                              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Columns</span>
                              <span className="text-[11px] font-bold text-slate-200 mt-0.5 block">
                                {file.columns} Kolom
                              </span>
                            </div>

                            {/* Period */}
                            <div>
                              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Period</span>
                              <span className="text-[11px] font-semibold text-cyan-400 mt-0.5 block truncate">
                                {file.period || card.periodDefault}
                              </span>
                            </div>

                            {/* Status */}
                            <div>
                              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Status</span>
                              {hasMissingKeys ? (
                                <span className="text-[10px] font-bold text-rose-400 block mt-0.5">
                                  🔴 Kolom Hilang
                                </span>
                              ) : isMappingConfirmed ? (
                                <span className="text-[10px] font-bold text-emerald-400 flex items-center justify-center gap-0.5 mt-0.5">
                                  <Check className="w-3 h-3" /> Siap
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-amber-400 block mt-0.5">
                                  🟡 Perlu Konfirmasi
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Action Buttons: Confirm Mapping & Sheet Inspector */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              onClick={() => setActiveInspectorFile(file)}
                              className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-cyan-400 font-medium py-1 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Preview Data Mentah (Sheet Inspector)</span>
                            </button>

                            <button
                              onClick={() => {
                                setActiveMappingModal({
                                  category: card.category,
                                  title: card.title,
                                  fileId: file.id,
                                  headers: file.headers,
                                  sampleRows: file.sampleRows,
                                });
                              }}
                              className="flex items-center gap-1.5 text-xs font-semibold py-1 px-3 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 transition-colors"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Lihat & Konfirmasi Mapping</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Card Footer Status */}
              <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                <span>
                  {isUploaded
                    ? `${files.length} file termuat · Header terdeteksi otomatis`
                    : 'Menunggu upload file Excel kantor'}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Auto Mapping Modal with live sample preview */}
      {activeMappingModal && (
        <AutoMappingModal
          category={activeMappingModal.category}
          categoryTitle={activeMappingModal.title}
          headers={activeMappingModal.headers}
          currentMappings={categoryMappings[activeMappingModal.category] || {}}
          sampleRows={activeMappingModal.sampleRows}
          onClose={() => setActiveMappingModal(null)}
          onSaveMappings={mappings => {
            onUpdateMappings(activeMappingModal.category, mappings);
            onConfirmMapping(activeMappingModal.category, activeMappingModal.fileId);
          }}
        />
      )}

      {/* Sheet Inspector Modal */}
      {activeInspectorFile && (
        <SheetInspectorModal
          file={activeInspectorFile}
          onClose={() => setActiveInspectorFile(null)}
          onSelectSheet={sheetName => {
            onSelectSheet(activeInspectorFile.category, activeInspectorFile.id, sheetName);
            setActiveInspectorFile(prev => prev ? { ...prev, selectedSheet: sheetName, sheet: sheetName } : null);
          }}
        />
      )}

      {/* Validation Reconciliation Modal */}
      {showValidationModal && (
        <ValidationReconciliationModal
          reconciliation={reconciliation}
          hasPrev={(uploadedFiles.previous_month || []).length > 0}
          hasCurr={(uploadedFiles.current_month || []).length > 0}
          hasTarget={(uploadedFiles.target_salesman || []).length > 0}
          hasMaster={(uploadedFiles.master_cb || []).length > 0}
          onClose={() => setShowValidationModal(false)}
        />
      )}

      {/* Modal Ubah Periode */}
      {editingPeriodCategory && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-100 font-mono flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                <span>Ubah Label Periode Database</span>
              </h3>
              <button
                onClick={() => setEditingPeriodCategory(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-slate-400">
                Pilih atau ketik label periode untuk <strong className="text-white">{editingPeriodCategory === 'previous_month' ? 'Database Bulan Lalu' : 'Database Bulan Ini'}</strong>:
              </p>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">Label Periode:</label>
                <input
                  type="text"
                  value={customPeriodText}
                  onChange={(e) => setCustomPeriodText(e.target.value.toUpperCase())}
                  placeholder="Contoh: OKTOBER 2026 atau SEPTEMBER 2026"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <span className="text-[11px] text-slate-400 block mb-1.5 font-semibold">Pilihan Cepat:</span>
                <div className="grid grid-cols-2 gap-2">
                  {['SEPTEMBER 2026', 'OKTOBER 2026', 'NOVEMBER 2026', 'AGUSTUS 2026'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCustomPeriodText(preset)}
                      className={`px-2.5 py-1.5 rounded-lg border text-left font-mono text-[11px] transition-colors ${
                        customPeriodText === preset
                          ? 'bg-cyan-600 text-white border-cyan-500'
                          : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setEditingPeriodCategory(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onUpdatePeriodLabel && customPeriodText.trim()) {
                    onUpdatePeriodLabel(editingPeriodCategory, customPeriodText.trim());
                  }
                  setEditingPeriodCategory(null);
                }}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-slate-950 shadow-lg"
              >
                Terapkan Periode
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
