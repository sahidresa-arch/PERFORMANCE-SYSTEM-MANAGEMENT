import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  Area,
  Outlet,
  ToiletDamageHistoryRecord,
  User,
} from '../../types';
import { StorageService } from '../../lib/storage';
import { CHECKLIST_ITEMS } from '../../lib/constants';
import {
  APAR_EXTRA_OUTLETS,
  EXTRA_MAINTENANCE_AREAS,
  compareOutletsPairedOrder,
  formatCardInspectionOutletName,
  resolveMigratedOutletId,
} from '../../lib/data/aparExtraOutlets';
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  History,
  Layers,
  MapPin,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

interface ToiletDamageHistoryViewProps {
  currentUser: User | null;
  selectedDate: string;
  onNavigateToInspectionForm: () => void;
}

type ViewMode = 'detail' | 'frequency';
type PeriodFilter = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';
type SortOption =
  | 'newest'
  | 'oldest'
  | 'duration_desc'
  | 'outlet_asc'
  | 'item_asc'
  | 'brand_asc';
type FrequencySortOption =
  | 'count_desc'
  | 'open_desc'
  | 'avg_duration_desc'
  | 'latest_desc'
  | 'outlet_asc';

interface FrequencyRow {
  key: string;
  outletId: string;
  outletName: string;
  areaName: string;
  itemKey: string;
  itemLabel: string;
  brand: string;
  totalCount: number;
  openCount: number;
  fixedCount: number;
  priaCount: number;
  wanitaCount: number;
  avgRepairDays: number | null;
  maxDurationDays: number;
  latestDate: string;
}

const isExcludedOutlet = (outlet: { id: string; name: string }) => {
  const upperName = (outlet.name || '').toUpperCase();
  return (
    outlet.id === 'hs-aeon-sentul-xxi' ||
    outlet.id === 'hs-margo-city-xxi' ||
    outlet.id === 'premiere-pesona-square-xxi' ||
    upperName.includes('HS AEON SENTUL') ||
    upperName.includes('HS MARGO CITY') ||
    upperName.includes('PREMIERE PESONA SQUARE')
  );
};

const normalizeOutletBaseName = (name: string) => {
  const raw = (name || '').trim().toUpperCase();
  if (raw === 'CAFE BTM XXI' || raw === 'DELUXE BTM XXI') return 'BTM XXI BOGOR';
  return raw.replace(/^(?:CAFE|DELUXE)\s+/i, '').trim();
};

const shiftIsoDate = (isoDate: string, deltaDays: number): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
};

export const ToiletDamageHistoryView: React.FC<ToiletDamageHistoryViewProps> = ({
  currentUser,
  selectedDate,
  onNavigateToInspectionForm,
}) => {
  const [damageHistory, setDamageHistory] = useState<ToiletDamageHistoryRecord[]>(() =>
    StorageService.getToiletDamageHistory()
  );

  const [viewMode, setViewMode] = useState<ViewMode>('detail');
  const [selectedAreaId, setSelectedAreaId] = useState<string>(() => {
    try {
      const jumpArea = sessionStorage.getItem('cinema_xxi_damage_jump_area');
      if (jumpArea !== null) {
        sessionStorage.removeItem('cinema_xxi_damage_jump_area');
        return jumpArea;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [selectedOutletId, setSelectedOutletId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'OPEN' | 'FIXED'>(() => {
    try {
      const jumpStatus = sessionStorage.getItem('cinema_xxi_damage_jump_status');
      if (jumpStatus === 'OPEN' || jumpStatus === 'FIXED' || jumpStatus === 'all') {
        sessionStorage.removeItem('cinema_xxi_damage_jump_status');
        return jumpStatus;
      }
    } catch {
      // ignore
    }
    return 'all';
  });
  const [itemFilter, setItemFilter] = useState<string>('');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [customDateFrom, setCustomDateFrom] = useState<string>('');
  const [customDateTo, setCustomDateTo] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [frequencySortBy, setFrequencySortBy] = useState<FrequencySortOption>('count_desc');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [exporting, setExporting] = useState<boolean>(false);

  const [manualFixModal, setManualFixModal] = useState<{
    record: ToiletDamageHistoryRecord;
    fixedDate: string;
    repairNote: string;
  } | null>(null);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const reloadHistory = useCallback(() => {
    setDamageHistory(StorageService.getToiletDamageHistory());
  }, []);

  useEffect(() => {
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    reloadHistory();
    const handleUpdate = (e: any) => {
      const type = e?.detail?.type;
      if (type === 'inspection') {
        StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
        reloadHistory();
        return;
      }
      if (!type || type === 'toilet-damage-history' || type === 'all-reset') {
        reloadHistory();
      }
    };
    window.addEventListener('cinema-xxi-storage-update', handleUpdate);
    window.addEventListener('storage', reloadHistory);

    import('../../lib/supabase')
      .then(async (m) => {
        if (m.isWorkerRateLimited?.()) return;
        await Promise.all([
          m.pullToiletDamageHistoryNow?.(),
          m.mergeRemoteInspectionsForDateToLocal?.(selectedDate),
          m.pullAllRemoteToLocal?.(false),
        ]);
        StorageService.backfillDamageHistoryFromInspections({ skipSync: false });
        reloadHistory();
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('cinema-xxi-storage-update', handleUpdate);
      window.removeEventListener('storage', reloadHistory);
    };
  }, [reloadHistory, selectedDate]);

  const roleStr = String(currentUser?.role || '').toLowerCase();
  const isManagerOrCleaner = Boolean(
    (roleStr === 'manager' ||
      roleStr === 'cleaner' ||
      roleStr === 'outlet' ||
      roleStr === 'outlet_manager') &&
      currentUser?.outletId
  );
  const hasAssignedAreas =
    Array.isArray(currentUser?.assignedAreas) && currentUser.assignedAreas.length > 0;
  const isAreaScoped = Boolean(
    (roleStr === 'area' || roleStr === 'area_manager') &&
      (hasAssignedAreas || currentUser?.areaId)
  );
  const canResolveDamage =
    roleStr === 'admin' ||
    roleStr === 'area_manager' ||
    roleStr === 'area' ||
    roleStr === 'quality_control' ||
    roleStr === 'manager' ||
    roleStr === 'outlet' ||
    roleStr === 'outlet_manager';
  const isAdmin = roleStr === 'admin';

  const areas: Area[] = useMemo(() => {
    const base = StorageService.getAreas();
    const merged = [...base];
    EXTRA_MAINTENANCE_AREAS.forEach((ea) => {
      if (
        !merged.some(
          (a) =>
            a.id === ea.id ||
            String(a?.name || '').trim().toUpperCase() === ea.name.trim().toUpperCase()
        )
      ) {
        merged.push(ea);
      }
    });
    return merged;
  }, []);

  const scopedOutlets: Outlet[] = useMemo(() => {
    const baseOutlets = StorageService.getOutlets().filter((o) => o && o.id && !isExcludedOutlet(o));
    const merged = baseOutlets.map((o) => ({
      ...o,
      name: formatCardInspectionOutletName(String(o.name || o.id)),
    }));
    const existingNames = new Set<string>();
    const existingIds = new Set<string>();
    baseOutlets.forEach((o) => {
      existingIds.add(resolveMigratedOutletId(o.id));
      existingNames.add(String(o.name || '').trim().toUpperCase());
      existingNames.add(normalizeOutletBaseName(String(o.name || '')));
    });
    APAR_EXTRA_OUTLETS.forEach((extra) => {
      const upper = extra.name.trim().toUpperCase();
      const normExtraId = resolveMigratedOutletId(extra.id);
      if (
        !existingIds.has(normExtraId) &&
        !existingNames.has(upper) &&
        !isExcludedOutlet(extra)
      ) {
        merged.push({
          ...extra,
          name: formatCardInspectionOutletName(extra.name),
        });
      }
    });
    const combined = merged.sort(compareOutletsPairedOrder);

    if (isManagerOrCleaner) {
      const targetOutletId = resolveMigratedOutletId(currentUser?.outletId);
      return combined.filter((o) => resolveMigratedOutletId(o.id) === targetOutletId);
    }
    if (isAreaScoped) {
      if (hasAssignedAreas && currentUser?.assignedAreas) {
        return combined.filter((o) => currentUser.assignedAreas!.includes(o.areaId));
      }
      if (currentUser?.areaId) {
        return combined.filter((o) => o.areaId === currentUser.areaId);
      }
    }
    return combined;
  }, [
    isManagerOrCleaner,
    isAreaScoped,
    hasAssignedAreas,
    currentUser?.outletId,
    currentUser?.areaId,
    currentUser?.assignedAreas,
  ]);

  const outletById = useMemo(() => {
    const map = new Map<string, Outlet>();
    scopedOutlets.forEach((o) => {
      map.set(resolveMigratedOutletId(o.id), o);
    });
    return map;
  }, [scopedOutlets]);

  const areaNameById = useMemo(() => {
    const map = new Map<string, string>();
    areas.forEach((a) => map.set(a.id, a.name));
    return map;
  }, [areas]);

  const outletsForDropdown = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    if (!selectedAreaId) return scopedOutlets;
    if (selectedAreaId === 'unassigned') {
      return scopedOutlets.filter((o) => !o.areaId || !knownAreaIds.has(o.areaId));
    }
    return scopedOutlets.filter((o) => o.areaId === selectedAreaId);
  }, [scopedOutlets, selectedAreaId, areas]);

  useEffect(() => {
    if (!selectedOutletId) return;
    const stillValid = outletsForDropdown.some(
      (o) => resolveMigratedOutletId(o.id) === selectedOutletId
    );
    if (!stillValid) {
      setSelectedOutletId('');
    }
  }, [outletsForDropdown, selectedOutletId]);

  const scopedRecords = useMemo(() => {
    const allowedOutletIds = new Set(
      scopedOutlets.map((o) => resolveMigratedOutletId(o.id))
    );
    return damageHistory.filter((rec) =>
      allowedOutletIds.has(resolveMigratedOutletId(rec.outletId))
    );
  }, [damageHistory, scopedOutlets]);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    scopedRecords.forEach((r) => {
      const b = typeof r.brand === 'string' ? r.brand.trim() : '';
      if (b) set.add(b);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedRecords]);

  const activeReferenceDate = useMemo(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(selectedDate || '')) return selectedDate;
    return new Date().toISOString().slice(0, 10);
  }, [selectedDate]);

  const getRecordDuration = useCallback(
    (rec: ToiletDamageHistoryRecord): number => {
      if (rec.status === 'FIXED') {
        return typeof rec.durationDays === 'number'
          ? rec.durationDays
          : StorageService.calcDateDiffDays(rec.startDate, rec.fixedDate || rec.startDate);
      }
      return StorageService.calcDateDiffDays(rec.startDate, activeReferenceDate);
    },
    [activeReferenceDate]
  );

  // Records filtered by Area + Outlet + Period + Search (used for KPI metrics & Top Insights)
  const contextScopedRecords = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    const q = searchQuery.trim().toLowerCase();

    const date7dAgo = shiftIsoDate(activeReferenceDate, -6);
    const date30dAgo = shiftIsoDate(activeReferenceDate, -29);
    const monthPrefix = activeReferenceDate.slice(0, 7);

    return scopedRecords.filter((rec) => {
      const normId = resolveMigratedOutletId(rec.outletId);
      const outletObj = outletById.get(normId);
      const outletName = String(outletObj?.name || rec.outletName || rec.outletId || '');
      const areaId = String(outletObj?.areaId || '');
      const areaName = (areaId && areaNameById.get(areaId)) || 'Belum Masuk Area';
      const recStartDate = String(rec.startDate || '');

      if (selectedAreaId) {
        if (selectedAreaId === 'unassigned') {
          if (areaId && knownAreaIds.has(areaId)) return false;
        } else if (areaId !== selectedAreaId) {
          return false;
        }
      }

      if (selectedOutletId && normId !== selectedOutletId) {
        return false;
      }

      if (periodFilter === 'today' && recStartDate !== activeReferenceDate) {
        return false;
      }
      if (periodFilter === '7d' && date7dAgo && recStartDate < date7dAgo) {
        return false;
      }
      if (periodFilter === '30d' && date30dAgo && recStartDate < date30dAgo) {
        return false;
      }
      if (periodFilter === 'month' && !recStartDate.startsWith(monthPrefix)) {
        return false;
      }
      if (periodFilter === 'custom') {
        if (customDateFrom && recStartDate < customDateFrom) return false;
        if (customDateTo && recStartDate > customDateTo) return false;
      }

      if (q) {
        const hay = [
          outletName,
          areaName,
          String(rec.itemLabel || rec.itemKey || ''),
          typeof rec.brand === 'string' ? rec.brand : '',
          typeof rec.reportedBy === 'string' ? rec.reportedBy : '',
          typeof rec.fixedBy === 'string' ? rec.fixedBy : '',
          typeof rec.notes === 'string' ? rec.notes : '',
          typeof rec.repairNote === 'string' ? rec.repairNote : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    scopedRecords,
    areas,
    outletById,
    areaNameById,
    selectedAreaId,
    selectedOutletId,
    periodFilter,
    customDateFrom,
    customDateTo,
    activeReferenceDate,
    searchQuery,
  ]);

  const stats = useMemo(() => {
    const openList = contextScopedRecords.filter((r) => r.status === 'OPEN');
    const fixedList = contextScopedRecords.filter((r) => r.status === 'FIXED');
    const avgRepairDays =
      fixedList.length > 0
        ? fixedList.reduce((sum, r) => sum + getRecordDuration(r), 0) / fixedList.length
        : 0;

    return {
      total: contextScopedRecords.length,
      openCount: openList.length,
      fixedCount: fixedList.length,
      avgRepairDays,
    };
  }, [contextScopedRecords, getRecordDuration]);

  // Top insights derived dynamically from contextScopedRecords (Area + Outlet + Period)
  const insights = useMemo(() => {
    const base =
      statusFilter === 'all'
        ? contextScopedRecords
        : contextScopedRecords.filter((r) => r.status === statusFilter);

    const itemMap = new Map<
      string,
      { itemKey: string; label: string; count: number; openCount: number }
    >();
    const brandMap = new Map<
      string,
      { brand: string; count: number; openCount: number; fixedDaysSum: number; fixedCount: number }
    >();
    const outletMap = new Map<
      string,
      { outletId: string; outletName: string; areaName: string; count: number; openCount: number }
    >();
    let priaCount = 0;
    let wanitaCount = 0;

    base.forEach((rec) => {
      if (rec.toiletType === 'Wanita') wanitaCount += 1;
      else priaCount += 1;

      const ik = String(rec.itemKey || '');
      const safeLabel = String(rec.itemLabel || ik || '-');
      const itemCur = itemMap.get(ik) || {
        itemKey: ik,
        label: safeLabel,
        count: 0,
        openCount: 0,
      };
      itemCur.count += 1;
      if (rec.status === 'OPEN') itemCur.openCount += 1;
      itemMap.set(ik, itemCur);

      const cleanBrand = typeof rec.brand === 'string' ? rec.brand.trim() : '';
      if (cleanBrand) {
        const bCur = brandMap.get(cleanBrand) || {
          brand: cleanBrand,
          count: 0,
          openCount: 0,
          fixedDaysSum: 0,
          fixedCount: 0,
        };
        bCur.count += 1;
        if (rec.status === 'OPEN') {
          bCur.openCount += 1;
        } else {
          bCur.fixedCount += 1;
          bCur.fixedDaysSum += getRecordDuration(rec);
        }
        brandMap.set(cleanBrand, bCur);
      }

      const normId = resolveMigratedOutletId(rec.outletId);
      const outletObj = outletById.get(normId);
      const outletName = String(outletObj?.name || rec.outletName || rec.outletId || '');
      const areaName =
        (outletObj?.areaId && areaNameById.get(outletObj.areaId)) || 'Belum Masuk Area';
      const oCur = outletMap.get(normId) || {
        outletId: normId,
        outletName,
        areaName,
        count: 0,
        openCount: 0,
      };
      oCur.count += 1;
      if (rec.status === 'OPEN') oCur.openCount += 1;
      outletMap.set(normId, oCur);
    });

    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.count - a.count || b.openCount - a.openCount || String(a.label || '').localeCompare(String(b.label || '')))
      .slice(0, 5);

    const topBrands = Array.from(brandMap.values())
      .sort((a, b) => b.count - a.count || b.openCount - a.openCount || String(a.brand || '').localeCompare(String(b.brand || '')))
      .slice(0, 5);

    const topOutlets = Array.from(outletMap.values())
      .sort(
        (a, b) =>
          b.count - a.count || b.openCount - a.openCount || String(a.outletName || '').localeCompare(String(b.outletName || ''))
      )
      .slice(0, 5);

    return {
      totalBase: base.length,
      topItems,
      topBrands,
      topOutlets,
      priaCount,
      wanitaCount,
    };
  }, [contextScopedRecords, statusFilter, outletById, areaNameById, getRecordDuration]);

  const filteredRecords = useMemo(() => {
    const matched = contextScopedRecords.filter((rec) => {
      const bStr = typeof rec.brand === 'string' ? rec.brand.trim() : '';
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (itemFilter && String(rec.itemKey) !== itemFilter) return false;
      if (brandFilter === '__no_brand__') {
        if (bStr) return false;
      } else if (brandFilter && bStr !== brandFilter) {
        return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      const aDate = String(a.startDate || '');
      const bDate = String(b.startDate || '');
      if (sortBy === 'oldest') {
        return (
          aDate.localeCompare(bDate) ||
          (Number(a.startShow) || 1) - (Number(b.startShow) || 1)
        );
      }
      if (sortBy === 'duration_desc') {
        return (
          getRecordDuration(b) - getRecordDuration(a) ||
          bDate.localeCompare(aDate)
        );
      }
      if (sortBy === 'outlet_asc') {
        const nameA = String(
          outletById.get(resolveMigratedOutletId(a.outletId))?.name || a.outletName || a.outletId || ''
        );
        const nameB = String(
          outletById.get(resolveMigratedOutletId(b.outletId))?.name || b.outletName || b.outletId || ''
        );
        return nameA.localeCompare(nameB) || bDate.localeCompare(aDate);
      }
      if (sortBy === 'item_asc') {
        return (
          String(a.itemLabel || a.itemKey || '').localeCompare(String(b.itemLabel || b.itemKey || '')) ||
          bDate.localeCompare(aDate)
        );
      }
      if (sortBy === 'brand_asc') {
        const ba = (typeof a.brand === 'string' && a.brand.trim() ? a.brand.trim() : 'zzz').toLowerCase();
        const bb = (typeof b.brand === 'string' && b.brand.trim() ? b.brand.trim() : 'zzz').toLowerCase();
        return ba.localeCompare(bb) || bDate.localeCompare(aDate);
      }
      // newest (OPEN first or chronological latest)
      if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
      const cmpDate = bDate.localeCompare(aDate);
      if (cmpDate !== 0) return cmpDate;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
  }, [
    contextScopedRecords,
    statusFilter,
    itemFilter,
    brandFilter,
    sortBy,
    getRecordDuration,
    outletById,
  ]);

  const frequencyRows: FrequencyRow[] = useMemo(() => {
    const map = new Map<
      string,
      FrequencyRow & { fixedDaysSum: number }
    >();

    filteredRecords.forEach((rec) => {
      const normId = resolveMigratedOutletId(rec.outletId);
      const outletObj = outletById.get(normId);
      const outletName = String(outletObj?.name || rec.outletName || rec.outletId || '');
      const areaName =
        (outletObj?.areaId && areaNameById.get(outletObj.areaId)) || 'Belum Masuk Area';
      const brandClean = typeof rec.brand === 'string' ? rec.brand.trim() : '';
      const itemKeyStr = String(rec.itemKey || '');
      const itemLabelStr = String(rec.itemLabel || itemKeyStr || '-');
      const recStartDate = String(rec.startDate || '');
      const key = `${normId}__${itemKeyStr}__${brandClean.toLowerCase()}`;
      const duration = getRecordDuration(rec);

      const cur = map.get(key) || {
        key,
        outletId: normId,
        outletName,
        areaName,
        itemKey: itemKeyStr,
        itemLabel: itemLabelStr,
        brand: brandClean,
        totalCount: 0,
        openCount: 0,
        fixedCount: 0,
        priaCount: 0,
        wanitaCount: 0,
        avgRepairDays: null,
        maxDurationDays: 0,
        latestDate: recStartDate,
        fixedDaysSum: 0,
      };

      cur.totalCount += 1;
      if (rec.status === 'OPEN') {
        cur.openCount += 1;
      } else {
        cur.fixedCount += 1;
        cur.fixedDaysSum += duration;
      }
      if (rec.toiletType === 'Wanita') cur.wanitaCount += 1;
      else cur.priaCount += 1;
      if (duration > cur.maxDurationDays) cur.maxDurationDays = duration;
      if (recStartDate > cur.latestDate) cur.latestDate = recStartDate;

      cur.avgRepairDays = cur.fixedCount > 0 ? cur.fixedDaysSum / cur.fixedCount : null;
      map.set(key, cur);
    });

    const list = Array.from(map.values());
    return list.sort((a, b) => {
      if (frequencySortBy === 'open_desc') {
        return b.openCount - a.openCount || b.totalCount - a.totalCount || String(a.outletName || '').localeCompare(String(b.outletName || ''));
      }
      if (frequencySortBy === 'avg_duration_desc') {
        return (
          (b.avgRepairDays ?? -1) - (a.avgRepairDays ?? -1) ||
          b.totalCount - a.totalCount
        );
      }
      if (frequencySortBy === 'latest_desc') {
        return String(b.latestDate || '').localeCompare(String(a.latestDate || '')) || b.totalCount - a.totalCount;
      }
      if (frequencySortBy === 'outlet_asc') {
        return (
          String(a.outletName || '').localeCompare(String(b.outletName || '')) ||
          b.totalCount - a.totalCount ||
          String(a.itemLabel || '').localeCompare(String(b.itemLabel || ''))
        );
      }
      return (
        b.totalCount - a.totalCount ||
        b.openCount - a.openCount ||
        String(b.latestDate || '').localeCompare(String(a.latestDate || ''))
      );
    });
  }, [filteredRecords, outletById, areaNameById, getRecordDuration, frequencySortBy]);

  useEffect(() => {
    setPage(1);
  }, [
    viewMode,
    selectedAreaId,
    selectedOutletId,
    statusFilter,
    itemFilter,
    brandFilter,
    periodFilter,
    customDateFrom,
    customDateTo,
    sortBy,
    frequencySortBy,
    searchQuery,
    pageSize,
  ]);

  const activeItemCount =
    viewMode === 'detail' ? filteredRecords.length : frequencyRows.length;
  const totalPages = Math.max(1, Math.ceil(activeItemCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;

  const paginatedRecords = useMemo(
    () => filteredRecords.slice(startIndex, startIndex + pageSize),
    [filteredRecords, startIndex, pageSize]
  );

  const paginatedFrequencyRows = useMemo(
    () => frequencyRows.slice(startIndex, startIndex + pageSize),
    [frequencyRows, startIndex, pageSize]
  );

  const hasActiveFilter = Boolean(
    selectedAreaId ||
      selectedOutletId ||
      statusFilter !== 'all' ||
      itemFilter ||
      brandFilter ||
      periodFilter !== 'all' ||
      searchQuery.trim()
  );

  const handleResetFilters = () => {
    setSelectedAreaId('');
    setSelectedOutletId('');
    setStatusFilter('all');
    setItemFilter('');
    setBrandFilter('');
    setPeriodFilter('all');
    setCustomDateFrom('');
    setCustomDateTo('');
    setSearchQuery('');
  };

  const handleExportExcel = async () => {
    if (filteredRecords.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const detailRows = filteredRecords.map((rec, idx) => {
        const normId = resolveMigratedOutletId(rec.outletId);
        const outletObj = outletById.get(normId);
        const outletName = outletObj?.name || rec.outletName || rec.outletId;
        const areaName =
          (outletObj?.areaId && areaNameById.get(outletObj.areaId)) || 'Belum Masuk Area';
        const duration = getRecordDuration(rec);

        return {
          No: idx + 1,
          Area: areaName,
          Outlet: outletName,
          Toilet: rec.toiletType,
          Item: rec.itemLabel,
          Merk: rec.brand || '-',
          'Catatan Kerusakan': rec.notes || '-',
          'Catatan Perbaikan': rec.repairNote || '-',
          Status: rec.status === 'FIXED' ? 'Sudah Diperbaiki' : 'Masih Rusak',
          'Tanggal Mulai Rusak': rec.startDate,
          'Show Awal Rusak': `Show ${rec.startShow}`,
          'Pelapor Awal': rec.reportedBy,
          'Tanggal Diperbaiki': rec.fixedDate || '-',
          'Show Perbaikan': rec.fixedShow ? `Show ${rec.fixedShow}` : '-',
          'Dikonfirmasi Oleh': rec.fixedBy || '-',
          'Durasi (Hari)': duration,
        };
      });

      const freqSheetRows = frequencyRows.map((fr, idx) => ({
        No: idx + 1,
        Area: fr.areaName,
        Outlet: fr.outletName,
        Item: fr.itemLabel,
        Merk: fr.brand || '-',
        'Total Rusak': fr.totalCount,
        'Masih Rusak': fr.openCount,
        'Sudah Diperbaiki': fr.fixedCount,
        'Toilet Pria': fr.priaCount,
        'Toilet Wanita': fr.wanitaCount,
        'Rata-rata Lama Perbaikan (Hari)':
          fr.avgRepairDays !== null ? Number(fr.avgRepairDays.toFixed(1)) : '-',
        'Terakhir Rusak': fr.latestDate,
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(detailRows),
        'Detail Riwayat Asset'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(freqSheetRows),
        'Rekap Frekuensi'
      );
      const todaySlug = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Data_Riwayat_Asset_Toilet_${todaySlug}.xlsx`);
    } finally {
      setExporting(false);
    }
  };

  const selectedOutletObj = selectedOutletId ? outletById.get(selectedOutletId) : undefined;
  const maxItemCount = insights.topItems[0]?.count || 1;
  const maxBrandCount = insights.topBrands[0]?.count || 1;
  const maxOutletCount = insights.topOutlets[0]?.count || 1;

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
              Data Riwayat Asset Toilet
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau item &amp; merk yang sering rusak per outlet serta durasi dari awal laporan Rusak (R) hingga selesai diperbaiki (B)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Segmented Switch */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('detail')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                viewMode === 'detail'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Detail Tiket</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('frequency')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                viewMode === 'frequency'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-purple-700" />
              <span>Rekap Frekuensi</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onNavigateToInspectionForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-amber-600" />
            <span>Buka Form Ceklis</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting || filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-extrabold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Menyiapkan...' : 'Export Excel'}</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs font-bold text-slate-500">Total Riwayat Kerusakan</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {stats.total.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 truncate">
            {selectedOutletObj
              ? selectedOutletObj.name
              : selectedAreaId
              ? areaNameById.get(selectedAreaId) || 'Area Terpilih'
              : 'Seluruh cakupan aktif'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-rose-200">
          <div className="text-xs font-bold text-rose-700">Masih Rusak (Open)</div>
          <div className="text-2xl font-extrabold text-rose-700 mt-1 tabular-nums">
            {stats.openCount.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Menunggu konfirmasi perbaikan (B)
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-emerald-200">
          <div className="text-xs font-bold text-emerald-700">Sudah Diperbaiki</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {stats.fixedCount.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Terkonfirmasi selesai diperbaiki
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs font-bold text-purple-800">Rata-rata Lama Perbaikan</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {stats.fixedCount > 0 ? `${stats.avgRepairDays.toFixed(1)} hari` : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Berdasarkan {stats.fixedCount} kasus selesai
          </div>
        </div>
      </div>

      {/* Filter & Sort Bar */}
      <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
        {/* Row 1: Status Tabs + Search + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            {(
              [
                { key: 'all', label: `Semua (${stats.total})` },
                { key: 'OPEN', label: `Masih Rusak (${stats.openCount})` },
                { key: 'FIXED', label: `Sudah Diperbaiki (${stats.fixedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === tab.key
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari outlet, item, merk, keterangan..."
                className="w-full pl-8 pr-7 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap shrink-0 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Dropdown Filters (Area -> Outlet, Item, Merk, Periode, Urutkan) */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          {!isManagerOrCleaner && !isAreaScoped && (
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <select
                value={selectedAreaId}
                onChange={(e) => setSelectedAreaId(e.target.value)}
                aria-label="Filter Area Riwayat"
                className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
              >
                <option value="">Semua Area</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                <option value="unassigned">Belum Masuk Area</option>
              </select>
            </div>
          )}

          {scopedOutlets.length > 1 && (
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <select
                value={selectedOutletId}
                onChange={(e) => setSelectedOutletId(e.target.value)}
                aria-label="Filter Outlet Riwayat"
                className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden max-w-[230px]"
              >
                <option value="">Semua Outlet ({outletsForDropdown.length})</option>
                {outletsForDropdown.map((o) => {
                  const nid = resolveMigratedOutletId(o.id);
                  return (
                    <option key={nid} value={nid}>
                      {o.name}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <select
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
            aria-label="Filter Item Aset"
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
          >
            <option value="">Semua Item ({CHECKLIST_ITEMS.length})</option>
            {CHECKLIST_ITEMS.map((ci) => (
              <option key={ci.key} value={ci.key}>
                {ci.label}
              </option>
            ))}
          </select>

          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            aria-label="Filter Merk Aset"
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
          >
            <option value="">Semua Merk</option>
            {availableBrands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value="__no_brand__">Tanpa Merk / Non-Aset</option>
          </select>

          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
              aria-label="Filter Periode Tanggal"
              className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
            >
              <option value="all">Semua Periode</option>
              <option value="today">Hari Ini ({activeReferenceDate})</option>
              <option value="7d">7 Hari Terakhir</option>
              <option value="30d">30 Hari Terakhir</option>
              <option value="month">Bulan Ini ({activeReferenceDate.slice(0, 7)})</option>
              <option value="custom">Pilih Rentang Tanggal...</option>
            </select>
          </div>

          {periodFilter === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customDateFrom}
                onChange={(e) => setCustomDateFrom(e.target.value)}
                aria-label="Tanggal Mulai"
                className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-900"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={customDateTo}
                min={customDateFrom || undefined}
                onChange={(e) => setCustomDateTo(e.target.value)}
                aria-label="Tanggal Akhir"
                className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-900"
              />
            </div>
          )}

          <div className="flex items-center gap-1.5 ml-auto">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            {viewMode === 'detail' ? (
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Urutkan Daftar Riwayat"
                className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
              >
                <option value="newest">Urut: Terbaru &amp; Open</option>
                <option value="oldest">Urut: Terlama</option>
                <option value="duration_desc">Urut: Durasi Terlama</option>
                <option value="outlet_asc">Urut: Outlet A–Z</option>
                <option value="item_asc">Urut: Item A–Z</option>
                <option value="brand_asc">Urut: Merk A–Z</option>
              </select>
            ) : (
              <select
                value={frequencySortBy}
                onChange={(e) => setFrequencySortBy(e.target.value as FrequencySortOption)}
                aria-label="Urutkan Rekap Frekuensi"
                className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:outline-hidden"
              >
                <option value="count_desc">Urut: Paling Sering Rusak</option>
                <option value="open_desc">Urut: Masih Rusak Terbanyak</option>
                <option value="avg_duration_desc">Urut: Rata-rata Terlama</option>
                <option value="latest_desc">Urut: Kejadian Terbaru</option>
                <option value="outlet_asc">Urut: Outlet A–Z</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Insight Ringkasan Dinamis (Item & Merk Paling Sering Rusak) */}
      {contextScopedRecords.length > 0 && (
        <div className="rounded-xl bg-white border border-slate-200 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Kolom 1: Top Item Sering Rusak */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-slate-900">
                Item Paling Sering Rusak
              </h3>
              <span className="text-[11px] text-slate-400">Klik untuk filter</span>
            </div>
            {insights.topItems.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada data pada status ini.</p>
            ) : (
              <div className="space-y-1.5">
                {insights.topItems.map((it) => {
                  const isActive = itemFilter === it.itemKey;
                  const pct = Math.max(8, Math.round((it.count / maxItemCount) * 100));
                  return (
                    <button
                      key={it.itemKey}
                      type="button"
                      onClick={() =>
                        setItemFilter((prev) => (prev === it.itemKey ? '' : it.itemKey))
                      }
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                        isActive
                          ? 'bg-amber-50 text-amber-950 ring-1 ring-amber-300'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold truncate">{it.label}</span>
                        <span className="tabular-nums text-[11px] font-bold shrink-0">
                          {it.count}x
                          {it.openCount > 0 && (
                            <span className="text-rose-700"> · {it.openCount} open</span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isActive ? 'bg-amber-600' : 'bg-slate-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Kolom 2: Top Merk Sering Rusak */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-slate-900">
                Merk Aset Paling Sering Rusak
              </h3>
              <span className="text-[11px] text-slate-400">Klik untuk filter</span>
            </div>
            {insights.topBrands.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                Belum ada merk tercatat di cakupan ini (item non-aset seperti Soap/Tisu tidak memiliki merk).
              </p>
            ) : (
              <div className="space-y-1.5">
                {insights.topBrands.map((br) => {
                  const isActive = brandFilter === br.brand;
                  const pct = Math.max(8, Math.round((br.count / maxBrandCount) * 100));
                  return (
                    <button
                      key={br.brand}
                      type="button"
                      onClick={() =>
                        setBrandFilter((prev) => (prev === br.brand ? '' : br.brand))
                      }
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                        isActive
                          ? 'bg-purple-50 text-purple-950 ring-1 ring-purple-300'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold truncate">{br.brand}</span>
                        <span className="tabular-nums text-[11px] font-bold shrink-0">
                          {br.count}x
                          {br.openCount > 0 && (
                            <span className="text-rose-700"> · {br.openCount} open</span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isActive ? 'bg-purple-700' : 'bg-purple-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Kolom 3: Top Outlet atau Sebaran Toilet (saat 1 outlet dipilih) */}
          <div className="p-4 space-y-2.5">
            {selectedOutletId || scopedOutlets.length <= 1 ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-slate-900">
                    Sebaran Lokasi Toilet
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {insights.totalBase} kejadian
                  </span>
                </div>
                <div className="space-y-2.5 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">Toilet Pria</span>
                      <span className="font-bold tabular-nums text-slate-700">
                        {insights.priaCount}x
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-700"
                        style={{
                          width: `${
                            insights.totalBase > 0
                              ? Math.round((insights.priaCount / insights.totalBase) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">Toilet Wanita</span>
                      <span className="font-bold tabular-nums text-slate-700">
                        {insights.wanitaCount}x
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-600"
                        style={{
                          width: `${
                            insights.totalBase > 0
                              ? Math.round((insights.wanitaCount / insights.totalBase) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-slate-900">
                    Outlet Terbanyak Temuan
                  </h3>
                  <span className="text-[11px] text-slate-400">Klik untuk fokus outlet</span>
                </div>
                {insights.topOutlets.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada data pada status ini.</p>
                ) : (
                  <div className="space-y-1.5">
                    {insights.topOutlets.map((ot) => {
                      const pct = Math.max(8, Math.round((ot.count / maxOutletCount) * 100));
                      return (
                        <button
                          key={ot.outletId}
                          type="button"
                          onClick={() => setSelectedOutletId(ot.outletId)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-slate-800 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold truncate">{ot.outletName}</span>
                            <span className="tabular-nums text-[11px] font-bold shrink-0">
                              {ot.count}x
                              {ot.openCount > 0 && (
                                <span className="text-rose-700"> · {ot.openCount} open</span>
                              )}
                            </span>
                          </div>
                          <div className="mt-1 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-rose-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Data Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {activeItemCount === 0 ? (
          <div className="p-12 text-center space-y-3">
            <History className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-sm font-extrabold text-slate-800">
              {scopedRecords.length === 0
                ? 'Belum Ada Riwayat Kerusakan Aset Toilet'
                : 'Tidak Ada Data yang Cocok dengan Filter'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {scopedRecords.length === 0
                ? 'Setiap kali item pada Form Inspeksi Toilet ditandai R (Rusak), riwayatnya otomatis tercatat di sini sampai dikonfirmasi Sudah Diperbaiki (B).'
                : 'Coba ubah filter outlet, periode, item, merk, atau klik Reset Filter.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filter</span>
                </button>
              )}
              {scopedRecords.length === 0 && (
                <button
                  type="button"
                  onClick={onNavigateToInspectionForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer transition"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Buka Form Inspeksi Toilet</span>
                </button>
              )}
            </div>
          </div>
        ) : viewMode === 'detail' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="px-3 py-3 text-center w-10">#</th>
                    <th className="px-3 py-3 text-left">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((s) => (s === 'outlet_asc' ? 'newest' : 'outlet_asc'))
                        }
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        <span>Outlet &amp; Area</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-left whitespace-nowrap">Toilet</th>
                    <th className="px-3 py-3 text-left">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((s) => (s === 'item_asc' ? 'newest' : 'item_asc'))
                        }
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        <span>Item</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-left">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((s) => (s === 'brand_asc' ? 'newest' : 'brand_asc'))
                        }
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        <span>Merk</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-left min-w-[180px]">Keterangan</th>
                    <th className="px-3 py-3 text-left whitespace-nowrap">Mulai Rusak</th>
                    <th className="px-3 py-3 text-left whitespace-nowrap">Selesai Diperbaiki</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((s) =>
                            s === 'duration_desc' ? 'newest' : 'duration_desc'
                          )
                        }
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        <span>Durasi</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-left whitespace-nowrap">Status</th>
                    {(canResolveDamage || isAdmin) && (
                      <th className="px-3 py-3 text-right whitespace-nowrap">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {paginatedRecords.map((rec, idx) => {
                    const normId = resolveMigratedOutletId(rec.outletId);
                    const outletObj = outletById.get(normId);
                    const outletName = outletObj?.name || rec.outletName || rec.outletId;
                    const areaName =
                      (outletObj?.areaId && areaNameById.get(outletObj.areaId)) ||
                      'Belum Masuk Area';
                    const isFixed = rec.status === 'FIXED';
                    const duration = getRecordDuration(rec);

                    return (
                      <tr
                        key={rec.id}
                        className="hover:bg-slate-50/80 transition-colors align-top"
                      >
                        <td className="px-3 py-3 text-center font-bold text-slate-400">
                          {startIndex + idx + 1}
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedOutletId((prev) => (prev === normId ? '' : normId))
                            }
                            title="Klik untuk filter outlet ini"
                            className="text-left font-extrabold text-slate-900 hover:text-amber-700 cursor-pointer transition-colors"
                          >
                            {outletName}
                          </button>
                          <div className="text-[11px] text-slate-500 mt-0.5">{areaName}</div>
                        </td>
                        <td className="px-3 py-3 font-semibold text-slate-700 whitespace-nowrap">
                          {rec.toiletType === 'Pria' ? 'Pria' : 'Wanita'}
                        </td>
                        <td className="px-3 py-3 font-extrabold text-slate-900 whitespace-nowrap">
                          {rec.itemLabel}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {rec.brand ? (
                            <span className="font-bold text-purple-900">{rec.brand}</span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 max-w-[260px]">
                          {rec.notes || rec.repairNote ? (
                            <div className="space-y-1">
                              {rec.notes && (
                                <div className="text-[11px] text-slate-700 leading-snug">
                                  <span className="font-bold text-slate-900">Temuan:</span>{' '}
                                  {rec.notes}
                                </div>
                              )}
                              {rec.repairNote && (
                                <div className="text-[11px] text-emerald-800 leading-snug">
                                  <span className="font-bold">Perbaikan:</span> {rec.repairNote}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-900">{rec.startDate}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Show {rec.startShow} · {rec.reportedBy}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {isFixed ? (
                            <>
                              <div className="font-bold text-emerald-800">{rec.fixedDate}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {rec.fixedShow ? `Show ${rec.fixedShow} · ` : ''}
                                {rec.fixedBy || '-'}
                              </div>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-400">Belum diperbaiki</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap font-extrabold">
                          {isFixed ? (
                            <span className="text-slate-900">
                              {duration === 0 ? 'Hari sama (0 hr)' : `${duration} hari`}
                            </span>
                          ) : (
                            <span className="text-rose-700">
                              {duration === 0 ? 'Hari ini' : `${duration} hr berjalan`}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {isFixed ? (
                            <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Sudah Diperbaiki</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-bold text-rose-700">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Masih Rusak</span>
                            </span>
                          )}
                        </td>
                        {(canResolveDamage || isAdmin) && (
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {!isFixed && canResolveDamage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setManualFixModal({
                                      record: rec,
                                      fixedDate: activeReferenceDate,
                                      repairNote: '',
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold cursor-pointer transition"
                                >
                                  Tandai Selesai
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(rec.id)}
                                  title="Hapus catatan riwayat"
                                  className="p-1.5 rounded-lg border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-slate-400 hover:text-rose-700 cursor-pointer transition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2 tabular-nums">
                <span>
                  Menampilkan {startIndex + 1}–
                  {Math.min(startIndex + pageSize, filteredRecords.length)} dari{' '}
                  {filteredRecords.length} tiket
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  aria-label="Jumlah baris per halaman"
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value={20}>20 / hal</option>
                  <option value={50}>50 / hal</option>
                  <option value={100}>100 / hal</option>
                </select>
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-semibold"
                >
                  Sebelumnya
                </button>
                <span className="font-bold text-slate-700">
                  Hal {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-semibold"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Mode Rekap Frekuensi per Outlet + Item + Merk */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="px-3.5 py-3 text-center w-10">#</th>
                    <th className="px-3.5 py-3 text-left">Outlet &amp; Area</th>
                    <th className="px-3.5 py-3 text-left">Item</th>
                    <th className="px-3.5 py-3 text-left">Merk</th>
                    <th className="px-3.5 py-3 text-left">Sebaran Toilet</th>
                    <th className="px-3.5 py-3 text-right whitespace-nowrap">Total Rusak</th>
                    <th className="px-3.5 py-3 text-right whitespace-nowrap">Masih Rusak</th>
                    <th className="px-3.5 py-3 text-right whitespace-nowrap">Selesai</th>
                    <th className="px-3.5 py-3 text-right whitespace-nowrap">
                      Rata-rata Perbaikan
                    </th>
                    <th className="px-3.5 py-3 text-left whitespace-nowrap">Terakhir Rusak</th>
                    <th className="px-3.5 py-3 text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {paginatedFrequencyRows.map((row, idx) => (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-50/80 transition-colors align-middle"
                    >
                      <td className="px-3.5 py-3 text-center font-bold text-slate-400">
                        {startIndex + idx + 1}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-extrabold text-slate-900">{row.outletName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{row.areaName}</div>
                      </td>
                      <td className="px-3.5 py-3 font-extrabold text-slate-900 whitespace-nowrap">
                        {row.itemLabel}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        {row.brand ? (
                          <span className="font-bold text-purple-900">{row.brand}</span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                        Pria ({row.priaCount}) · Wanita ({row.wanitaCount})
                      </td>
                      <td className="px-3.5 py-3 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        {row.totalCount}x
                      </td>
                      <td className="px-3.5 py-3 text-right font-extrabold whitespace-nowrap">
                        {row.openCount > 0 ? (
                          <span className="text-rose-700">{row.openCount}</span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-right font-bold text-emerald-700 whitespace-nowrap">
                        {row.fixedCount}
                      </td>
                      <td className="px-3.5 py-3 text-right font-bold text-slate-800 whitespace-nowrap">
                        {row.avgRepairDays !== null
                          ? `${row.avgRepairDays.toFixed(1)} hari`
                          : '-'}
                      </td>
                      <td className="px-3.5 py-3 font-semibold text-slate-700 whitespace-nowrap">
                        {row.latestDate}
                      </td>
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOutletId(row.outletId);
                            setItemFilter(row.itemKey);
                            setBrandFilter(row.brand || '__no_brand__');
                            setViewMode('detail');
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-bold cursor-pointer transition"
                        >
                          Lihat Tiket
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2 tabular-nums">
                <span>
                  Menampilkan {startIndex + 1}–
                  {Math.min(startIndex + pageSize, frequencyRows.length)} dari{' '}
                  {frequencyRows.length} kelompok aset
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  aria-label="Jumlah baris per halaman"
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value={20}>20 / hal</option>
                  <option value={50}>50 / hal</option>
                  <option value={100}>100 / hal</option>
                </select>
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-semibold"
                >
                  Sebelumnya
                </button>
                <span className="font-bold text-slate-700">
                  Hal {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer font-semibold"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Modal Tandai Selesai Manual */}
      {manualFixModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-emerald-600 text-white">
                  <Wrench className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Tandai Aset Sudah Diperbaiki
                  </h3>
                  <p className="text-[11px] font-semibold text-emerald-800">
                    {manualFixModal.record.itemLabel}
                    {manualFixModal.record.brand ? ` · ${manualFixModal.record.brand}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManualFixModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-emerald-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-900">
                  {outletById.get(resolveMigratedOutletId(manualFixModal.record.outletId))?.name ||
                    manualFixModal.record.outletName ||
                    manualFixModal.record.outletId}
                </div>
                <div className="text-slate-600 flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-rose-600" />
                  <span>Mulai rusak: {manualFixModal.record.startDate}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Tanggal Selesai Diperbaiki
                </label>
                <input
                  type="date"
                  value={manualFixModal.fixedDate}
                  min={manualFixModal.record.startDate}
                  onChange={(e) =>
                    setManualFixModal((prev) =>
                      prev ? { ...prev, fixedDate: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Catatan Perbaikan (opsional)
                </label>
                <input
                  type="text"
                  value={manualFixModal.repairNote}
                  onChange={(e) =>
                    setManualFixModal((prev) =>
                      prev ? { ...prev, repairNote: e.target.value } : null
                    )
                  }
                  placeholder="Contoh: Ganti sparepart / perbaikan teknisi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setManualFixModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const actor =
                      currentUser?.name || currentUser?.username || 'Management';
                    StorageService.markDamageHistoryFixed(
                      manualFixModal.record.id,
                      actor,
                      manualFixModal.fixedDate,
                      manualFixModal.repairNote
                    );
                    reloadHistory();
                    setManualFixModal(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer shadow-xs"
                >
                  Simpan Status Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus (Khusus Admin) */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-700">
              <Trash2 className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-extrabold text-slate-900">Hapus Catatan Riwayat?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Catatan kerusakan ini akan dihapus dari Data Riwayat Asset dan tidak dihitung dalam laporan slide. Lanjutkan?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  StorageService.deleteDamageHistoryRecord(deleteConfirmId);
                  reloadHistory();
                  setDeleteConfirmId(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
