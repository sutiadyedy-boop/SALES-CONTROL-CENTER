import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  ArrowRight,
  Store,
  LayoutDashboard,
  Target,
  TrendingUp,
  Zap,
  BarChart3,
  Activity,
  MapPin,
  CalendarClock,
  AlertOctagon,
  Sparkles,
  Users,
  Lightbulb,
  ClipboardCheck,
  Cpu,
  Award,
  FileText,
  Database,
  SlidersHorizontal,
  ShieldCheck,
  FileCheck2,
  GitBranch,
  Table,
  History,
  Settings,
  Image as ImageIcon,
  UserCheck,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { MasterOutletRecord, TransactionRecord, UserProfile } from '../../types/database';
import { formatRupiah } from '../../services/smartInsightEngine';

export interface SearchableTabItem {
  id: string;
  label: string;
  category: 'Analytics & BI' | 'Database & ETL' | 'Admin';
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const SEARCHABLE_TABS: SearchableTabItem[] = [
  {
    id: 'dashboard',
    label: 'Control Tower Dashboard',
    category: 'Analytics & BI',
    keywords: ['home', 'beranda', 'utama', 'kpi', 'speedometer', 'peta', 'grafik', 'summary'],
    icon: LayoutDashboard,
  },
  {
    id: 'target_realisasi',
    label: 'Target vs Realisasi',
    category: 'Analytics & BI',
    keywords: ['target', 'realisasi', 'achievement', 'gap', 'omset', 'pencapaian'],
    icon: Target,
  },
  {
    id: 'month_comparison',
    label: 'Monitoring BL Vs BI',
    category: 'Analytics & BI',
    keywords: ['bulan lalu', 'bulan ini', 'mom', 'growth', 'komparasi', 'perbandingan'],
    icon: TrendingUp,
  },
  {
    id: 'ro_monitoring',
    label: 'Monitoring RO Aktif',
    category: 'Analytics & BI',
    keywords: ['ro', 'repeat order', 'penetrasi', 'toko aktif', 'belum transaksi'],
    icon: Zap,
  },
  {
    id: 'ebp_monitoring',
    label: 'Monitoring EPB',
    category: 'Analytics & BI',
    keywords: ['epb', 'mark new', 'toko baru', 'edisi'],
    icon: BarChart3,
  },
  {
    id: 'monitoring_ec',
    label: 'Monitoring EC',
    category: 'Analytics & BI',
    keywords: ['ec', 'effective call', 'toko transaksi', 'pma', 'sales'],
    icon: Activity,
  },
  {
    id: 'mapping_coverage',
    label: 'Mapping CB Vs RO Industri',
    category: 'Analytics & BI',
    keywords: ['bps', 'sulsel', 'coverage', 'cb', 'kabupaten', 'kecamatan', 'peta', 'geo'],
    icon: MapPin,
  },
  {
    id: 'last_tx_over_7_days',
    label: 'List Toko Rentang Transaksi > 7 Hari',
    category: 'Analytics & BI',
    keywords: ['7 hari', 'rentang', 'terakhir', 'pasif', 'idle', 'lama tidak order'],
    icon: CalendarClock,
  },
  {
    id: 'drop_outlets',
    label: 'Drop Outlets',
    category: 'Analytics & BI',
    keywords: ['drop', 'hilang', 'berhenti', 'leakage', 'kebocoran'],
    icon: AlertOctagon,
  },
  {
    id: 'new_outlets',
    label: 'New Active Outlets',
    category: 'Analytics & BI',
    keywords: ['new', 'baru', 'aktif baru', 'noo'],
    icon: Sparkles,
  },
  {
    id: 'salesman_performance',
    label: 'Salesman Performance',
    category: 'Analytics & BI',
    keywords: ['salesman', 'ranking', 'sales', 'tim', 'kinerja'],
    icon: Users,
  },
  {
    id: 'smart_insight',
    label: 'Smart Insights',
    category: 'Analytics & BI',
    keywords: ['insight', 'analisa', 'rekomendasi', 'ringkasan'],
    icon: Sparkles,
  },
  {
    id: 'opportunity',
    label: 'Opportunity Intelligence',
    category: 'Analytics & BI',
    keywords: ['peluang', 'opportunity', 'potensi', 'radar'],
    icon: Lightbulb,
  },
  {
    id: 'action_monitoring',
    label: 'Action Monitoring',
    category: 'Analytics & BI',
    keywords: ['action', 'tindakan', 'todo', 'follow up', 'plan'],
    icon: ClipboardCheck,
  },
  {
    id: 'decision_center',
    label: 'AI Decision Center',
    category: 'Analytics & BI',
    keywords: ['decision', 'keputusan', 'audit'],
    icon: Cpu,
  },
  {
    id: 'next_best_action',
    label: 'Next Best Action',
    category: 'Analytics & BI',
    keywords: ['nba', 'next', 'prioritas'],
    icon: Zap,
  },
  {
    id: 'performance_learning',
    label: 'Performance & Learning',
    category: 'Analytics & BI',
    keywords: ['learning', 'evaluasi', 'hasil'],
    icon: Award,
  },
  {
    id: 'reports',
    label: 'Reports & Export',
    category: 'Analytics & BI',
    keywords: ['report', 'laporan', 'eksekutif', 'export', 'excel', 'csv', 'pdf'],
    icon: FileText,
  },
  {
    id: 'database',
    label: 'Upload Database',
    category: 'Database & ETL',
    keywords: ['upload', 'unggah', 'excel', 'file', 'xlsx', 'master cb', 'target'],
    icon: Database,
  },
  {
    id: 'mapping',
    label: 'Auto Column Mapping',
    category: 'Database & ETL',
    keywords: ['mapping', 'kolom', 'header'],
    icon: SlidersHorizontal,
  },
  {
    id: 'validation',
    label: 'Data Validation',
    category: 'Database & ETL',
    keywords: ['validasi', 'error', 'cek data'],
    icon: ShieldCheck,
  },
  {
    id: 'reconciliation',
    label: 'Reconciliation Report',
    category: 'Database & ETL',
    keywords: ['rekonsiliasi', 'match', 'cocok'],
    icon: FileCheck2,
  },
  {
    id: 'version',
    label: 'Version Control & Dedup',
    category: 'Database & ETL',
    keywords: ['dedup', 'duplikat', 'versi'],
    icon: GitBranch,
  },
  {
    id: 'inspector',
    label: 'Raw Data Inspector',
    category: 'Database & ETL',
    keywords: ['raw', 'inspector', 'tabel', 'mentah'],
    icon: Table,
  },
  {
    id: 'session',
    label: 'Upload Session & Logs',
    category: 'Database & ETL',
    keywords: ['session', 'log', 'riwayat'],
    icon: History,
  },
  {
    id: 'settings',
    label: 'Settings & Rules',
    category: 'Admin',
    keywords: ['setting', 'pengaturan', 'aturan', 'periode', 'rule'],
    icon: Settings,
    adminOnly: true,
  },
  {
    id: 'logo_management',
    label: 'Logo Management',
    category: 'Admin',
    keywords: ['logo', 'gambar', 'brand'],
    icon: ImageIcon,
    adminOnly: true,
  },
  {
    id: 'users',
    label: 'User Management',
    category: 'Admin',
    keywords: ['user', 'pengguna', 'akun', 'role', 'admin'],
    icon: UserCheck,
    adminOnly: true,
  },
];

interface IndexedOutlet {
  outletId: string;
  outletName: string;
  salesmanId: string;
  salesmanName: string;
  area: string;
  rayon: string;
  depo: string;
  cabang: string;
  pma: string;
  kecamatan: string;
  kabupaten: string;
  address: string;
  channel: string;
  isActive: boolean;
  statusCurrentMonth: string;
  salesCurrent: number;
  salesPrevious: number;
  lastTransactionDate?: string;
  txStatus: 'Transaksi' | 'New Active' | 'Drop' | 'Belum Order' | 'Non-Aktif';
  searchBlob: string;
}

type SearchResultEntry =
  | { kind: 'tab'; tab: SearchableTabItem }
  | { kind: 'outlet'; outlet: IndexedOutlet };

interface HeaderGlobalSearchProps {
  currentTab: string;
  userProfile: UserProfile;
  masterOutlets: MasterOutletRecord[];
  currTransactions: TransactionRecord[];
  prevTransactions: TransactionRecord[];
  previousMonthLabel?: string;
  currentMonthLabel?: string;
  onSelectTab: (tabId: string) => void;
  onApplyOutletFilter?: (outletId: string, targetTab: string) => void;
}

export function HeaderGlobalSearch({
  currentTab,
  userProfile,
  masterOutlets,
  currTransactions,
  prevTransactions,
  previousMonthLabel = 'Bulan Lalu',
  currentMonthLabel = 'Bulan Ini',
  onSelectTab,
  onApplyOutletFilter,
}: HeaderGlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [inspectedOutlet, setInspectedOutlet] = useState<IndexedOutlet | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Available tabs based on user role
  const allowedTabs = useMemo(() => {
    return SEARCHABLE_TABS.filter((t) => !t.adminOnly || userProfile.role === 'ADMIN');
  }, [userProfile.role]);

  // Build real unified outlet index from Master CB + Transactions
  const indexedOutlets = useMemo<IndexedOutlet[]>(() => {
    const currByOutlet = new Map<
      string,
      {
        sales: number;
        lastDate?: string;
        salesmanId: string;
        salesmanName: string;
        outletName: string;
        area?: string;
        rayon?: string;
        depo?: string;
        cabang?: string;
        pma?: string;
        channel?: string;
      }
    >();
    const prevByOutlet = new Map<
      string,
      {
        sales: number;
        lastDate?: string;
        salesmanId: string;
        salesmanName: string;
        outletName: string;
        area?: string;
        rayon?: string;
        depo?: string;
        cabang?: string;
        pma?: string;
        channel?: string;
      }
    >();

    for (const t of currTransactions) {
      if (t.salesValue <= 0) continue;
      const existing = currByOutlet.get(t.outletId);
      if (!existing) {
        currByOutlet.set(t.outletId, {
          sales: t.salesValue,
          lastDate: t.transactionDate,
          salesmanId: t.salesmanId,
          salesmanName: t.salesmanName,
          outletName: t.outletName,
          area: t.area,
          rayon: t.rayon,
          depo: t.depo,
          cabang: t.cabang,
          pma: t.pma,
          channel: t.channel,
        });
      } else {
        existing.sales += t.salesValue;
        if (t.transactionDate && (!existing.lastDate || t.transactionDate > existing.lastDate)) {
          existing.lastDate = t.transactionDate;
        }
      }
    }

    for (const t of prevTransactions) {
      if (t.salesValue <= 0) continue;
      const existing = prevByOutlet.get(t.outletId);
      if (!existing) {
        prevByOutlet.set(t.outletId, {
          sales: t.salesValue,
          lastDate: t.transactionDate,
          salesmanId: t.salesmanId,
          salesmanName: t.salesmanName,
          outletName: t.outletName,
          area: t.area,
          rayon: t.rayon,
          depo: t.depo,
          cabang: t.cabang,
          pma: t.pma,
          channel: t.channel,
        });
      } else {
        existing.sales += t.salesValue;
        if (t.transactionDate && (!existing.lastDate || t.transactionDate > existing.lastDate)) {
          existing.lastDate = t.transactionDate;
        }
      }
    }

    const result: IndexedOutlet[] = [];
    const seenIds = new Set<string>();

    const buildEntry = (
      outletId: string,
      outletName: string,
      salesmanId: string,
      salesmanName: string,
      area: string,
      rayon: string,
      depo: string,
      cabang: string,
      pma: string,
      kecamatan: string,
      kabupaten: string,
      address: string,
      channel: string,
      isActive: boolean,
      statusCurrentMonth: string
    ): IndexedOutlet => {
      const curr = currByOutlet.get(outletId);
      const prev = prevByOutlet.get(outletId);
      const salesCurrent = curr ? curr.sales : 0;
      const salesPrevious = prev ? prev.sales : 0;

      let txStatus: IndexedOutlet['txStatus'];
      if (!isActive && salesCurrent === 0 && salesPrevious === 0) {
        txStatus = 'Non-Aktif';
      } else if (salesPrevious > 0 && salesCurrent === 0) {
        txStatus = 'Drop';
      } else if (salesPrevious === 0 && salesCurrent > 0) {
        txStatus = 'New Active';
      } else if (salesCurrent > 0) {
        txStatus = 'Transaksi';
      } else if (isActive) {
        txStatus = 'Belum Order';
      } else {
        txStatus = 'Non-Aktif';
      }

      const resolvedSalesman = salesmanName || curr?.salesmanName || prev?.salesmanName || salesmanId || '-';
      const resolvedArea = area || curr?.area || prev?.area || '';
      const resolvedRayon = rayon || curr?.rayon || prev?.rayon || '';
      const resolvedDepo = depo || curr?.depo || prev?.depo || '';
      const resolvedCabang = cabang || curr?.cabang || prev?.cabang || '';
      const resolvedPma = pma || curr?.pma || prev?.pma || '';

      const searchBlob = [
        outletId,
        outletName,
        salesmanId,
        resolvedSalesman,
        resolvedArea,
        resolvedRayon,
        resolvedDepo,
        resolvedCabang,
        resolvedPma,
        kecamatan,
        kabupaten,
        address,
        channel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return {
        outletId,
        outletName: outletName || outletId,
        salesmanId: salesmanId || curr?.salesmanId || prev?.salesmanId || '-',
        salesmanName: resolvedSalesman,
        area: resolvedArea,
        rayon: resolvedRayon,
        depo: resolvedDepo,
        cabang: resolvedCabang,
        pma: resolvedPma,
        kecamatan,
        kabupaten,
        address,
        channel: channel || curr?.channel || prev?.channel || '-',
        isActive,
        statusCurrentMonth,
        salesCurrent,
        salesPrevious,
        lastTransactionDate: curr?.lastDate || prev?.lastDate,
        txStatus,
        searchBlob,
      };
    };

    for (const m of masterOutlets) {
      if (seenIds.has(m.outletId)) continue;
      seenIds.add(m.outletId);
      result.push(
        buildEntry(
          m.outletId,
          m.outletName,
          m.salesmanId,
          m.salesmanName || '',
          m.area || '',
          m.rayon || '',
          m.depo || '',
          m.cabang || '',
          m.pma || '',
          m.kecamatan || '',
          m.kabupaten || m.kota || '',
          m.address || '',
          m.channel || '',
          m.isActive,
          m.statusCurrentMonth || (m.isActive ? 'OK' : 'NON-AKTIF')
        )
      );
    }

    for (const [id, curr] of currByOutlet.entries()) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      result.push(
        buildEntry(
          id,
          curr.outletName,
          curr.salesmanId,
          curr.salesmanName,
          curr.area || '',
          curr.rayon || '',
          curr.depo || '',
          curr.cabang || '',
          curr.pma || '',
          '',
          '',
          '',
          curr.channel || '',
          true,
          'OK'
        )
      );
    }

    for (const [id, prev] of prevByOutlet.entries()) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      result.push(
        buildEntry(
          id,
          prev.outletName,
          prev.salesmanId,
          prev.salesmanName,
          prev.area || '',
          prev.rayon || '',
          prev.depo || '',
          prev.cabang || '',
          prev.pma || '',
          '',
          '',
          '',
          prev.channel || '',
          true,
          'OK'
        )
      );
    }

    // Sort higher current sales first so top active outlets appear promptly
    result.sort((a, b) => b.salesCurrent - a.salesCurrent || b.salesPrevious - a.salesPrevious);
    return result;
  }, [masterOutlets, currTransactions, prevTransactions]);

  // Filter tabs & outlets based on query
  const { matchedTabs, matchedOutlets, flatResults } = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (!q) {
      const popularIds = [
        'dashboard',
        'target_realisasi',
        'ro_monitoring',
        'monitoring_ec',
        'mapping_coverage',
        'database',
      ];
      const quickTabs = allowedTabs.filter((t) => popularIds.includes(t.id));
      const flat: SearchResultEntry[] = quickTabs.map((tab) => ({ kind: 'tab', tab }));
      return { matchedTabs: quickTabs, matchedOutlets: [] as IndexedOutlet[], flatResults: flat };
    }

    const tokens = q.split(/\s+/).filter(Boolean);

    const tabs = allowedTabs
      .filter((t) => {
        const hay = `${t.label} ${t.id} ${t.category} ${t.keywords.join(' ')}`.toLowerCase();
        return tokens.every((tk) => hay.includes(tk));
      })
      .slice(0, 6);

    const outlets: IndexedOutlet[] = [];
    for (const o of indexedOutlets) {
      if (tokens.every((tk) => o.searchBlob.includes(tk))) {
        outlets.push(o);
        if (outlets.length >= 10) break;
      }
    }

    const flat: SearchResultEntry[] = [
      ...tabs.map((tab): SearchResultEntry => ({ kind: 'tab', tab })),
      ...outlets.map((outlet): SearchResultEntry => ({ kind: 'outlet', outlet })),
    ];

    return { matchedTabs: tabs, matchedOutlets: outlets, flatResults: flat };
  }, [query, allowedTabs, indexedOutlets]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen(true);
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  // Outside click closes dropdown
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, []);

  const handleSelectEntry = (entry: SearchResultEntry) => {
    if (entry.kind === 'tab') {
      onSelectTab(entry.tab.id);
      setIsOpen(false);
      setQuery('');
      inputRef.current?.blur();
    } else {
      setInspectedOutlet(entry.outlet);
      setIsOpen(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
      }
      return;
    }

    if (flatResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatResults.length) % flatResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatResults[activeIndex] || flatResults[0];
      if (target) handleSelectEntry(target);
    }
  };

  const handleCopyOutletId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard fallback unavailable in restricted frames
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative flex-1 max-w-md mx-2 lg:mx-4">
        {/* Search Input Box */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => {
              setIsOpen(true);
              setActiveIndex(0);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Cari menu tab atau outlet (kode / nama)..."
            aria-label="Pencarian cepat tab atau outlet"
            className="w-full pl-9 pr-16 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-900 focus:bg-slate-900 border border-slate-800 focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20 text-xs text-slate-100 placeholder:text-slate-500 outline-none transition-all"
          />

          <div className="absolute right-2.5 flex items-center gap-1">
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                title="Bersihkan pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-950 border border-slate-800 rounded">
                Ctrl+K
              </kbd>
            )}
          </div>
        </div>

        {/* Instant Results Dropdown */}
        {isOpen && (
          <div className="absolute left-0 right-0 mt-2 bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden z-50 max-h-[72vh] flex flex-col">
            <div className="overflow-y-auto divide-y divide-slate-800/80">
              {/* Section 1: Navigation Tabs */}
              {matchedTabs.length > 0 && (
                <div className="p-2">
                  <div className="px-2.5 py-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>{query.trim() ? 'Navigasi Tab' : 'Akses Cepat Menu'}</span>
                    <span className="text-slate-500 tabular-nums">{matchedTabs.length} menu</span>
                  </div>

                  <div className="space-y-0.5">
                    {matchedTabs.map((tab, idx) => {
                      const Icon = tab.icon;
                      const isActiveSelection = activeIndex === idx;
                      const isCurrentPage = currentTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleSelectEntry({ kind: 'tab', tab })}
                          className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                            isActiveSelection
                              ? 'bg-cyan-500/15 text-cyan-200'
                              : 'hover:bg-slate-800/70 text-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActiveSelection || isCurrentPage ? 'text-cyan-400' : 'text-slate-400'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">{tab.label}</div>
                              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                <span>{tab.category}</span>
                                {isCurrentPage && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-cyan-400 font-medium">Sedang dibuka</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section 2: Outlet Search Results */}
              {query.trim() ? (
                <div className="p-2">
                  <div className="px-2.5 py-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>Hasil Pencarian Outlet</span>
                    <span className="text-slate-500 tabular-nums">
                      {indexedOutlets.length.toLocaleString('id-ID')} outlet terindeks
                    </span>
                  </div>

                  {matchedOutlets.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-slate-400 text-center">
                      {indexedOutlets.length === 0
                        ? 'Belum ada data outlet yang dimuat pada sesi ini.'
                        : `Tidak ditemukan outlet yang cocok dengan "${query}".`}
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      {matchedOutlets.map((outlet, oIdx) => {
                        const globalIdx = matchedTabs.length + oIdx;
                        const isActiveSelection = activeIndex === globalIdx;
                        const locationMeta = [
                          outlet.kecamatan || outlet.kabupaten,
                          outlet.area || outlet.rayon || outlet.depo,
                          outlet.salesmanName,
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <button
                            key={outlet.outletId}
                            type="button"
                            onMouseEnter={() => setActiveIndex(globalIdx)}
                            onClick={() => handleSelectEntry({ kind: 'outlet', outlet })}
                            className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isActiveSelection
                                ? 'bg-cyan-500/15 text-slate-100'
                                : 'hover:bg-slate-800/70 text-slate-200'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <Store className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-100 truncate">
                                  {outlet.outletName}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  <span className="font-mono text-slate-300">{outlet.outletId}</span>
                                  {locationMeta && (
                                    <>
                                      <span className="mx-1.5" aria-hidden="true">·</span>
                                      <span>{locationMeta}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-xs font-mono font-bold text-slate-100 tabular-nums">
                                {formatRupiah(outlet.salesCurrent)}
                              </div>
                              <div
                                className={`text-[10px] font-mono ${
                                  outlet.txStatus === 'Transaksi'
                                    ? 'text-emerald-400'
                                    : outlet.txStatus === 'New Active'
                                    ? 'text-cyan-400'
                                    : outlet.txStatus === 'Drop'
                                    ? 'text-rose-400'
                                    : outlet.txStatus === 'Belum Order'
                                    ? 'text-amber-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {outlet.txStatus}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-4 py-2.5 bg-slate-950/60 text-[11px] text-slate-400 flex items-center justify-between gap-2">
                  <span>
                    Ketik nama tab, kode outlet, nama toko, kecamatan, atau salesman untuk hasil instan.
                  </span>
                  <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                    {indexedOutlets.length.toLocaleString('id-ID')} outlet
                  </span>
                </div>
              )}

              {query.trim() && matchedTabs.length === 0 && matchedOutlets.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-400">
                  Tidak ada menu atau outlet yang cocok untuk pencarian "{query}".
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Instant Outlet Detail Modal */}
      {inspectedOutlet && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectedOutlet(null)}
        >
          <div
            className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
              <div className="min-w-0">
                <div className="text-xs text-slate-400 flex items-center gap-2">
                  <span>Detail Outlet</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-cyan-400">{inspectedOutlet.outletId}</span>
                  <button
                    type="button"
                    onClick={() => handleCopyOutletId(inspectedOutlet.outletId)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 cursor-pointer"
                    title="Salin kode outlet"
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-400">Tersalin</span>
                      </>
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
                <h3 className="text-base font-bold text-slate-100 mt-1 break-words">
                  {inspectedOutlet.outletName}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setInspectedOutlet(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                title="Tutup detail outlet"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Financial & Status Telemetry */}
            <div className="grid grid-cols-3 gap-4 py-1 border-b border-slate-800 pb-4">
              <div>
                <div className="text-[11px] text-slate-400">Omset {previousMonthLabel}</div>
                <div className="text-sm font-mono font-bold text-slate-200 mt-1 tabular-nums">
                  {formatRupiah(inspectedOutlet.salesPrevious)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Omset {currentMonthLabel}</div>
                <div className="text-sm font-mono font-bold text-cyan-300 mt-1 tabular-nums">
                  {formatRupiah(inspectedOutlet.salesCurrent)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Status Transaksi</div>
                <div
                  className={`text-sm font-mono font-bold mt-1 ${
                    inspectedOutlet.txStatus === 'Transaksi'
                      ? 'text-emerald-400'
                      : inspectedOutlet.txStatus === 'New Active'
                      ? 'text-cyan-400'
                      : inspectedOutlet.txStatus === 'Drop'
                      ? 'text-rose-400'
                      : inspectedOutlet.txStatus === 'Belum Order'
                      ? 'text-amber-400'
                      : 'text-slate-400'
                  }`}
                >
                  {inspectedOutlet.txStatus}
                </div>
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Salesman PIC</div>
                <div className="text-slate-200 font-medium mt-0.5">
                  {inspectedOutlet.salesmanName}
                  <span className="text-slate-500 font-mono ml-1.5">
                    ({inspectedOutlet.salesmanId})
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Channel &amp; Status Master</div>
                <div className="text-slate-200 font-medium mt-0.5">
                  {inspectedOutlet.channel} · {inspectedOutlet.statusCurrentMonth}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Area / Rayon / Depo</div>
                <div className="text-slate-200 font-medium mt-0.5">
                  {[
                    inspectedOutlet.area,
                    inspectedOutlet.rayon,
                    inspectedOutlet.depo || inspectedOutlet.cabang,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '-'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Kecamatan / Kab-Kota</div>
                <div className="text-slate-200 font-medium mt-0.5">
                  {[inspectedOutlet.kecamatan, inspectedOutlet.kabupaten]
                    .filter(Boolean)
                    .join(', ') || '-'}
                </div>
              </div>
              {inspectedOutlet.address && (
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500">Alamat</div>
                  <div className="text-slate-300 mt-0.5">{inspectedOutlet.address}</div>
                </div>
              )}
              {inspectedOutlet.lastTransactionDate && (
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500">Transaksi Terakhir Tercatat</div>
                  <div className="text-slate-200 font-mono mt-0.5">
                    {inspectedOutlet.lastTransactionDate}
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-end gap-2">
              {onApplyOutletFilter && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyOutletFilter(inspectedOutlet.outletId, 'ro_monitoring');
                      setInspectedOutlet(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Filter di Monitoring RO</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyOutletFilter(inspectedOutlet.outletId, 'dashboard');
                      setInspectedOutlet(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Filter di Dashboard</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
