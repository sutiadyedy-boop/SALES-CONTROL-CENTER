import React, { useRef, useEffect, useState, useMemo } from 'react';
import * as d3 from 'd3';
import { 
  Building2, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  MapPin, 
  Store, 
  Target, 
  ShieldAlert, 
  ExternalLink, 
  Layers, 
  Info,
  CheckCircle2,
  ChevronRight,
  ArrowLeft,
  AlertTriangle,
  Flame,
  Filter,
  SlidersHorizontal,
  ChevronDown,
  X
} from 'lucide-react';
import { SULSEL_GEOJSON, SulselGeoFeature, SULSEL_KABUPATEN_COORDINATES } from '../../data/sulselGeoJson';
import { generateKecamatanFeatures, KecamatanGeoFeature } from '../../data/sulselKecamatanSpatial';
import { KabupatenCoverageSummary, KecamatanCoverageSummary, CoverageStatus } from '../../services/coverageMatchingService';
import { MasterOutletRecord } from '../../types/database';

export type MapDisplayMode = 'choropleth' | 'dual_bubble' | 'gap_heatmap';
export type MapViewLevel = 'PROVINSI' | 'KABUPATEN_DETAIL';
export type UrgencyFilterLevel = 'ALL' | 'CRITICAL' | 'BLANK_SPOT' | 'MODERATE' | 'OPTIMAL';

interface SulselD3MapProps {
  kabupatenSummaries: KabupatenCoverageSummary[];
  onSelectKabupaten?: (kabupaten: KabupatenCoverageSummary) => void;
  onInspectOutlets?: (data: {
    title: string;
    type: 'KABUPATEN' | 'KECAMATAN';
    bpsRo: number;
    cbTotal: number;
    cbActive: number;
    coverageRatio: number;
    outlets: MasterOutletRecord[];
  }) => void;
  availablePmas?: string[];
  availableDepos?: string[];
  selectedPma?: string;
  selectedDepo?: string;
  onPmaChange?: (pma: string) => void;
  onDepoChange?: (depo: string) => void;
}

export function SulselD3Map({
  kabupatenSummaries,
  onSelectKabupaten,
  onInspectOutlets,
  availablePmas,
  availableDepos,
  selectedPma = 'ALL',
  selectedDepo = 'ALL',
  onPmaChange,
  onDepoChange,
}: SulselD3MapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Map view level: Provinsi vs Kabupaten Detail
  const [viewLevel, setViewLevel] = useState<MapViewLevel>('KABUPATEN_DETAIL');
  const [selectedKabupatenCode, setSelectedKabupatenCode] = useState<string>('7308'); // default Kabupaten Bone (7308)
  const [displayMode, setDisplayMode] = useState<MapDisplayMode>('choropleth');
  
  // Urgency filter state: 'ALL' | 'CRITICAL' | 'BLANK_SPOT' | 'MODERATE' | 'OPTIMAL'
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyFilterLevel>('ALL');

  // Classification helpers for urgency tiers
  const getKabupatenUrgencyTier = (summary?: KabupatenCoverageSummary): UrgencyFilterLevel => {
    if (!summary || summary.masterCbTotal === 0) return 'BLANK_SPOT';
    if (summary.coverageRatio < 40) return 'CRITICAL';
    if (summary.coverageRatio < 70) return 'MODERATE';
    return 'OPTIMAL';
  };

  const getKecamatanUrgencyTier = (summary?: KecamatanCoverageSummary): UrgencyFilterLevel => {
    if (!summary || summary.masterCbTotal === 0) return 'BLANK_SPOT';
    if (summary.coverageRatio < 40) return 'CRITICAL';
    if (summary.coverageRatio < 70) return 'MODERATE';
    return 'OPTIMAL';
  };

  const getUrgencyName = (tier: UrgencyFilterLevel) => {
    switch (tier) {
      case 'CRITICAL': return '< 40% CB (Perlu Perhatian Khusus)';
      case 'BLANK_SPOT': return '0% CB (Blank Spot Total)';
      case 'MODERATE': return '40% - 69.9% CB (Moderat)';
      case 'OPTIMAL': return '≥ 70% CB (Optimal)';
      default: return 'Semua Wilayah';
    }
  };

  const handleToggleUrgency = (tier: UrgencyFilterLevel) => {
    setUrgencyFilter(prev => prev === tier ? 'ALL' : tier);
  };

  // Hover states
  const [hoveredKabupaten, setHoveredKabupaten] = useState<KabupatenCoverageSummary | null>(null);
  const [hoveredKecamatan, setHoveredKecamatan] = useState<KecamatanCoverageSummary | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  // Explicit Legend expansion state
  const [isLegendExpanded, setIsLegendExpanded] = useState<boolean>(true);

  // Map dimensions
  const width = 850;
  const height = 640;

  // Dynamic bounds-checked tooltip coordinates calculation
  const tooltipCoords = useMemo(() => {
    if (!tooltipPos || !containerRef.current) return { left: 0, top: 0, display: 'none' as const };
    const containerWidth = containerRef.current.clientWidth || width;
    const containerHeight = containerRef.current.clientHeight || height;
    const tooltipWidth = 330;
    const tooltipHeight = 360;

    let left = tooltipPos.x + 18;
    if (left + tooltipWidth > containerWidth - 16) {
      left = Math.max(12, tooltipPos.x - tooltipWidth - 18);
    }

    let top = tooltipPos.y - 70;
    if (top + tooltipHeight > containerHeight - 16) {
      top = Math.max(12, containerHeight - tooltipHeight - 16);
    }
    if (top < 12) top = 12;

    return { left, top, display: 'block' as const };
  }, [tooltipPos, width, height]);

  // Quick lookup map for Kabupaten
  const dataByBpsCode = useMemo(() => {
    const map = new Map<string, KabupatenCoverageSummary>();
    for (const item of kabupatenSummaries) {
      map.set(item.kodeBps, item);
    }
    return map;
  }, [kabupatenSummaries]);

  // Selected kabupaten object
  const selectedKabupaten = useMemo(() => {
    return dataByBpsCode.get(selectedKabupatenCode) || kabupatenSummaries[0] || null;
  }, [selectedKabupatenCode, dataByBpsCode, kabupatenSummaries]);

  // Quick lookup map for Kecamatan within selected Kabupaten
  const kecamatanDataMap = useMemo(() => {
    const map = new Map<string, KecamatanCoverageSummary>();
    if (selectedKabupaten) {
      for (const kc of selectedKabupaten.kecamatanSummaries) {
        map.set(kc.kodeBps, kc);
      }
    }
    return map;
  }, [selectedKabupaten]);

  // Urgency group counts for both Kabupaten and Kecamatan
  const urgencyCounts = useMemo(() => {
    let criticalKab = 0;
    let blankKab = 0;
    let moderateKab = 0;
    let optimalKab = 0;

    for (const kab of kabupatenSummaries) {
      const tier = getKabupatenUrgencyTier(kab);
      if (tier === 'CRITICAL') criticalKab++;
      else if (tier === 'BLANK_SPOT') blankKab++;
      else if (tier === 'MODERATE') moderateKab++;
      else if (tier === 'OPTIMAL') optimalKab++;
    }

    let criticalKec = 0;
    let blankKec = 0;
    let moderateKec = 0;
    let optimalKec = 0;

    if (selectedKabupaten) {
      for (const kec of selectedKabupaten.kecamatanSummaries) {
        const tier = getKecamatanUrgencyTier(kec);
        if (tier === 'CRITICAL') criticalKec++;
        else if (tier === 'BLANK_SPOT') blankKec++;
        else if (tier === 'MODERATE') moderateKec++;
        else if (tier === 'OPTIMAL') optimalKec++;
      }
    }

    return {
      kab: {
        CRITICAL: criticalKab,
        BLANK_SPOT: blankKab,
        MODERATE: moderateKab,
        OPTIMAL: optimalKab,
        ALL: kabupatenSummaries.length,
      },
      kec: {
        CRITICAL: criticalKec,
        BLANK_SPOT: blankKec,
        MODERATE: moderateKec,
        OPTIMAL: optimalKec,
        ALL: selectedKabupaten?.kecamatanSummaries.length || 0,
      }
    };
  }, [kabupatenSummaries, selectedKabupaten]);

  // Filtered Kabupaten list based on active urgency filter
  const filteredKabupatenList = useMemo(() => {
    return kabupatenSummaries.filter(k => {
      if (urgencyFilter === 'ALL') return true;
      return getKabupatenUrgencyTier(k) === urgencyFilter;
    });
  }, [kabupatenSummaries, urgencyFilter]);

  // Generated spatial features for constituent kecamatans
  const kecamatanGeoFeatures: KecamatanGeoFeature[] = useMemo(() => {
    if (!selectedKabupatenCode) return [];
    return generateKecamatanFeatures(selectedKabupatenCode);
  }, [selectedKabupatenCode]);

  // Zoom behavior handler ref
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const gRef = useRef<SVGGElement | null>(null);

  // D3 Projection and Path Generator (Adapts to viewLevel)
  const { projection, pathGenerator } = useMemo(() => {
    let proj: d3.GeoProjection;

    if (viewLevel === 'PROVINSI') {
      // Province-level Mercator
      proj = d3.geoMercator()
        .center([120.2, -4.2])
        .scale(5400)
        .translate([width / 2, height / 2]);
    } else {
      // Kabupaten-level zoom: Center on the selected Kabupaten's centroid
      const coordConfig = SULSEL_KABUPATEN_COORDINATES[selectedKabupatenCode];
      const centroid = coordConfig?.centroid || [120.12, -4.68];
      
      // Auto scale based on size of kabupaten
      const scale = selectedKabupatenCode === '7371' || selectedKabupatenCode === '7372' || selectedKabupatenCode === '7373' 
        ? 38000 // Kota (denser)
        : 18000; // Kabupaten (larger area)

      proj = d3.geoMercator()
        .center(centroid)
        .scale(scale)
        .translate([width / 2, height / 2]);
    }

    const path = d3.geoPath().projection(proj);
    return { projection: proj, pathGenerator: path };
  }, [viewLevel, selectedKabupatenCode, width, height]);

  // Initialize D3 Zoom and SVG
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    const g = d3.select(gRef.current);

    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.6, 12])
      .on('zoom', (event) => {
        g.attr('transform', event.transform);
      });

    zoomBehaviorRef.current = zoom;
    svg.call(zoom);

    // Reset zoom when switching view level or kabupaten
    svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity);

    return () => {
      svg.on('.zoom', null);
    };
  }, [viewLevel, selectedKabupatenCode]);

  const handleZoomIn = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(300).call(zoomBehaviorRef.current.scaleBy, 1.35);
    }
  };

  const handleZoomOut = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(300).call(zoomBehaviorRef.current.scaleBy, 0.75);
    }
  };

  const handleResetZoom = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(400).call(
        zoomBehaviorRef.current.transform,
        d3.zoomIdentity
      );
    }
  };

  // Color functions
  const getKabupatenChoroplethColor = (summary?: KabupatenCoverageSummary) => {
    if (!summary || summary.masterCbTotal === 0) return '#1e293b'; // slate-800 blank
    const ratio = summary.coverageRatio;
    if (ratio < 40) return '#ef4444'; // Mencolok Red Under 40%
    if (ratio >= 70) return '#059669'; // Emerald-600
    return '#d97706'; // Amber-600 (40-69%)
  };

  // CRITICAL: Striking distinctive color for Kecamatans Under 40% (< 40% CB vs RO BPS)
  const getKecamatanColor = (summary?: KecamatanCoverageSummary) => {
    if (!summary) return '#1e293b';

    // Blank Spot (0% coveran) -> Dark Crimson Alert
    if (summary.masterCbTotal === 0) {
      return '#be123c'; // rose-700
    }

    // UNDER 40% -> STRIKING VIBRANT NEON FLAME RED / CRIMSON (PERLU PERHATIAN KHUSUS)
    if (summary.coverageRatio < 40) {
      return '#f43f5e'; // rose-500 vivid striking
    }

    // MODERAT (40% - 69.9%) -> Amber-Gold
    if (summary.coverageRatio < 70) {
      return '#d97706'; // amber-600
    }

    // OPTIMAL (>= 70%) -> Emerald Green
    return '#059669'; // emerald-600
  };

  // Calculate bubble sizes for Dual Bubble mode
  const maxRo = Math.max(...kabupatenSummaries.map(k => k.roIndustriBps), 1);
  const maxCb = Math.max(...kabupatenSummaries.map(k => k.masterCbTotal), 1);

  const roScale = d3.scaleSqrt().domain([0, maxRo]).range([8, 36]);
  const cbScale = d3.scaleSqrt().domain([0, maxCb]).range([4, 28]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-2xl text-slate-100">
      {/* MAP TOP BAR / CONTROLS */}
      <div className="p-4 bg-slate-900/95 border-b border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shadow-inner">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                Peta Distribusi Geografis: Master CB vs RO Industri BPS
              </h3>
              <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono font-semibold border border-cyan-500/30">
                BPS SULSEL RESMI (KATEGORI G & C)
              </span>
              {viewLevel === 'KABUPATEN_DETAIL' && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono font-semibold border border-rose-500/30 flex items-center gap-1">
                  <Flame className="w-3 h-3 text-rose-400 animate-pulse" />
                  PERHATIAN KHUSUS: KECAMATAN &lt; 40%
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {viewLevel === 'PROVINSI'
                ? 'Klik kabupaten untuk membuka peta geografis detail beserta seluruh batas kecamatannya'
                : `Menampilkan seluruh ${selectedKabupaten?.jumlahKecamatan || 0} kecamatan di ${selectedKabupaten?.namaKabupaten}. Kecamatan dengan coveran < 40% ditandai warna mencolok.`}
            </p>
          </div>
        </div>

        {/* CONTROLS & LEVEL SWITCHERS */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Level Switcher (Provinsi vs Kabupaten) */}
          <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
            <button
              onClick={() => setViewLevel('PROVINSI')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                viewLevel === 'PROVINSI'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Peta Provinsi (24 Kab/Kota)
            </button>
            <button
              onClick={() => setViewLevel('KABUPATEN_DETAIL')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                viewLevel === 'KABUPATEN_DETAIL'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Target className="w-3.5 h-3.5 text-rose-400" />
              Detail Per Kecamatan
            </button>
          </div>

          {/* Kabupaten Selector Dropdown (When in KABUPATEN_DETAIL) */}
          {viewLevel === 'KABUPATEN_DETAIL' && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-medium">Kabupaten:</span>
              <select
                value={selectedKabupatenCode}
                onChange={(e) => {
                  setSelectedKabupatenCode(e.target.value);
                  const selected = dataByBpsCode.get(e.target.value);
                  if (selected && onSelectKabupaten) onSelectKabupaten(selected);
                }}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-medium focus:outline-none focus:border-cyan-500 transition max-w-[210px] truncate"
              >
                {kabupatenSummaries.map((kab) => (
                  <option key={kab.kodeBps} value={kab.kodeBps}>
                    {kab.namaKabupaten} ({kab.under40KecamatanCount}/{kab.jumlahKecamatan} Kec &lt; 40%)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Special Attention Filter Toggle (Works for both Provinsi and Kecamatan) */}
          <button
            onClick={() => handleToggleUrgency('CRITICAL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 border shadow-sm ${
              urgencyFilter === 'CRITICAL'
                ? 'bg-rose-600 text-white border-rose-500 shadow-rose-500/20'
                : 'bg-slate-950 text-rose-300 border-rose-500/40 hover:bg-rose-950/30'
            }`}
            title="Isolasi tampilan hanya pada wilayah dengan rasio coveran di bawah 40% (Urgensi Kritis)"
          >
            <Flame className="w-3.5 h-3.5 text-rose-300" />
            <span>{urgencyFilter === 'CRITICAL' ? 'Tampilkan Semua Wilayah' : '⚡ Sorot Urgensi < 40%'}</span>
          </button>

          {/* Zoom Buttons */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            <button
              onClick={handleZoomIn}
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Perbesar Peta"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={handleZoomOut}
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Perkecil Peta"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              onClick={handleResetZoom}
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Reset Tampilan Peta"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PMA & DEPO FILTER ROW (BY AREA) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-800/80 bg-slate-950/60 p-2.5 rounded-lg">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
              <span>Filter By Area:</span>
            </div>

            {/* PMA Dropdown */}
            {availablePmas && availablePmas.length > 0 && onPmaChange && (
              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
                <span className="text-cyan-400 font-semibold text-[11px]">PMA:</span>
                <select
                  value={selectedPma}
                  onChange={(e) => onPmaChange(e.target.value)}
                  className="bg-transparent text-white font-medium focus:outline-none cursor-pointer max-w-[130px] truncate"
                >
                  <option value="ALL" className="bg-slate-900 text-slate-300">Semua PMA ({availablePmas.length})</option>
                  {availablePmas.map(p => (
                    <option key={p} value={p} className="bg-slate-900 text-white">{p}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Depo / Area Dropdown */}
            {availableDepos && availableDepos.length > 0 && onDepoChange && (
              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
                <span className="text-teal-400 font-semibold text-[11px]">Depo / Area:</span>
                <select
                  value={selectedDepo}
                  onChange={(e) => onDepoChange(e.target.value)}
                  className="bg-transparent text-white font-medium focus:outline-none cursor-pointer max-w-[150px] truncate"
                >
                  <option value="ALL" className="bg-slate-900 text-slate-300">Semua Depo / Area ({availableDepos.length})</option>
                  {availableDepos.map(d => (
                    <option key={d} value={d} className="bg-slate-900 text-white">{d}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Reset Filter Button if active */}
            {((selectedPma && selectedPma !== 'ALL') || (selectedDepo && selectedDepo !== 'ALL')) && (
              <button
                onClick={() => {
                  if (onPmaChange) onPmaChange('ALL');
                  if (onDepoChange) onDepoChange('ALL');
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 transition"
                title="Reset filter PMA dan Depo"
              >
                <X className="w-3.5 h-3.5" />
                Reset Filter Area
              </button>
            )}
          </div>

          {/* Active Area Indicator Info */}
          <div className="text-[11px] text-slate-400 flex items-center gap-2">
            {((selectedPma && selectedPma !== 'ALL') || (selectedDepo && selectedDepo !== 'ALL')) ? (
              <span className="text-cyan-300 font-mono font-medium flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                Filter Aktif: {selectedPma !== 'ALL' ? `PMA: ${selectedPma}` : ''} {selectedDepo !== 'ALL' ? `• Depo: ${selectedDepo}` : ''}
              </span>
            ) : (
              <span className="text-slate-500 font-mono text-[10px]">
                Menampilkan Seluruh Depo & PMA (Distributor Wide)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* MAP BODY WITH INTERACTIVE SVG & SIDE DETAILS */}
      <div className="relative flex flex-col lg:flex-row min-h-[600px]">
        {/* SVG Canvas Area */}
        <div ref={containerRef} className="relative flex-1 bg-slate-950/80 overflow-hidden flex items-center justify-center">
          {/* FLOATING ACTIVE URGENCY FILTER BANNER */}
          {urgencyFilter !== 'ALL' && (
            <div className="absolute top-3 left-3 right-3 z-20 pointer-events-auto bg-slate-900/98 border border-cyan-500/50 rounded-xl px-3.5 py-2 flex items-center justify-between shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
                <span className="text-slate-300">
                  Filter Urgensi Aktif: <strong className="text-white">{getUrgencyName(urgencyFilter)}</strong>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  {viewLevel === 'PROVINSI' 
                    ? `${urgencyCounts.kab[urgencyFilter]} dari ${urgencyCounts.kab.ALL} Kab/Kota`
                    : `${urgencyCounts.kec[urgencyFilter]} dari ${urgencyCounts.kec.ALL} Kecamatan`}
                </span>
              </div>
              <button
                onClick={() => setUrgencyFilter('ALL')}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5 transition"
                title="Reset filter urgensi ke semua wilayah"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filter</span>
              </button>
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-[600px] cursor-grab active:cursor-grabbing select-none"
          >
            {/* Background patterns and gradients */}
            <defs>
              <pattern id="grid-pattern" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#1e293b" strokeWidth="0.5" strokeOpacity="0.5" />
              </pattern>
              
              {/* Alert under 40% striping for blank spot */}
              <pattern id="diagonal-alert-stripes" width="10" height="10" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="10" stroke="#ff0055" strokeWidth="3" strokeOpacity="0.7" />
                <line x1="0" y1="0" x2="0" y2="10" stroke="#0f172a" strokeWidth="7" strokeOpacity="0.8" />
              </pattern>

              {/* Glowing filters for Under 40% Alert */}
              <filter id="alert-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>

            {/* Grid background */}
            <rect width={width} height={height} fill="url(#grid-pattern)" />

            {/* Zoomable Canvas Group */}
            <g ref={gRef}>
              {/* ========================================================= */}
              {/* VIEW 1: PROVINSI SULSEL (24 KABUPATEN / KOTA)             */}
              {/* ========================================================= */}
              {viewLevel === 'PROVINSI' && (
                <g className="provinsi-view">
                  {SULSEL_GEOJSON.features.map((feature) => {
                    const kodeBps = feature.properties.kodeBps;
                    const summary = dataByBpsCode.get(kodeBps);
                    const isSelected = selectedKabupatenCode === kodeBps;
                    const isHovered = hoveredKabupaten?.kodeBps === kodeBps;
                    const pathString = pathGenerator(feature as any) || '';

                    const tier = getKabupatenUrgencyTier(summary);
                    const isMatching = urgencyFilter === 'ALL' || tier === urgencyFilter;

                    // If filtered and not matching, dim heavily
                    if (!isMatching) {
                      return (
                        <path
                          key={`prov-${kodeBps}`}
                          d={pathString}
                          fill="#090d16"
                          fillOpacity={0.15}
                          stroke="#1e293b"
                          strokeWidth={0.5}
                          className="transition-all duration-300"
                        />
                      );
                    }

                    const fillColor = getKabupatenChoroplethColor(summary);
                    const isCritical = tier === 'CRITICAL' || tier === 'BLANK_SPOT';

                    return (
                      <path
                        key={`prov-${kodeBps}`}
                        d={pathString}
                        fill={summary?.masterCbTotal === 0 ? 'url(#diagonal-alert-stripes)' : fillColor}
                        fillOpacity={isSelected ? 1 : isHovered ? 0.95 : 0.88}
                        stroke={isCritical ? '#ff0055' : isSelected ? '#38bdf8' : isHovered ? '#22d3ee' : '#334155'}
                        strokeWidth={isCritical ? 2.5 : isSelected ? 2.5 : isHovered ? 2 : 1}
                        strokeDasharray={summary?.masterCbTotal === 0 ? '4 3' : 'none'}
                        filter={isCritical ? 'url(#alert-glow)' : 'none'}
                        className="transition-all duration-200 cursor-pointer"
                        onClick={() => {
                          setSelectedKabupatenCode(kodeBps);
                          setViewLevel('KABUPATEN_DETAIL');
                          if (summary && onSelectKabupaten) {
                            onSelectKabupaten(summary);
                          }
                        }}
                        onMouseEnter={(e) => {
                          if (summary) setHoveredKabupaten(summary);
                          const rect = containerRef.current?.getBoundingClientRect();
                          if (rect) {
                            setTooltipPos({
                              x: e.clientX - rect.left,
                              y: e.clientY - rect.top,
                            });
                          }
                        }}
                        onMouseMove={(e) => {
                          const rect = containerRef.current?.getBoundingClientRect();
                          if (rect) {
                            setTooltipPos({
                              x: e.clientX - rect.left,
                              y: e.clientY - rect.top,
                            });
                          }
                        }}
                        onMouseLeave={() => {
                          setHoveredKabupaten(null);
                          setTooltipPos(null);
                        }}
                      />
                    );
                  })}

                  {/* Centroid Labels for Province Level */}
                  {SULSEL_GEOJSON.features.map((feature) => {
                    const kodeBps = feature.properties.kodeBps;
                    const summary = dataByBpsCode.get(kodeBps);
                    const coordConfig = SULSEL_KABUPATEN_COORDINATES[kodeBps];
                    const centroid = coordConfig?.centroid || feature.properties.centroid;
                    const projected = projection(centroid);
                    if (!projected) return null;

                    const tier = getKabupatenUrgencyTier(summary);
                    const isMatching = urgencyFilter === 'ALL' || tier === urgencyFilter;
                    if (!isMatching) return null;

                    let [cx, cy] = projected;
                    if (coordConfig?.labelOffset) {
                      cx += coordConfig.labelOffset[0];
                      cy += coordConfig.labelOffset[1];
                    }

                    const isUnder40Kab = summary ? summary.coverageRatio < 40 : false;

                    return (
                      <g key={`prov-label-${kodeBps}`} transform={`translate(${cx}, ${cy})`} className="pointer-events-none select-none">
                        {/* Warning Beacon if Critical or Filtered */}
                        {isUnder40Kab && (
                          <g transform="translate(0, -18)">
                            <circle r="4" fill="#ff0055" className="animate-ping" opacity="0.8" />
                            <circle r="3.5" fill="#ff0055" stroke="#ffffff" strokeWidth="1" />
                          </g>
                        )}

                        <text
                          textAnchor="middle"
                          dy="-4"
                          fontSize="8.5"
                          fontWeight="bold"
                          fill="#f8fafc"
                          stroke="#020617"
                          strokeWidth="2.5"
                          paintOrder="stroke"
                        >
                          {feature.properties.namaSingkat}
                        </text>
                        {summary && (
                          <text
                            textAnchor="middle"
                            dy="8"
                            fontSize="7.5"
                            fontWeight="bold"
                            fill={isUnder40Kab ? '#f43f5e' : '#34d399'}
                            stroke="#020617"
                            strokeWidth="2"
                            paintOrder="stroke"
                            className="font-mono"
                          >
                            {summary.coverageRatio.toFixed(1)}% ({summary.under40KecamatanCount} Kec &lt; 40%)
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* ========================================================= */}
              {/* VIEW 2: KABUPATEN LENGKAP DENGAN SELURUH KECAMATANNYA    */}
              {/* ========================================================= */}
              {viewLevel === 'KABUPATEN_DETAIL' && (
                <g className="kabupaten-detail-view">
                  {/* Outer Kabupaten boundary outline */}
                  {(() => {
                    const kabFeature = SULSEL_GEOJSON.features.find(f => f.properties.kodeBps === selectedKabupatenCode);
                    if (!kabFeature) return null;
                    const boundaryPath = pathGenerator(kabFeature as any) || '';
                    return (
                      <path
                        d={boundaryPath}
                        fill="none"
                        stroke="#0ea5e9"
                        strokeWidth="3"
                        strokeDasharray="6 4"
                        strokeOpacity="0.4"
                      />
                    );
                  })()}

                  {/* Kecamatan Polygons */}
                  {kecamatanGeoFeatures.map((feature) => {
                    const kodeBps = feature.properties.kodeBps;
                    const summary = kecamatanDataMap.get(kodeBps);
                    const isHovered = hoveredKecamatan?.kodeBps === kodeBps;
                    const pathString = pathGenerator(feature as any) || '';

                    const tier = getKecamatanUrgencyTier(summary);
                    const isMatching = urgencyFilter === 'ALL' || tier === urgencyFilter;
                    
                    // Dim non-matching kecamatans if an urgency tier is active
                    if (!isMatching) {
                      return (
                        <path
                          key={`kec-${kodeBps}`}
                          d={pathString}
                          fill="#090d16"
                          fillOpacity={0.15}
                          stroke="#1e293b"
                          strokeWidth={0.5}
                          className="transition-all duration-300"
                        />
                      );
                    }

                    const isUnder40 = summary ? summary.isUnder40 : true;
                    const fillColor = getKecamatanColor(summary);

                    return (
                      <path
                        key={`kec-${kodeBps}`}
                        d={pathString}
                        fill={summary?.masterCbTotal === 0 ? 'url(#diagonal-alert-stripes)' : fillColor}
                        fillOpacity={isUnder40 ? 0.95 : isHovered ? 0.90 : 0.80}
                        stroke={isUnder40 ? '#ff0055' : isHovered ? '#38bdf8' : '#334155'}
                        strokeWidth={isUnder40 ? 2.5 : isHovered ? 2 : 1}
                        filter={isUnder40 ? 'url(#alert-glow)' : 'none'}
                        className="transition-all duration-200 cursor-pointer"
                        onClick={() => {
                          if (summary && summary.masterCbTotal > 0 && onInspectOutlets) {
                            onInspectOutlets({
                              title: `Kecamatan ${summary.namaKecamatan} (${summary.namaKabupaten})`,
                              type: 'KECAMATAN',
                              bpsRo: summary.roIndustriBps,
                              cbTotal: summary.masterCbTotal,
                              cbActive: summary.masterCbActive,
                              coverageRatio: summary.coverageRatio,
                              outlets: summary.outletList,
                            });
                          }
                        }}
                        onMouseEnter={(e) => {
                          if (summary) setHoveredKecamatan(summary);
                          const rect = containerRef.current?.getBoundingClientRect();
                          if (rect) {
                            setTooltipPos({
                              x: e.clientX - rect.left,
                              y: e.clientY - rect.top,
                            });
                          }
                        }}
                        onMouseMove={(e) => {
                          const rect = containerRef.current?.getBoundingClientRect();
                          if (rect) {
                            setTooltipPos({
                              x: e.clientX - rect.left,
                              y: e.clientY - rect.top,
                            });
                          }
                        }}
                        onMouseLeave={() => {
                          setHoveredKecamatan(null);
                          setTooltipPos(null);
                        }}
                      />
                    );
                  })}

                  {/* Kecamatan Centroid Labels & Alert Badges */}
                  {kecamatanGeoFeatures.map((feature) => {
                    const kodeBps = feature.properties.kodeBps;
                    const summary = kecamatanDataMap.get(kodeBps);
                    const centroid = feature.properties.centroid;
                    const projected = projection(centroid);
                    if (!projected) return null;

                    const tier = getKecamatanUrgencyTier(summary);
                    const isMatching = urgencyFilter === 'ALL' || tier === urgencyFilter;
                    if (!isMatching) return null;

                    const [cx, cy] = projected;
                    const isUnder40 = summary ? summary.isUnder40 : true;

                    return (
                      <g key={`kec-label-${kodeBps}`} transform={`translate(${cx}, ${cy})`} className="pointer-events-none select-none">
                        {/* Under 40% Warning Beacon Pin */}
                        {isUnder40 && (
                          <g transform="translate(0, -18)">
                            <circle r="4" fill="#ff0055" className="animate-ping" opacity="0.8" />
                            <circle r="3.5" fill="#ff0055" stroke="#ffffff" strokeWidth="1" />
                          </g>
                        )}

                        <text
                          textAnchor="middle"
                          dy="-2"
                          fontSize="9"
                          fontWeight="bold"
                          fill="#ffffff"
                          stroke="#020617"
                          strokeWidth="2.5"
                          paintOrder="stroke"
                          className="font-sans"
                        >
                          {feature.properties.namaKecamatan}
                        </text>
                        {summary && (
                          <text
                            textAnchor="middle"
                            dy="10"
                            fontSize="8"
                            fontWeight="bold"
                            fill={isUnder40 ? '#f43f5e' : '#34d399'}
                            stroke="#020617"
                            strokeWidth="2"
                            paintOrder="stroke"
                            className="font-mono"
                          >
                            {isUnder40 ? `⚠️ ${summary.coverageRatio.toFixed(1)}%` : `${summary.coverageRatio.toFixed(1)}%`}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}
            </g>
          </svg>

          {/* FLOATING HOVER TOOLTIP */}
          {tooltipPos && (hoveredKecamatan || hoveredKabupaten) && (
            <div
              className="absolute pointer-events-none z-30 bg-slate-900/98 border border-slate-700/90 rounded-2xl p-4 shadow-2xl backdrop-blur-xl w-[330px] text-xs transition-all duration-75"
              style={{
                left: tooltipCoords.left,
                top: tooltipCoords.top,
                display: tooltipCoords.display,
              }}
            >
              {hoveredKecamatan ? (
                <div className="space-y-2.5">
                  {/* Tooltip Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                        <span className="font-bold text-white text-sm">
                          Kec. {hoveredKecamatan.namaKecamatan}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {hoveredKecamatan.namaKabupaten} • Kode BPS: {hoveredKecamatan.kodeBps}
                      </div>
                    </div>

                    {/* Status Badge */}
                    {hoveredKecamatan.masterCbTotal === 0 ? (
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-rose-950 text-rose-200 border border-rose-600/70 uppercase whitespace-nowrap">
                        ⛔ Blank Spot
                      </span>
                    ) : hoveredKecamatan.isUnder40 ? (
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-rose-500/25 text-rose-300 border border-rose-500/50 uppercase whitespace-nowrap flex items-center gap-1">
                        <Flame className="w-3 h-3 text-rose-400 animate-pulse" />
                        Under 40%
                      </span>
                    ) : hoveredKecamatan.coverageRatio < 70 ? (
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 uppercase whitespace-nowrap">
                        ⚠️ Moderat
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 uppercase whitespace-nowrap">
                        ✓ Optimal
                      </span>
                    )}
                  </div>

                  {/* Primary Highlight: CB vs RO Persentase Gauge */}
                  <div className="bg-slate-950/90 p-2.5 rounded-xl border border-slate-800/80">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 text-[11px] font-medium">
                        Detail Rasio CB vs RO:
                      </span>
                      <span className={`text-base font-extrabold font-mono ${
                        hoveredKecamatan.isUnder40 
                          ? 'text-rose-400' 
                          : hoveredKecamatan.coverageRatio >= 70 
                          ? 'text-emerald-400' 
                          : 'text-amber-400'
                      }`}>
                        {hoveredKecamatan.coverageRatio.toFixed(2)}%
                      </span>
                    </div>

                    {/* Visual Comparison Progress Bar with 40% Threshold Indicator */}
                    <div className="mt-2 relative">
                      <div className="h-2.5 w-full bg-slate-800 rounded-full overflow-hidden flex">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            hoveredKecamatan.masterCbTotal === 0
                              ? 'bg-rose-950'
                              : hoveredKecamatan.isUnder40
                              ? 'bg-gradient-to-r from-rose-600 to-rose-500'
                              : hoveredKecamatan.coverageRatio >= 70
                              ? 'bg-gradient-to-r from-emerald-600 to-emerald-400'
                              : 'bg-gradient-to-r from-amber-600 to-amber-400'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(hoveredKecamatan.coverageRatio, 2))}%` }}
                        />
                      </div>
                      {/* Vertical line indicator at 40% */}
                      <div 
                        className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-rose-400 z-10 pointer-events-none"
                        style={{ left: '40%' }}
                      />
                      <div className="flex justify-between items-center text-[9px] font-mono text-slate-500 mt-1">
                        <span>0%</span>
                        <span className="text-rose-400 font-semibold">| 40% Batas Kritis</span>
                        <span>100%</span>
                      </div>
                    </div>
                  </div>

                  {/* Breakdown Comparison Metric Table */}
                  <div className="space-y-1.5 font-mono text-[11px]">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Master CB (Toko Terdaftar):</span>
                      <strong className="text-white font-bold">{hoveredKecamatan.masterCbTotal.toLocaleString('id-ID')} Toko</strong>
                    </div>
                    <div className="flex justify-between items-center text-[10px] pl-2 border-l border-slate-800">
                      <span className="text-emerald-400">├ Aktif (Order Berjalan):</span>
                      <span className="text-emerald-400 font-bold">{hoveredKecamatan.masterCbActive} Toko</span>
                    </div>
                    <div className="flex justify-between items-center text-[10px] pl-2 border-l border-slate-800">
                      <span className="text-rose-400">└ Non-Aktif (Drop / Pass):</span>
                      <span className="text-rose-400 font-bold">{hoveredKecamatan.masterCbInactive} Toko</span>
                    </div>
                    <div className="flex justify-between items-center pt-1 border-t border-slate-800/80">
                      <span className="text-slate-400">RO Industri BPS Sulsel:</span>
                      <strong className="text-indigo-300 font-bold">{hoveredKecamatan.roIndustriBps.toLocaleString('id-ID')} Toko</strong>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Defisit Belum Tercover:</span>
                      <strong className="text-rose-400 font-bold">+{hoveredKecamatan.gapOutlets.toLocaleString('id-ID')} Toko</strong>
                    </div>
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="text-slate-400">Sentra Ekonomi:</span>
                      <span className="text-slate-300 text-right truncate max-w-[170px]" title={hoveredKecamatan.deskripsiSentra}>
                        {hoveredKecamatan.deskripsiSentra || hoveredKecamatan.kategoriWilayah}
                      </span>
                    </div>
                  </div>

                  {/* Explicit Under 40% Warning & Actionable Guidance */}
                  {hoveredKecamatan.isUnder40 && (
                    <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[10px] text-rose-200 space-y-0.5">
                      <div className="font-bold flex items-center gap-1 text-rose-300">
                        <Flame className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                        <span>PERLU PERHATIAN KHUSUS (&lt; 40%)</span>
                      </div>
                      <p className="text-slate-300 leading-tight">
                        Penetrasi di bawah standar minimal. Rekomendasi: Evaluasi rute motoris canvasser atau percepat pembukaan NOO.
                      </p>
                    </div>
                  )}

                  {/* Active Filter By Area Info if any */}
                  {((selectedPma && selectedPma !== 'ALL') || (selectedDepo && selectedDepo !== 'ALL')) && (
                    <div className="text-[10px] text-cyan-300 font-mono bg-cyan-950/40 px-2 py-0.5 rounded border border-cyan-800/40">
                      Filter Area: {selectedPma !== 'ALL' ? `PMA: ${selectedPma}` : ''} {selectedDepo !== 'ALL' ? `• Depo: ${selectedDepo}` : ''}
                    </div>
                  )}

                  <div className="text-[9px] text-slate-400 pt-1 border-t border-slate-800/80 flex items-center justify-between">
                    <span>💡 Klik kecamatan untuk melihat {hoveredKecamatan.masterCbTotal} toko</span>
                    <ChevronRight className="w-3 h-3 text-cyan-400" />
                  </div>
                </div>
              ) : hoveredKabupaten ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                    <span className="font-bold text-white text-sm">
                      {hoveredKabupaten.namaKabupaten}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono">
                      Kode {hoveredKabupaten.kodeBps}
                    </span>
                  </div>

                  <div className="space-y-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Master CB Terdaftar:</span>
                      <strong className="text-white">{hoveredKabupaten.masterCbTotal.toLocaleString('id-ID')} Toko</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">RO Industri BPS Sulsel:</span>
                      <strong className="text-indigo-300">{hoveredKabupaten.roIndustriBps.toLocaleString('id-ID')}</strong>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-800">
                      <span className="text-slate-400">Coverage Ratio:</span>
                      <strong className={`font-bold ${hoveredKabupaten.coverageRatio < 40 ? 'text-rose-400' : 'text-teal-300'}`}>
                        {hoveredKabupaten.coverageRatio.toFixed(2)}%
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Kecamatan Under 40%:</span>
                      <strong className="text-rose-400 font-bold">
                        {hoveredKabupaten.under40KecamatanCount} / {hoveredKabupaten.jumlahKecamatan} Kec
                      </strong>
                    </div>
                  </div>

                  <div className="text-[9px] text-slate-400 pt-1 border-t border-slate-800/80">
                    💡 Klik kabupaten untuk membuka peta detail kecamatan
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* D3 MAP LEGEND OVERLAY (EXPLICIT COLOR SCALE WITH UNDER 40% DETAILS) */}
          <div className="absolute bottom-3 left-3 z-20 bg-slate-900/98 border border-slate-700/80 rounded-xl shadow-2xl backdrop-blur-md max-w-[340px] text-xs transition-all overflow-hidden">
            {/* Legend Header with Collapse/Expand */}
            <div 
              onClick={() => setIsLegendExpanded(!isLegendExpanded)}
              className="p-2.5 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between cursor-pointer hover:bg-slate-800/60 transition select-none"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded bg-rose-500/20 text-rose-400 border border-rose-500/40">
                  <Layers className="w-3.5 h-3.5 text-rose-400" />
                </div>
                <div>
                  <div className="font-bold text-white text-[11px] flex items-center gap-1.5">
                    <span>Legenda Skala: CB vs RO Industri BPS</span>
                  </div>
                  <div className="text-[9px] text-rose-300 font-mono">
                    Skala Kritis: Under 40% CB
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[9px] text-slate-400">
                  {isLegendExpanded ? 'Tutup' : 'Buka'}
                </span>
                {isLegendExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
              </div>
            </div>

            {/* Compact summary bar when collapsed */}
            {!isLegendExpanded ? (
              <div 
                onClick={() => setIsLegendExpanded(true)}
                className="p-2 flex items-center justify-between gap-2 cursor-pointer text-[10px] text-slate-300 hover:bg-slate-800/30 transition"
              >
                <div className="flex items-center gap-2">
                  <span className="flex items-center gap-1 text-rose-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" /> &lt;40% Kritis
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="flex items-center gap-1 text-amber-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> 40-69%
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="flex items-center gap-1 text-emerald-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> ≥70%
                  </span>
                </div>
                {urgencyFilter !== 'ALL' && (
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40">
                    Filter: {urgencyFilter}
                  </span>
                )}
              </div>
            ) : (
              /* Expanded Detail Legend */
              <div className="p-3 space-y-2.5">
                {/* Segmented Color Ramp Visual - Clickable Tiers */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-300">⚡ Klik Segmen / Kartu untuk Memfilter Peta:</span>
                    {urgencyFilter !== 'ALL' && (
                      <span className="text-[9px] text-cyan-400 font-mono font-bold animate-pulse">
                        ● Filter Aktif
                      </span>
                    )}
                  </div>
                  <div className="h-4 w-full rounded-md flex overflow-hidden border border-slate-700 shadow-inner select-none">
                    <div 
                      onClick={() => handleToggleUrgency('BLANK_SPOT')}
                      className={`w-[15%] bg-rose-950 flex items-center justify-center text-[8px] text-rose-200 font-bold cursor-pointer transition hover:opacity-90 ${
                        urgencyFilter === 'BLANK_SPOT' ? 'ring-2 ring-white z-10 border border-white' : ''
                      }`} 
                      title="Klik untuk filter: 0% Blank Spot"
                    >
                      0%
                    </div>
                    <div 
                      onClick={() => handleToggleUrgency('CRITICAL')}
                      className={`w-[35%] bg-rose-500 flex items-center justify-center text-[8px] text-white font-bold cursor-pointer transition hover:opacity-90 ${
                        urgencyFilter === 'CRITICAL' ? 'ring-2 ring-white z-10 border border-white shadow-lg' : ''
                      }`} 
                      title="Klik untuk filter: < 40% Perlu Perhatian Khusus"
                    >
                      &lt;40% Kritis
                    </div>
                    <div 
                      onClick={() => handleToggleUrgency('MODERATE')}
                      className={`w-[25%] bg-amber-500 flex items-center justify-center text-[8px] text-slate-950 font-bold cursor-pointer transition hover:opacity-90 ${
                        urgencyFilter === 'MODERATE' ? 'ring-2 ring-white z-10 border border-white' : ''
                      }`} 
                      title="Klik untuk filter: 40% - 69.9% Moderat"
                    >
                      40-69%
                    </div>
                    <div 
                      onClick={() => handleToggleUrgency('OPTIMAL')}
                      className={`w-[25%] bg-emerald-500 flex items-center justify-center text-[8px] text-white font-bold cursor-pointer transition hover:opacity-90 ${
                        urgencyFilter === 'OPTIMAL' ? 'ring-2 ring-white z-10 border border-white' : ''
                      }`} 
                      title="Klik untuk filter: ≥ 70% Optimal"
                    >
                      ≥70%
                    </div>
                  </div>
                </div>

                {/* Explicit Interactive Items */}
                <div className="space-y-2 text-[10px]">
                  {/* Tier 1: Under 40% CB (Explicitly Highlighted & Clickable) */}
                  <div 
                    onClick={() => handleToggleUrgency('CRITICAL')}
                    className={`p-2 rounded-lg border space-y-1 cursor-pointer transition-all ${
                      urgencyFilter === 'CRITICAL'
                        ? 'bg-rose-500/30 border-rose-400 ring-2 ring-rose-400/50 shadow-md shadow-rose-500/30 scale-[1.01]'
                        : 'bg-rose-500/15 border-rose-500/40 hover:border-rose-400 hover:bg-rose-500/25'
                    }`}
                    title="Klik untuk memfilter peta: hanya wilayah dengan urgensi kritis (< 40%)"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-rose-300">
                        <span className="w-3.5 h-3.5 rounded bg-rose-500 flex items-center justify-center text-white text-[9px] shadow-sm shadow-rose-500/50">!</span>
                        <span>&lt; 40% CB (PERLU PERHATIAN KHUSUS)</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {urgencyFilter === 'CRITICAL' && (
                          <span className="text-[8px] px-1 py-0.2 rounded bg-rose-500 text-white font-bold">AKTIF</span>
                        )}
                        <span className="font-mono text-rose-300 font-bold px-1.5 py-0.2 rounded bg-rose-950/80 border border-rose-500/40">
                          {viewLevel === 'PROVINSI' ? `${urgencyCounts.kab.CRITICAL} Kab` : `${urgencyCounts.kec.CRITICAL} Kec`}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-300 leading-snug text-[9.5px]">
                      <strong className="text-rose-200">Definisi Eksplisit:</strong> Jumlah toko terdaftar (CB) kurang dari 40% universe sensus industri BPS. Wilayah mengalami defisit penetrasi tinggi dan rentan kompetitor. Memerlukan penambahan rute salesman, pembukaan NOO, atau reaktivasi toko.
                    </p>
                  </div>

                  {/* Tier 2: Blank Spot (0%) */}
                  <div 
                    onClick={() => handleToggleUrgency('BLANK_SPOT')}
                    className={`flex items-start gap-2 p-1.5 rounded border cursor-pointer transition-all ${
                      urgencyFilter === 'BLANK_SPOT'
                        ? 'bg-rose-950/90 border-rose-500 ring-2 ring-rose-500/50 scale-[1.01]'
                        : 'bg-slate-950/70 border-slate-800 hover:border-rose-500/50 hover:bg-slate-900'
                    }`}
                    title="Klik untuk memfilter peta: hanya wilayah 0% Blank Spot"
                  >
                    <span className="w-3 h-3 rounded bg-rose-900 border border-dashed border-rose-400 flex-shrink-0 mt-0.5"></span>
                    <div className="leading-snug flex-1">
                      <div className="font-semibold text-rose-300 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>0% CB (Blank Spot Total)</span>
                          {urgencyFilter === 'BLANK_SPOT' && (
                            <span className="text-[8px] px-1 py-0.2 rounded bg-rose-600 text-white font-bold">AKTIF</span>
                          )}
                        </span>
                        <span className="font-mono text-slate-300 font-bold text-[9px] px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700">
                          {viewLevel === 'PROVINSI' ? `${urgencyCounts.kab.BLANK_SPOT} Kab` : `${urgencyCounts.kec.BLANK_SPOT} Kec`}
                        </span>
                      </div>
                      <span className="text-slate-400 text-[9px]">Belum ada satupun outlet Master CB terdaftar di wilayah ini.</span>
                    </div>
                  </div>

                  {/* Tier 3: Moderat */}
                  <div 
                    onClick={() => handleToggleUrgency('MODERATE')}
                    className={`flex items-start gap-2 p-1.5 rounded border cursor-pointer transition-all ${
                      urgencyFilter === 'MODERATE'
                        ? 'bg-amber-500/25 border-amber-400 ring-2 ring-amber-400/50 scale-[1.01]'
                        : 'bg-slate-950/70 border-slate-800 hover:border-amber-500/50 hover:bg-slate-900'
                    }`}
                    title="Klik untuk memfilter peta: hanya wilayah 40% - 69.9% Moderat"
                  >
                    <span className="w-3 h-3 rounded bg-amber-500 flex-shrink-0 mt-0.5"></span>
                    <div className="leading-snug flex-1">
                      <div className="font-semibold text-amber-300 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>40% – 69.9% CB (Moderat)</span>
                          {urgencyFilter === 'MODERATE' && (
                            <span className="text-[8px] px-1 py-0.2 rounded bg-amber-500 text-slate-950 font-bold">AKTIF</span>
                          )}
                        </span>
                        <span className="font-mono text-slate-300 font-bold text-[9px] px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700">
                          {viewLevel === 'PROVINSI' ? `${urgencyCounts.kab.MODERATE} Kab` : `${urgencyCounts.kec.MODERATE} Kec`}
                        </span>
                      </div>
                      <span className="text-slate-400 text-[9px]">Penetrasi telah mencapai baseline, optimalkan repeat order & ketersediaan SKU.</span>
                    </div>
                  </div>

                  {/* Tier 4: Optimal */}
                  <div 
                    onClick={() => handleToggleUrgency('OPTIMAL')}
                    className={`flex items-start gap-2 p-1.5 rounded border cursor-pointer transition-all ${
                      urgencyFilter === 'OPTIMAL'
                        ? 'bg-emerald-500/25 border-emerald-400 ring-2 ring-emerald-400/50 scale-[1.01]'
                        : 'bg-slate-950/70 border-slate-800 hover:border-emerald-500/50 hover:bg-slate-900'
                    }`}
                    title="Klik untuk memfilter peta: hanya wilayah ≥ 70% Optimal"
                  >
                    <span className="w-3 h-3 rounded bg-emerald-500 flex-shrink-0 mt-0.5"></span>
                    <div className="leading-snug flex-1">
                      <div className="font-semibold text-emerald-300 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span>≥ 70% CB (Optimal / Matang)</span>
                          {urgencyFilter === 'OPTIMAL' && (
                            <span className="text-[8px] px-1 py-0.2 rounded bg-emerald-500 text-slate-950 font-bold">AKTIF</span>
                          )}
                        </span>
                        <span className="font-mono text-slate-300 font-bold text-[9px] px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700">
                          {viewLevel === 'PROVINSI' ? `${urgencyCounts.kab.OPTIMAL} Kab` : `${urgencyCounts.kec.OPTIMAL} Kec`}
                        </span>
                      </div>
                      <span className="text-slate-400 text-[9px]">Cakupan sangat kuat, fokus pada retensi outlet dan efisiensi delivery.</span>
                    </div>
                  </div>
                </div>

                {/* Reset Filter Button if active */}
                {urgencyFilter !== 'ALL' && (
                  <button
                    onClick={() => setUrgencyFilter('ALL')}
                    className="w-full py-1.5 px-2.5 rounded-lg text-[10px] font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 flex items-center justify-center gap-1.5 transition"
                  >
                    <X className="w-3 h-3 text-rose-300" />
                    <span>Tampilkan Semua Kelompok (Reset Filter)</span>
                  </button>
                )}

                <div className="text-[9px] text-slate-500 pt-1 border-t border-slate-800 flex items-center justify-between">
                  <span>BPS Sensus Industri Retail Sulsel</span>
                  <span className="font-mono">100% Data Riil</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* SIDE DETAIL PANEL: SELECTED KABUPATEN & KECAMATAN DETAILS */}
        <div className="w-full lg:w-84 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-4 flex flex-col justify-between">
          {viewLevel === 'PROVINSI' ? (
            /* PROVINCE LEVEL SIDE PANEL: SHOWS FILTERED KABUPATEN LIST */
            <div className="space-y-4">
              <div className="border-b border-slate-800 pb-3">
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 font-mono font-semibold">
                  TAMPILAN TINGKAT PROVINSI
                </span>
                <h4 className="text-base font-bold text-white mt-1">
                  Sulawesi Selatan (24 Kab/Kota)
                </h4>
                <div className="text-xs text-slate-400 mt-0.5">
                  {urgencyFilter === 'ALL'
                    ? 'Klik pada peta atau daftar di bawah untuk melihat detail kecamatan'
                    : `Memfilter: ${getUrgencyName(urgencyFilter)} (${filteredKabupatenList.length} Kabupaten/Kota)`}
                </div>
              </div>

              {/* Urgency Filter Summary Pill */}
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>Total Kabupaten/Kota:</span>
                  <strong className="text-white font-mono">{kabupatenSummaries.length}</strong>
                </div>
                <div className="flex items-center justify-between text-rose-300 text-[11px]">
                  <span>Urgensi Kritis (&lt; 40%):</span>
                  <strong className="font-mono font-bold">{urgencyCounts.kab.CRITICAL} Kab/Kota</strong>
                </div>
                <div className="flex items-center justify-between text-amber-300 text-[11px]">
                  <span>Moderat (40-69%):</span>
                  <strong className="font-mono font-bold">{urgencyCounts.kab.MODERATE} Kab/Kota</strong>
                </div>
                <div className="flex items-center justify-between text-emerald-300 text-[11px]">
                  <span>Optimal (≥ 70%):</span>
                  <strong className="font-mono font-bold">{urgencyCounts.kab.OPTIMAL} Kab/Kota</strong>
                </div>
              </div>

              {/* List of Kabupaten matching the urgency filter */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-white flex items-center justify-between">
                  <span>Daftar Kabupaten/Kota ({filteredKabupatenList.length}):</span>
                  {urgencyFilter !== 'ALL' && (
                    <button
                      onClick={() => setUrgencyFilter('ALL')}
                      className="text-[10px] text-rose-400 hover:underline flex items-center gap-0.5"
                    >
                      <X className="w-2.5 h-2.5" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {filteredKabupatenList.map((kab) => {
                    const tier = getKabupatenUrgencyTier(kab);
                    const isCritical = tier === 'CRITICAL' || tier === 'BLANK_SPOT';
                    const isSelected = selectedKabupatenCode === kab.kodeBps;

                    return (
                      <div
                        key={kab.kodeBps}
                        onClick={() => {
                          setSelectedKabupatenCode(kab.kodeBps);
                          setViewLevel('KABUPATEN_DETAIL');
                          if (onSelectKabupaten) onSelectKabupaten(kab);
                        }}
                        className={`p-2.5 rounded-lg border text-xs transition cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? 'bg-cyan-500/20 border-cyan-400 shadow-sm'
                            : isCritical
                            ? 'bg-rose-950/20 border-rose-500/40 hover:border-rose-400 hover:bg-rose-950/40'
                            : 'bg-slate-950/70 border-slate-800/80 hover:border-cyan-500/50 hover:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${
                            isCritical ? 'bg-rose-500 animate-ping' : tier === 'MODERATE' ? 'bg-amber-400' : 'bg-emerald-400'
                          }`} />
                          <div>
                            <div className="font-semibold text-white text-[11px] flex items-center gap-1.5">
                              <span>{kab.namaKabupaten}</span>
                              {isCritical && (
                                <span className="text-[8px] px-1 py-0.2 rounded bg-rose-500/20 text-rose-300 font-mono font-bold">
                                  &lt; 40%
                                </span>
                              )}
                            </div>
                            <div className="text-[9px] text-slate-400">
                              CB: {kab.masterCbTotal} • BPS: {kab.roIndustriBps}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono">
                          <div className={`text-[11px] font-bold ${
                            kab.coverageRatio < 40 ? 'text-rose-400' : 'text-teal-300'
                          }`}>
                            {kab.coverageRatio.toFixed(1)}%
                          </div>
                          <span className="text-[9px] text-cyan-400 flex items-center justify-end gap-0.5">
                            <span>Detail</span>
                            <ChevronRight className="w-2.5 h-2.5" />
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : selectedKabupaten ? (
            /* KABUPATEN DETAIL LEVEL SIDE PANEL */
            <div className="space-y-4">
              {/* Header */}
              <div className="border-b border-slate-800 pb-3">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 font-mono font-semibold">
                      KODE BPS {selectedKabupaten.kodeBps}
                    </span>
                    <h4 className="text-base font-bold text-white mt-1">
                      {selectedKabupaten.namaKabupaten}
                    </h4>
                    <div className="text-xs text-slate-400">
                      Ibukota: {selectedKabupaten.ibukota} • {selectedKabupaten.jumlahKecamatan} Kecamatan
                    </div>
                  </div>
                </div>

                {/* Status Alert Badge */}
                <div className="mt-2.5 p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <div className="text-[11px] text-rose-300 font-medium">
                    <strong>{selectedKabupaten.under40KecamatanCount} dari {selectedKabupaten.jumlahKecamatan} Kecamatan</strong> berada di bawah 40% (Perlu Perhatian Khusus).
                  </div>
                </div>
              </div>

              {/* Metric Cards */}
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[10px] text-slate-400">Master CB</div>
                  <div className="text-sm font-bold text-white">{selectedKabupaten.masterCbTotal} Toko</div>
                  <div className="text-[9px] text-emerald-400 mt-0.5">Aktif: {selectedKabupaten.masterCbActive}</div>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[10px] text-slate-400">RO Industri BPS</div>
                  <div className="text-sm font-bold text-indigo-300">{selectedKabupaten.roIndustriBps.toLocaleString('id-ID')}</div>
                  <div className="text-[9px] text-slate-400 mt-0.5">Universe Sensus</div>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[10px] text-slate-400">Coverage Ratio</div>
                  <div className={`text-sm font-bold ${selectedKabupaten.coverageRatio < 40 ? 'text-rose-400' : 'text-teal-300'}`}>
                    {selectedKabupaten.coverageRatio.toFixed(2)}%
                  </div>
                  <div className="text-[9px] text-slate-400 mt-0.5">Penetrasi Wilayah</div>
                </div>
                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[10px] text-slate-400">Gap Peluang</div>
                  <div className="text-sm font-bold text-rose-400">+{selectedKabupaten.gapOutlets.toLocaleString('id-ID')}</div>
                  <div className="text-[9px] text-slate-400 mt-0.5">Unserved Market</div>
                </div>
              </div>

              {/* Kecamatan List with Under 40% / Urgency Highlight */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-white flex items-center justify-between">
                  <span>Daftar Kecamatan:</span>
                  <span className="text-[10px] text-rose-400 font-mono">
                    {urgencyFilter === 'ALL'
                      ? `${selectedKabupaten.under40KecamatanCount} Under 40%`
                      : `Filter: ${getUrgencyName(urgencyFilter)}`}
                  </span>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {selectedKabupaten.kecamatanSummaries
                    .filter(kc => urgencyFilter === 'ALL' || getKecamatanUrgencyTier(kc) === urgencyFilter)
                    .map((kc) => {
                      return (
                        <div 
                          key={kc.kodeBps}
                          className={`p-2 rounded-lg border text-xs transition flex items-center justify-between ${
                            kc.isUnder40 
                              ? 'bg-rose-950/20 border-rose-500/40 hover:border-rose-500' 
                              : 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            {kc.isUnder40 ? (
                              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                            ) : (
                              <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            )}
                            <div>
                              <div className="font-semibold text-white text-[11px] flex items-center gap-1.5">
                                <span>{kc.namaKecamatan}</span>
                                {kc.isUnder40 && (
                                  <span className="text-[8px] px-1 py-0.2 rounded bg-rose-500/20 text-rose-300 font-mono font-bold">
                                    UNDER 40%
                                  </span>
                                )}
                              </div>
                              <div className="text-[9px] text-slate-400">
                                BPS: {kc.roIndustriBps} RO • CB: {kc.masterCbTotal}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono">
                            <div className={`text-[11px] font-bold ${kc.isUnder40 ? 'text-rose-400' : 'text-teal-300'}`}>
                              {kc.coverageRatio.toFixed(1)}%
                            </div>
                            {kc.masterCbTotal > 0 && onInspectOutlets && (
                              <button
                                onClick={() => onInspectOutlets({
                                  title: `Kecamatan ${kc.namaKecamatan} (${selectedKabupaten.namaKabupaten})`,
                                  type: 'KECAMATAN',
                                  bpsRo: kc.roIndustriBps,
                                  cbTotal: kc.masterCbTotal,
                                  cbActive: kc.masterCbActive,
                                  coverageRatio: kc.coverageRatio,
                                  outlets: kc.outletList
                                })}
                                className="text-[9px] text-cyan-400 hover:underline"
                              >
                                Lihat Toko
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Store inspection action button */}
              {selectedKabupaten.masterCbTotal > 0 && onInspectOutlets && (
                <button
                  onClick={() => onInspectOutlets({
                    title: selectedKabupaten.namaKabupaten,
                    type: 'KABUPATEN',
                    bpsRo: selectedKabupaten.roIndustriBps,
                    cbTotal: selectedKabupaten.masterCbTotal,
                    cbActive: selectedKabupaten.masterCbActive,
                    coverageRatio: selectedKabupaten.coverageRatio,
                    outlets: selectedKabupaten.outletList
                  })}
                  className="w-full py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs flex items-center justify-center gap-2 shadow-md transition"
                >
                  <Store className="w-4 h-4" />
                  Lihat Seluruh {selectedKabupaten.masterCbTotal} Toko di {selectedKabupaten.namaSingkat}
                </button>
              )}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
              <MapPin className="w-10 h-10 mb-2 opacity-40 text-cyan-400" />
              <div className="text-xs font-semibold text-slate-400">Pilih Kabupaten / Kota</div>
              <div className="text-[11px] mt-1">Klik salah satu wilayah pada peta untuk menampilkan ringkasan data geografis</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
