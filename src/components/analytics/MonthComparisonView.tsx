import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  TrendingUp, 
  TrendingDown,
  ArrowUpRight, 
  ArrowDownRight, 
  Minus,
  Calendar, 
  DollarSign, 
  BarChart3,
  Store,
  ShoppingBag,
  Filter,
  CalendarRange,
  Search,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Boxes,
  Users,
  Building2,
  Tag,
  ArrowRight,
  Info,
  X,
  Layers,
  ChevronDown,
  Check,
  CheckSquare,
  Square
} from 'lucide-react';
import { CalculationResult, SalesmanPerformanceItem, GlobalFilterState } from '../../types/analytics';
import { AppSettings, MasterOutletRecord, TransactionRecord } from '../../types/database';
import { formatPercent, formatRupiah } from '../../services/smartInsightEngine';
import { DataTable, ColumnDef } from '../common/DataTable';
import { EmptyState } from '../common/EmptyState';
import { CaptureJpgButton } from '../common/CaptureJpgButton';
import { parseYearMonthFromDate, INDONESIAN_MONTHS } from '../../services/periodDetectionService';
import { FiveWOneHAnalysisCard } from './FiveWOneHAnalysisCard';
import { generateMonthComparison5W } from '../../services/fiveWOneHEngine';

interface MonthComparisonViewProps {
  calculation: CalculationResult | null;
  settings: AppSettings;
  prevTransactions?: TransactionRecord[];
  currTransactions?: TransactionRecord[];
  masterOutlets?: MasterOutletRecord[];
  filters?: GlobalFilterState;
  onFilterChange?: (filters: GlobalFilterState) => void;
  onNavigateToUpload: () => void;
  onLoadSampleData: () => void;
  onUpdatePeriodLabel?: (category: 'previous_month' | 'current_month', label: string) => void;
}

// Helpers
function formatNumber(num: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(num));
}

function getTxDay(dateVal?: any): number | null {
  if (dateVal === null || dateVal === undefined || dateVal === '') return null;

  // 1. If it's a JavaScript Date object (e.g. from SheetJS cellDates: true)
  if (dateVal instanceof Date) {
    if (isNaN(dateVal.getTime())) return null;
    // Add 12 hours (midday) to prevent UTC-offset corruption in positive timezones (WIB/WITA)
    const midday = new Date(dateVal.getTime() + 12 * 3600 * 1000);
    const d = midday.getUTCDate();
    return d >= 1 && d <= 31 ? d : null;
  }

  // 2. Direct day number or Excel serial number
  const num = typeof dateVal === 'number' ? dateVal : parseFloat(String(dateVal).trim());
  if (!isNaN(num)) {
    const strVal = String(dateVal).trim();
    // Direct day of month e.g. 1..31 or "1".."31"
    if (num >= 1 && num <= 31 && strVal.length <= 2) {
      return Math.round(num);
    }
    // Excel serial number e.g. 46299
    if (num > 30000 && num < 60000) {
      const utcMs = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(utcMs).getUTCDate();
      return d >= 1 && d <= 31 ? d : null;
    }
  }

  const str = String(dateVal).trim();
  if (!str) return null;

  // 3. YYYY-MM-DD or YYYY/MM/DD (with optional timestamp)
  const isoMatch = str.match(/^\d{4}[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (isoMatch) {
    const d = parseInt(isoMatch[2], 10);
    return d >= 1 && d <= 31 ? d : null;
  }

  // 4. DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY or DD-MM-YY
  const ddmmyyyy = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})/);
  if (ddmmyyyy) {
    const d = parseInt(ddmmyyyy[1], 10);
    return d >= 1 && d <= 31 ? d : null;
  }

  // 5. Text date e.g. "04-OKT-2026", "4 Oktober 2026", "04 OKT 26"
  const textDayMatch = str.match(/^(\d{1,2})[\s\-_]/);
  if (textDayMatch) {
    const d = parseInt(textDayMatch[1], 10);
    return d >= 1 && d <= 31 ? d : null;
  }

  return null;
}

const DEFAULT_ECERAN_KEYWORDS = ['ECERAN', 'KIOS', 'MINIMARKET', 'GENERAL TRADE', 'WARUNG', 'TOKO', 'RETAIL', 'TRADISIONAL'];
const NON_ECERAN_KEYWORDS = ['GROSIR BESAR', 'SEMI GROSIR', 'DISTRIBUTOR', 'SUPERMARKET', 'HYPERMARKET', 'MODERN TRADE'];

function isLikelyEceran(channel?: string): boolean {
  if (!channel) return true;
  const upper = channel.toUpperCase();
  for (const non of NON_ECERAN_KEYWORDS) {
    if (upper.includes(non)) return false;
  }
  for (const ec of DEFAULT_ECERAN_KEYWORDS) {
    if (upper.includes(ec)) return true;
  }
  return false;
}

function matchesFilter(val: string | undefined, filterVal: string | string[] | undefined): boolean {
  if (!filterVal || filterVal === 'ALL') return true;
  if (Array.isArray(filterVal)) {
    if (filterVal.length === 0 || filterVal.includes('ALL')) return true;
    return val ? filterVal.includes(val) : false;
  }
  return val === filterVal;
}

interface MultiSelectOption {
  id: string;
  label: string;
  subLabel?: string;
  count?: number;
}

interface MultiSelectFilterMenuProps {
  label: string;
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  accentColor?: 'cyan' | 'amber' | 'indigo' | 'emerald';
  placeholder?: string;
}

function MultiSelectFilterMenu({
  label,
  options,
  selectedValues,
  onChange,
  accentColor = 'cyan',
  placeholder = 'Semua',
}: MultiSelectFilterMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const isAllSelected = selectedValues.length === 0 || selectedValues.length === options.length;
  const isFiltered = !isAllSelected;

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    const q = search.toLowerCase();
    return options.filter(o => o.label.toLowerCase().includes(q) || (o.subLabel && o.subLabel.toLowerCase().includes(q)));
  }, [options, search]);

  const toggleOption = (id: string) => {
    if (isAllSelected) {
      const allIds = options.map(o => o.id);
      onChange(allIds.filter(item => item !== id));
    } else {
      if (selectedValues.includes(id)) {
        const next = selectedValues.filter(item => item !== id);
        onChange(next);
      } else {
        const next = [...selectedValues, id];
        if (next.length === options.length) {
          onChange([]);
        } else {
          onChange(next);
        }
      }
    }
  };

  const selectOnlyOption = (id: string) => {
    onChange([id]);
  };

  const selectAll = () => {
    onChange([]);
  };

  const activeColorClasses = {
    cyan: 'border-cyan-500 bg-cyan-950/25 text-cyan-200 ring-1 ring-cyan-500/30',
    amber: 'border-amber-500 bg-amber-950/25 text-amber-200 ring-1 ring-amber-500/30',
    indigo: 'border-indigo-500 bg-indigo-950/25 text-indigo-200 ring-1 ring-indigo-500/30',
    emerald: 'border-emerald-500 bg-emerald-950/25 text-emerald-200 ring-1 ring-emerald-500/30',
  }[accentColor];

  const badgeColorClasses = {
    cyan: 'bg-cyan-950 text-cyan-300 border-cyan-800/60',
    amber: 'bg-amber-950 text-amber-300 border-amber-800/60',
    indigo: 'bg-indigo-950 text-indigo-300 border-indigo-800/60',
    emerald: 'bg-emerald-950 text-emerald-300 border-emerald-800/60',
  }[accentColor];

  const checkboxAccent = {
    cyan: 'accent-cyan-400',
    amber: 'accent-amber-400',
    indigo: 'accent-indigo-400',
    emerald: 'accent-emerald-400',
  }[accentColor];

  const displayText = useMemo(() => {
    if (isAllSelected) {
      return `${placeholder} (${options.length})`;
    }
    if (selectedValues.length === 1) {
      const match = options.find(o => o.id === selectedValues[0]);
      return match ? match.label : selectedValues[0];
    }
    const sampleNames = selectedValues.slice(0, 2).map(id => options.find(o => o.id === id)?.label || id).join(', ');
    return `${selectedValues.length} Dipilih (${sampleNames}${selectedValues.length > 2 ? '...' : ''})`;
  }, [isAllSelected, placeholder, options, selectedValues]);

  return (
    <div className="space-y-1 relative" ref={containerRef}>
      <label className="text-[11px] font-semibold text-slate-300 flex items-center justify-between">
        <span className="truncate">{label}:</span>
        {isFiltered && (
          <button
            type="button"
            onClick={selectAll}
            className={`text-[10px] hover:underline font-semibold transition-colors cursor-pointer ${
              accentColor === 'amber' ? 'text-amber-400' : 'text-cyan-400'
            }`}
          >
            Reset
          </button>
        )}
      </label>

      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`w-full bg-slate-950 border rounded-xl px-2.5 py-1.5 text-xs text-left flex items-center justify-between transition-all focus:outline-none cursor-pointer ${
          isFiltered ? activeColorClasses : 'border-slate-800 text-slate-200 hover:border-slate-700'
        }`}
      >
        <span className="truncate font-medium flex-1 mr-1">{displayText}</span>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {isFiltered && (
            <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded border font-bold ${badgeColorClasses}`}>
              {selectedValues.length}
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div className="absolute top-full left-0 z-50 mt-1 w-full min-w-[240px] max-w-[340px] bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl p-2.5 space-y-2 animate-in fade-in zoom-in-95">
          {/* Header Actions */}
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800 text-[11px]">
            <span className="font-semibold text-slate-300">
              {isAllSelected ? `Semua (${options.length}) Dipilih` : `${selectedValues.length} dari ${options.length} Dipilih`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="text-[10px] text-cyan-400 hover:text-cyan-300 hover:underline font-medium cursor-pointer"
              >
                Pilih Semua
              </button>
              <span className="text-slate-600">|</span>
              <button
                type="button"
                onClick={() => onChange(options.length > 0 ? [options[0].id] : [])}
                className="text-[10px] text-slate-400 hover:text-white hover:underline cursor-pointer"
                title="Pilih hanya 1 pertama"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Search box if > 5 options */}
          {options.length > 5 && (
            <div className="relative">
              <input
                type="text"
                placeholder="Cari..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-7 pr-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
              <Search className="w-3 h-3 text-slate-500 absolute left-2 top-2" />
            </div>
          )}

          {/* Options Checklist */}
          <div className="max-h-56 overflow-y-auto space-y-1 py-0.5 pr-0.5 custom-scrollbar">
            {filteredOptions.length === 0 ? (
              <div className="text-center py-3 text-xs text-slate-500">Tidak ada pilihan yang cocok</div>
            ) : (
              filteredOptions.map(opt => {
                const isChecked = isAllSelected || selectedValues.includes(opt.id);
                return (
                  <div
                    key={opt.id}
                    onClick={() => toggleOption(opt.id)}
                    className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer select-none transition-colors group ${
                      isChecked ? 'bg-slate-800/80 text-white' : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        readOnly
                        className={`w-3.5 h-3.5 rounded border-slate-700 bg-slate-950 focus:ring-0 cursor-pointer pointer-events-none ${checkboxAccent}`}
                      />
                      <span className={`truncate ${isChecked ? 'font-medium' : ''}`}>
                        {opt.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectOnlyOption(opt.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 text-[10px] text-slate-400 hover:text-cyan-300 px-1 py-0.5 rounded hover:bg-slate-700 ml-1 transition-opacity whitespace-nowrap cursor-pointer"
                      title="Hanya pilih ini"
                    >
                      Hanya Ini
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function MonthComparisonView({
  calculation,
  settings,
  prevTransactions = [],
  currTransactions = [],
  masterOutlets = [],
  filters = {},
  onFilterChange,
  onNavigateToUpload,
  onLoadSampleData,
  onUpdatePeriodLabel,
}: MonthComparisonViewProps) {
  // If no data
  const hasData = calculation && (
    calculation.kpis.totalActualPrevious > 0 || 
    calculation.kpis.totalActualCurrent > 0 || 
    prevTransactions.length > 0 || 
    currTransactions.length > 0
  );

  // Period adjustment modal
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [modalPrevText, setModalPrevText] = useState('');
  const [modalCurrText, setModalCurrText] = useState('');

  if (!hasData) {
    return (
      <EmptyState
        title="DATA PERBANDINGAN BULAN BELUM TERSEDIA"
        description="Upload Database Bulan Lalu (Database 1) dan Database Bulan Ini (Database 2) untuk mengaktifkan komparasi Month-over-Month."
        onNavigateToUpload={onNavigateToUpload}
        onLoadSampleData={onLoadSampleData}
      />
    );
  }

  // Dynamically resolve comparison month labels from:
  // 1. Transaction records in prevTransactions / currTransactions (ground truth)
  // 2. Settings (sanitized from legacy 'AGUSTUS')
  // 3. Fallback defaults: SEPTEMBER 2026 vs OKTOBER 2026
  const prevLabel = useMemo(() => {
    if (prevTransactions && prevTransactions.length > 0) {
      const pLabel = prevTransactions[0]?.periodLabel;
      if (pLabel && !pLabel.toUpperCase().includes('AGUSTUS')) {
        return pLabel;
      }
      for (let i = 0; i < Math.min(prevTransactions.length, 50); i++) {
        const ym = parseYearMonthFromDate(prevTransactions[i]?.transactionDate);
        if (ym) {
          return `${INDONESIAN_MONTHS[ym.month - 1]} ${ym.year}`;
        }
      }
    }
    if (settings.previousMonthLabel && !settings.previousMonthLabel.toUpperCase().includes('AGUSTUS')) {
      return settings.previousMonthLabel;
    }
    return 'SEPTEMBER 2026';
  }, [prevTransactions, settings.previousMonthLabel]);

  const currLabel = useMemo(() => {
    if (currTransactions && currTransactions.length > 0) {
      const cLabel = currTransactions[0]?.periodLabel;
      if (cLabel && !cLabel.toUpperCase().includes('AGUSTUS')) {
        return cLabel;
      }
      for (let i = 0; i < Math.min(currTransactions.length, 50); i++) {
        const ym = parseYearMonthFromDate(currTransactions[i]?.transactionDate);
        if (ym) {
          return `${INDONESIAN_MONTHS[ym.month - 1]} ${ym.year}`;
        }
      }
    }
    if (settings.currentMonthLabel && !settings.currentMonthLabel.toUpperCase().includes('AGUSTUS') && settings.currentMonthLabel !== prevLabel) {
      return settings.currentMonthLabel;
    }
    return 'OKTOBER 2026';
  }, [currTransactions, settings.currentMonthLabel, prevLabel]);

  // Master outlet map for enrichment (channel, rayon, area, etc.)
  const masterMap = useMemo(() => {
    const map = new Map<string, MasterOutletRecord>();
    masterOutlets.forEach(m => {
      if (m.outletId) map.set(m.outletId, m);
    });
    return map;
  }, [masterOutlets]);

  // Detected max day of current month transactions (for Cut-off preset)
  const maxCurrDay = useMemo(() => {
    let max = 1;
    currTransactions.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d && d > max) max = d;
    });
    return max > 1 ? max : 24;
  }, [currTransactions]);

  // Detected max day of previous month transactions
  const maxPrevDay = useMemo(() => {
    let max = 1;
    prevTransactions.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d && d > max) max = d;
    });
    return max > 1 ? max : 31;
  }, [prevTransactions]);

  // 1. STATE: Pilihan Tanggal Perbandingan Harian Terpisah per Bulan (Bisa Pilih Lebih dari 1 Tanggal)
  const [prevSelectedDays, setPrevSelectedDays] = useState<number[]>(() => {
    const set = new Set<number>();
    prevTransactions.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) set.add(d);
    });
    if (set.size > 0) return Array.from(set).sort((a, b) => a - b);
    return Array.from({ length: 31 }, (_, i) => i + 1);
  });

  const [currSelectedDays, setCurrSelectedDays] = useState<number[]>(() => {
    const set = new Set<number>();
    currTransactions.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) set.add(d);
    });
    if (set.size > 0) return Array.from(set).sort((a, b) => a - b);
    return Array.from({ length: maxCurrDay }, (_, i) => i + 1);
  });

  // Range inputs for Bulan Lalu
  const [prevRangeStart, setPrevRangeStart] = useState<number>(1);
  const [prevRangeEnd, setPrevRangeEnd] = useState<number>(() => maxPrevDay);

  // Range inputs for Bulan Ini
  const [currRangeStart, setCurrRangeStart] = useState<number>(1);
  const [currRangeEnd, setCurrRangeEnd] = useState<number>(() => maxCurrDay);

  // Helper toggle day for previous month
  const togglePrevDay = (day: number) => {
    setPrevSelectedDays(prev => {
      if (prev.includes(day)) {
        if (prev.length <= 1) return prev; // keep at least 1
        return prev.filter(d => d !== day);
      } else {
        return [...prev, day].sort((a, b) => a - b);
      }
    });
  };

  // Helper toggle day for current month
  const toggleCurrDay = (day: number) => {
    setCurrSelectedDays(prev => {
      if (prev.includes(day)) {
        if (prev.length <= 1) return prev; // keep at least 1
        return prev.filter(d => d !== day);
      } else {
        return [...prev, day].sort((a, b) => a - b);
      }
    });
  };

  // Active Tab - Default: 'eceran' (Performa By Eceran - Kolom MARK NEW)
  const [activeTab, setActiveTab] = useState<'eceran' | 'outlet' | 'daily_trend' | 'salesman'>('eceran');

  // ========================================================
  // 1. STATE SINKRONISASI FILTER TERPADU (BERLAKU UNTUK 4 TAB)
  // ========================================================
  const [selectedSalesmen, setSelectedSalesmen] = useState<string[]>(() => {
    if (filters?.salesmanId) {
      return Array.isArray(filters.salesmanId) ? filters.salesmanId : [filters.salesmanId];
    }
    return [];
  });

  const [selectedOutletType, setSelectedOutletType] = useState<'ALL' | 'ECERAN' | 'NON_ECERAN'>('ALL');

  const [selectedChannels, setSelectedChannels] = useState<string[]>(() => {
    if (filters?.channel) {
      return Array.isArray(filters.channel) ? filters.channel : [filters.channel];
    }
    return [];
  });

  const [selectedMarkNewList, setSelectedMarkNewList] = useState<string[]>([]);

  const [selectedAreas, setSelectedAreas] = useState<string[]>(() => {
    if (filters?.area) {
      return Array.isArray(filters.area) ? filters.area : [filters.area];
    }
    return [];
  });

  const [selectedRayons, setSelectedRayons] = useState<string[]>(() => {
    if (filters?.rayon) {
      return Array.isArray(filters.rayon) ? filters.rayon : [filters.rayon];
    }
    return [];
  });

  const [selectedGrowthOmsetList, setSelectedGrowthOmsetList] = useState<string[]>([]);
  const [selectedGrowthEcList, setSelectedGrowthEcList] = useState<string[]>([]);

  const [searchFilter, setSearchFilter] = useState<string>(() => filters?.searchQuery || '');

  // Tab 2 (Outlet) Specific Status Filter
  const [outletStatusFilter, setOutletStatusFilter] = useState<'ALL' | 'GROWTH_UP' | 'GROWTH_DOWN' | 'DROP' | 'NEW_ACTIVE' | 'NOT_BUYING'>('ALL');

  // Sinkronkan jika filters prop dari parent berubah
  useEffect(() => {
    if (filters?.salesmanId !== undefined) {
      const val = Array.isArray(filters.salesmanId) ? filters.salesmanId : (filters.salesmanId === 'ALL' ? [] : [filters.salesmanId]);
      setSelectedSalesmen(val);
    }
    if (filters?.channel !== undefined) {
      const val = Array.isArray(filters.channel) ? filters.channel : (filters.channel === 'ALL' ? [] : [filters.channel]);
      setSelectedChannels(val);
    }
    if (filters?.area !== undefined) {
      const val = Array.isArray(filters.area) ? filters.area : (filters.area === 'ALL' ? [] : [filters.area]);
      setSelectedAreas(val);
    }
    if (filters?.rayon !== undefined) {
      const val = Array.isArray(filters.rayon) ? filters.rayon : (filters.rayon === 'ALL' ? [] : [filters.rayon]);
      setSelectedRayons(val);
    }
    if (filters?.searchQuery !== undefined) {
      setSearchFilter(filters.searchQuery);
    }
  }, [filters]);

  const handleSalesmenChange = (slsIds: string[]) => {
    setSelectedSalesmen(slsIds);
    if (onFilterChange) {
      onFilterChange({
        ...filters,
        salesmanId: slsIds.length === 0 ? undefined : slsIds,
      });
    }
  };

  const handleChannelsChange = (chns: string[]) => {
    setSelectedChannels(chns);
    if (onFilterChange) {
      onFilterChange({
        ...filters,
        channel: chns.length === 0 ? undefined : chns,
      });
    }
  };

  const handleAreasChange = (areas: string[]) => {
    setSelectedAreas(areas);
    if (onFilterChange) {
      onFilterChange({
        ...filters,
        area: areas.length === 0 ? undefined : areas,
      });
    }
  };

  const handleRayonsChange = (rayons: string[]) => {
    setSelectedRayons(rayons);
    if (onFilterChange) {
      onFilterChange({
        ...filters,
        rayon: rayons.length === 0 ? undefined : rayons,
      });
    }
  };

  const handleResetAllFilters = () => {
    setSelectedSalesmen([]);
    setSelectedOutletType('ALL');
    setSelectedChannels([]);
    setSelectedMarkNewList([]);
    setSelectedAreas([]);
    setSelectedRayons([]);
    setSelectedGrowthOmsetList([]);
    setSelectedGrowthEcList([]);
    setSearchFilter('');
    setOutletStatusFilter('ALL');
    setPrevSelectedDays(Array.from({ length: 31 }, (_, i) => i + 1));
    setCurrSelectedDays(Array.from({ length: maxCurrDay }, (_, i) => i + 1));
    if (onFilterChange) {
      onFilterChange({});
    }
  };

  // Options for Growth Omset & Growth EC Multi-Select Filters (Bisa dipilih lebih dari 1)
  const growthOmsetOptions: MultiSelectOption[] = useMemo(() => [
    { id: 'GROWTH_HIGH', label: 'Tumbuh Tinggi (> +20%)' },
    { id: 'GROWTH_MOD', label: 'Tumbuh Positif (0% s/d +20%)' },
    { id: 'DECLINE_MOD', label: 'Turun Ringan (-1% s/d -20%)' },
    { id: 'DECLINE_HIGH', label: 'Turun Tajam (< -20%)' },
    { id: 'NEW_SALES', label: 'New Active / Baru Transaksi' },
    { id: 'DROP_SALES', label: 'Drop (-100% / Tidak Beli)' },
  ], []);

  const growthEcOptions: MultiSelectOption[] = useMemo(() => [
    { id: 'EC_UP_HIGH', label: 'EC Naik Tinggi (> +15%)' },
    { id: 'EC_UP_MOD', label: 'EC Naik (0.1% s/d +15%)' },
    { id: 'EC_STABLE', label: 'EC Stabil (0% / Tetap)' },
    { id: 'EC_DOWN_MOD', label: 'EC Turun (-0.1% s/d -15%)' },
    { id: 'EC_DOWN_HIGH', label: 'EC Turun Tajam (< -15%)' },
    { id: 'EC_NEW', label: 'EC Baru (Bulan Lalu 0)' },
    { id: 'EC_DROP', label: 'EC Drop (Bulan Ini 0)' },
  ], []);

  const getGrowthOmsetBucket = (prevVal: number, currVal: number, growthPercent: number | null): string => {
    if (prevVal === 0 && currVal > 0) return 'NEW_SALES';
    if (prevVal > 0 && currVal === 0) return 'DROP_SALES';
    if (growthPercent === null) return currVal > 0 ? 'NEW_SALES' : 'DROP_SALES';
    if (growthPercent > 20) return 'GROWTH_HIGH';
    if (growthPercent >= 0) return 'GROWTH_MOD';
    if (growthPercent >= -20) return 'DECLINE_MOD';
    return 'DECLINE_HIGH';
  };

  const getGrowthEcBucket = (ecPrev: number, ecCurr: number, growthEcPercent: number | null): string => {
    if (ecPrev === 0 && ecCurr > 0) return 'EC_NEW';
    if (ecPrev > 0 && ecCurr === 0) return 'EC_DROP';
    if (ecPrev === ecCurr) return 'EC_STABLE';
    const pct = growthEcPercent !== null ? growthEcPercent : (ecPrev > 0 ? ((ecCurr - ecPrev) / ecPrev) * 100 : 0);
    if (pct > 15) return 'EC_UP_HIGH';
    if (pct > 0) return 'EC_UP_MOD';
    if (pct >= -15) return 'EC_DOWN_MOD';
    return 'EC_DOWN_HIGH';
  };

  const matchesGrowthOmsetFilter = (prevVal: number, currVal: number, growthPercent: number | null): boolean => {
    if (selectedGrowthOmsetList.length === 0 || selectedGrowthOmsetList.length === growthOmsetOptions.length) return true;
    const bucket = getGrowthOmsetBucket(prevVal, currVal, growthPercent);
    return selectedGrowthOmsetList.includes(bucket);
  };

  const matchesGrowthEcFilter = (ecPrev: number, ecCurr: number, growthEcPercent: number | null): boolean => {
    if (selectedGrowthEcList.length === 0 || selectedGrowthEcList.length === growthEcOptions.length) return true;
    const bucket = getGrowthEcBucket(ecPrev, ecCurr, growthEcPercent);
    return selectedGrowthEcList.includes(bucket);
  };

  // Salesmen list
  const salesmenList = useMemo(() => {
    const map = new Map<string, string>();
    calculation?.salesmanPerformances.forEach(s => map.set(s.salesmanId, s.salesmanName));
    prevTransactions.forEach(t => { if (t.salesmanId) map.set(t.salesmanId, t.salesmanName || t.salesmanId); });
    currTransactions.forEach(t => { if (t.salesmanId) map.set(t.salesmanId, t.salesmanName || t.salesmanId); });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [calculation, prevTransactions, currTransactions]);

  // All Channels
  const allChannels = useMemo(() => {
    const set = new Set<string>();
    masterOutlets.forEach(m => { if (m.channel) set.add(m.channel); });
    prevTransactions.forEach(t => { if (t.channel) set.add(t.channel); });
    currTransactions.forEach(t => { if (t.channel) set.add(t.channel); });
    if (set.size === 0) {
      return ['GENERAL TRADE', 'KIOS', 'MINIMARKET', 'SEMI GROSIR', 'GROSIR BESAR'];
    }
    return Array.from(set).sort();
  }, [masterOutlets, prevTransactions, currTransactions]);

  // Enriched Transactions with master outlet channel/rayon/area/markNew
  const enrichedPrevTxs = useMemo(() => {
    return prevTransactions.map(t => {
      const m = masterMap.get(t.outletId);
      const rawMark = t.markNew && t.markNew.trim() ? t.markNew.trim().toUpperCase() : '';
      const resolvedChannel = t.channel || m?.channel || 'GENERAL TRADE';
      const resolvedMark = rawMark || `ECERAN ${resolvedChannel.toUpperCase()}`;
      return {
        ...t,
        outletName: t.outletName || m?.outletName || t.outletId,
        salesmanId: t.salesmanId || m?.salesmanId || '',
        salesmanName: t.salesmanName || m?.salesmanName || t.salesmanId || '',
        channel: resolvedChannel,
        markNew: resolvedMark,
        rayon: t.rayon || m?.rayon || '',
        area: t.area || m?.area || '',
        cabang: t.cabang || m?.cabang || '',
        depo: t.depo || m?.depo || '',
        fc: t.fc || m?.fc || '',
        pma: t.pma || m?.pma || '',
      };
    });
  }, [prevTransactions, masterMap]);

  const enrichedCurrTxs = useMemo(() => {
    return currTransactions.map(t => {
      const m = masterMap.get(t.outletId);
      const rawMark = t.markNew && t.markNew.trim() ? t.markNew.trim().toUpperCase() : '';
      const resolvedChannel = t.channel || m?.channel || 'GENERAL TRADE';
      const resolvedMark = rawMark || `ECERAN ${resolvedChannel.toUpperCase()}`;
      return {
        ...t,
        outletName: t.outletName || m?.outletName || t.outletId,
        salesmanId: t.salesmanId || m?.salesmanId || '',
        salesmanName: t.salesmanName || m?.salesmanName || t.salesmanId || '',
        channel: resolvedChannel,
        markNew: resolvedMark,
        rayon: t.rayon || m?.rayon || '',
        area: t.area || m?.area || '',
        cabang: t.cabang || m?.cabang || '',
        depo: t.depo || m?.depo || '',
        fc: t.fc || m?.fc || '',
        pma: t.pma || m?.pma || '',
      };
    });
  }, [currTransactions, masterMap]);

  // All MARK NEW categories from database
  const allMarkNewCategories = useMemo(() => {
    const set = new Set<string>();
    enrichedPrevTxs.forEach(t => { if (t.markNew) set.add(t.markNew); });
    enrichedCurrTxs.forEach(t => { if (t.markNew) set.add(t.markNew); });
    if (set.size === 0) {
      return ['ECERAN KIOS', 'ECERAN MINIMARKET', 'ECERAN WARUNG', 'ECERAN TOKO KEL'];
    }
    return Array.from(set).sort();
  }, [enrichedPrevTxs, enrichedCurrTxs]);

  // All Areas & Rayons
  const allAreas = useMemo(() => {
    const set = new Set<string>();
    masterOutlets.forEach(m => { if (m.area) set.add(m.area); });
    prevTransactions.forEach(t => { if (t.area) set.add(t.area); });
    currTransactions.forEach(t => { if (t.area) set.add(t.area); });
    return Array.from(set).sort();
  }, [masterOutlets, prevTransactions, currTransactions]);

  const allRayons = useMemo(() => {
    const set = new Set<string>();
    masterOutlets.forEach(m => { if (m.rayon) set.add(m.rayon); });
    prevTransactions.forEach(t => { if (t.rayon) set.add(t.rayon); });
    currTransactions.forEach(t => { if (t.rayon) set.add(t.rayon); });
    return Array.from(set).sort();
  }, [masterOutlets, prevTransactions, currTransactions]);

  // Core unified filter matcher (Berlaku untuk semua 4 tab)
  const matchesNonDateFilters = (t: {
    outletId?: string;
    outletName?: string;
    salesmanId?: string;
    salesmanName?: string;
    channel?: string;
    markNew?: string;
    area?: string;
    rayon?: string;
    cabang?: string;
    depo?: string;
    fc?: string;
    pma?: string;
  }): boolean => {
    // 1. Salesman filter (Multi-select)
    if (selectedSalesmen.length > 0 && selectedSalesmen.length < salesmenList.length) {
      if (!selectedSalesmen.includes(t.salesmanId || '') && !selectedSalesmen.includes(t.salesmanName || '')) return false;
    } else if (filters?.salesmanId) {
      if (!matchesFilter(t.salesmanId, filters.salesmanId)) return false;
    }

    // 2. Outlet Type filter (ECERAN vs NON_ECERAN)
    const isEceran = isLikelyEceran(t.channel) || Boolean(t.markNew && t.markNew.trim());
    if (selectedOutletType === 'ECERAN' && !isEceran) return false;
    if (selectedOutletType === 'NON_ECERAN' && isEceran) return false;

    // 3. Channel filter (Multi-select)
    if (selectedChannels.length > 0 && selectedChannels.length < allChannels.length) {
      if (!selectedChannels.includes(t.channel || '')) return false;
    } else if (filters?.channel) {
      if (!matchesFilter(t.channel, filters.channel)) return false;
    }

    // 4. MARK NEW Category filter (Multi-select)
    if (selectedMarkNewList.length > 0 && selectedMarkNewList.length < allMarkNewCategories.length) {
      const mark = t.markNew ? t.markNew.trim().toUpperCase() : '';
      if (!selectedMarkNewList.some(s => s.trim().toUpperCase() === mark)) return false;
    }

    // 5. Area filter (Multi-select)
    if (selectedAreas.length > 0 && selectedAreas.length < allAreas.length) {
      if (!selectedAreas.includes(t.area || '')) return false;
    } else if (filters?.area) {
      if (!matchesFilter(t.area, filters.area)) return false;
    }

    // 6. Rayon filter (Multi-select)
    if (selectedRayons.length > 0 && selectedRayons.length < allRayons.length) {
      if (!selectedRayons.includes(t.rayon || '')) return false;
    } else if (filters?.rayon) {
      if (!matchesFilter(t.rayon, filters.rayon)) return false;
    }

    // 7. Global extra filters
    if (filters?.cabang && !matchesFilter(t.cabang, filters.cabang)) return false;
    if (filters?.depo && !matchesFilter(t.depo, filters.depo)) return false;
    if (filters?.fc && !matchesFilter(t.fc, filters.fc)) return false;
    if (filters?.pma && !matchesFilter(t.pma, filters.pma)) return false;
    if (filters?.salesmanPrefix) {
      const prefixes = (Array.isArray(filters.salesmanPrefix) ? filters.salesmanPrefix : [filters.salesmanPrefix])
        .filter(Boolean)
        .map(p => p.trim().toUpperCase());
      if (prefixes.length > 0) {
        const slsName = (t.salesmanName || '').trim().toUpperCase();
        const slsId = (t.salesmanId || '').trim().toUpperCase();
        const matches = prefixes.some(p => slsName.startsWith(p) || slsId.startsWith(p));
        if (!matches) return false;
      }
    }

    // 8. Search query filter
    if (searchFilter.trim()) {
      const q = searchFilter.toLowerCase();
      const match =
        (t.outletName && t.outletName.toLowerCase().includes(q)) ||
        (t.outletId && t.outletId.toLowerCase().includes(q)) ||
        (t.salesmanName && t.salesmanName.toLowerCase().includes(q)) ||
        (t.salesmanId && t.salesmanId.toLowerCase().includes(q)) ||
        (t.markNew && t.markNew.toLowerCase().includes(q)) ||
        (t.channel && t.channel.toLowerCase().includes(q)) ||
        (t.area && t.area.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  };

  // Days with recorded transactions (unfiltered for calendar highlight)
  const prevTransactedDays = useMemo(() => {
    const set = new Set<number>();
    enrichedPrevTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) set.add(d);
    });
    return set;
  }, [enrichedPrevTxs]);

  const currTransactedDays = useMemo(() => {
    const set = new Set<number>();
    enrichedCurrTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) set.add(d);
    });
    return set;
  }, [enrichedCurrTxs]);

  const prevSalesByDay = useMemo(() => {
    const map = new Map<number, number>();
    enrichedPrevTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) map.set(d, (map.get(d) || 0) + (t.salesValue || 0));
    });
    return map;
  }, [enrichedPrevTxs]);

  const currSalesByDay = useMemo(() => {
    const map = new Map<number, number>();
    enrichedCurrTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d) map.set(d, (map.get(d) || 0) + (t.salesValue || 0));
    });
    return map;
  }, [enrichedCurrTxs]);

  // Auto-synchronize selected days when new transactions are loaded or uploaded to the database
  const prevTransCount = enrichedPrevTxs.length;
  const currTransCount = enrichedCurrTxs.length;
  const lastCountsRef = useRef<{ prev: number; curr: number }>({ prev: 0, curr: 0 });

  useEffect(() => {
    if (prevTransCount > 0 && prevTransCount !== lastCountsRef.current.prev) {
      lastCountsRef.current.prev = prevTransCount;
      if (prevTransactedDays.size > 0) {
        const sortedDays = Array.from(prevTransactedDays).sort((a, b) => a - b);
        setPrevSelectedDays(sortedDays);
        setPrevRangeStart(sortedDays[0]);
        setPrevRangeEnd(sortedDays[sortedDays.length - 1]);
      }
    }
  }, [prevTransCount, prevTransactedDays]);

  useEffect(() => {
    if (currTransCount > 0 && currTransCount !== lastCountsRef.current.curr) {
      lastCountsRef.current.curr = currTransCount;
      if (currTransactedDays.size > 0) {
        const sortedDays = Array.from(currTransactedDays).sort((a, b) => a - b);
        setCurrSelectedDays(sortedDays);
        setCurrRangeStart(sortedDays[0]);
        setCurrRangeEnd(sortedDays[sortedDays.length - 1]);
      }
    }
  }, [currTransCount, currTransactedDays]);

  // Date-Filtered & Dimension-Filtered Transactions - Terpisah Independen untuk Masing-Masing Bulan
  const activePrevTxs = useMemo(() => {
    return enrichedPrevTxs.filter(t => {
      if (!matchesNonDateFilters(t)) return false;
      if (prevSelectedDays.length === 0 || prevSelectedDays.length === 31) return true;
      const d = getTxDay(t.transactionDate);
      if (d === null) return true;
      return prevSelectedDays.includes(d);
    });
  }, [enrichedPrevTxs, prevSelectedDays, selectedSalesmen, salesmenList.length, selectedOutletType, selectedChannels, allChannels.length, selectedMarkNewList, allMarkNewCategories.length, selectedAreas, allAreas.length, selectedRayons, allRayons.length, searchFilter, filters]);

  const activeCurrTxs = useMemo(() => {
    return enrichedCurrTxs.filter(t => {
      if (!matchesNonDateFilters(t)) return false;
      if (currSelectedDays.length === 0 || currSelectedDays.length === 31) return true;
      const d = getTxDay(t.transactionDate);
      if (d === null) return true;
      return currSelectedDays.includes(d);
    });
  }, [enrichedCurrTxs, currSelectedDays, selectedSalesmen, salesmenList.length, selectedOutletType, selectedChannels, allChannels.length, selectedMarkNewList, allMarkNewCategories.length, selectedAreas, allAreas.length, selectedRayons, allRayons.length, searchFilter, filters]);

  // General KPIs (recomputed for the selected date range & filters)
  const totalSalesPrev = useMemo(() => activePrevTxs.reduce((sum, t) => sum + (t.salesValue || 0), 0), [activePrevTxs]);
  const totalSalesCurr = useMemo(() => activeCurrTxs.reduce((sum, t) => sum + (t.salesValue || 0), 0), [activeCurrTxs]);
  const diffSales = totalSalesCurr - totalSalesPrev;
  const growthSalesRate = totalSalesPrev > 0 ? ((totalSalesCurr - totalSalesPrev) / totalSalesPrev) * 100 : (totalSalesCurr > 0 ? null : 0);

  const totalQtyPrev = useMemo(() => activePrevTxs.reduce((sum, t) => sum + (t.qty || 0), 0), [activePrevTxs]);
  const totalQtyCurr = useMemo(() => activeCurrTxs.reduce((sum, t) => sum + (t.qty || 0), 0), [activeCurrTxs]);
  const diffQty = totalQtyCurr - totalQtyPrev;
  const growthQtyRate = totalQtyPrev > 0 ? ((totalQtyCurr - totalQtyPrev) / totalQtyPrev) * 100 : (totalQtyCurr > 0 ? null : 0);

  const totalECPrev = useMemo(() => new Set(activePrevTxs.filter(t => t.salesValue > 0).map(t => t.outletId)).size, [activePrevTxs]);
  const totalECCurr = useMemo(() => new Set(activeCurrTxs.filter(t => t.salesValue > 0).map(t => t.outletId)).size, [activeCurrTxs]);
  const diffEC = totalECCurr - totalECPrev;
  const growthECRate = totalECPrev > 0 ? ((totalECCurr - totalECPrev) / totalECPrev) * 100 : (totalECCurr > 0 ? null : 0);

  // Active filters count for badges
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedSalesmen.length > 0 && selectedSalesmen.length < salesmenList.length) count++;
    if (selectedOutletType !== 'ALL') count++;
    if (selectedChannels.length > 0 && selectedChannels.length < allChannels.length) count++;
    if (selectedMarkNewList.length > 0 && selectedMarkNewList.length < allMarkNewCategories.length) count++;
    if (selectedAreas.length > 0 && selectedAreas.length < allAreas.length) count++;
    if (selectedRayons.length > 0 && selectedRayons.length < allRayons.length) count++;
    if (selectedGrowthOmsetList.length > 0 && selectedGrowthOmsetList.length < growthOmsetOptions.length) count++;
    if (selectedGrowthEcList.length > 0 && selectedGrowthEcList.length < growthEcOptions.length) count++;
    if (searchFilter.trim()) count++;
    if (prevSelectedDays.length < 31 || currSelectedDays.length < maxCurrDay) count++;
    return count;
  }, [selectedSalesmen, salesmenList.length, selectedOutletType, selectedChannels, allChannels.length, selectedMarkNewList, allMarkNewCategories.length, selectedAreas, allAreas.length, selectedRayons, allRayons.length, selectedGrowthOmsetList, growthOmsetOptions.length, selectedGrowthEcList, growthEcOptions.length, searchFilter, prevSelectedDays, currSelectedDays, maxCurrDay]);

  // ==========================================
  // 1. HARIAN (DAY-BY-DAY) COMPARISON DATASET
  // Tersinkronisasi dengan filter (Salesman, Channel, MARK NEW, Area, Rayon)
  // ==========================================
  const dailyPrevTxs = useMemo(() => {
    return enrichedPrevTxs.filter(matchesNonDateFilters);
  }, [enrichedPrevTxs, selectedSalesmen, salesmenList.length, selectedOutletType, selectedChannels, allChannels.length, selectedMarkNewList, allMarkNewCategories.length, selectedAreas, allAreas.length, selectedRayons, allRayons.length, searchFilter, filters]);

  const dailyCurrTxs = useMemo(() => {
    return enrichedCurrTxs.filter(matchesNonDateFilters);
  }, [enrichedCurrTxs, selectedSalesmen, salesmenList.length, selectedOutletType, selectedChannels, allChannels.length, selectedMarkNewList, allMarkNewCategories.length, selectedAreas, allAreas.length, selectedRayons, allRayons.length, searchFilter, filters]);

  const dailyComparisonData = useMemo(() => {
    const daysMap = new Map<number, {
      day: number;
      prevSales: number;
      currSales: number;
      prevQty: number;
      currQty: number;
      prevOutlets: Set<string>;
      currOutlets: Set<string>;
    }>();

    for (let d = 1; d <= 31; d++) {
      daysMap.set(d, {
        day: d,
        prevSales: 0,
        currSales: 0,
        prevQty: 0,
        currQty: 0,
        prevOutlets: new Set(),
        currOutlets: new Set(),
      });
    }

    dailyPrevTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d && daysMap.has(d)) {
        const item = daysMap.get(d)!;
        item.prevSales += (t.salesValue || 0);
        item.prevQty += (t.qty || 0);
        if (t.salesValue > 0) item.prevOutlets.add(t.outletId);
      }
    });

    dailyCurrTxs.forEach(t => {
      const d = getTxDay(t.transactionDate);
      if (d && daysMap.has(d)) {
        const item = daysMap.get(d)!;
        item.currSales += (t.salesValue || 0);
        item.currQty += (t.qty || 0);
        if (t.salesValue > 0) item.currOutlets.add(t.outletId);
      }
    });

    return Array.from(daysMap.values()).map(item => {
      const prevEC = item.prevOutlets.size;
      const currEC = item.currOutlets.size;
      const diffSales = item.currSales - item.prevSales;
      const growthSales = item.prevSales > 0 ? ((item.currSales - item.prevSales) / item.prevSales) * 100 : (item.currSales > 0 ? null : 0);
      const diffQty = item.currQty - item.prevQty;
      const growthQty = item.prevQty > 0 ? ((item.currQty - item.prevQty) / item.prevQty) * 100 : (item.currQty > 0 ? null : 0);
      const diffEC = currEC - prevEC;
      const growthEC = prevEC > 0 ? ((currEC - prevEC) / prevEC) * 100 : (currEC > 0 ? null : 0);

      return {
        day: item.day,
        prevSales: item.prevSales,
        currSales: item.currSales,
        diffSales,
        growthSales,
        prevQty: item.prevQty,
        currQty: item.currQty,
        diffQty,
        growthQty,
        prevEC,
        currEC,
        diffEC,
        growthEC,
      };
    }).filter(d => {
      if (!matchesGrowthOmsetFilter(d.prevSales, d.currSales, d.growthSales)) return false;
      if (!matchesGrowthEcFilter(d.prevEC, d.currEC, d.growthEC)) return false;
      return true;
    });
  }, [dailyPrevTxs, dailyCurrTxs, selectedGrowthOmsetList, selectedGrowthEcList]);

  // ==========================================
  // 2. MONITORING BY ECERAN (BERDASARKAN KOLOM MARK NEW)
  // Tersinkronisasi dengan semua filter (Salesman, Tanggal, Area, Rayon, Tipe)
  // ==========================================
  const eceranPrevTxs = useMemo(() => {
    return activePrevTxs.filter(t => {
      if (t.markNew && t.markNew.trim()) return true;
      return isLikelyEceran(t.channel);
    });
  }, [activePrevTxs]);

  const eceranCurrTxs = useMemo(() => {
    return activeCurrTxs.filter(t => {
      if (t.markNew && t.markNew.trim()) return true;
      return isLikelyEceran(t.channel);
    });
  }, [activeCurrTxs]);

  // Eceran Omset
  const eceranOmsetPrev = useMemo(() => eceranPrevTxs.reduce((sum, t) => sum + (t.salesValue || 0), 0), [eceranPrevTxs]);
  const eceranOmsetCurr = useMemo(() => eceranCurrTxs.reduce((sum, t) => sum + (t.salesValue || 0), 0), [eceranCurrTxs]);
  const eceranOmsetDiff = eceranOmsetCurr - eceranOmsetPrev;
  const eceranOmsetGrowth = eceranOmsetPrev > 0 ? ((eceranOmsetCurr - eceranOmsetPrev) / eceranOmsetPrev) * 100 : (eceranOmsetCurr > 0 ? null : 0);

  // Eceran Qty
  const eceranQtyPrev = useMemo(() => eceranPrevTxs.reduce((sum, t) => sum + (t.qty || 0), 0), [eceranPrevTxs]);
  const eceranQtyCurr = useMemo(() => eceranCurrTxs.reduce((sum, t) => sum + (t.qty || 0), 0), [eceranCurrTxs]);
  const eceranQtyDiff = eceranQtyCurr - eceranQtyPrev;
  const eceranQtyGrowth = eceranQtyPrev > 0 ? ((eceranQtyCurr - eceranQtyPrev) / eceranQtyPrev) * 100 : (eceranQtyCurr > 0 ? null : 0);

  // Eceran EC (Effective Call: Unique active purchasing retail outlets)
  const eceranECPrev = useMemo(() => new Set(eceranPrevTxs.filter(t => t.salesValue > 0).map(t => t.outletId)).size, [eceranPrevTxs]);
  const eceranECCurr = useMemo(() => new Set(eceranCurrTxs.filter(t => t.salesValue > 0).map(t => t.outletId)).size, [eceranCurrTxs]);
  const eceranECDiff = eceranECCurr - eceranECPrev;
  const eceranECGrowth = eceranECPrev > 0 ? ((eceranECCurr - eceranECPrev) / eceranECPrev) * 100 : (eceranECCurr > 0 ? null : 0);

  // Drop Size / Avg Sales per EC
  const eceranDropSizePrev = eceranECPrev > 0 ? eceranOmsetPrev / eceranECPrev : 0;
  const eceranDropSizeCurr = eceranECCurr > 0 ? eceranOmsetCurr / eceranECCurr : 0;
  const eceranDropSizeGrowth = eceranDropSizePrev > 0 ? ((eceranDropSizeCurr - eceranDropSizePrev) / eceranDropSizePrev) * 100 : null;

  // Breakdown Monitoring By Eceran (Berdasarkan Kolom MARK NEW)
  const eceranMarkNewData = useMemo(() => {
    const markMap = new Map<string, {
      markNew: string;
      omsetPrev: number;
      omsetCurr: number;
      qtyPrev: number;
      qtyCurr: number;
      fakturPrevSet: Set<string>;
      fakturCurrSet: Set<string>;
      ecPrevSet: Set<string>;
      ecCurrSet: Set<string>;
      outletSet: Set<string>;
    }>();

    eceranPrevTxs.forEach(t => {
      const cat = t.markNew || 'ECERAN REGULER';
      if (!markMap.has(cat)) {
        markMap.set(cat, {
          markNew: cat,
          omsetPrev: 0,
          omsetCurr: 0,
          qtyPrev: 0,
          qtyCurr: 0,
          fakturPrevSet: new Set(),
          fakturCurrSet: new Set(),
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
          outletSet: new Set(),
        });
      }
      const item = markMap.get(cat)!;
      item.omsetPrev += (t.salesValue || 0);
      item.qtyPrev += (t.qty || 0);
      const invPrev = (t.invoiceId || '').trim().toUpperCase();
      if (invPrev) item.fakturPrevSet.add(invPrev);
      if (t.salesValue > 0) item.ecPrevSet.add(t.outletId);
      item.outletSet.add(t.outletId);
    });

    eceranCurrTxs.forEach(t => {
      const cat = t.markNew || 'ECERAN REGULER';
      if (!markMap.has(cat)) {
        markMap.set(cat, {
          markNew: cat,
          omsetPrev: 0,
          omsetCurr: 0,
          qtyPrev: 0,
          qtyCurr: 0,
          fakturPrevSet: new Set(),
          fakturCurrSet: new Set(),
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
          outletSet: new Set(),
        });
      }
      const item = markMap.get(cat)!;
      item.omsetCurr += (t.salesValue || 0);
      item.qtyCurr += (t.qty || 0);
      const invCurr = (t.invoiceId || '').trim().toUpperCase();
      if (invCurr) item.fakturCurrSet.add(invCurr);
      if (t.salesValue > 0) item.ecCurrSet.add(t.outletId);
      item.outletSet.add(t.outletId);
    });

    return Array.from(markMap.values())
      .map(item => {
        const fakturPrev = item.fakturPrevSet.size;
        const fakturCurr = item.fakturCurrSet.size;
        const ecPrev = item.ecPrevSet.size;
        const ecCurr = item.ecCurrSet.size;
        const diffOmset = item.omsetCurr - item.omsetPrev;
        const growthOmset = item.omsetPrev > 0 ? ((item.omsetCurr - item.omsetPrev) / item.omsetPrev) * 100 : (item.omsetCurr > 0 ? null : 0);
        const diffQty = item.qtyCurr - item.qtyPrev;
        const growthQty = item.qtyPrev > 0 ? ((item.qtyCurr - item.qtyPrev) / item.qtyPrev) * 100 : (item.qtyCurr > 0 ? null : 0);
        const diffFaktur = fakturCurr - fakturPrev;
        const growthFaktur = fakturPrev > 0 ? ((fakturCurr - fakturPrev) / fakturPrev) * 100 : (fakturCurr > 0 ? null : 0);
        const diffEC = ecCurr - ecPrev;
        const growthEC = ecPrev > 0 ? ((ecCurr - ecPrev) / ecPrev) * 100 : (ecCurr > 0 ? null : 0);
        const contribOmset = eceranOmsetCurr > 0 ? (item.omsetCurr / eceranOmsetCurr) * 100 : 0;
        const dropSize = ecCurr > 0 ? item.omsetCurr / ecCurr : 0;

        return {
          markNew: item.markNew,
          omsetPrev: item.omsetPrev,
          omsetCurr: item.omsetCurr,
          diffOmset,
          growthOmset,
          qtyPrev: item.qtyPrev,
          qtyCurr: item.qtyCurr,
          diffQty,
          growthQty,
          fakturPrev,
          fakturCurr,
          diffFaktur,
          growthFaktur,
          ecPrev,
          ecCurr,
          diffEC,
          growthEC,
          contribOmset,
          dropSize,
          totalOutlets: item.outletSet.size,
        };
      })
      .sort((a, b) => b.omsetCurr - a.omsetCurr);
  }, [eceranPrevTxs, eceranCurrTxs, eceranOmsetCurr]);

  // Filtered Eceran data if specific MARK NEW, Growth Omset, or Growth EC is selected
  const displayedEceranData = useMemo(() => {
    return eceranMarkNewData.filter(d => {
      if (selectedMarkNewList.length > 0 && selectedMarkNewList.length < allMarkNewCategories.length) {
        if (!selectedMarkNewList.some(s => s.trim().toUpperCase() === d.markNew.trim().toUpperCase())) {
          return false;
        }
      }
      if (!matchesGrowthOmsetFilter(d.omsetPrev, d.omsetCurr, d.growthOmset)) return false;
      if (!matchesGrowthEcFilter(d.ecPrev, d.ecCurr, d.growthEC)) return false;
      return true;
    });
  }, [eceranMarkNewData, selectedMarkNewList, allMarkNewCategories.length, selectedGrowthOmsetList, selectedGrowthEcList]);

  // ==========================================
  // 3. MONITORING BY OUTLET
  // Tersinkronisasi dengan semua filter (Salesman, Channel, Tipe, Area, Rayon, Tanggal)
  // ==========================================
  const outletComparisonData = useMemo(() => {
    const outletMap = new Map<string, {
      outletId: string;
      outletName: string;
      salesmanId: string;
      salesmanName: string;
      area: string;
      rayon: string;
      channel: string;
      isEceran: boolean;
      omsetPrev: number;
      omsetCurr: number;
      qtyPrev: number;
      qtyCurr: number;
      txCountPrev: number;
      txCountCurr: number;
    }>();

    // Seed with master outlets matching non-date filters
    masterOutlets.forEach(m => {
      const isEceran = isLikelyEceran(m.channel);
      const rawMark = m.channel ? `ECERAN ${m.channel.toUpperCase()}` : 'ECERAN REGULER';
      const mItem = {
        outletId: m.outletId,
        outletName: m.outletName,
        salesmanId: m.salesmanId,
        salesmanName: m.salesmanName || m.salesmanId,
        area: m.area || '',
        rayon: m.rayon || '',
        channel: m.channel || 'GENERAL TRADE',
        markNew: rawMark,
        cabang: m.cabang || '',
        depo: m.depo || '',
        fc: m.fc || '',
        pma: m.pma || '',
      };
      if (matchesNonDateFilters(mItem)) {
        outletMap.set(m.outletId, {
          outletId: m.outletId,
          outletName: m.outletName,
          salesmanId: m.salesmanId,
          salesmanName: m.salesmanName || m.salesmanId,
          area: m.area || '',
          rayon: m.rayon || '',
          channel: m.channel || 'GENERAL TRADE',
          isEceran,
          omsetPrev: 0,
          omsetCurr: 0,
          qtyPrev: 0,
          qtyCurr: 0,
          txCountPrev: 0,
          txCountCurr: 0,
        });
      }
    });

    // Aggregate filtered previous transactions
    activePrevTxs.forEach(t => {
      let item = outletMap.get(t.outletId);
      if (!item) {
        item = {
          outletId: t.outletId,
          outletName: t.outletName || t.outletId,
          salesmanId: t.salesmanId || '',
          salesmanName: t.salesmanName || '',
          area: t.area || '',
          rayon: t.rayon || '',
          channel: t.channel || 'GENERAL TRADE',
          isEceran: isLikelyEceran(t.channel),
          omsetPrev: 0,
          omsetCurr: 0,
          qtyPrev: 0,
          qtyCurr: 0,
          txCountPrev: 0,
          txCountCurr: 0,
        };
        outletMap.set(t.outletId, item);
      }
      item.omsetPrev += (t.salesValue || 0);
      item.qtyPrev += (t.qty || 0);
      item.txCountPrev += 1;
      if (t.channel && !item.channel) {
        item.channel = t.channel;
        item.isEceran = isLikelyEceran(t.channel);
      }
      if (t.salesmanName && (!item.salesmanName || item.salesmanName === item.salesmanId)) {
        item.salesmanName = t.salesmanName;
      }
    });

    // Aggregate filtered current transactions
    activeCurrTxs.forEach(t => {
      let item = outletMap.get(t.outletId);
      if (!item) {
        item = {
          outletId: t.outletId,
          outletName: t.outletName || t.outletId,
          salesmanId: t.salesmanId || '',
          salesmanName: t.salesmanName || '',
          area: t.area || '',
          rayon: t.rayon || '',
          channel: t.channel || 'GENERAL TRADE',
          isEceran: isLikelyEceran(t.channel),
          omsetPrev: 0,
          omsetCurr: 0,
          qtyPrev: 0,
          qtyCurr: 0,
          txCountPrev: 0,
          txCountCurr: 0,
        };
        outletMap.set(t.outletId, item);
      }
      item.omsetCurr += (t.salesValue || 0);
      item.qtyCurr += (t.qty || 0);
      item.txCountCurr += 1;
      if (t.channel && !item.channel) {
        item.channel = t.channel;
        item.isEceran = isLikelyEceran(t.channel);
      }
      if (t.salesmanName && (!item.salesmanName || item.salesmanName === item.salesmanId)) {
        item.salesmanName = t.salesmanName;
      }
    });

    return Array.from(outletMap.values()).map(o => {
      const diffOmset = o.omsetCurr - o.omsetPrev;
      const growthOmset = o.omsetPrev > 0 ? ((o.omsetCurr - o.omsetPrev) / o.omsetPrev) * 100 : (o.omsetCurr > 0 ? null : null);
      const diffQty = o.qtyCurr - o.qtyPrev;
      const growthQty = o.qtyPrev > 0 ? ((o.qtyCurr - o.qtyPrev) / o.qtyPrev) * 100 : (o.qtyCurr > 0 ? null : null);

      let status: 'GROWTH_UP' | 'GROWTH_DOWN' | 'DROP' | 'NEW_ACTIVE' | 'NOT_BUYING';
      if (o.omsetPrev > 0 && o.omsetCurr > 0) {
        status = o.omsetCurr >= o.omsetPrev ? 'GROWTH_UP' : 'GROWTH_DOWN';
      } else if (o.omsetPrev > 0 && o.omsetCurr === 0) {
        status = 'DROP';
      } else if (o.omsetPrev === 0 && o.omsetCurr > 0) {
        status = 'NEW_ACTIVE';
      } else {
        status = 'NOT_BUYING';
      }

      return {
        ...o,
        diffOmset,
        growthOmset,
        diffQty,
        growthQty,
        status,
        ecPrev: o.omsetPrev > 0,
        ecCurr: o.omsetCurr > 0,
      };
    });
  }, [masterOutlets, activePrevTxs, activeCurrTxs, selectedSalesmen, selectedOutletType, selectedChannels, selectedMarkNewList, selectedAreas, selectedRayons, searchFilter, filters]);

  // Filtered Outlets for DataTable (termasuk status button, Growth Omset & Growth EC)
  const filteredOutlets = useMemo(() => {
    return outletComparisonData.filter(o => {
      if (outletStatusFilter !== 'ALL' && o.status !== outletStatusFilter) return false;
      if (!matchesGrowthOmsetFilter(o.omsetPrev, o.omsetCurr, o.growthOmset)) return false;
      const ecPrevVal = o.ecPrev ? 1 : 0;
      const ecCurrVal = o.ecCurr ? 1 : 0;
      const ecGrowthVal = ecPrevVal > 0 ? ((ecCurrVal - ecPrevVal) / ecPrevVal) * 100 : (ecCurrVal > 0 ? 100 : 0);
      if (!matchesGrowthEcFilter(ecPrevVal, ecCurrVal, ecGrowthVal)) return false;
      return true;
    });
  }, [outletComparisonData, outletStatusFilter, selectedGrowthOmsetList, selectedGrowthEcList]);

  // Outlet KPIs
  const outletKpis = useMemo(() => {
    const totalOutlets = outletComparisonData.length;
    const transPrevCount = outletComparisonData.filter(o => o.ecPrev).length;
    const transCurrCount = outletComparisonData.filter(o => o.ecCurr).length;
    const growthUpCount = outletComparisonData.filter(o => o.status === 'GROWTH_UP').length;
    const growthDownCount = outletComparisonData.filter(o => o.status === 'GROWTH_DOWN').length;
    const dropCount = outletComparisonData.filter(o => o.status === 'DROP').length;
    const dropLostRevenue = outletComparisonData.filter(o => o.status === 'DROP').reduce((s, o) => s + o.omsetPrev, 0);
    const newActiveCount = outletComparisonData.filter(o => o.status === 'NEW_ACTIVE').length;
    const newActiveRevenue = outletComparisonData.filter(o => o.status === 'NEW_ACTIVE').reduce((s, o) => s + o.omsetCurr, 0);

    return {
      totalOutlets,
      transPrevCount,
      transCurrCount,
      growthUpCount,
      growthDownCount,
      dropCount,
      dropLostRevenue,
      newActiveCount,
      newActiveRevenue,
    };
  }, [outletComparisonData]);

  // ==========================================
  // 4. SALESMAN COMPARISON DATA (DATE-AWARE & FILTER-AWARE)
  // Tersinkronisasi dengan filter (Tipe, MARK NEW, Channel, Area, Tanggal)
  // ==========================================
  const dateAwareSalesmanPerformances = useMemo(() => {
    // Group active transactions by salesman
    const map = new Map<string, {
      salesmanId: string;
      salesmanName: string;
      area: string;
      depo?: string;
      pma?: string;
      cabang?: string;
      actualPrevious: number;
      actualCurrent: number;
      target: number;
      ecPrevSet: Set<string>;
      ecCurrSet: Set<string>;
    }>();

    // Seed from calculation.salesmanPerformances to keep targets
    calculation?.salesmanPerformances.forEach(s => {
      const match = matchesNonDateFilters({
        salesmanId: s.salesmanId,
        salesmanName: s.salesmanName,
        area: s.area || '',
        rayon: s.rayon || '',
      });
      if (match) {
        map.set(s.salesmanId, {
          salesmanId: s.salesmanId,
          salesmanName: s.salesmanName,
          area: s.area || '',
          depo: s.depo || '',
          pma: s.pma || '',
          cabang: s.cabang || '',
          actualPrevious: 0,
          actualCurrent: 0,
          target: s.target || 0,
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
        });
      }
    });

    activePrevTxs.forEach(t => {
      const slsId = t.salesmanId || 'UNASSIGNED';
      if (!map.has(slsId)) {
        map.set(slsId, {
          salesmanId: slsId,
          salesmanName: t.salesmanName || slsId,
          area: t.area || '',
          depo: t.depo || '',
          pma: t.pma || '',
          cabang: t.cabang || '',
          actualPrevious: 0,
          actualCurrent: 0,
          target: 0,
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
        });
      }
      const item = map.get(slsId)!;
      item.actualPrevious += (t.salesValue || 0);
      if (t.salesValue > 0 && t.outletId) item.ecPrevSet.add(t.outletId);
      if (t.area && !item.area) item.area = t.area;
      if (t.depo && !item.depo) item.depo = t.depo;
      if (t.pma && !item.pma) item.pma = t.pma;
      if (t.cabang && !item.cabang) item.cabang = t.cabang;
    });

    activeCurrTxs.forEach(t => {
      const slsId = t.salesmanId || 'UNASSIGNED';
      if (!map.has(slsId)) {
        map.set(slsId, {
          salesmanId: slsId,
          salesmanName: t.salesmanName || slsId,
          area: t.area || '',
          depo: t.depo || '',
          pma: t.pma || '',
          cabang: t.cabang || '',
          actualPrevious: 0,
          actualCurrent: 0,
          target: 0,
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
        });
      }
      const item = map.get(slsId)!;
      item.actualCurrent += (t.salesValue || 0);
      if (t.salesValue > 0 && t.outletId) item.ecCurrSet.add(t.outletId);
      if (t.area && !item.area) item.area = t.area;
      if (t.depo && !item.depo) item.depo = t.depo;
      if (t.pma && !item.pma) item.pma = t.pma;
      if (t.cabang && !item.cabang) item.cabang = t.cabang;
    });

    return Array.from(map.values()).map(s => {
      const growthRate = s.actualPrevious > 0 
        ? ((s.actualCurrent - s.actualPrevious) / s.actualPrevious) * 100 
        : (s.actualCurrent > 0 ? null : 0);
      
      const ecPrev = s.ecPrevSet.size;
      const ecCurr = s.ecCurrSet.size;
      const growthEC = ecPrev > 0 ? ((ecCurr - ecPrev) / ecPrev) * 100 : (ecCurr > 0 ? null : 0);

      const achievementRate = s.target > 0 
        ? (s.actualCurrent / s.target) * 100 
        : null;

      let growthStatus: 'POSITIVE' | 'NEGATIVE' | 'NEW_SALES' | 'NO_DATA' = 'NO_DATA';
      if (s.actualPrevious === 0 && s.actualCurrent > 0) {
        growthStatus = 'NEW_SALES';
      } else if (growthRate !== null) {
        growthStatus = growthRate >= 0 ? 'POSITIVE' : 'NEGATIVE';
      }

      return {
        ...s,
        ecPrev,
        ecCurr,
        growthEC,
        growthRate,
        growthStatus,
        achievementRate,
      };
    }).sort((a, b) => b.actualCurrent - a.actualCurrent);
  }, [calculation, activePrevTxs, activeCurrTxs, selectedSalesmen, selectedOutletType, selectedChannels, selectedMarkNewList, selectedAreas, selectedRayons, searchFilter, filters]);

  const filteredSalesmanPerformances = useMemo(() => {
    return dateAwareSalesmanPerformances.filter(s => {
      if (selectedSalesmen.length > 0 && selectedSalesmen.length < salesmenList.length) {
        if (!selectedSalesmen.includes(s.salesmanId)) return false;
      }
      if (!matchesGrowthOmsetFilter(s.actualPrevious, s.actualCurrent, s.growthRate)) return false;
      if (!matchesGrowthEcFilter(s.ecPrev, s.ecCurr, s.growthEC)) return false;
      return true;
    });
  }, [dateAwareSalesmanPerformances, selectedSalesmen, salesmenList.length, selectedGrowthOmsetList, selectedGrowthEcList]);

  const filteredDepoPmaPerformances = useMemo(() => {
    const isGenericTierPma = (val?: string) => {
      if (!val) return true;
      const u = String(val).trim().toUpperCase();
      return ['GOLD', 'SILVER', 'BRONZE', 'PLATINUM', 'REGULER', 'REGULAR', 'OK', 'AKTIF', 'ACTIVE', '-'].includes(u);
    };
    const isGenericDefaultDepo = (val?: string) => {
      if (!val) return true;
      const u = String(val).trim().toUpperCase();
      return u === 'DEPO BONE PUSAT' || u === 'DEPO UTAMA' || u === '-';
    };
    const resolveDepoPmaLabel = (s: any): string => {
      const expDepo = !isGenericDefaultDepo(s.depo) ? String(s.depo).trim() : '';
      const expPma = !isGenericTierPma(s.pma) ? String(s.pma).trim() : '';
      const area = s.area ? String(s.area).trim() : '';
      const cabang = s.cabang ? String(s.cabang).trim() : '';
      const rawDepo = s.depo ? String(s.depo).trim() : '';
      const rawPma = s.pma ? String(s.pma).trim() : '';

      if (expDepo && area && !expDepo.toUpperCase().includes(area.toUpperCase()) && !area.toUpperCase().includes(expDepo.toUpperCase())) {
        return `${expDepo} - ${area}`;
      }
      if (expPma && area && !expPma.toUpperCase().includes(area.toUpperCase()) && !area.toUpperCase().includes(expPma.toUpperCase())) {
        return `${expPma} - ${area}`;
      }
      if (expDepo) return expDepo;
      if (expPma) return expPma;
      if (area) return area;
      if (cabang) return cabang;
      if (rawDepo) return rawDepo;
      if (rawPma) return rawPma;
      return 'DEPO / PMA UMUM';
    };

    const grpMap = new Map<string, {
      depoPmaName: string;
      salesmenCount: number;
      actualPrevious: number;
      actualCurrent: number;
      target: number;
      ecPrevSet: Set<string>;
      ecCurrSet: Set<string>;
    }>();

    filteredSalesmanPerformances.forEach((s: any) => {
      const label = resolveDepoPmaLabel(s);
      const key = label.toUpperCase();
      let grp = grpMap.get(key);
      if (!grp) {
        grp = {
          depoPmaName: label,
          salesmenCount: 0,
          actualPrevious: 0,
          actualCurrent: 0,
          target: 0,
          ecPrevSet: new Set(),
          ecCurrSet: new Set(),
        };
        grpMap.set(key, grp);
      }
      grp.salesmenCount += 1;
      grp.actualPrevious += (s.actualPrevious || 0);
      grp.actualCurrent += (s.actualCurrent || 0);
      grp.target += (s.target || 0);
      if (s.ecPrevSet) s.ecPrevSet.forEach((o: string) => grp!.ecPrevSet.add(o));
      if (s.ecCurrSet) s.ecCurrSet.forEach((o: string) => grp!.ecCurrSet.add(o));
    });

    return Array.from(grpMap.values()).map(g => {
      const growthRate = g.actualPrevious > 0
        ? ((g.actualCurrent - g.actualPrevious) / g.actualPrevious) * 100
        : (g.actualCurrent > 0 ? null : 0);
      const ecPrev = g.ecPrevSet.size;
      const ecCurr = g.ecCurrSet.size;
      const growthEC = ecPrev > 0 ? ((ecCurr - ecPrev) / ecPrev) * 100 : (ecCurr > 0 ? null : 0);
      const achievementRate = g.target > 0 ? (g.actualCurrent / g.target) * 100 : null;
      let growthStatus: 'POSITIVE' | 'NEGATIVE' | 'NEW_SALES' | 'NO_DATA' = 'NO_DATA';
      if (g.actualPrevious === 0 && g.actualCurrent > 0) {
        growthStatus = 'NEW_SALES';
      } else if (growthRate !== null) {
        growthStatus = growthRate >= 0 ? 'POSITIVE' : 'NEGATIVE';
      }
      return {
        ...g,
        ecPrev,
        ecCurr,
        growthEC,
        growthRate,
        growthStatus,
        achievementRate,
      };
    }).sort((a, b) => b.actualCurrent - a.actualCurrent);
  }, [filteredSalesmanPerformances]);

  // ==========================================
  // TABLE COLUMNS
  // ==========================================

  // A0. Depo / PMA Comparison Table Columns
  const depoPmaComparisonColumns: ColumnDef<any>[] = [
    {
      key: 'depoPmaName',
      header: 'Depo / PMA',
      accessor: (row) => row.depoPmaName,
      render: (row) => (
        <div>
          <div className="font-bold text-amber-300 font-mono">{row.depoPmaName}</div>
          <div className="text-[10px] text-slate-500 font-mono">{row.salesmenCount} Salesman</div>
        </div>
      ),
    },
    {
      key: 'actualPrevious',
      header: `Sales ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.actualPrevious,
      render: (row) => (
        <span className="font-mono text-slate-300">
          {formatRupiah(row.actualPrevious)}
        </span>
      ),
    },
    {
      key: 'actualCurrent',
      header: `Sales ${currLabel}`,
      align: 'right',
      accessor: (row) => row.actualCurrent,
      render: (row) => (
        <span className="font-mono font-bold text-cyan-300">
          {formatRupiah(row.actualCurrent)}
        </span>
      ),
    },
    {
      key: 'growthRate',
      header: 'Growth Omset %',
      align: 'right',
      accessor: (row) => row.growthRate ?? -999,
      render: (row) => {
        if (row.growthStatus === 'NEW_SALES') {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW SALES</span>
            </span>
          );
        }
        if (row.growthRate === null) {
          return <span className="text-slate-500 font-mono text-xs">N/A</span>;
        }
        const isUp = row.growthRate > 0.05;
        const isDown = row.growthRate < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren Omset Naik' : isDown ? 'Tren Omset Turun' : 'Tren Omset Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthRate)}</span>
          </span>
        );
      },
    },
    {
      key: 'ecPrevious',
      header: `EC ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.ecPrev ?? 0,
      render: (row) => <span className="font-mono text-slate-400 text-xs">{row.ecPrev ?? 0} Toko</span>,
    },
    {
      key: 'ecCurrent',
      header: `EC ${currLabel}`,
      align: 'right',
      accessor: (row) => row.ecCurr ?? 0,
      render: (row) => <span className="font-mono font-bold text-amber-300 text-xs">{row.ecCurr ?? 0} Toko</span>,
    },
    {
      key: 'growthEC',
      header: 'Growth EC %',
      align: 'right',
      accessor: (row) => row.growthEC ?? -999,
      render: (row) => {
        if (row.ecPrev === 0 && row.ecCurr > 0) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW EC</span>
            </span>
          );
        }
        if (row.growthEC === null || row.growthEC === undefined) {
          return <span className="text-slate-500 font-mono text-xs">-</span>;
        }
        const isUp = row.growthEC > 0.05;
        const isDown = row.growthEC < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren EC Naik' : isDown ? 'Tren EC Turun' : 'Tren EC Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthEC)}</span>
          </span>
        );
      },
    },
    {
      key: 'target',
      header: `Target ${currLabel}`,
      align: 'right',
      accessor: (row) => row.target,
      render: (row) => (
        <span className="font-mono text-slate-400">
          {row.target > 0 ? formatRupiah(row.target) : 'N/A'}
        </span>
      ),
    },
    {
      key: 'achievementRate',
      header: 'Achievement %',
      align: 'right',
      accessor: (row) => row.achievementRate ?? -1,
      render: (row) => (
        <span className={`font-mono font-bold ${
          row.achievementRate !== null && row.achievementRate >= 100 ? 'text-emerald-400' : 'text-slate-200'
        }`}>
          {row.achievementRate !== null ? `${row.achievementRate.toFixed(1)}%` : 'N/A'}
        </span>
      ),
    },
  ];

  // A. Salesman Table Columns
  const salesmanColumns: ColumnDef<any>[] = [
    {
      key: 'salesmanId',
      header: 'KD SLS',
      render: (row) => <span className="font-mono text-cyan-400 text-xs">{row.salesmanId}</span>,
    },
    {
      key: 'salesmanName',
      header: 'Nama Salesman',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-200">{row.salesmanName}</div>
          <div className="text-[10px] text-slate-500 font-mono">{row.area || '-'}</div>
        </div>
      ),
    },
    {
      key: 'actualPrevious',
      header: `Sales ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.actualPrevious,
      render: (row) => (
        <span className="font-mono text-slate-300">
          {formatRupiah(row.actualPrevious)}
        </span>
      ),
    },
    {
      key: 'actualCurrent',
      header: `Sales ${currLabel}`,
      align: 'right',
      accessor: (row) => row.actualCurrent,
      render: (row) => (
        <span className="font-mono font-bold text-cyan-300">
          {formatRupiah(row.actualCurrent)}
        </span>
      ),
    },
    {
      key: 'growthRate',
      header: 'Growth Omset %',
      align: 'right',
      accessor: (row) => row.growthRate ?? -999,
      render: (row) => {
        if (row.growthStatus === 'NEW_SALES') {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW SALES</span>
            </span>
          );
        }
        if (row.growthRate === null) {
          return <span className="text-slate-500 font-mono text-xs">N/A</span>;
        }
        const isUp = row.growthRate > 0.05;
        const isDown = row.growthRate < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren Omset Naik' : isDown ? 'Tren Omset Turun' : 'Tren Omset Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthRate)}</span>
          </span>
        );
      },
    },
    {
      key: 'ecPrevious',
      header: `EC ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.ecPrev ?? 0,
      render: (row) => <span className="font-mono text-slate-400 text-xs">{row.ecPrev ?? 0} Toko</span>,
    },
    {
      key: 'ecCurrent',
      header: `EC ${currLabel}`,
      align: 'right',
      accessor: (row) => row.ecCurr ?? 0,
      render: (row) => <span className="font-mono font-bold text-amber-300 text-xs">{row.ecCurr ?? 0} Toko</span>,
    },
    {
      key: 'growthEC',
      header: 'Growth EC %',
      align: 'right',
      accessor: (row) => row.growthEC ?? -999,
      render: (row) => {
        if (row.ecPrev === 0 && row.ecCurr > 0) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW EC</span>
            </span>
          );
        }
        if (row.growthEC === null || row.growthEC === undefined) {
          return <span className="text-slate-500 font-mono text-xs">-</span>;
        }
        const isUp = row.growthEC > 0.05;
        const isDown = row.growthEC < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren EC Naik' : isDown ? 'Tren EC Turun' : 'Tren EC Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthEC)}</span>
          </span>
        );
      },
    },
    {
      key: 'target',
      header: `Target ${currLabel}`,
      align: 'right',
      accessor: (row) => row.target,
      render: (row) => (
        <span className="font-mono text-slate-400">
          {row.target > 0 ? formatRupiah(row.target) : 'N/A'}
        </span>
      ),
    },
    {
      key: 'achievementRate',
      header: 'Achievement %',
      align: 'right',
      accessor: (row) => row.achievementRate ?? -1,
      render: (row) => (
        <span className={`font-mono font-bold ${
          row.achievementRate !== null && row.achievementRate >= 100 ? 'text-emerald-400' : 'text-slate-200'
        }`}>
          {row.achievementRate !== null ? `${row.achievementRate.toFixed(1)}%` : 'N/A'}
        </span>
      ),
    },
  ];

  // B. Eceran Columns - Grouped By Eceran (MARK NEW)
  const eceranColumns: ColumnDef<any>[] = [
    {
      key: 'markNew',
      header: 'By Eceran',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Store className="w-3.5 h-3.5" />
          </span>
          <div>
            <div className="font-bold text-slate-100 font-mono text-xs">{row.markNew}</div>
            <div className="text-[10px] text-slate-500">
              Kategori MARK NEW &bull; {row.totalOutlets ? `${row.totalOutlets} Outlet` : 'Eceran'}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'omsetPrevious',
      header: `Omset ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.omsetPrev,
      render: (row) => <span className="font-mono text-slate-300">{formatRupiah(row.omsetPrev)}</span>,
    },
    {
      key: 'omsetCurrent',
      header: `Omset ${currLabel}`,
      align: 'right',
      accessor: (row) => row.omsetCurr,
      render: (row) => <span className="font-mono font-bold text-cyan-300">{formatRupiah(row.omsetCurr)}</span>,
    },
    {
      key: 'growthOmset',
      header: 'Growth Omset',
      align: 'right',
      accessor: (row) => row.growthOmset ?? -999,
      render: (row) => {
        if (row.growthOmset === null) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW SALES</span>
            </span>
          );
        }
        const isUp = row.growthOmset > 0.05;
        const isDown = row.growthOmset < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren Omset Naik' : isDown ? 'Tren Omset Turun' : 'Tren Omset Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthOmset)}</span>
          </span>
        );
      },
    },
    {
      key: 'fakturPrevious',
      header: `EC ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.fakturPrev,
      render: (row) => (
        <span className="font-mono text-slate-400" title="Jumlah NO FAKTUR unik">
          {formatNumber(row.fakturPrev)} EC
        </span>
      ),
    },
    {
      key: 'fakturCurrent',
      header: `EC ${currLabel}`,
      align: 'right',
      accessor: (row) => row.fakturCurr,
      render: (row) => (
        <span className="font-mono font-semibold text-slate-200" title="Jumlah NO FAKTUR unik">
          {formatNumber(row.fakturCurr)} EC
        </span>
      ),
    },
    {
      key: 'growthFaktur',
      header: 'Growth EC',
      align: 'right',
      accessor: (row) => row.growthFaktur ?? -999,
      render: (row) => {
        if (row.growthFaktur === null) {
          return (
            <span className="text-cyan-400 font-mono text-xs inline-flex items-center justify-end gap-0.5">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW</span>
            </span>
          );
        }
        const isUp = row.growthFaktur > 0.05;
        const isDown = row.growthFaktur < -0.05;
        return (
          <span className={`font-mono text-xs font-semibold inline-flex items-center justify-end gap-1 ${
            isUp ? 'text-emerald-400' : isDown ? 'text-rose-400' : 'text-amber-300'
          }`}>
            {isUp ? (
              <ArrowUpRight className="w-3 h-3 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3 h-3 shrink-0" />
            ) : (
              <Minus className="w-3 h-3 shrink-0" />
            )}
            <span>{formatPercent(row.growthFaktur)}</span>
          </span>
        );
      },
    },
    {
      key: 'ecPrevious',
      header: `ROA ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.ecPrev,
      render: (row) => <span className="font-mono text-slate-400">{row.ecPrev} Toko</span>,
    },
    {
      key: 'ecCurrent',
      header: `ROA ${currLabel}`,
      align: 'right',
      accessor: (row) => row.ecCurr,
      render: (row) => <span className="font-mono font-bold text-amber-300">{row.ecCurr} Toko</span>,
    },
    {
      key: 'growthEC',
      header: 'Growth ROA',
      align: 'right',
      accessor: (row) => row.growthEC ?? -999,
      render: (row) => {
        if (row.growthEC === null) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW EC</span>
            </span>
          );
        }
        const isUp = row.growthEC > 0.05;
        const isDown = row.growthEC < -0.05;
        return (
          <span className={`font-mono text-xs font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren EC Naik' : isDown ? 'Tren EC Turun' : 'Tren EC Tetap / Stabil'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthEC)}</span>
          </span>
        );
      },
    },
    {
      key: 'dropSize',
      header: 'Drop Size / ROA',
      align: 'right',
      accessor: (row) => row.dropSize,
      render: (row) => <span className="font-mono text-slate-300 text-xs">{formatRupiah(row.dropSize)}</span>,
    },
    {
      key: 'contribOmset',
      header: 'Kontribusi %',
      align: 'right',
      accessor: (row) => row.contribOmset,
      render: (row) => <span className="font-mono text-cyan-300 text-xs font-bold">{row.contribOmset ? `${row.contribOmset.toFixed(1)}%` : '0%'}</span>,
    },
  ];

  // C. Outlet Table Columns
  const outletColumns: ColumnDef<any>[] = [
    {
      key: 'outletId',
      header: 'KD OUTLET',
      render: (row) => <span className="font-mono text-cyan-400 text-xs font-semibold">{row.outletId}</span>,
    },
    {
      key: 'outletName',
      header: 'Nama Outlet',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-200">{row.outletName}</div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-[10px] px-1.5 py-0.2 bg-slate-800 text-slate-400 rounded font-mono">
              {row.channel || 'GENERAL'}
            </span>
            <span className="text-[10px] text-slate-500 font-mono">{row.rayon || row.area || ''}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'salesmanName',
      header: 'Salesman',
      render: (row) => (
        <div>
          <div className="text-xs text-slate-300 font-medium">{row.salesmanName}</div>
          <div className="text-[10px] text-slate-500 font-mono">{row.salesmanId}</div>
        </div>
      ),
    },
    {
      key: 'omsetPrev',
      header: `Omset ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.omsetPrev,
      render: (row) => (
        <span className="font-mono text-slate-300 text-xs">
          {row.omsetPrev > 0 ? formatRupiah(row.omsetPrev) : '-'}
        </span>
      ),
    },
    {
      key: 'omsetCurr',
      header: `Omset ${currLabel}`,
      align: 'right',
      accessor: (row) => row.omsetCurr,
      render: (row) => (
        <span className="font-mono font-bold text-cyan-300 text-xs">
          {row.omsetCurr > 0 ? formatRupiah(row.omsetCurr) : '-'}
        </span>
      ),
    },
    {
      key: 'growthOmset',
      header: 'Growth Omset',
      align: 'right',
      accessor: (row) => row.growthOmset ?? -999,
      render: (row) => {
        if (row.status === 'NEW_ACTIVE') {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW ACTIVE</span>
            </span>
          );
        }
        if (row.status === 'DROP') {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-rose-950/60 text-rose-300 font-bold border border-rose-800/60 inline-flex items-center justify-end gap-1">
              <ArrowDownRight className="w-3 h-3" />
              <span>DROP OUTLET</span>
            </span>
          );
        }
        if (row.status === 'NOT_BUYING') {
          return (
            <span className="text-slate-500 font-mono text-xs inline-flex items-center justify-end gap-1">
              <Minus className="w-3 h-3" />
              <span>0.0%</span>
            </span>
          );
        }
        const val = row.growthOmset || 0;
        const isUp = val > 0.05;
        const isDown = val < -0.05;
        return (
          <span className={`font-mono font-bold text-xs inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren Omset Naik' : isDown ? 'Tren Omset Turun' : 'Tren Omset Tetap'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(val)}</span>
          </span>
        );
      },
    },
    {
      key: 'qtyPrev',
      header: `Qty ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.qtyPrev,
      render: (row) => <span className="font-mono text-slate-400 text-xs">{row.qtyPrev > 0 ? formatNumber(row.qtyPrev) : '-'}</span>,
    },
    {
      key: 'qtyCurr',
      header: `Qty ${currLabel}`,
      align: 'right',
      accessor: (row) => row.qtyCurr,
      render: (row) => <span className="font-mono font-semibold text-slate-200 text-xs">{row.qtyCurr > 0 ? formatNumber(row.qtyCurr) : '-'}</span>,
    },
    {
      key: 'ecGrowthTrend',
      header: 'Tren EC (Beli)',
      align: 'center',
      accessor: (row) => (row.omsetCurr > 0 ? 1 : 0) - (row.omsetPrev > 0 ? 1 : 0),
      render: (row) => {
        const prevActive = row.omsetPrev > 0 ? 1 : 0;
        const currActive = row.omsetCurr > 0 ? 1 : 0;
        if (prevActive === 0 && currActive === 1) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-950/50 text-emerald-300 border border-emerald-800/50 inline-flex items-center justify-center gap-1">
              <ArrowUpRight className="w-3 h-3 text-emerald-400" />
              <span>EC Naik (+1)</span>
            </span>
          );
        }
        if (prevActive === 1 && currActive === 0) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-950/50 text-rose-300 border border-rose-800/50 inline-flex items-center justify-center gap-1">
              <ArrowDownRight className="w-3 h-3 text-rose-400" />
              <span>EC Turun (-1)</span>
            </span>
          );
        }
        if (prevActive === 1 && currActive === 1) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-950/40 text-amber-300 border border-amber-800/40 inline-flex items-center justify-center gap-1">
              <Minus className="w-3 h-3 text-amber-400" />
              <span>EC Tetap (1&rarr;1)</span>
            </span>
          );
        }
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono text-slate-500 bg-slate-900 border border-slate-800 inline-flex items-center justify-center gap-1">
            <Minus className="w-3 h-3 text-slate-500" />
            <span>Tetap (0)</span>
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status Komparasi',
      align: 'center',
      render: (row) => {
        if (row.status === 'GROWTH_UP') {
          return (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-950/60 text-emerald-300 border border-emerald-800/60 flex items-center justify-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              RO Tumbuh
            </span>
          );
        }
        if (row.status === 'GROWTH_DOWN') {
          return (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-950/60 text-amber-300 border border-amber-800/60 flex items-center justify-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              RO Turun
            </span>
          );
        }
        if (row.status === 'DROP') {
          return (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-950/60 text-rose-300 border border-rose-800/60 flex items-center justify-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
              Drop Outlet
            </span>
          );
        }
        if (row.status === 'NEW_ACTIVE') {
          return (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-950/60 text-cyan-300 border border-cyan-800/60 flex items-center justify-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              New Active
            </span>
          );
        }
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-500">
            Belum Beli
          </span>
        );
      },
    },
  ];

  // D. Daily Comparison Columns
  const dailyColumns: ColumnDef<any>[] = [
    {
      key: 'day',
      header: 'Tanggal (Hari)',
      align: 'center',
      render: (row) => (
        <span className="font-mono font-bold text-cyan-400 text-sm">
          Hari ke-{row.day}
        </span>
      ),
    },
    {
      key: 'prevSales',
      header: `Sales ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.prevSales,
      render: (row) => <span className="font-mono text-slate-300">{formatRupiah(row.prevSales)}</span>,
    },
    {
      key: 'currSales',
      header: `Sales ${currLabel}`,
      align: 'right',
      accessor: (row) => row.currSales,
      render: (row) => <span className="font-mono font-bold text-cyan-300">{formatRupiah(row.currSales)}</span>,
    },
    {
      key: 'growthSales',
      header: 'Growth Omset',
      align: 'right',
      accessor: (row) => row.growthSales ?? -999,
      render: (row) => {
        if (row.growthSales === null) {
          return (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/40 text-cyan-300 font-bold border border-cyan-700/50 inline-flex items-center justify-end gap-1">
              <ArrowUpRight className="w-3 h-3" />
              <span>NEW</span>
            </span>
          );
        }
        const isUp = row.growthSales > 0.05;
        const isDown = row.growthSales < -0.05;
        return (
          <span className={`font-mono font-bold inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border text-xs ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren Omset Naik' : isDown ? 'Tren Omset Turun' : 'Tren Omset Tetap'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{formatPercent(row.growthSales)}</span>
          </span>
        );
      },
    },
    {
      key: 'prevQty',
      header: `Qty ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.prevQty,
      render: (row) => <span className="font-mono text-slate-400">{formatNumber(row.prevQty)}</span>,
    },
    {
      key: 'currQty',
      header: `Qty ${currLabel}`,
      align: 'right',
      accessor: (row) => row.currQty,
      render: (row) => <span className="font-mono font-semibold text-slate-200">{formatNumber(row.currQty)}</span>,
    },
    {
      key: 'prevEC',
      header: `EC ${prevLabel}`,
      align: 'right',
      accessor: (row) => row.prevEC,
      render: (row) => <span className="font-mono text-slate-400">{row.prevEC} Toko</span>,
    },
    {
      key: 'currEC',
      header: `EC ${currLabel}`,
      align: 'right',
      accessor: (row) => row.currEC,
      render: (row) => <span className="font-mono font-bold text-amber-300">{row.currEC} Toko</span>,
    },
    {
      key: 'diffEC',
      header: 'Growth & Selisih EC',
      align: 'right',
      accessor: (row) => row.diffEC,
      render: (row) => {
        const isUp = row.diffEC > 0;
        const isDown = row.diffEC < 0;
        const pctText = row.growthEC === null
          ? 'NEW'
          : `${row.growthEC >= 0 ? '+' : ''}${row.growthEC.toFixed(1)}%`;
        return (
          <span className={`font-mono font-bold text-xs inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded border ${
            isUp
              ? 'text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
              : isDown
              ? 'text-rose-400 bg-rose-950/40 border-rose-800/50'
              : 'text-amber-300 bg-amber-950/40 border-amber-800/50'
          }`} title={isUp ? 'Tren EC Naik' : isDown ? 'Tren EC Turun' : 'Tren EC Tetap'}>
            {isUp ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : isDown ? (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Minus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isUp ? `+${row.diffEC}` : row.diffEC} Toko ({pctText})</span>
          </span>
        );
      },
    },
  ];

  const fiveWReport = useMemo(() => {
    return generateMonthComparison5W(calculation, prevTransactions, currTransactions, settings);
  }, [calculation, prevTransactions, currTransactions, settings]);

  return (
    <div className="space-y-6">
      {/* 1. Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-cyan-950/80 border border-cyan-800/50 text-cyan-400">
              <TrendingUp className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2 flex-wrap">
                <span>Komparasi Bulan: <span className="text-indigo-300 font-mono">{prevLabel}</span> vs <span className="text-cyan-300 font-mono">{currLabel}</span></span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-medium">
                  Sesuai Data Database Terupload
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Monitoring komparasi multi-dimensi: Salesman, Eceran (Omset, Qty, EC), Outlet, dan Analisa Harian ({prevLabel} vs {currLabel}).
              </p>
            </div>
          </div>
        </div>

        {/* Global Date Filter Badge & Capture Button */}
        <div className="flex flex-wrap items-center gap-3">
          {onUpdatePeriodLabel && (
            <button
              type="button"
              onClick={() => {
                setModalPrevText(prevLabel);
                setModalCurrText(currLabel);
                setShowPeriodModal(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-cyan-300 border border-slate-700 hover:border-cyan-500/50 text-xs font-mono flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              title="Sesuaikan atau ganti label periode komparasi bulan"
            >
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              <span>Ubah Periode</span>
            </button>
          )}

          <CaptureJpgButton
            targetId="main-capture-area"
            fileName={`Komparasi_${prevLabel.replace(/\s+/g, '_')}_vs_${currLabel.replace(/\s+/g, '_')}.jpg`}
            label="Capture JPG"
          />

          <div className="flex flex-wrap items-center gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs">
            <CalendarRange className="w-4 h-4 text-cyan-400" />
            <div className="flex items-center gap-2 font-mono flex-wrap">
              <span className="text-slate-400">{prevLabel}:</span>
              <span className="font-bold text-indigo-300 bg-indigo-950/70 px-2 py-0.5 rounded border border-indigo-700/50">
                {prevSelectedDays.length === 31 ? 'Semua (31 Hari)' : `${prevSelectedDays.length} Hari Terpilih`}
              </span>
              <span className="text-slate-600">vs</span>
              <span className="text-slate-400">{currLabel}:</span>
              <span className="font-bold text-cyan-300 bg-cyan-950/70 px-2 py-0.5 rounded border border-cyan-700/50">
                {currSelectedDays.length === 31 ? 'Semua (31 Hari)' : `${currSelectedDays.length} Hari Terpilih`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Period Adjustment Modal */}
      {showPeriodModal && onUpdatePeriodLabel && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-cyan-400">
                <Calendar className="w-5 h-5" />
                <h3 className="font-bold text-slate-100 text-sm">Sesuaikan Periode Komparasi</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPeriodModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              Pilih preset periode sesuai data yang diupload ke database, atau ketik label periode manual:
            </p>

            <div className="space-y-2">
              <label className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">
                Preset Cepat:
              </label>
              <div className="grid grid-cols-1 gap-2">
                {[
                  { prev: 'SEPTEMBER 2026', curr: 'OKTOBER 2026', desc: 'Bulan Lalu: September 2026 vs Bulan Ini: Oktober 2026 (Aktif)' },
                  { prev: 'OKTOBER 2026', curr: 'NOVEMBER 2026', desc: 'Bulan Lalu: Oktober 2026 vs Bulan Ini: November 2026' },
                  { prev: 'AGUSTUS 2026', curr: 'SEPTEMBER 2026', desc: 'Bulan Lalu: Agustus 2026 vs Bulan Ini: September 2026' },
                ].map(item => (
                  <button
                    key={`${item.prev}-${item.curr}`}
                    type="button"
                    onClick={() => {
                      onUpdatePeriodLabel('previous_month', item.prev);
                      onUpdatePeriodLabel('current_month', item.curr);
                      setShowPeriodModal(false);
                    }}
                    className={`p-3 text-left rounded-xl border transition-all ${
                      prevLabel === item.prev && currLabel === item.curr
                        ? 'bg-cyan-950/50 border-cyan-500/80 text-cyan-200 ring-1 ring-cyan-500/50'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="font-bold font-mono text-xs flex items-center justify-between">
                      <span>{item.prev} vs {item.curr}</span>
                      {prevLabel === item.prev && currLabel === item.curr && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-800">
              <div>
                <label className="text-[11px] font-mono text-indigo-300 block mb-1">
                  Label Bulan Lalu (Database 1):
                </label>
                <input
                  type="text"
                  value={modalPrevText}
                  onChange={(e) => setModalPrevText(e.target.value.toUpperCase())}
                  placeholder="SEPTEMBER 2026"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-cyan-300 block mb-1">
                  Label Bulan Ini (Database 2):
                </label>
                <input
                  type="text"
                  value={modalCurrText}
                  onChange={(e) => setModalCurrText(e.target.value.toUpperCase())}
                  placeholder="OKTOBER 2026"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPeriodModal(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (modalPrevText.trim()) onUpdatePeriodLabel('previous_month', modalPrevText.trim());
                  if (modalCurrText.trim()) onUpdatePeriodLabel('current_month', modalCurrText.trim());
                  setShowPeriodModal(false);
                }}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold transition-colors"
              >
                Terapkan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5W + 1H & ROOT CAUSE ANALYSIS CARD */}
      <FiveWOneHAnalysisCard report={fiveWReport} defaultExpanded={false} />

      {/* 2. Pilihan Tanggal Perbandingan Harian Terpisah untuk Masing-Masing Bulan */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 shadow-sm space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-xs font-bold text-slate-100">
                Pilihan Tanggal Perbandingan Harian (Terpisah untuk Masing-Masing Bulan)
              </span>
              <span className="text-[10px] text-slate-400">
                · Pilih satu atau lebih dari 1 tanggal secara independen untuk {prevLabel} dan {currLabel}.
              </span>
            </div>
          </div>

          {/* Quick sync options */}
          <div className="flex flex-wrap items-center gap-1 text-[10px]">
            <button
              onClick={() => {
                setPrevSelectedDays(Array.from({ length: 31 }, (_, i) => i + 1));
                setCurrSelectedDays(Array.from({ length: 31 }, (_, i) => i + 1));
              }}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-all"
            >
              Pilih Semua Kedua Bulan
            </button>
            <button
              onClick={() => setPrevSelectedDays([...currSelectedDays])}
              className="px-2 py-0.5 rounded bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-800/40 font-medium transition-all"
              title="Salin tanggal terpilih dari Bulan Ini ke Bulan Lalu"
            >
              Samakan ({currLabel} &rarr; {prevLabel})
            </button>
            <button
              onClick={() => setCurrSelectedDays([...prevSelectedDays])}
              className="px-2 py-0.5 rounded bg-cyan-950/60 hover:bg-cyan-900/80 text-cyan-300 border border-cyan-800/40 font-medium transition-all"
              title="Salin tanggal terpilih dari Bulan Lalu ke Bulan Ini"
            >
              Samakan ({prevLabel} &rarr; {currLabel})
            </button>
          </div>
        </div>

        {/* DUA PANEL TERPISAH: BULAN LALU & BULAN INI */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {/* ========================================= */}
          {/* PANEL KIRI: BULAN LALU ({prevLabel})     */}
          {/* ========================================= */}
          <div className="bg-slate-950/80 border border-indigo-900/40 rounded-lg p-2.5 space-y-1.5 relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-indigo-400" />
                <span className="font-bold text-[11px] text-indigo-200">
                  Tanggal {prevLabel} (Bulan Lalu)
                </span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/50 font-semibold">
                {prevSelectedDays.length === 31 ? 'Semua (31 Hari)' : `${prevSelectedDays.length} Hari Aktif`}
              </span>
            </div>

            {/* Database Detection Summary */}
            {prevTransactedDays.size > 0 && (
              <div className="text-[10px] text-indigo-200/90 bg-indigo-950/70 border border-indigo-800/60 rounded px-2 py-1 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shadow-[0_0_6px_#818cf8] shrink-0" />
                  <span className="truncate">Database {prevLabel}: <strong className="text-white">{prevTransactedDays.size} tanggal</strong> ada transaksi (Tgl {Array.from(prevTransactedDays).sort((a, b) => a - b).join(', ')})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setPrevSelectedDays(Array.from(prevTransactedDays).sort((a, b) => a - b))}
                  className="text-[10px] text-indigo-300 hover:text-white underline font-semibold shrink-0 cursor-pointer"
                >
                  Pilih Tgl Transaksi
                </button>
              </div>
            )}

            {/* Presets & Custom Range in Compact Row for Bulan Lalu */}
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <button
                onClick={() => setPrevSelectedDays(Array.from(prevTransactedDays).sort((a, b) => a - b))}
                className="px-1.5 py-0.5 rounded bg-indigo-900/60 hover:bg-indigo-800/80 text-indigo-200 border border-indigo-700/60 font-semibold transition-all flex items-center gap-1"
                title={`Pilih hanya ${prevTransactedDays.size} tanggal yang ada transaksi`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shadow-[0_0_6px_#818cf8]" />
                <span>Hanya Tgl Ada Transaksi ({prevTransactedDays.size})</span>
              </button>
              <button
                onClick={() => setPrevSelectedDays(Array.from({ length: 31 }, (_, i) => i + 1))}
                className={`px-1.5 py-0.5 rounded font-medium transition-all ${
                  prevSelectedDays.length === 31
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                }`}
              >
                Semua (1-31)
              </button>
              <button
                onClick={() => setPrevSelectedDays(Array.from({ length: maxCurrDay }, (_, i) => i + 1))}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 font-medium transition-all"
                title={`Pilih Tgl 1 s/d ${maxCurrDay}`}
              >
                Cut-Off (1-{maxCurrDay})
              </button>
              <button
                onClick={() => setPrevSelectedDays([1, 2, 3, 4, 5, 6, 7])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M1
              </button>
              <button
                onClick={() => setPrevSelectedDays([8, 9, 10, 11, 12, 13, 14])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M2
              </button>
              <button
                onClick={() => setPrevSelectedDays([15, 16, 17, 18, 19, 20, 21])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M3
              </button>
              <button
                onClick={() => setPrevSelectedDays([22, 23, 24, 25, 26, 27, 28])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M4
              </button>

              {/* Inline Custom Range input for Bulan Lalu */}
              <div className="flex items-center gap-1 text-[10px] text-slate-400 ml-1">
                <span>Rentang:</span>
                <input
                  type="number"
                  min={1}
                  max={prevRangeEnd}
                  value={prevRangeStart}
                  onChange={(e) => setPrevRangeStart(Math.max(1, Math.min(31, parseInt(e.target.value) || 1)))}
                  className="w-9 bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-center text-indigo-300 font-mono"
                />
                <span>-</span>
                <input
                  type="number"
                  min={prevRangeStart}
                  max={31}
                  value={prevRangeEnd}
                  onChange={(e) => setPrevRangeEnd(Math.max(prevRangeStart, Math.min(31, parseInt(e.target.value) || 31)))}
                  className="w-9 bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-center text-indigo-300 font-mono"
                />
                <button
                  onClick={() => {
                    const days: number[] = [];
                    for (let i = prevRangeStart; i <= prevRangeEnd; i++) days.push(i);
                    setPrevSelectedDays(days);
                  }}
                  className="px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 hover:bg-indigo-900 border border-indigo-800/50 font-medium"
                >
                  Terapkan
                </button>
              </div>

              <button
                onClick={() => setPrevSelectedDays([])}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-rose-400 border border-slate-800 font-medium transition-all ml-auto"
              >
                Bersihkan
              </button>
            </div>

            {/* 31-Day Selector Grid for Bulan Lalu */}
            <div className="space-y-1">
              <div className="text-[9px] text-slate-400 flex items-center justify-between">
                <span>Pilih tanggal (bisa lebih dari 1):</span>
                <div className="flex items-center gap-2.5">
                  <span className="flex items-center gap-1 text-indigo-300 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shadow-[0_0_6px_#818cf8]" />
                    Terang: Ada Transaksi ({prevTransactedDays.size} hari)
                  </span>
                  <span className="flex items-center gap-1 text-slate-600">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-800 border border-slate-700" />
                    Gelap: Tidak Ada
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-11 sm:grid-cols-16 gap-0.5">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                  const isSelected = prevSelectedDays.includes(day);
                  const hasTx = prevTransactedDays.has(day);
                  const salesVal = prevSalesByDay.get(day) || 0;

                  let btnClass = '';
                  if (hasTx) {
                    if (isSelected) {
                      btnClass = 'bg-indigo-600 text-white font-black shadow-[0_0_10px_rgba(99,102,241,0.7)] border border-indigo-200 ring-1 ring-indigo-400/80 z-10 cursor-pointer';
                    } else {
                      btnClass = 'bg-indigo-950/80 text-indigo-200 font-bold border border-indigo-500/80 hover:border-indigo-400 hover:bg-indigo-900/60 cursor-pointer';
                    }
                  } else {
                    if (isSelected) {
                      btnClass = 'bg-slate-900 text-slate-500 border border-dashed border-slate-700 opacity-50 hover:opacity-80 cursor-pointer';
                    } else {
                      btnClass = 'bg-slate-950/40 text-slate-700 border border-slate-900/70 opacity-30 hover:opacity-60 cursor-pointer';
                    }
                  }

                  return (
                    <button
                      key={day}
                      onClick={() => togglePrevDay(day)}
                      className={`h-5 rounded text-[9px] font-mono transition-all relative ${btnClass}`}
                      title={
                        hasTx
                          ? `Tgl ${day} ${prevLabel}: ${formatRupiah(salesVal)} (Ada Transaksi)\nKlik untuk ${isSelected ? 'batalkan pilihan' : 'pilih'}`
                          : `Tgl ${day} ${prevLabel}: Tidak ada transaksi`
                      }
                    >
                      {day}
                      {hasTx && (
                        <span className={`absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full ${isSelected ? 'bg-amber-300' : 'bg-indigo-400'}`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ========================================= */}
          {/* PANEL KANAN: BULAN INI ({currLabel})     */}
          {/* ========================================= */}
          <div className="bg-slate-950/80 border border-cyan-900/40 rounded-lg p-2.5 space-y-1.5 relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
                <span className="font-bold text-[11px] text-cyan-200">
                  Tanggal {currLabel} (Bulan Ini)
                </span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/50 font-semibold">
                {currSelectedDays.length === 31 ? 'Semua (31 Hari)' : `${currSelectedDays.length} Hari Aktif`}
              </span>
            </div>

            {/* Database Detection Summary */}
            {currTransactedDays.size > 0 && (
              <div className="text-[10px] text-cyan-200/90 bg-cyan-950/70 border border-cyan-800/60 rounded px-2 py-1 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee] shrink-0" />
                  <span className="truncate">Database {currLabel}: <strong className="text-white">{currTransactedDays.size} tanggal</strong> ada transaksi (Tgl {Array.from(currTransactedDays).sort((a, b) => a - b).join(', ')})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCurrSelectedDays(Array.from(currTransactedDays).sort((a, b) => a - b))}
                  className="text-[10px] text-cyan-300 hover:text-white underline font-semibold shrink-0 cursor-pointer"
                >
                  Pilih Tgl Transaksi
                </button>
              </div>
            )}

            {/* Presets & Custom Range in Compact Row for Bulan Ini */}
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <button
                onClick={() => setCurrSelectedDays(Array.from(currTransactedDays).sort((a, b) => a - b))}
                className="px-1.5 py-0.5 rounded bg-cyan-900/60 hover:bg-cyan-800/80 text-cyan-200 border border-cyan-700/60 font-semibold transition-all flex items-center gap-1"
                title={`Pilih hanya ${currTransactedDays.size} tanggal yang ada transaksi`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
                <span>Hanya Tgl Ada Transaksi ({currTransactedDays.size})</span>
              </button>
              <button
                onClick={() => setCurrSelectedDays(Array.from({ length: 31 }, (_, i) => i + 1))}
                className={`px-1.5 py-0.5 rounded font-medium transition-all ${
                  currSelectedDays.length === 31
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                }`}
              >
                Semua (1-31)
              </button>
              <button
                onClick={() => setCurrSelectedDays(Array.from({ length: maxCurrDay }, (_, i) => i + 1))}
                className={`px-1.5 py-0.5 rounded font-medium transition-all ${
                  currSelectedDays.length === maxCurrDay && currSelectedDays[0] === 1
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                }`}
                title={`Pilih Tgl 1 s/d ${maxCurrDay} (Bulan ini berjalan)`}
              >
                Cut-Off (1-{maxCurrDay})
              </button>
              <button
                onClick={() => setCurrSelectedDays([1, 2, 3, 4, 5, 6, 7])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M1
              </button>
              <button
                onClick={() => setCurrSelectedDays([8, 9, 10, 11, 12, 13, 14])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M2
              </button>
              <button
                onClick={() => setCurrSelectedDays([15, 16, 17, 18, 19, 20, 21])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M3
              </button>
              <button
                onClick={() => setCurrSelectedDays([22, 23, 24, 25, 26, 27, 28])}
                className="px-1 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 font-mono"
              >
                M4
              </button>

              {/* Inline Custom Range input for Bulan Ini */}
              <div className="flex items-center gap-1 text-[10px] text-slate-400 ml-1">
                <span>Rentang:</span>
                <input
                  type="number"
                  min={1}
                  max={currRangeEnd}
                  value={currRangeStart}
                  onChange={(e) => setCurrRangeStart(Math.max(1, Math.min(31, parseInt(e.target.value) || 1)))}
                  className="w-9 bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-center text-cyan-300 font-mono"
                />
                <span>-</span>
                <input
                  type="number"
                  min={currRangeStart}
                  max={31}
                  value={currRangeEnd}
                  onChange={(e) => setCurrRangeEnd(Math.max(currRangeStart, Math.min(31, parseInt(e.target.value) || 31)))}
                  className="w-9 bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-center text-cyan-300 font-mono"
                />
                <button
                  onClick={() => {
                    const days: number[] = [];
                    for (let i = currRangeStart; i <= currRangeEnd; i++) days.push(i);
                    setCurrSelectedDays(days);
                  }}
                  className="px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 hover:bg-cyan-900 border border-cyan-800/50 font-medium"
                >
                  Terapkan
                </button>
              </div>

              <button
                onClick={() => setCurrSelectedDays([])}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-rose-400 border border-slate-800 font-medium transition-all ml-auto"
              >
                Bersihkan
              </button>
            </div>

            {/* 31-Day Selector Grid for Bulan Ini */}
            <div className="space-y-1">
              <div className="text-[9px] text-slate-400 flex items-center justify-between">
                <span>Pilih tanggal (bisa lebih dari 1):</span>
                <div className="flex items-center gap-2.5">
                  <span className="flex items-center gap-1 text-cyan-300 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
                    Terang/Menyala: Ada Transaksi ({currTransactedDays.size} hari)
                  </span>
                  <span className="flex items-center gap-1 text-slate-600">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-800 border border-slate-700" />
                    Gelap: Tidak Ada
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-11 sm:grid-cols-16 gap-0.5">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                  const isSelected = currSelectedDays.includes(day);
                  const hasTx = currTransactedDays.has(day);
                  const salesVal = currSalesByDay.get(day) || 0;
                  const isCutoff = day === maxCurrDay;

                  let btnClass = '';
                  if (hasTx) {
                    if (isSelected) {
                      btnClass = 'bg-cyan-400 text-slate-950 font-black shadow-[0_0_10px_rgba(34,211,238,0.8)] border border-cyan-100 ring-1 ring-cyan-300/80 z-10 cursor-pointer';
                    } else {
                      btnClass = 'bg-cyan-950/80 text-cyan-200 font-bold border border-cyan-500/80 hover:border-cyan-400 hover:bg-cyan-900/60 cursor-pointer';
                    }
                  } else {
                    if (isSelected) {
                      btnClass = 'bg-slate-900 text-slate-500 border border-dashed border-slate-700 opacity-50 hover:opacity-80 cursor-pointer';
                    } else {
                      btnClass = 'bg-slate-950/40 text-slate-700 border border-slate-900/70 opacity-30 hover:opacity-60 cursor-pointer';
                    }
                  }

                  return (
                    <button
                      key={day}
                      onClick={() => toggleCurrDay(day)}
                      className={`h-5 rounded text-[9px] font-mono transition-all relative ${btnClass} ${
                        isCutoff ? 'ring-1 ring-amber-400/90' : ''
                      }`}
                      title={
                        hasTx
                          ? `Tgl ${day} ${currLabel}: ${formatRupiah(salesVal)} (Ada Transaksi)${isCutoff ? ' [Cut-Off]' : ''}\nKlik untuk ${isSelected ? 'batalkan pilihan' : 'pilih'}`
                          : `Tgl ${day} ${currLabel}: Tidak ada transaksi`
                      }
                    >
                      {day}
                      {hasTx && (
                        <span className={`absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full ${isSelected ? 'bg-slate-950' : 'bg-cyan-400'}`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* FILTER SINKRON MULTI-DIMENSI (BERLAKU UNTUK 4 TAB)     */}
      {/* ======================================================== */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Sliders className="w-5 h-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-100">
                  Sinkronisasi Filter Multi-Dimensi (Tersinkron di 4 Tab)
                </h3>
                {activeFilterCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-950 text-amber-300 border border-amber-800/50">
                    {activeFilterCount} Filter Aktif
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono text-slate-500 bg-slate-950 border border-slate-800">
                    Default (Semua Data)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Filter di bawah ini menyinkronkan data secara otomatis ke <strong>Performa By Eceran</strong>, <strong>Monitoring By Outlet</strong>, <strong>Analisa Tren Harian</strong>, dan <strong>Performa Salesman</strong>.
              </p>
            </div>
          </div>

          {activeFilterCount > 0 && (
            <button
              onClick={handleResetAllFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/50 text-xs font-semibold transition-all self-start sm:self-auto shadow-sm"
              title="Kembalikan semua filter ke kondisi awal"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Semua Filter</span>
            </button>
          )}
        </div>

        {/* Form Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* 1. Filter Salesman - Multi-Select */}
          <MultiSelectFilterMenu
            label="Filter Salesman"
            options={salesmenList.map(s => ({ id: s.id, label: s.name, subLabel: s.id }))}
            selectedValues={selectedSalesmen}
            onChange={handleSalesmenChange}
            accentColor="cyan"
            placeholder="Semua Salesman"
          />

          {/* 2. Filter Tipe Outlet */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-300 flex items-center justify-between">
              <span>Tipe Outlet:</span>
              {selectedOutletType !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedOutletType('ALL')}
                  className="text-[10px] text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                >
                  Clear
                </button>
              )}
            </label>
            <select
              value={selectedOutletType}
              onChange={(e) => setSelectedOutletType(e.target.value as any)}
              className={`w-full bg-slate-950 border rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 font-medium cursor-pointer ${
                selectedOutletType !== 'ALL' ? 'border-amber-500 bg-amber-950/20 text-amber-300 font-semibold ring-1 ring-amber-500/30' : 'border-slate-800'
              }`}
            >
              <option value="ALL">Semua Tipe (Eceran & Grosir)</option>
              <option value="ECERAN">Khusus Eceran (MARK NEW)</option>
              <option value="NON_ECERAN">Grosir & Non-Eceran</option>
            </select>
          </div>

          {/* 3. Filter Kategori By Eceran (MARK NEW) - Multi-Select (Centang > 1) */}
          <MultiSelectFilterMenu
            label="By Eceran (MARK NEW)"
            options={allMarkNewCategories.map(cat => ({ id: cat, label: cat }))}
            selectedValues={selectedMarkNewList}
            onChange={(newVals) => setSelectedMarkNewList(newVals)}
            accentColor="amber"
            placeholder="Semua Kategori Eceran"
          />

          {/* 4. Filter Channel - Multi-Select */}
          <MultiSelectFilterMenu
            label="Channel"
            options={allChannels.map(c => ({ id: c, label: c }))}
            selectedValues={selectedChannels}
            onChange={handleChannelsChange}
            accentColor="indigo"
            placeholder="Semua Channel"
          />
        </div>

        {/* Row 2: Area, Rayon, Filter Growth OMSET, Filter Growth EC, Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          {/* Area - Multi-Select */}
          <MultiSelectFilterMenu
            label="Area"
            options={allAreas.map(a => ({ id: a, label: a }))}
            selectedValues={selectedAreas}
            onChange={handleAreasChange}
            accentColor="emerald"
            placeholder="Semua Area"
          />

          {/* Rayon - Multi-Select */}
          <MultiSelectFilterMenu
            label="Rayon"
            options={allRayons.map(r => ({ id: r, label: r }))}
            selectedValues={selectedRayons}
            onChange={handleRayonsChange}
            accentColor="cyan"
            placeholder="Semua Rayon"
          />

          {/* Filter Growth OMSET - Multi-Select (Bisa dipilih lebih dari 1) */}
          <MultiSelectFilterMenu
            label="Filter Growth OMSET"
            options={growthOmsetOptions}
            selectedValues={selectedGrowthOmsetList}
            onChange={setSelectedGrowthOmsetList}
            accentColor="emerald"
            placeholder="Semua Growth Omset"
          />

          {/* Filter Growth EC - Multi-Select (Bisa dipilih lebih dari 1) */}
          <MultiSelectFilterMenu
            label="Filter Growth EC"
            options={growthEcOptions}
            selectedValues={selectedGrowthEcList}
            onChange={setSelectedGrowthEcList}
            accentColor="amber"
            placeholder="Semua Growth EC"
          />

          {/* Search Query */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-300 flex items-center justify-between">
              <span>Pencarian Cepat:</span>
              {searchFilter && (
                <button
                  type="button"
                  onClick={() => setSearchFilter('')}
                  className="text-[10px] text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
                >
                  Clear
                </button>
              )}
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Cari outlet, salesman, atau eceran..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500 font-medium"
              />
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            </div>
          </div>
        </div>

        {/* Active Filter Badges */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80 text-xs">
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <Tag className="w-3 h-3" />
            <span>Aktif:</span>
          </span>

          {selectedSalesmen.length > 0 && selectedSalesmen.length < salesmenList.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-mono text-[11px]">
              <span>Sales: {selectedSalesmen.length === 1 ? (salesmenList.find(s => s.id === selectedSalesmen[0])?.name || selectedSalesmen[0]) : `${selectedSalesmen.length} Salesman`}</span>
              <button type="button" onClick={() => handleSalesmenChange([])} className="hover:text-white" title="Reset filter salesman"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedOutletType !== 'ALL' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950 text-amber-300 border border-amber-800/60 text-[11px] font-medium">
              <span>Tipe: {selectedOutletType === 'ECERAN' ? 'Khusus Eceran' : 'Non-Eceran'}</span>
              <button type="button" onClick={() => setSelectedOutletType('ALL')} className="hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedMarkNewList.length > 0 && selectedMarkNewList.length < allMarkNewCategories.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950 text-amber-300 border border-amber-800/60 font-mono text-[11px]">
              <span>MARK NEW: {selectedMarkNewList.length === 1 ? selectedMarkNewList[0] : `${selectedMarkNewList.length} Eceran`}</span>
              <button type="button" onClick={() => setSelectedMarkNewList([])} className="hover:text-white" title="Reset filter eceran"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedChannels.length > 0 && selectedChannels.length < allChannels.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-950 text-indigo-300 border border-indigo-800/60 text-[11px]">
              <span>Channel: {selectedChannels.length === 1 ? selectedChannels[0] : `${selectedChannels.length} Channel`}</span>
              <button type="button" onClick={() => handleChannelsChange([])} className="hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedAreas.length > 0 && selectedAreas.length < allAreas.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 text-[11px]">
              <span>Area: {selectedAreas.length === 1 ? selectedAreas[0] : `${selectedAreas.length} Area`}</span>
              <button type="button" onClick={() => handleAreasChange([])} className="hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedRayons.length > 0 && selectedRayons.length < allRayons.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 text-[11px]">
              <span>Rayon: {selectedRayons.length === 1 ? selectedRayons[0] : `${selectedRayons.length} Rayon`}</span>
              <button type="button" onClick={() => handleRayonsChange([])} className="hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedGrowthOmsetList.length > 0 && selectedGrowthOmsetList.length < growthOmsetOptions.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-800/60 text-[11px]">
              <span>Growth Omset: {selectedGrowthOmsetList.length === 1 ? (growthOmsetOptions.find(o => o.id === selectedGrowthOmsetList[0])?.label || selectedGrowthOmsetList[0]) : `${selectedGrowthOmsetList.length} Kategori`}</span>
              <button type="button" onClick={() => setSelectedGrowthOmsetList([])} className="hover:text-white" title="Reset filter Growth Omset"><X className="w-3 h-3" /></button>
            </span>
          )}

          {selectedGrowthEcList.length > 0 && selectedGrowthEcList.length < growthEcOptions.length && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950 text-amber-300 border border-amber-800/60 text-[11px]">
              <span>Growth EC: {selectedGrowthEcList.length === 1 ? (growthEcOptions.find(o => o.id === selectedGrowthEcList[0])?.label || selectedGrowthEcList[0]) : `${selectedGrowthEcList.length} Kategori`}</span>
              <button type="button" onClick={() => setSelectedGrowthEcList([])} className="hover:text-white" title="Reset filter Growth EC"><X className="w-3 h-3" /></button>
            </span>
          )}

          {searchFilter && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 text-cyan-300 border border-slate-700 text-[11px]">
              <span>Cari: &ldquo;{searchFilter}&rdquo;</span>
              <button type="button" onClick={() => setSearchFilter('')} className="hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          )}

          <div className="ml-auto text-[11px] font-mono text-slate-400 flex items-center gap-3">
            <span>Transaksi: <strong className="text-indigo-300">{formatNumber(activePrevTxs.length)}</strong> ({prevLabel}) vs <strong className="text-cyan-300">{formatNumber(activeCurrTxs.length)}</strong> ({currLabel})</span>
          </div>
        </div>
      </div>

      {/* 3. Main Navigation Sub-Tabs */}
      <div className="flex border-b border-slate-800 gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => setActiveTab('eceran')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'eceran'
              ? 'border-amber-400 text-amber-300 bg-slate-900/90'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <Store className="w-4 h-4 text-amber-400" />
          <span>Performa By Eceran</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-950 text-amber-300 border border-amber-800/40 font-mono">
            {displayedEceranData.length} MARK NEW
          </span>
        </button>

        <button
          onClick={() => setActiveTab('outlet')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'outlet'
              ? 'border-cyan-400 text-cyan-400 bg-slate-900/90'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <Building2 className="w-4 h-4 text-emerald-400" />
          <span>Monitoring By Outlet</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800/40 font-mono">
            {filteredOutlets.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('daily_trend')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'daily_trend'
              ? 'border-cyan-400 text-cyan-400 bg-slate-900/90'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <CalendarRange className="w-4 h-4 text-purple-400" />
          <span>Analisa Tren Harian (Day-by-Day)</span>
        </button>

        <button
          onClick={() => setActiveTab('salesman')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'salesman'
              ? 'border-cyan-400 text-cyan-400 bg-slate-900/90'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <TrendingUp className="w-4 h-4 text-cyan-400" />
          <span>Performa Salesman</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-800/40 font-mono">
            {filteredSalesmanPerformances.length}
          </span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: RINGKASAN & SALESMAN                             */}
      {/* ======================================================== */}
      {activeTab === 'salesman' && (
        <div className="space-y-6">
          {/* Synchronized Notice Banner */}
          {activeFilterCount > 0 && (
            <div className="bg-cyan-950/40 border border-cyan-800/50 rounded-xl p-3 flex items-center justify-between text-xs text-cyan-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                <span>
                  Performa Salesman tersinkronisasi: Menampilkan {filteredSalesmanPerformances.length} salesman sesuai filter aktif ({activeFilterCount} kriteria filter diterapkan).
                </span>
              </div>
              <button
                onClick={handleResetAllFilters}
                className="text-[11px] underline hover:text-white"
              >
                Reset Filter
              </button>
            </div>
          )}

          {/* Top 3 KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Sales {prevLabel}</span>
                <Calendar className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-xl font-bold font-mono text-slate-200 mt-2">
                {formatRupiah(totalSalesPrev)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Total Realisasi Periode Sebelumnya (Terfilter)</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm border-l-2 border-l-cyan-500">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Sales {currLabel}</span>
                <DollarSign className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-xl font-bold font-mono text-cyan-300 mt-2">
                {formatRupiah(totalSalesCurr)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Total Realisasi Periode Berjalan (Terfilter)</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Growth MoM</span>
                {growthSalesRate !== null && growthSalesRate >= 0 ? (
                  <ArrowUpRight className="w-4 h-4 text-emerald-400" />
                ) : (
                  <ArrowDownRight className="w-4 h-4 text-rose-400" />
                )}
              </div>
              <div className={`text-xl font-bold font-mono mt-2 flex items-center gap-1.5 ${
                growthSalesRate !== null && growthSalesRate >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                <span>{formatPercent(growthSalesRate)}</span>
                <span className="text-xs font-normal">
                  ({diffSales >= 0 ? '+' : ''}{formatRupiah(diffSales)})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Pertumbuhan Nilai Penjualan Terfilter</div>
            </div>
          </div>

          {/* Visual Bar Comparison per Salesman */}
          <div id="salesman-visual-comparison-card" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-cyan-400" />
                <span>Visualisasi Perbandingan Omset per Salesman ({prevLabel} vs {currLabel})</span>
              </h3>
              <div data-capture-ignore="true">
                <CaptureJpgButton
                  targetId="salesman-visual-comparison-card"
                  fileName={`Visualisasi_Salesman_${prevLabel.replace(/\s+/g, '_')}_vs_${currLabel.replace(/\s+/g, '_')}_Full_HD.jpg`}
                  label="Capture JPG Full HD"
                />
              </div>
            </div>

            <div className="space-y-4">
              {filteredSalesmanPerformances.map(s => {
                const maxVal = Math.max(s.actualPrevious, s.actualCurrent, s.target || 0, 1);
                const prevWidth = (s.actualPrevious / maxVal) * 100;
                const currWidth = (s.actualCurrent / maxVal) * 100;

                return (
                  <div key={s.salesmanId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">
                        {s.salesmanName} <span className="text-slate-500 font-mono text-[11px]">({s.salesmanId})</span>
                      </span>
                      <div className="flex items-center gap-3 font-mono text-xs">
                        <span className="text-slate-400">{formatRupiah(s.actualPrevious)}</span>
                        <span className="text-slate-600">&rarr;</span>
                        <span className="font-bold text-cyan-300">{formatRupiah(s.actualCurrent)}</span>
                        <span className={`text-[11px] font-bold ${s.growthRate && s.growthRate >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          ({formatPercent(s.growthRate)})
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {/* Previous month bar */}
                      <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden flex items-center">
                        <div
                          className="bg-slate-600 h-full rounded-full transition-all duration-500"
                          style={{ width: `${prevWidth}%` }}
                          title={`${prevLabel}: ${formatRupiah(s.actualPrevious)}`}
                        />
                      </div>
                      {/* Current month bar */}
                      <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden flex items-center">
                        <div
                          className="bg-cyan-500 h-full rounded-full transition-all duration-500"
                          style={{ width: `${currWidth}%` }}
                          title={`${currLabel}: ${formatRupiah(s.actualCurrent)}`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-4 mt-6 pt-4 border-t border-slate-800 text-xs text-slate-400 justify-end">
              <div className="flex items-center gap-2">
                <span className="w-3 h-2 rounded bg-slate-600 inline-block" />
                <span>{prevLabel}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-2 rounded bg-cyan-500 inline-block" />
                <span>{currLabel}</span>
              </div>
            </div>
          </div>

          {/* Depo / PMA Comparison DataTable (Above Salesman Matrix) */}
          <DataTable
            title={`Matriks Kinerja Depo / PMA (${prevLabel} vs ${currLabel})`}
            columns={depoPmaComparisonColumns}
            data={filteredDepoPmaPerformances}
            searchPlaceholder="Cari Depo / PMA / Area..."
            exportFileName={`Matriks_Depo_PMA_${prevLabel}_vs_${currLabel}.xlsx`}
          />

          {/* Salesman Comparison DataTable */}
          <DataTable
            title={`Matriks Kinerja Salesman (${prevLabel} vs ${currLabel})`}
            columns={salesmanColumns}
            data={filteredSalesmanPerformances}
            searchPlaceholder="Cari salesman..."
            exportFileName={`Perbandingan_Salesman_${prevLabel}_vs_${currLabel}.xlsx`}
          />
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: MONITORING BY ECERAN                             */}
      {/* ======================================================== */}
      {activeTab === 'eceran' && (
        <div className="space-y-6">
          {/* Synchronized Notice Banner */}
          {activeFilterCount > 0 && (
            <div className="bg-amber-950/40 border border-amber-800/50 rounded-xl p-3 flex items-center justify-between text-xs text-amber-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400" />
                <span>
                  Performa By Eceran tersinkronisasi: Menampilkan {displayedEceranData.length} kategori MARK NEW sesuai filter aktif ({activeFilterCount} kriteria filter diterapkan).
                </span>
              </div>
              <button
                onClick={handleResetAllFilters}
                className="text-[11px] underline hover:text-white"
              >
                Reset Filter
              </button>
            </div>
          )}

          {/* 3 CORE KPI CARDS FOR ECERAN (USER REQUIREMENT) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. OMSET ECERAN */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm border-l-4 border-l-amber-500">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold text-slate-300">OMSET ECERAN (MoM)</span>
                <DollarSign className="w-4 h-4 text-amber-400" />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 pt-2 border-t border-slate-800/80">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">{prevLabel}</div>
                  <div className="text-sm font-bold font-mono text-slate-300 mt-0.5">
                    {formatRupiah(eceranOmsetPrev)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-amber-400 uppercase tracking-wider font-semibold">{currLabel}</div>
                  <div className="text-base font-bold font-mono text-amber-300 mt-0.5">
                    {formatRupiah(eceranOmsetCurr)}
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-800 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Growth:</span>
                <span className={`font-bold flex items-center gap-1 ${
                  eceranOmsetGrowth !== null && eceranOmsetGrowth >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {eceranOmsetGrowth !== null && eceranOmsetGrowth >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                  {formatPercent(eceranOmsetGrowth)} ({eceranOmsetDiff >= 0 ? '+' : ''}{formatRupiah(eceranOmsetDiff)})
                </span>
              </div>
            </div>

            {/* 2. QTY ECERAN */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm border-l-4 border-l-cyan-500">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold text-slate-300">QTY ECERAN (MoM)</span>
                <Boxes className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 pt-2 border-t border-slate-800/80">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">{prevLabel}</div>
                  <div className="text-sm font-bold font-mono text-slate-300 mt-0.5">
                    {formatNumber(eceranQtyPrev)} Pcs
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-cyan-400 uppercase tracking-wider font-semibold">{currLabel}</div>
                  <div className="text-base font-bold font-mono text-cyan-300 mt-0.5">
                    {formatNumber(eceranQtyCurr)} Pcs
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-800 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Growth:</span>
                <span className={`font-bold flex items-center gap-1 ${
                  eceranQtyGrowth !== null && eceranQtyGrowth >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {eceranQtyGrowth !== null && eceranQtyGrowth >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                  {formatPercent(eceranQtyGrowth)} ({eceranQtyDiff >= 0 ? '+' : ''}{formatNumber(eceranQtyDiff)} Pcs)
                </span>
              </div>
            </div>

            {/* 3. JUMLAH EC ECERAN */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm border-l-4 border-l-emerald-500">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold text-slate-300">JUMLAH EC ECERAN (EFFECTIVE CALL)</span>
                <Users className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 pt-2 border-t border-slate-800/80">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">{prevLabel}</div>
                  <div className="text-sm font-bold font-mono text-slate-300 mt-0.5">
                    {eceranECPrev} Toko
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-emerald-400 uppercase tracking-wider font-semibold">{currLabel}</div>
                  <div className="text-base font-bold font-mono text-emerald-300 mt-0.5">
                    {eceranECCurr} Toko
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-800 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Growth EC:</span>
                <span className={`font-bold flex items-center gap-1 ${
                  eceranECGrowth !== null && eceranECGrowth >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {eceranECGrowth !== null && eceranECGrowth >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                  {formatPercent(eceranECGrowth)} ({eceranECDiff >= 0 ? '+' : ''}{eceranECDiff} Toko)
                </span>
              </div>
            </div>
          </div>

          {/* Secondary Metric: Drop Size per Toko Eceran */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <span className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <ShoppingBag className="w-4 h-4" />
              </span>
              <div>
                <div className="font-semibold text-slate-200">Rata-rata Order / Drop Size Eceran per Outlet</div>
                <div className="text-slate-400 text-[11px]">Omset per Toko Bertransaksi (Basket Size)</div>
              </div>
            </div>
            <div className="flex items-center gap-6 font-mono">
              <div>
                <span className="text-slate-500 mr-2">{prevLabel}:</span>
                <span className="text-slate-300 font-bold">{formatRupiah(eceranDropSizePrev)}</span>
              </div>
              <div className="text-slate-600">&rarr;</div>
              <div>
                <span className="text-slate-500 mr-2">{currLabel}:</span>
                <span className="text-amber-300 font-bold">{formatRupiah(eceranDropSizeCurr)}</span>
                <span className={`ml-2 text-[11px] font-bold ${
                  eceranDropSizeGrowth !== null && eceranDropSizeGrowth >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  ({formatPercent(eceranDropSizeGrowth)})
                </span>
              </div>
            </div>
          </div>

          {/* Table of Performa By Eceran (MARK NEW) - Kolom KD SLS & Nama Sales Dihapus */}
          <DataTable
            title={`Performa By Eceran (${prevLabel} vs ${currLabel})`}
            columns={eceranColumns}
            data={displayedEceranData}
            searchPlaceholder="Cari By Eceran (MARK NEW)..."
            exportFileName={`Performa_By_Eceran_MARK_NEW_${prevLabel}_vs_${currLabel}.xlsx`}
          />
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: MONITORING BY OUTLET                             */}
      {/* ======================================================== */}
      {activeTab === 'outlet' && (
        <div className="space-y-6">
          {/* Synchronized Notice Banner */}
          {activeFilterCount > 0 && (
            <div className="bg-emerald-950/40 border border-emerald-800/50 rounded-xl p-3 flex items-center justify-between text-xs text-emerald-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  Monitoring Outlet tersinkronisasi: Menampilkan {filteredOutlets.length} outlet sesuai filter aktif ({activeFilterCount} kriteria filter diterapkan).
                </span>
              </div>
              <button
                onClick={handleResetAllFilters}
                className="text-[11px] underline hover:text-white"
              >
                Reset Filter
              </button>
            </div>
          )}

          {/* Summary KPI Cards for Outlets */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Total Outlet Dipantau</span>
                <Building2 className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-200 mt-2">
                {outletKpis.totalOutlets}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Master Outlet Terdaftar (Terfilter)</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm border-l-2 border-l-emerald-500">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>EC (Outlet Beli)</span>
                <Users className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-xl font-bold font-mono text-emerald-300 mt-2 flex items-center gap-2">
                <span>{outletKpis.transCurrCount} Toko</span>
                <span className="text-xs text-slate-400 font-normal">
                  (Lalu: {outletKpis.transPrevCount})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Toko Transaksi Aktif Periode Ini</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm border-l-2 border-l-cyan-500">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Outlet Tumbuh (+)</span>
                <TrendingUp className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-xl font-bold font-mono text-cyan-300 mt-2 flex items-center gap-2">
                <span>{outletKpis.growthUpCount} Toko</span>
                <span className="text-xs text-rose-400 font-normal">
                  (Turun: {outletKpis.growthDownCount})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Repeat Order dengan Kenaikan Omset</div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm border-l-2 border-l-rose-500">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Drop vs New Active</span>
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              </div>
              <div className="text-xl font-bold font-mono text-rose-300 mt-2 flex items-center gap-2">
                <span>Drop: {outletKpis.dropCount}</span>
                <span className="text-xs text-cyan-400 font-normal">
                  (New: +{outletKpis.newActiveCount})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Pergerakan Toko Keluar / Masuk</div>
            </div>
          </div>

          {/* Filter Bar for Outlets (Tersinkron dengan Filter Global & Multi-Tab) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Status filter tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'ALL', label: 'Semua Outlet' },
                  { id: 'GROWTH_UP', label: 'RO Tumbuh (+)' },
                  { id: 'GROWTH_DOWN', label: 'RO Turun (-)' },
                  { id: 'DROP', label: 'Drop Outlet' },
                  { id: 'NEW_ACTIVE', label: 'New Active' },
                  { id: 'NOT_BUYING', label: 'Belum Beli' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setOutletStatusFilter(tab.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                      outletStatusFilter === tab.id
                        ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                        : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Type filter (Eceran / Grosir) - Sinkron dengan Tab Lain */}
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
                <button
                  onClick={() => setSelectedOutletType('ALL')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    selectedOutletType === 'ALL' ? 'bg-slate-800 text-slate-200 font-bold' : 'text-slate-400'
                  }`}
                >
                  Semua Tipe
                </button>
                <button
                  onClick={() => setSelectedOutletType('ECERAN')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    selectedOutletType === 'ECERAN' ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30' : 'text-slate-400'
                  }`}
                >
                  Eceran Saja
                </button>
                <button
                  onClick={() => setSelectedOutletType('NON_ECERAN')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    selectedOutletType === 'NON_ECERAN' ? 'bg-slate-800 text-slate-200 font-bold' : 'text-slate-400'
                  }`}
                >
                  Grosir/Lainnya
                </button>
              </div>
            </div>

            {/* Multi-Select Filters for Salesman, Channel, dan MARK NEW (Tersinkron) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80 items-end">
              <div>
                <MultiSelectFilterMenu
                  label="Salesman"
                  options={salesmenList.map(s => ({ id: s.id, label: s.name, subLabel: s.id }))}
                  selectedValues={selectedSalesmen}
                  onChange={handleSalesmenChange}
                  accentColor="cyan"
                  placeholder="Semua Salesman"
                />
              </div>

              <div>
                <MultiSelectFilterMenu
                  label="Channel"
                  options={allChannels.map(c => ({ id: c, label: c }))}
                  selectedValues={selectedChannels}
                  onChange={handleChannelsChange}
                  accentColor="indigo"
                  placeholder="Semua Channel"
                />
              </div>

              <div>
                <MultiSelectFilterMenu
                  label="MARK NEW (Eceran)"
                  options={allMarkNewCategories.map(c => ({ id: c, label: c }))}
                  selectedValues={selectedMarkNewList}
                  onChange={(newList) => setSelectedMarkNewList(newList)}
                  accentColor="amber"
                  placeholder="Semua MARK NEW"
                />
              </div>

              <div className="flex items-center justify-end text-xs text-slate-400 pb-2">
                <span>Ditemukan: <strong className="text-cyan-300 font-mono">{filteredOutlets.length}</strong> outlet</span>
              </div>
            </div>
          </div>

          {/* Outlet Comparison DataTable */}
          <DataTable
            title={`Komparasi Lengkap per Outlet (${prevLabel} vs ${currLabel})`}
            columns={outletColumns}
            data={filteredOutlets}
            searchPlaceholder="Cari kode atau nama outlet..."
            pageSizeDefault={15}
            exportFileName={`Monitoring_Outlet_Komparasi_${prevLabel}_vs_${currLabel}.xlsx`}
          />
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: ANALISA TREN HARIAN (DAY-BY-DAY)                  */}
      {/* ======================================================== */}
      {activeTab === 'daily_trend' && (
        <div className="space-y-6">
          {/* Synchronized Notice Banner */}
          {activeFilterCount > 0 && (
            <div className="bg-emerald-950/40 border border-emerald-800/50 rounded-xl p-3 flex items-center justify-between text-xs text-emerald-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  Analisa Tren Harian tersinkronisasi: Data transaksi harian terfilter berdasarkan Salesman ({selectedSalesmen.length === 0 || selectedSalesmen.length === salesmenList.length ? 'Semua' : `${selectedSalesmen.length} Salesman`}), Tipe Outlet ({selectedOutletType}), Channel ({selectedChannels.length === 0 || selectedChannels.length === allChannels.length ? 'Semua' : `${selectedChannels.length} Channel`}), dan MARK NEW ({selectedMarkNewList.length === 0 || selectedMarkNewList.length === allMarkNewCategories.length ? 'Semua' : `${selectedMarkNewList.length} Eceran`}).
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-[11px] underline hover:text-white cursor-pointer"
              >
                Reset Filter
              </button>
            </div>
          )}

          {/* Day-by-Day Visual Chart */}
          <div id="daily-trend-comparison-card" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-purple-400" />
                  <span>Grafik Perbandingan Penjualan Harian (Hari ke-1 s/d Hari ke-31)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Visualisasi perbandingan omset per tanggal antara {prevLabel} (abu-abu) dan {currLabel} (cyan).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-slate-600 inline-block" />
                  <span className="text-slate-400">{prevLabel}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-cyan-500 inline-block" />
                  <span className="text-cyan-300">{currLabel}</span>
                </div>
                <div data-capture-ignore="true">
                  <CaptureJpgButton
                    targetId="daily-trend-comparison-card"
                    fileName={`Grafik_Penjualan_Harian_${prevLabel.replace(/\s+/g, '_')}_vs_${currLabel.replace(/\s+/g, '_')}_Full_HD.jpg`}
                    label="Capture JPG Full HD"
                  />
                </div>
              </div>
            </div>

            {/* Daily Bars Visualizer */}
            <div className="grid grid-cols-11 sm:grid-cols-16 md:grid-cols-31 gap-1.5 pt-6 pb-2 items-end h-48 bg-slate-950/60 p-4 rounded-xl border border-slate-800/80">
              {dailyComparisonData.map(d => {
                const maxVal = Math.max(...dailyComparisonData.map(x => Math.max(x.prevSales, x.currSales)), 1);
                const prevH = Math.max(4, Math.round((d.prevSales / maxVal) * 100));
                const currH = Math.max(4, Math.round((d.currSales / maxVal) * 100));
                const isPrevFiltered = prevSelectedDays.includes(d.day);
                const isCurrFiltered = currSelectedDays.includes(d.day);
                const isAnyFiltered = isPrevFiltered || isCurrFiltered;

                return (
                  <div
                    key={d.day}
                    onClick={() => {
                      togglePrevDay(d.day);
                      toggleCurrDay(d.day);
                    }}
                    className={`flex flex-col items-center justify-end h-full cursor-pointer group transition-all ${
                      isAnyFiltered ? 'opacity-100' : 'opacity-30 hover:opacity-70'
                    }`}
                    title={`Hari ke-${d.day}\n${prevLabel} (${isPrevFiltered ? 'Dipilih' : 'Tidak dipilih'}): ${formatRupiah(d.prevSales)}\n${currLabel} (${isCurrFiltered ? 'Dipilih' : 'Tidak dipilih'}): ${formatRupiah(d.currSales)}\n(Klik untuk toggle tanggal ini pada kedua bulan)`}
                  >
                    <div className="flex items-end gap-0.5 w-full justify-center h-full">
                      {/* Previous month bar */}
                      <div
                        className="w-1.5 rounded-t bg-slate-600 group-hover:bg-slate-500 transition-all"
                        style={{ height: `${prevH}%` }}
                      />
                      {/* Current month bar */}
                      <div
                        className="w-1.5 rounded-t bg-cyan-500 group-hover:bg-cyan-400 transition-all"
                        style={{ height: `${currH}%` }}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-slate-500 mt-1.5 group-hover:text-cyan-300">
                      {d.day}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Daily Comparison Table */}
          <DataTable
            title={`Tabel Komparasi Harian (${prevLabel} vs ${currLabel})`}
            columns={dailyColumns}
            data={dailyComparisonData}
            searchPlaceholder="Cari tanggal..."
            pageSizeDefault={15}
            exportFileName={`Komparasi_Harian_${prevLabel}_vs_${currLabel}.xlsx`}
          />
        </div>
      )}
    </div>
  );
}
