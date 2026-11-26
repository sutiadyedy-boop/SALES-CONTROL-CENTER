import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Map as MapIcon,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Users,
  Store,
  TrendingUp,
  TrendingDown,
  Target,
  Search,
  Download,
  X,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Sparkles,
  UserCheck,
  Filter,
} from 'lucide-react';
import {
  CalculationResult,
  GlobalFilterState,
  SalesmanPerformanceItem,
} from '../../types/analytics';
import { MasterOutletRecord, TransactionRecord } from '../../types/database';
import {
  SULSEL_GEOJSON,
  SULSEL_KABUPATEN_COORDINATES,
  SulselGeoFeature,
} from '../../data/sulselGeoJson';
import {
  matchOutletToRegion,
} from '../../services/coverageMatchingService';
import { applyRoleAndGlobalFilter, calculateRO, calculateGrowth } from '../../services/calculationEngine';
import { formatPercent, formatRupiah } from '../../services/smartInsightEngine';

export type AreaMapMetricMode = 'density' | 'sales' | 'achievement' | 'ro';
export type DrilldownOutletFilter =
  | 'ALL'
  | 'TRANSACTED'
  | 'NEW_ACTIVE'
  | 'BELUM_TRANSAKSI'
  | 'DROP_OUTLET'
  | 'INACTIVE';

export interface AreaOutletDetail {
  outletId: string;
  outletName: string;
  salesmanId: string;
  salesmanName: string;
  kecamatan: string;
  kelurahan: string;
  areaLabel: string;
  channel: string;
  address: string;
  isActive: boolean;
  statusCurrentMonth: string;
  salesCurrent: number;
  salesPrevious: number;
  txStatus: 'NEW_ACTIVE' | 'TRANSACTED' | 'DROP_OUTLET' | 'BELUM_TRANSAKSI' | 'INACTIVE';
  lastTransactionDate?: string;
}

export interface AreaSalesmanBreakdown {
  salesmanId: string;
  salesmanName: string;
  areaActualCurrent: number;
  areaActualPrevious: number;
  areaTotalOutlets: number;
  areaActiveOutlets: number;
  areaTransactedOutlets: number;
  areaDropOutlets: number;
  areaRoRate: number | null;
  overallAchievementRate: number | null;
  overallTarget: number;
  overallActualCurrent: number;
}

export interface AreaPerformanceAggregate {
  kodeBps: string;
  namaKabupaten: string;
  namaSingkat: string;
  tipe: 'KABUPATEN' | 'KOTA';
  ibukota: string;
  salesmanCount: number;
  totalOutlets: number;
  activeOutlets: number;
  inactiveOutlets: number;
  transactingOutlets: number;
  nonTransactingOutlets: number;
  dropOutletsCount: number;
  newActiveOutletsCount: number;
  actualCurrent: number;
  actualPrevious: number;
  growthRate: number | null;
  roRate: number | null;
  avgSalesmanAchievement: number | null;
  outletsPerSalesman: number;
  salesPerSalesman: number;
  topSalesman: AreaSalesmanBreakdown | null;
  salesmen: AreaSalesmanBreakdown[];
  outlets: AreaOutletDetail[];
  fallbackMatchedCount: number;
}

interface SalesmanAreaDensityMapProps {
  calculation: CalculationResult;
  masterOutlets: MasterOutletRecord[];
  currTransactions: TransactionRecord[];
  prevTransactions: TransactionRecord[];
  filters?: GlobalFilterState;
  currentPeriodLabel: string;
  previousPeriodLabel: string;
  onHide?: () => void;
}

const ITEMS_PER_PAGE = 20;

export function SalesmanAreaDensityMap({
  calculation,
  masterOutlets,
  currTransactions,
  prevTransactions,
  filters,
  currentPeriodLabel,
  previousPeriodLabel,
  onHide,
}: SalesmanAreaDensityMapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const drilldownSectionRef = useRef<HTMLDivElement | null>(null);

  const [metricMode, setMetricMode] = useState<AreaMapMetricMode>('density');
  const [selectedKodeBps, setSelectedKodeBps] = useState<string | null>(null);
  const [hoveredArea, setHoveredArea] = useState<AreaPerformanceAggregate | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [showEmptyRegions, setShowEmptyRegions] = useState<boolean>(false);

  // Drill-down states
  const [selectedSalesmanId, setSelectedSalesmanId] = useState<string>('ALL');
  const [outletStatusFilter, setOutletStatusFilter] = useState<DrilldownOutletFilter>('ALL');
  const [outletSearchQuery, setOutletSearchQuery] = useState<string>('');
  const [outletSortBy, setOutletSortBy] = useState<'SALES_DESC' | 'DROP_DESC' | 'NAME_ASC'>('SALES_DESC');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const width = 760;
  const height = 560;

  // Build real area aggregations synced strictly with active filters and source records
  const areaAggregationResult = useMemo(() => {
    const salesmanNameLookup = new Map<string, string>();
    for (const sp of calculation.salesmanPerformances) {
      salesmanNameLookup.set(sp.salesmanId, sp.salesmanName);
    }
    for (const m of masterOutlets) {
      if (m.salesmanId && m.salesmanName) {
        salesmanNameLookup.set(m.salesmanId, m.salesmanName);
      }
    }
    for (const t of currTransactions) {
      if (t.salesmanId && t.salesmanName) {
        salesmanNameLookup.set(t.salesmanId, t.salesmanName);
      }
    }
    for (const t of prevTransactions) {
      if (t.salesmanId && t.salesmanName) {
        salesmanNameLookup.set(t.salesmanId, t.salesmanName);
      }
    }

    const filterPredicate = applyRoleAndGlobalFilter(filters || {}, undefined, salesmanNameLookup);

    const salesmanPerfMap = new Map<string, SalesmanPerformanceItem>();
    for (const sp of calculation.salesmanPerformances) {
      salesmanPerfMap.set(sp.salesmanId, sp);
    }

    // Build full master lookup to enrich transaction records when needed
    const fullMasterByOutlet = new Map<string, MasterOutletRecord>();
    for (const m of masterOutlets) {
      fullMasterByOutlet.set(m.outletId, m);
    }

    // Aggregate filtered transactions per outlet
    const currTxByOutlet = new Map<
      string,
      {
        sales: number;
        lastDate?: string;
        salesmanId: string;
        salesmanName: string;
        outletName: string;
        area?: string;
        cabang?: string;
        depo?: string;
        rayon?: string;
        channel?: string;
      }
    >();
    const prevTxByOutlet = new Map<
      string,
      {
        sales: number;
        lastDate?: string;
        salesmanId: string;
        salesmanName: string;
        outletName: string;
        area?: string;
        cabang?: string;
        depo?: string;
        rayon?: string;
        channel?: string;
      }
    >();

    for (const t of currTransactions) {
      const m = fullMasterByOutlet.get(t.outletId);
      const enriched = {
        ...t,
        salesmanName: t.salesmanName || salesmanNameLookup.get(t.salesmanId) || m?.salesmanName || '',
        area: t.area || m?.area || '',
        pma: t.pma || m?.pma || '',
        rayon: t.rayon || m?.rayon || '',
        channel: t.channel || m?.channel || '',
        fc: t.fc || m?.fc || '',
        cabang: t.cabang || m?.cabang || '',
        depo: t.depo || m?.depo || '',
      };
      if (!filterPredicate(enriched) || t.salesValue <= 0) continue;

      const existing = currTxByOutlet.get(t.outletId);
      if (!existing) {
        currTxByOutlet.set(t.outletId, {
          sales: t.salesValue,
          lastDate: t.transactionDate,
          salesmanId: t.salesmanId,
          salesmanName: enriched.salesmanName,
          outletName: t.outletName || m?.outletName || t.outletId,
          area: enriched.area,
          cabang: enriched.cabang,
          depo: enriched.depo,
          rayon: enriched.rayon,
          channel: enriched.channel,
        });
      } else {
        existing.sales += t.salesValue;
        if (t.transactionDate && (!existing.lastDate || t.transactionDate > existing.lastDate)) {
          existing.lastDate = t.transactionDate;
        }
      }
    }

    for (const t of prevTransactions) {
      const m = fullMasterByOutlet.get(t.outletId);
      const enriched = {
        ...t,
        salesmanName: t.salesmanName || salesmanNameLookup.get(t.salesmanId) || m?.salesmanName || '',
        area: t.area || m?.area || '',
        pma: t.pma || m?.pma || '',
        rayon: t.rayon || m?.rayon || '',
        channel: t.channel || m?.channel || '',
        fc: t.fc || m?.fc || '',
        cabang: t.cabang || m?.cabang || '',
        depo: t.depo || m?.depo || '',
      };
      if (!filterPredicate(enriched) || t.salesValue <= 0) continue;

      const existing = prevTxByOutlet.get(t.outletId);
      if (!existing) {
        prevTxByOutlet.set(t.outletId, {
          sales: t.salesValue,
          lastDate: t.transactionDate,
          salesmanId: t.salesmanId,
          salesmanName: enriched.salesmanName,
          outletName: t.outletName || m?.outletName || t.outletId,
          area: enriched.area,
          cabang: enriched.cabang,
          depo: enriched.depo,
          rayon: enriched.rayon,
          channel: enriched.channel,
        });
      } else {
        existing.sales += t.salesValue;
        if (t.transactionDate && (!existing.lastDate || t.transactionDate > existing.lastDate)) {
          existing.lastDate = t.transactionDate;
        }
      }
    }

    // Collect unified filtered outlets (Master CB + any transaction outlets absent from Master CB)
    const unifiedOutlets: MasterOutletRecord[] = [];
    const seenOutletIds = new Set<string>();

    for (const m of masterOutlets) {
      if (!filterPredicate(m)) continue;
      seenOutletIds.add(m.outletId);
      unifiedOutlets.push(m);
    }

    for (const [outletId, curr] of currTxByOutlet.entries()) {
      if (seenOutletIds.has(outletId)) continue;
      seenOutletIds.add(outletId);
      unifiedOutlets.push({
        outletId,
        outletName: curr.outletName,
        salesmanId: curr.salesmanId,
        salesmanName: curr.salesmanName,
        statusCurrentMonth: 'OK',
        isActive: true,
        area: curr.area,
        cabang: curr.cabang,
        depo: curr.depo,
        rayon: curr.rayon,
        channel: curr.channel,
        sourceFile: 'Transaksi Aktual',
      });
    }

    for (const [outletId, prev] of prevTxByOutlet.entries()) {
      if (seenOutletIds.has(outletId)) continue;
      seenOutletIds.add(outletId);
      unifiedOutlets.push({
        outletId,
        outletName: prev.outletName,
        salesmanId: prev.salesmanId,
        salesmanName: prev.salesmanName,
        statusCurrentMonth: 'OK',
        isActive: true,
        area: prev.area,
        cabang: prev.cabang,
        depo: prev.depo,
        rayon: prev.rayon,
        channel: prev.channel,
        sourceFile: 'Transaksi Bulan Lalu',
      });
    }

    // Initialize buckets for all 24 BPS South Sulawesi regions
    const regionMap = new Map<
      string,
      {
        feature: SulselGeoFeature;
        outlets: AreaOutletDetail[];
        salesmanMap: Map<
          string,
          {
            salesmanId: string;
            salesmanName: string;
            areaActualCurrent: number;
            areaActualPrevious: number;
            areaTotalOutlets: number;
            areaActiveOutlets: number;
            areaTransactedOutlets: number;
            areaDropOutlets: number;
          }
        >;
        activeOutlets: number;
        inactiveOutlets: number;
        transactingOutlets: number;
        dropOutletsCount: number;
        newActiveOutletsCount: number;
        actualCurrent: number;
        actualPrevious: number;
        fallbackMatchedCount: number;
      }
    >();

    for (const feat of SULSEL_GEOJSON.features) {
      regionMap.set(feat.properties.kodeBps, {
        feature: feat,
        outlets: [],
        salesmanMap: new Map(),
        activeOutlets: 0,
        inactiveOutlets: 0,
        transactingOutlets: 0,
        dropOutletsCount: 0,
        newActiveOutletsCount: 0,
        actualCurrent: 0,
        actualPrevious: 0,
        fallbackMatchedCount: 0,
      });
    }

    for (const outlet of unifiedOutlets) {
      const match = matchOutletToRegion(outlet);
      const kodeBps = match.matchedKabupaten?.kodeBps;
      if (!kodeBps) continue;

      const bucket = regionMap.get(kodeBps);
      if (!bucket) continue;

      if (match.confidence === 'FALLBACK') {
        bucket.fallbackMatchedCount++;
      }

      const currTx = currTxByOutlet.get(outlet.outletId);
      const prevTx = prevTxByOutlet.get(outlet.outletId);
      const salesCurrent = currTx ? currTx.sales : 0;
      const salesPrevious = prevTx ? prevTx.sales : 0;

      const salesmanId = outlet.salesmanId || currTx?.salesmanId || prevTx?.salesmanId || 'UNASSIGNED';
      const salesmanName =
        outlet.salesmanName ||
        salesmanNameLookup.get(salesmanId) ||
        currTx?.salesmanName ||
        prevTx?.salesmanName ||
        salesmanId;

      let txStatus: AreaOutletDetail['txStatus'];
      if (!outlet.isActive && salesCurrent === 0 && salesPrevious === 0) {
        txStatus = 'INACTIVE';
      } else if (salesPrevious > 0 && salesCurrent === 0) {
        txStatus = 'DROP_OUTLET';
      } else if (salesPrevious === 0 && salesCurrent > 0) {
        txStatus = 'NEW_ACTIVE';
      } else if (salesCurrent > 0) {
        txStatus = 'TRANSACTED';
      } else if (outlet.isActive) {
        txStatus = 'BELUM_TRANSAKSI';
      } else {
        txStatus = 'INACTIVE';
      }

      if (outlet.isActive) {
        bucket.activeOutlets++;
        if (salesCurrent > 0) {
          bucket.transactingOutlets++;
        }
      } else {
        bucket.inactiveOutlets++;
      }

      if (txStatus === 'DROP_OUTLET') bucket.dropOutletsCount++;
      if (txStatus === 'NEW_ACTIVE') bucket.newActiveOutletsCount++;

      bucket.actualCurrent += salesCurrent;
      bucket.actualPrevious += salesPrevious;

      // Update salesman breakdown for this area
      let slsEntry = bucket.salesmanMap.get(salesmanId);
      if (!slsEntry) {
        slsEntry = {
          salesmanId,
          salesmanName,
          areaActualCurrent: 0,
          areaActualPrevious: 0,
          areaTotalOutlets: 0,
          areaActiveOutlets: 0,
          areaTransactedOutlets: 0,
          areaDropOutlets: 0,
        };
        bucket.salesmanMap.set(salesmanId, slsEntry);
      }

      slsEntry.areaActualCurrent += salesCurrent;
      slsEntry.areaActualPrevious += salesPrevious;
      slsEntry.areaTotalOutlets++;
      if (outlet.isActive) {
        slsEntry.areaActiveOutlets++;
        if (salesCurrent > 0) slsEntry.areaTransactedOutlets++;
      }
      if (txStatus === 'DROP_OUTLET') slsEntry.areaDropOutlets++;

      const areaLabel = [outlet.area, outlet.rayon, outlet.depo || outlet.cabang]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(' · ');

      bucket.outlets.push({
        outletId: outlet.outletId,
        outletName: outlet.outletName,
        salesmanId,
        salesmanName,
        kecamatan: outlet.kecamatan || match.matchedKecamatan?.namaKecamatan || '-',
        kelurahan: outlet.kelurahan || '',
        areaLabel: areaLabel || bucket.feature.properties.namaSingkat,
        channel: outlet.channel || '-',
        address: outlet.address || '-',
        isActive: outlet.isActive,
        statusCurrentMonth: outlet.statusCurrentMonth || (outlet.isActive ? 'OK' : 'NON-AKTIF'),
        salesCurrent,
        salesPrevious,
        txStatus,
        lastTransactionDate: currTx?.lastDate || prevTx?.lastDate,
      });
    }

    const aggregates: AreaPerformanceAggregate[] = [];
    const byKodeBps = new Map<string, AreaPerformanceAggregate>();

    for (const [kodeBps, b] of regionMap.entries()) {
      const salesmenList: AreaSalesmanBreakdown[] = Array.from(b.salesmanMap.values())
        .map((s) => {
          const perf = salesmanPerfMap.get(s.salesmanId);
          return {
            ...s,
            areaRoRate: calculateRO(s.areaTransactedOutlets, s.areaActiveOutlets),
            overallAchievementRate: perf?.achievementRate ?? null,
            overallTarget: perf?.target ?? 0,
            overallActualCurrent: perf?.actualCurrent ?? s.areaActualCurrent,
          };
        })
        .sort((a, c) => c.areaActualCurrent - a.areaActualCurrent || c.areaActiveOutlets - a.areaActiveOutlets);

      const salesmanCount = salesmenList.filter((s) => s.salesmanId !== 'UNASSIGNED').length;
      const effectiveSalesmanCount = salesmanCount > 0 ? salesmanCount : salesmenList.length;

      const achValues = salesmenList
        .map((s) => s.overallAchievementRate)
        .filter((v): v is number => v !== null && isFinite(v));
      const avgSalesmanAchievement =
        achValues.length > 0
          ? achValues.reduce((sum, val) => sum + val, 0) / achValues.length
          : null;

      const roRate = calculateRO(b.transactingOutlets, b.activeOutlets);
      const growthRate = calculateGrowth(b.actualCurrent, b.actualPrevious);
      const nonTransactingOutlets = Math.max(0, b.activeOutlets - b.transactingOutlets);

      const agg: AreaPerformanceAggregate = {
        kodeBps,
        namaKabupaten: b.feature.properties.namaKabupaten,
        namaSingkat: b.feature.properties.namaSingkat,
        tipe: b.feature.properties.tipe,
        ibukota: b.feature.properties.ibukota,
        salesmanCount: effectiveSalesmanCount,
        totalOutlets: b.outlets.length,
        activeOutlets: b.activeOutlets,
        inactiveOutlets: b.inactiveOutlets,
        transactingOutlets: b.transactingOutlets,
        nonTransactingOutlets,
        dropOutletsCount: b.dropOutletsCount,
        newActiveOutletsCount: b.newActiveOutletsCount,
        actualCurrent: b.actualCurrent,
        actualPrevious: b.actualPrevious,
        growthRate,
        roRate,
        avgSalesmanAchievement,
        outletsPerSalesman:
          effectiveSalesmanCount > 0 ? b.activeOutlets / effectiveSalesmanCount : 0,
        salesPerSalesman:
          effectiveSalesmanCount > 0 ? b.actualCurrent / effectiveSalesmanCount : 0,
        topSalesman: salesmenList[0] || null,
        salesmen: salesmenList,
        outlets: b.outlets,
        fallbackMatchedCount: b.fallbackMatchedCount,
      };

      aggregates.push(agg);
      byKodeBps.set(kodeBps, agg);
    }

    const activeAreas = aggregates
      .filter((a) => a.totalOutlets > 0 || a.actualCurrent > 0)
      .sort((a, b) => b.actualCurrent - a.actualCurrent || b.salesmanCount - a.salesmanCount);

    const maxSales = Math.max(...activeAreas.map((a) => a.actualCurrent), 1);
    const maxSalesmanCount = Math.max(...activeAreas.map((a) => a.salesmanCount), 1);
    const maxSalesPerSalesman = Math.max(...activeAreas.map((a) => a.salesPerSalesman), 1);
    const totalMappedOutlets = activeAreas.reduce((sum, a) => sum + a.totalOutlets, 0);
    const totalFallbackMatched = activeAreas.reduce((sum, a) => sum + a.fallbackMatchedCount, 0);

    return {
      aggregates,
      byKodeBps,
      activeAreas,
      maxSales,
      maxSalesmanCount,
      maxSalesPerSalesman,
      totalMappedOutlets,
      totalFallbackMatched,
    };
  }, [calculation.salesmanPerformances, masterOutlets, currTransactions, prevTransactions, filters]);

  const selectedArea = useMemo(() => {
    if (!selectedKodeBps) return null;
    return areaAggregationResult.byKodeBps.get(selectedKodeBps) || null;
  }, [selectedKodeBps, areaAggregationResult.byKodeBps]);

  // Reset drill-down sub-filters when switching region
  const handleSelectArea = (kodeBps: string) => {
    setSelectedKodeBps((prev) => (prev === kodeBps ? prev : kodeBps));
    setSelectedSalesmanId('ALL');
    setOutletStatusFilter('ALL');
    setOutletSearchQuery('');
    setCurrentPage(1);
    setTimeout(() => {
      drilldownSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  // Helper color functions for D3 choropleth
  const getRegionFillColor = (area?: AreaPerformanceAggregate): string => {
    if (!area || (area.totalOutlets === 0 && area.actualCurrent === 0)) {
      return '#0f172a'; // slate-900 empty region
    }

    if (metricMode === 'density') {
      const ratio = area.salesPerSalesman / areaAggregationResult.maxSalesPerSalesman;
      return d3.interpolateYlGnBu(0.2 + ratio * 0.72);
    }

    if (metricMode === 'sales') {
      const ratio = area.actualCurrent / areaAggregationResult.maxSales;
      return d3.interpolateBlues(0.22 + ratio * 0.72);
    }

    if (metricMode === 'achievement') {
      const ach = area.avgSalesmanAchievement;
      if (ach === null) return '#334155';
      if (ach >= 100) return '#059669'; // emerald-600
      if (ach >= 80) return '#0d9488'; // teal-600
      if (ach >= 60) return '#d97706'; // amber-600
      return '#dc2626'; // rose-600
    }

    // metricMode === 'ro'
    const ro = area.roRate;
    if (ro === null) return '#334155';
    if (ro >= 70) return '#059669';
    if (ro >= 40) return '#d97706';
    return '#dc2626';
  };

  // Bounds-checked tooltip coordinates
  const tooltipCoords = useMemo(() => {
    if (!tooltipPos || !mapContainerRef.current) {
      return { left: 0, top: 0, visible: false };
    }
    const cw = mapContainerRef.current.clientWidth || width;
    const ch = mapContainerRef.current.clientHeight || height;
    const tw = 290;
    const th = 220;

    let left = tooltipPos.x + 16;
    if (left + tw > cw - 12) {
      left = Math.max(12, tooltipPos.x - tw - 16);
    }
    let top = tooltipPos.y - 40;
    if (top + th > ch - 12) {
      top = Math.max(12, ch - th - 12);
    }
    if (top < 12) top = 12;

    return { left, top, visible: true };
  }, [tooltipPos]);

  // Render D3 GeoJSON map + Proportional Salesman Density markers
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const projection = d3
      .geoMercator()
      .fitExtent(
        [
          [30, 26],
          [width - 30, height - 26],
        ],
        SULSEL_GEOJSON as any
      );

    const pathGenerator = d3.geoPath().projection(projection);

    const gMain = svg.append('g').attr('class', 'dashboard-map-layer');

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 6])
      .on('zoom', (event) => {
        gMain.attr('transform', event.transform.toString());
      });

    zoomBehaviorRef.current = zoomBehavior;
    svg.call(zoomBehavior);

    // Subtle sea grid backdrop
    const gridGroup = gMain.append('g').attr('opacity', 0.14);
    for (let x = 0; x <= width; x += 60) {
      gridGroup
        .append('line')
        .attr('x1', x)
        .attr('y1', 0)
        .attr('x2', x)
        .attr('y2', height)
        .attr('stroke', '#334155')
        .attr('stroke-width', 0.6);
    }
    for (let y = 0; y <= height; y += 60) {
      gridGroup
        .append('line')
        .attr('x1', 0)
        .attr('y1', y)
        .attr('x2', width)
        .attr('y2', y)
        .attr('stroke', '#334155')
        .attr('stroke-width', 0.6);
    }

    // Kabupaten polygons
    gMain
      .selectAll('path.kabupaten-region')
      .data(SULSEL_GEOJSON.features)
      .enter()
      .append('path')
      .attr('class', 'kabupaten-region')
      .attr('d', (d) => pathGenerator(d as any) || '')
      .attr('fill', (d) => getRegionFillColor(areaAggregationResult.byKodeBps.get(d.properties.kodeBps)))
      .attr('stroke', (d) =>
        selectedKodeBps === d.properties.kodeBps ? '#22d3ee' : '#1e293b'
      )
      .attr('stroke-width', (d) =>
        selectedKodeBps === d.properties.kodeBps ? 2.8 : 1.1
      )
      .style('cursor', (d) => {
        const agg = areaAggregationResult.byKodeBps.get(d.properties.kodeBps);
        return agg && (agg.totalOutlets > 0 || agg.actualCurrent > 0)
          ? 'pointer'
          : 'default';
      })
      .style('transition', 'fill 160ms ease, stroke-width 160ms ease')
      .on('mouseenter', function (event, d) {
        const agg = areaAggregationResult.byKodeBps.get(d.properties.kodeBps);
        if (!agg) return;
        d3.select(this)
          .attr('stroke', '#38bdf8')
          .attr('stroke-width', selectedKodeBps === d.properties.kodeBps ? 3.2 : 2.2);
        setHoveredArea(agg);
        if (mapContainerRef.current) {
          const [mx, my] = d3.pointer(event, mapContainerRef.current);
          setTooltipPos({ x: mx, y: my });
        }
      })
      .on('mousemove', function (event) {
        if (mapContainerRef.current) {
          const [mx, my] = d3.pointer(event, mapContainerRef.current);
          setTooltipPos({ x: mx, y: my });
        }
      })
      .on('mouseleave', function (_, d) {
        d3.select(this)
          .attr('stroke', selectedKodeBps === d.properties.kodeBps ? '#22d3ee' : '#1e293b')
          .attr('stroke-width', selectedKodeBps === d.properties.kodeBps ? 2.8 : 1.1);
        setHoveredArea(null);
        setTooltipPos(null);
      })
      .on('click', function (_, d) {
        const agg = areaAggregationResult.byKodeBps.get(d.properties.kodeBps);
        if (agg && (agg.totalOutlets > 0 || agg.actualCurrent > 0)) {
          handleSelectArea(d.properties.kodeBps);
        }
      });

    // Radius scale for salesman count proportional markers
    const radiusScale = d3
      .scaleSqrt()
      .domain([1, Math.max(2, areaAggregationResult.maxSalesmanCount)])
      .range([9, 24]);

    // Proportional markers + labels for active regions
    const markerGroup = gMain.append('g').attr('class', 'salesman-density-markers');

    for (const feat of SULSEL_GEOJSON.features) {
      const agg = areaAggregationResult.byKodeBps.get(feat.properties.kodeBps);
      const coordMeta = SULSEL_KABUPATEN_COORDINATES[feat.properties.kodeBps];
      const centroidLonLat = coordMeta?.centroid || feat.properties.centroid;
      const projected = projection(centroidLonLat);
      if (!projected) continue;

      const [cx, cy] = projected;
      const hasData = agg && (agg.totalOutlets > 0 || agg.actualCurrent > 0);
      const isSelected = selectedKodeBps === feat.properties.kodeBps;

      if (!hasData) {
        // Subtle geographic reference label for context
        markerGroup
          .append('text')
          .attr('x', cx + (coordMeta?.labelOffset?.[0] || 0))
          .attr('y', cy + (coordMeta?.labelOffset?.[1] || 0))
          .attr('text-anchor', 'middle')
          .attr('font-size', '9px')
          .attr('font-family', 'ui-monospace, SFMono-Regular, monospace')
          .attr('fill', '#475569')
          .attr('pointer-events', 'none')
          .text(feat.properties.namaSingkat);
        continue;
      }

      const r = radiusScale(Math.max(1, agg.salesmanCount));

      // Outer selection ring
      if (isSelected) {
        markerGroup
          .append('circle')
          .attr('cx', cx)
          .attr('cy', cy)
          .attr('r', r + 5)
          .attr('fill', 'none')
          .attr('stroke', '#22d3ee')
          .attr('stroke-width', 2)
          .attr('stroke-dasharray', '3,2')
          .attr('pointer-events', 'none');
      }

      // Density circle
      markerGroup
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', r)
        .attr('fill', isSelected ? '#06b6d4' : '#0f172a')
        .attr('fill-opacity', isSelected ? 0.92 : 0.85)
        .attr('stroke', isSelected ? '#ecfeff' : '#38bdf8')
        .attr('stroke-width', isSelected ? 2 : 1.5)
        .style('cursor', 'pointer')
        .on('mouseenter', (event) => {
          setHoveredArea(agg);
          if (mapContainerRef.current) {
            const [mx, my] = d3.pointer(event, mapContainerRef.current);
            setTooltipPos({ x: mx, y: my });
          }
        })
        .on('mousemove', (event) => {
          if (mapContainerRef.current) {
            const [mx, my] = d3.pointer(event, mapContainerRef.current);
            setTooltipPos({ x: mx, y: my });
          }
        })
        .on('mouseleave', () => {
          setHoveredArea(null);
          setTooltipPos(null);
        })
        .on('click', () => handleSelectArea(feat.properties.kodeBps));

      // Salesman count inside circle
      markerGroup
        .append('text')
        .attr('x', cx)
        .attr('y', cy + 3.5)
        .attr('text-anchor', 'middle')
        .attr('font-size', r >= 15 ? '11px' : '9.5px')
        .attr('font-weight', '700')
        .attr('font-family', 'ui-monospace, SFMono-Regular, monospace')
        .attr('fill', isSelected ? '#082f49' : '#f8fafc')
        .attr('pointer-events', 'none')
        .text(`${agg.salesmanCount}`);

      // Region short name label below circle
      const labelX = cx + (coordMeta?.labelOffset?.[0] || 0);
      const labelY = cy + r + 11 + (coordMeta?.labelOffset?.[1] || 0);

      markerGroup
        .append('text')
        .attr('x', labelX)
        .attr('y', labelY)
        .attr('text-anchor', 'middle')
        .attr('font-size', '10px')
        .attr('font-weight', isSelected ? '800' : '600')
        .attr('fill', isSelected ? '#22d3ee' : '#e2e8f0')
        .attr('stroke', '#020617')
        .attr('stroke-width', 2.5)
        .attr('paint-order', 'stroke')
        .attr('pointer-events', 'none')
        .text(feat.properties.namaSingkat);
    }
  }, [areaAggregationResult, metricMode, selectedKodeBps]);

  const handleZoomIn = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(220)
      .call(zoomBehaviorRef.current.scaleBy, 1.4);
  };

  const handleZoomOut = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(220)
      .call(zoomBehaviorRef.current.scaleBy, 1 / 1.4);
  };

  const handleResetZoom = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(250)
      .call(zoomBehaviorRef.current.transform, d3.zoomIdentity);
  };

  // Filtered & sorted outlets inside drill-down
  const filteredDrilldownOutlets = useMemo(() => {
    if (!selectedArea) return [];

    let list = selectedArea.outlets;

    if (selectedSalesmanId !== 'ALL') {
      list = list.filter((o) => o.salesmanId === selectedSalesmanId);
    }

    if (outletStatusFilter === 'TRANSACTED') {
      list = list.filter((o) => o.txStatus === 'TRANSACTED' || o.txStatus === 'NEW_ACTIVE');
    } else if (outletStatusFilter !== 'ALL') {
      list = list.filter((o) => o.txStatus === outletStatusFilter);
    }

    if (outletSearchQuery.trim()) {
      const q = outletSearchQuery.trim().toLowerCase();
      list = list.filter(
        (o) =>
          o.outletId.toLowerCase().includes(q) ||
          o.outletName.toLowerCase().includes(q) ||
          o.salesmanName.toLowerCase().includes(q) ||
          o.kecamatan.toLowerCase().includes(q) ||
          o.areaLabel.toLowerCase().includes(q) ||
          o.channel.toLowerCase().includes(q)
      );
    }

    const sorted = [...list];
    if (outletSortBy === 'SALES_DESC') {
      sorted.sort((a, b) => b.salesCurrent - a.salesCurrent || b.salesPrevious - a.salesPrevious);
    } else if (outletSortBy === 'DROP_DESC') {
      sorted.sort((a, b) => {
        const dropA = a.salesCurrent === 0 ? a.salesPrevious : 0;
        const dropB = b.salesCurrent === 0 ? b.salesPrevious : 0;
        return dropB - dropA || b.salesPrevious - a.salesPrevious;
      });
    } else {
      sorted.sort((a, b) => a.outletName.localeCompare(b.outletName));
    }

    return sorted;
  }, [selectedArea, selectedSalesmanId, outletStatusFilter, outletSearchQuery, outletSortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredDrilldownOutlets.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOutlets = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredDrilldownOutlets.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredDrilldownOutlets, safePage]);

  const handleExportAreaOutletsCsv = () => {
    if (!selectedArea || filteredDrilldownOutlets.length === 0) return;

    const headers = [
      'Kabupaten/Kota',
      'Kode Outlet',
      'Nama Outlet',
      'Kecamatan',
      'Area/Rayon/Depo',
      'Channel',
      'Kode Salesman',
      'Nama Salesman',
      `Omset ${previousPeriodLabel}`,
      `Omset ${currentPeriodLabel}`,
      'Status Transaksi',
    ];

    const escapeCsv = (val: string | number) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = filteredDrilldownOutlets.map((o) =>
      [
        selectedArea.namaKabupaten,
        o.outletId,
        o.outletName,
        o.kecamatan,
        o.areaLabel,
        o.channel,
        o.salesmanId,
        o.salesmanName,
        o.salesPrevious,
        o.salesCurrent,
        o.txStatus,
      ]
        .map(escapeCsv)
        .join(',')
    );

    const csvContent = [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `Drilldown_Outlet_${selectedArea.namaSingkat.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const displayedDirectoryAreas = showEmptyRegions
    ? areaAggregationResult.aggregates
    : areaAggregationResult.activeAreas;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <MapIcon className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100 tracking-wide">
              Peta Kepadatan &amp; Performa Salesman Berdasarkan Area (D3.js)
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-cyan-300 tabular-nums">
              {areaAggregationResult.activeAreas.length} Wilayah Aktif
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Visualisasi geospasial kepadatan salesman, omset aktual, pencapaian target, dan penetrasi RO per Kabupaten/Kota. Klik wilayah untuk drill-down ke daftar outlet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Metric Switcher */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(
              [
                { id: 'density', label: 'Kepadatan Salesman' },
                { id: 'sales', label: 'Omset Aktual' },
                { id: 'achievement', label: 'Achievement %' },
                { id: 'ro', label: 'RO %' },
              ] as { id: AreaMapMetricMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetricMode(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  metricMode === m.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {onHide && (
            <button
              type="button"
              onClick={onHide}
              data-capture-ignore="true"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-amber-400 hover:bg-slate-950 border border-slate-800 hover:border-amber-400/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Sembunyikan Peta Kepadatan Salesman dari tampilan & tangkapan JPG"
            >
              <EyeOff className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Sembunyikan</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Map (Left 7 cols) + Area Directory (Right 5 cols) */}
      {areaAggregationResult.activeAreas.length === 0 ? (
        <div className="bg-slate-950/70 border border-dashed border-slate-800 rounded-xl p-8 text-center space-y-2">
          <MapPin className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-200">
            Belum ada data outlet atau transaksi yang cocok dengan filter aktif
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Pastikan berkas Master CB atau Transaksi sudah dimuat, atau sesuaikan filter area/depo/prefix salesman di atas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Interactive D3 Map Canvas */}
          <div
            ref={mapContainerRef}
            className="lg:col-span-7 relative bg-slate-950 border border-slate-800 rounded-xl overflow-hidden min-h-[420px] flex flex-col justify-between"
          >
            {/* Top-left Zoom Controls */}
            <div
              data-capture-ignore="true"
              className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-lg p-1 backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800 transition-colors cursor-pointer"
                title="Perbesar peta"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800 transition-colors cursor-pointer"
                title="Perkecil peta"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800 transition-colors cursor-pointer"
                title="Reset posisi peta"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Top-right Legend Pill */}
            <div className="absolute top-3 right-3 z-10 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3 py-2 backdrop-blur-sm text-[10px] space-y-1.5 max-w-[235px]">
              <div className="font-mono font-bold text-slate-200 uppercase tracking-wider">
                {metricMode === 'density' && 'Skala: Produktivitas / Salesman'}
                {metricMode === 'sales' && 'Skala: Total Omset Area'}
                {metricMode === 'achievement' && 'Skala: Rata-Rata Ach % Salesman'}
                {metricMode === 'ro' && 'Skala: Penetrasi RO %'}
              </div>

              {(metricMode === 'density' || metricMode === 'sales') && (
                <div className="space-y-1">
                  <div
                    className="h-2 w-full rounded-full border border-slate-700"
                    style={{
                      background:
                        metricMode === 'density'
                          ? 'linear-gradient(90deg, #c7e9b4 0%, #41b6c4 50%, #253494 100%)'
                          : 'linear-gradient(90deg, #c6dbef 0%, #4292c6 50%, #084594 100%)',
                    }}
                  />
                  <div className="flex justify-between text-slate-400 font-mono">
                    <span>Rendah</span>
                    <span>Tinggi</span>
                  </div>
                </div>
              )}

              {metricMode === 'achievement' && (
                <div className="grid grid-cols-2 gap-1 text-slate-300">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" /> ≥100%</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0d9488]" /> 80-99%</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#d97706]" /> 60-79%</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#dc2626]" /> &lt;60%</span>
                </div>
              )}

              {metricMode === 'ro' && (
                <div className="flex items-center gap-2 text-slate-300 flex-wrap">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" /> ≥70%</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#d97706]" /> 40-69%</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#dc2626]" /> &lt;40%</span>
                </div>
              )}

              <div className="pt-1 border-t border-slate-800 flex items-center gap-1.5 text-slate-400">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-sky-400 bg-slate-950 text-[8px] font-mono text-slate-100">
                  N
                </span>
                <span>Ukuran &amp; angka = Jml Salesman</span>
              </div>
            </div>

            <svg
              ref={svgRef}
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-full min-h-[420px] max-h-[540px] select-none"
            />

            {/* Bottom Map Hint */}
            <div className="px-3.5 py-2 border-t border-slate-800/80 bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                Klik poligon atau lingkaran wilayah untuk drill-down ke daftar outlet &amp; salesman area.
              </span>
              {areaAggregationResult.totalFallbackMatched > 0 && (
                <span className="text-amber-400/90 font-mono text-[10px]">
                  {areaAggregationResult.totalFallbackMatched} outlet tanpa label Kab/Kota dipetakan ke basis utama
                </span>
              )}
            </div>

            {/* Interactive Hover Tooltip */}
            {hoveredArea && tooltipCoords.visible && (
              <div
                style={{
                  left: tooltipCoords.left,
                  top: tooltipCoords.top,
                }}
                className="pointer-events-none absolute z-20 w-[290px] bg-slate-900/95 border border-cyan-500/40 rounded-xl p-3 shadow-2xl backdrop-blur-md space-y-2 text-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                  <div>
                    <div className="font-bold text-slate-100">{hoveredArea.namaKabupaten}</div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      Ibukota: {hoveredArea.ibukota} · BPS {hoveredArea.kodeBps}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-mono font-bold text-[10px] tabular-nums">
                    {hoveredArea.salesmanCount} Salesman
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="text-slate-500 text-[10px]">Omset Aktual</div>
                    <div className="font-mono font-bold text-slate-100 tabular-nums">
                      {formatRupiah(hoveredArea.actualCurrent)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">Omset / Salesman</div>
                    <div className="font-mono font-bold text-cyan-300 tabular-nums">
                      {formatRupiah(hoveredArea.salesPerSalesman)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">Avg Ach % Salesman</div>
                    <div className="font-mono font-bold text-emerald-400 tabular-nums">
                      {hoveredArea.avgSalesmanAchievement !== null
                        ? formatPercent(hoveredArea.avgSalesmanAchievement)
                        : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">Penetrasi RO %</div>
                    <div className="font-mono font-bold text-amber-300 tabular-nums">
                      {hoveredArea.roRate !== null ? formatPercent(hoveredArea.roRate) : 'N/A'}
                    </div>
                  </div>
                </div>

                <div className="pt-1.5 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                  <span>
                    Outlet: {hoveredArea.transactingOutlets}/{hoveredArea.activeOutlets} Aktif
                  </span>
                  {hoveredArea.topSalesman && (
                    <span className="truncate max-w-[140px] text-slate-300">
                      Top: {hoveredArea.topSalesman.salesmanName}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Ranked Area Density & Salesman Performance List */}
          <div className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl flex flex-col overflow-hidden max-h-[540px]">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-900/60">
              <div>
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider font-mono">
                  Ranking Area &amp; Kepadatan Salesman
                </h4>
                <p className="text-[11px] text-slate-400">
                  Klik area untuk drill-down data outlet
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEmptyRegions((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showEmptyRegions ? 'Hanya Area Berisi Data' : 'Tampilkan 24 Kab/Kota'}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {displayedDirectoryAreas.map((area, index) => {
                const isSelected = selectedKodeBps === area.kodeBps;
                const isEmpty = area.totalOutlets === 0 && area.actualCurrent === 0;

                return (
                  <button
                    key={area.kodeBps}
                    type="button"
                    disabled={isEmpty}
                    onClick={() => !isEmpty && handleSelectArea(area.kodeBps)}
                    className={`w-full text-left px-4 py-3 transition-colors flex flex-col gap-2 ${
                      isEmpty
                        ? 'opacity-45 cursor-not-allowed bg-slate-950'
                        : isSelected
                        ? 'bg-cyan-950/40 ring-1 ring-inset ring-cyan-500/40 cursor-pointer'
                        : 'hover:bg-slate-900/70 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-slate-900 border border-slate-700 text-[10px] font-mono font-bold text-slate-400 flex items-center justify-center shrink-0 tabular-nums">
                          {index + 1}
                        </span>
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {area.namaSingkat}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-300 tabular-nums shrink-0">
                          {area.salesmanCount} Sls
                        </span>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-mono font-bold text-slate-100 tabular-nums">
                          {formatRupiah(area.actualCurrent)}
                        </div>
                      </div>
                    </div>

                    {!isEmpty && (
                      <div className="grid grid-cols-3 gap-2 text-[10px] font-mono tabular-nums">
                        <div className="text-slate-400">
                          Outlet:{' '}
                          <span className="text-slate-200 font-semibold">
                            {area.transactingOutlets}/{area.activeOutlets}
                          </span>
                        </div>
                        <div className="text-slate-400 text-center">
                          RO:{' '}
                          <span
                            className={`font-semibold ${
                              (area.roRate ?? 0) >= 70
                                ? 'text-emerald-400'
                                : (area.roRate ?? 0) >= 40
                                ? 'text-amber-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {area.roRate !== null ? formatPercent(area.roRate) : 'N/A'}
                          </span>
                        </div>
                        <div className="text-slate-400 text-right">
                          Avg Ach:{' '}
                          <span
                            className={`font-semibold ${
                              (area.avgSalesmanAchievement ?? 0) >= 100
                                ? 'text-emerald-400'
                                : (area.avgSalesmanAchievement ?? 0) >= 75
                                ? 'text-cyan-300'
                                : 'text-amber-400'
                            }`}
                          >
                            {area.avgSalesmanAchievement !== null
                              ? formatPercent(area.avgSalesmanAchievement)
                              : 'N/A'}
                          </span>
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* DRILL-DOWN SECTION FOR SELECTED AREA */}
      <div ref={drilldownSectionRef}>
        {!selectedArea ? (
          <div className="bg-slate-950/60 border border-dashed border-slate-800 rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                Pilih wilayah pada peta D3 di atas atau daftar area di samping untuk membuka{' '}
                <strong className="text-cyan-300">drill-down salesman &amp; data outlet</strong> di wilayah terkait.
              </span>
            </div>
            {areaAggregationResult.activeAreas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono text-slate-500 uppercase mr-1">
                  Akses Cepat:
                </span>
                {areaAggregationResult.activeAreas.slice(0, 4).map((a) => (
                  <button
                    key={a.kodeBps}
                    type="button"
                    onClick={() => handleSelectArea(a.kodeBps)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-cyan-500/15 text-slate-300 hover:text-cyan-300 border border-slate-700 hover:border-cyan-500/40 text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {a.namaSingkat} ({a.salesmanCount} Sls)
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-slate-950 border border-cyan-500/30 rounded-xl p-4 sm:p-5 space-y-4">
            {/* Drill-down Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                    DRILL-DOWN WILAYAH
                  </span>
                  <h4 className="text-sm sm:text-base font-extrabold text-slate-100">
                    {selectedArea.namaKabupaten}
                  </h4>
                  <span className="text-xs font-mono text-slate-400">
                    ({selectedArea.totalOutlets} Total Outlet · {selectedArea.salesmanCount} Salesman)
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Rincian performa salesman dan status transaksi setiap outlet pada periode {currentPeriodLabel} vs {previousPeriodLabel}.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportAreaOutletsCsv}
                  disabled={filteredDrilldownOutlets.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV ({filteredDrilldownOutlets.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKodeBps(null)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Tutup</span>
                </button>
              </div>
            </div>

            {/* Area Summary Metrics Row */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <Users className="w-3 h-3 text-cyan-400" />
                  <span>Kepadatan Salesman</span>
                </div>
                <div className="text-base font-mono font-bold text-slate-100 mt-1 tabular-nums">
                  {selectedArea.salesmanCount} Salesman
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  {selectedArea.outletsPerSalesman.toFixed(1)} outlet aktif / sls
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-emerald-400" />
                  <span>Omset Area</span>
                </div>
                <div className="text-base font-mono font-bold text-emerald-400 mt-1 tabular-nums">
                  {formatRupiah(selectedArea.actualCurrent)}
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  Growth:{' '}
                  {selectedArea.growthRate !== null
                    ? `${selectedArea.growthRate >= 0 ? '+' : ''}${formatPercent(selectedArea.growthRate)}`
                    : 'N/A'}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <Target className="w-3 h-3 text-cyan-400" />
                  <span>Avg Ach % Salesman</span>
                </div>
                <div className="text-base font-mono font-bold text-cyan-300 mt-1 tabular-nums">
                  {selectedArea.avgSalesmanAchievement !== null
                    ? formatPercent(selectedArea.avgSalesmanAchievement)
                    : 'N/A'}
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  Omset/Sls: {formatRupiah(selectedArea.salesPerSalesman)}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <Store className="w-3 h-3 text-amber-400" />
                  <span>RO Outlet Aktif</span>
                </div>
                <div className="text-base font-mono font-bold text-amber-300 mt-1 tabular-nums">
                  {selectedArea.roRate !== null ? formatPercent(selectedArea.roRate) : 'N/A'}
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  {selectedArea.transactingOutlets} / {selectedArea.activeOutlets} transaksi
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-rose-400" />
                  <span>Risiko Outlet</span>
                </div>
                <div className="text-base font-mono font-bold text-rose-400 mt-1 tabular-nums">
                  {selectedArea.dropOutletsCount} Drop
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  {selectedArea.nonTransactingOutlets} belum transaksi
                </div>
              </div>
            </div>

            {/* Salesmen in Selected Area Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-slate-300 uppercase flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Salesman Bertugas di {selectedArea.namaSingkat} ({selectedArea.salesmen.length})</span>
                </span>
                {selectedSalesmanId !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSalesmanId('ALL');
                      setCurrentPage(1);
                    }}
                    className="text-[11px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                  >
                    Tampilkan Semua Salesman
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {selectedArea.salesmen.map((sls) => {
                  const isActiveSls = selectedSalesmanId === sls.salesmanId;
                  return (
                    <button
                      key={sls.salesmanId}
                      type="button"
                      onClick={() => {
                        setSelectedSalesmanId((prev) =>
                          prev === sls.salesmanId ? 'ALL' : sls.salesmanId
                        );
                        setCurrentPage(1);
                      }}
                      className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                        isActiveSls
                          ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-100'
                          : 'bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-bold">
                        <span>{sls.salesmanName}</span>
                        {sls.overallAchievementRate !== null && (
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded tabular-nums ${
                              sls.overallAchievementRate >= 100
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : sls.overallAchievementRate >= 75
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            Ach {formatPercent(sls.overallAchievementRate)}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-1 flex items-center gap-2 tabular-nums">
                        <span className="text-slate-200 font-semibold">
                          {formatRupiah(sls.areaActualCurrent)}
                        </span>
                        <span>·</span>
                        <span>
                          {sls.areaTransactedOutlets}/{sls.areaActiveOutlets} Outlet
                        </span>
                        {sls.areaDropOutlets > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-rose-400">{sls.areaDropOutlets} Drop</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drill-down Search & Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `Semua (${selectedArea.outlets.length})` },
                    { id: 'TRANSACTED', label: 'Sudah Transaksi' },
                    { id: 'NEW_ACTIVE', label: 'New Active' },
                    { id: 'BELUM_TRANSAKSI', label: 'Belum Transaksi' },
                    { id: 'DROP_OUTLET', label: 'Drop Outlet' },
                    { id: 'INACTIVE', label: 'Non-Aktif' },
                  ] as { id: DrilldownOutletFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setOutletStatusFilter(tab.id);
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      outletStatusFilter === tab.id
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={outletSearchQuery}
                    onChange={(e) => {
                      setOutletSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Cari outlet / kode / kecamatan..."
                    className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 focus:border-cyan-500/50 text-xs text-slate-100 placeholder:text-slate-500 outline-none w-56"
                  />
                </div>

                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-300">
                  <Filter className="w-3 h-3 text-slate-400" />
                  <select
                    value={outletSortBy}
                    onChange={(e) => setOutletSortBy(e.target.value as any)}
                    className="bg-transparent text-xs text-slate-200 outline-none cursor-pointer"
                  >
                    <option value="SALES_DESC" className="bg-slate-900">
                      Urut: Omset Tertinggi
                    </option>
                    <option value="DROP_DESC" className="bg-slate-900">
                      Urut: Potensi Hilang Terbesar
                    </option>
                    <option value="NAME_ASC" className="bg-slate-900">
                      Urut: Nama Outlet A-Z
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {/* Drill-down Outlet Table */}
            <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-900/40">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-900 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-2.5 px-3 w-10">#</th>
                    <th className="py-2.5 px-3">Kode &amp; Nama Outlet</th>
                    <th className="py-2.5 px-3">Kecamatan / Area</th>
                    <th className="py-2.5 px-3">Channel</th>
                    <th className="py-2.5 px-3">Salesman PIC</th>
                    <th className="py-2.5 px-3 text-right">{previousPeriodLabel}</th>
                    <th className="py-2.5 px-3 text-right">{currentPeriodLabel}</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {paginatedOutlets.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                        Tidak ada outlet yang cocok dengan filter pencarian pada wilayah ini.
                      </td>
                    </tr>
                  ) : (
                    paginatedOutlets.map((outlet, idx) => {
                      const rowNum = (safePage - 1) * ITEMS_PER_PAGE + idx + 1;
                      return (
                        <tr
                          key={`${outlet.outletId}-${idx}`}
                          className="hover:bg-slate-900/80 transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                            {rowNum}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-100">{outlet.outletName}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {outlet.outletId}
                              {outlet.address !== '-' ? ` · ${outlet.address}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-200">{outlet.kecamatan}</div>
                            <div className="text-[10px] text-slate-500">{outlet.areaLabel}</div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 font-mono text-[11px]">
                            {outlet.channel}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-200 font-medium">{outlet.salesmanName}</div>
                            <div className="text-[10px] font-mono text-slate-500">{outlet.salesmanId}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-400 tabular-nums">
                            {formatRupiah(outlet.salesPrevious)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-100 tabular-nums">
                            {formatRupiah(outlet.salesCurrent)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {outlet.txStatus === 'TRANSACTED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[10px] font-semibold whitespace-nowrap">
                                <CheckCircle2 className="w-3 h-3" />
                                Transaksi
                              </span>
                            )}
                            {outlet.txStatus === 'NEW_ACTIVE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-mono text-[10px] font-semibold whitespace-nowrap">
                                <Sparkles className="w-3 h-3" />
                                New Active
                              </span>
                            )}
                            {outlet.txStatus === 'DROP_OUTLET' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-300 font-mono text-[10px] font-semibold whitespace-nowrap">
                                <TrendingDown className="w-3 h-3" />
                                Drop
                              </span>
                            )}
                            {outlet.txStatus === 'BELUM_TRANSAKSI' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[10px] font-semibold whitespace-nowrap">
                                <Clock className="w-3 h-3" />
                                Belum Order
                              </span>
                            )}
                            {outlet.txStatus === 'INACTIVE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-400 font-mono text-[10px] font-semibold whitespace-nowrap">
                                Non-Aktif
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filteredDrilldownOutlets.length > ITEMS_PER_PAGE && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-1">
                <div className="font-mono tabular-nums">
                  Menampilkan {(safePage - 1) * ITEMS_PER_PAGE + 1} -{' '}
                  {Math.min(safePage * ITEMS_PER_PAGE, filteredDrilldownOutlets.length)} dari{' '}
                  {filteredDrilldownOutlets.length} outlet
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2.5 font-mono text-slate-200 tabular-nums">
                    Hal {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
