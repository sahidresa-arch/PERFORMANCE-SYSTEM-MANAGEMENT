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
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  History,
  MapPin,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

interface ToiletDamageHistoryViewProps {
  currentUser: User | null;
  selectedDate: string;
  onNavigateToInspectionForm: () => void;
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

export const ToiletDamageHistoryView: React.FC<ToiletDamageHistoryViewProps> = ({
  currentUser,
  selectedDate,
  onNavigateToInspectionForm,
}) => {
  const [damageHistory, setDamageHistory] = useState<ToiletDamageHistoryRecord[]>(() =>
    StorageService.getToiletDamageHistory()
  );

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
    reloadHistory();
    const handleUpdate = (e: any) => {
      const type = e?.detail?.type;
      if (!type || type === 'toilet-damage-history' || type === 'all-reset') {
        reloadHistory();
      }
    };
    window.addEventListener('cinema-xxi-storage-update', handleUpdate);
    window.addEventListener('storage', reloadHistory);

    import('../../lib/supabase')
      .then((m) => {
        if (m.isWorkerRateLimited?.()) return;
        return m.pullToiletDamageHistoryNow?.().then((changed) => {
          if (changed) reloadHistory();
        });
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('cinema-xxi-storage-update', handleUpdate);
      window.removeEventListener('storage', reloadHistory);
    };
  }, [reloadHistory]);

  const roleStr = String(currentUser?.role || '').toLowerCase();
  const isManagerOrCleaner = Boolean(
    (roleStr === 'manager' || roleStr === 'cleaner' || roleStr === 'outlet' || roleStr === 'outlet_manager') &&
      currentUser?.outletId
  );
  const hasAssignedAreas =
    Array.isArray(currentUser?.assignedAreas) && currentUser.assignedAreas.length > 0;
  const isAreaScoped = Boolean(
    (roleStr === 'area' || roleStr === 'area_manager') && (hasAssignedAreas || currentUser?.areaId)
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
          (a) => a.id === ea.id || a.name.trim().toUpperCase() === ea.name.trim().toUpperCase()
        )
      ) {
        merged.push(ea);
      }
    });
    return merged;
  }, []);

  const scopedOutlets: Outlet[] = useMemo(() => {
    const baseOutlets = StorageService.getOutlets().filter((o) => !isExcludedOutlet(o));
    const merged = baseOutlets.map((o) => ({
      ...o,
      name: formatCardInspectionOutletName(o.name),
    }));
    const existingNames = new Set<string>();
    const existingIds = new Set<string>();
    baseOutlets.forEach((o) => {
      existingIds.add(resolveMigratedOutletId(o.id));
      existingNames.add((o.name || '').trim().toUpperCase());
      existingNames.add(normalizeOutletBaseName(o.name));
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
      if (r.brand && r.brand.trim()) set.add(r.brand.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedRecords]);

  const stats = useMemo(() => {
    const areaFiltered = scopedRecords.filter((rec) => {
      if (!selectedAreaId) return true;
      const o = outletById.get(resolveMigratedOutletId(rec.outletId));
      const knownAreaIds = new Set(areas.map((a) => a.id));
      if (selectedAreaId === 'unassigned') {
        return !o?.areaId || !knownAreaIds.has(o.areaId);
      }
      return o?.areaId === selectedAreaId;
    });

    const openList = areaFiltered.filter((r) => r.status === 'OPEN');
    const fixedList = areaFiltered.filter((r) => r.status === 'FIXED');
    const avgRepairDays =
      fixedList.length > 0
        ? fixedList.reduce(
            (sum, r) =>
              sum +
              (typeof r.durationDays === 'number'
                ? r.durationDays
                : StorageService.calcDateDiffDays(r.startDate, r.fixedDate || r.startDate)),
            0
          ) / fixedList.length
        : 0;

    return {
      total: areaFiltered.length,
      openCount: openList.length,
      fixedCount: fixedList.length,
      avgRepairDays,
    };
  }, [scopedRecords, selectedAreaId, outletById, areas]);

  const filteredRecords = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    const q = searchQuery.trim().toLowerCase();

    return scopedRecords.filter((rec) => {
      const normId = resolveMigratedOutletId(rec.outletId);
      const outletObj = outletById.get(normId);
      const outletName = outletObj?.name || rec.outletName || rec.outletId;
      const areaId = outletObj?.areaId || '';
      const areaName = (areaId && areaNameById.get(areaId)) || 'Belum Masuk Area';

      if (selectedAreaId) {
        if (selectedAreaId === 'unassigned') {
          if (areaId && knownAreaIds.has(areaId)) return false;
        } else if (areaId !== selectedAreaId) {
          return false;
        }
      }

      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (itemFilter && String(rec.itemKey) !== itemFilter) return false;
      if (brandFilter && (rec.brand || '') !== brandFilter) return false;

      if (q) {
        const hay = [
          outletName,
          areaName,
          rec.itemLabel,
          rec.brand || '',
          rec.reportedBy || '',
          rec.fixedBy || '',
          rec.notes || '',
          rec.repairNote || '',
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
    statusFilter,
    itemFilter,
    brandFilter,
    searchQuery,
  ]);

  useEffect(() => {
    setPage(1);
  }, [selectedAreaId, statusFilter, itemFilter, brandFilter, searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedRecords = useMemo(
    () => filteredRecords.slice(startIndex, startIndex + pageSize),
    [filteredRecords, startIndex, pageSize]
  );

  const handleExportExcel = async () => {
    if (filteredRecords.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const rows = filteredRecords.map((rec, idx) => {
        const normId = resolveMigratedOutletId(rec.outletId);
        const outletObj = outletById.get(normId);
        const outletName = outletObj?.name || rec.outletName || rec.outletId;
        const areaName =
          (outletObj?.areaId && areaNameById.get(outletObj.areaId)) || 'Belum Masuk Area';
        const duration =
          rec.status === 'FIXED'
            ? typeof rec.durationDays === 'number'
              ? rec.durationDays
              : StorageService.calcDateDiffDays(rec.startDate, rec.fixedDate || rec.startDate)
            : StorageService.calcDateDiffDays(rec.startDate, selectedDate);

        return {
          No: idx + 1,
          Area: areaName,
          Outlet: outletName,
          Toilet: rec.toiletType,
          'Item Aset': rec.itemLabel,
          Merk: rec.brand || '-',
          Status: rec.status === 'FIXED' ? 'Sudah Diperbaiki' : 'Masih Rusak',
          'Tanggal Mulai Rusak': rec.startDate,
          'Show Awal Rusak': `Show ${rec.startShow}`,
          'Pelapor Awal': rec.reportedBy,
          'Tanggal Diperbaiki': rec.fixedDate || '-',
          'Show Perbaikan': rec.fixedShow ? `Show ${rec.fixedShow}` : '-',
          'Dikonfirmasi Oleh': rec.fixedBy || '-',
          'Durasi (Hari)': duration,
          'Catatan Kerusakan': rec.notes || '-',
          'Catatan Perbaikan': rec.repairNote || '-',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data Riwayat Asset');
      const todaySlug = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Data_Riwayat_Asset_Toilet_${todaySlug}.xlsx`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
              Data Riwayat Asset Toilet
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pelacakan durasi kerusakan dari awal laporan Rusak (R) hingga dikonfirmasi Sudah Diperbaiki (B)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <div className="text-[11px] text-slate-500 mt-1">
            Seluruh tiket tercatat di cakupan aktif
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
          <div className="text-[11px] text-slate-500 mt-1">
            Berdasarkan {stats.fixedCount} kasus selesai
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Segmented Tabs */}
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
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari outlet, item, merk, pelapor..."
            className="w-full pl-8 pr-7 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-amber-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Data Table */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {filteredRecords.length === 0 ? (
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
                : 'Coba ubah filter status, area, atau kata kunci pencarian.'}
            </p>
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
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="px-3.5 py-3 text-center w-10">#</th>
                    <th className="px-3.5 py-3 text-left">Outlet &amp; Area</th>
                    <th className="px-3.5 py-3 text-left">Toilet</th>
                    <th className="px-3.5 py-3 text-left">Item &amp; Merk Aset</th>
                    <th className="px-3.5 py-3 text-left">Mulai Rusak</th>
                    <th className="px-3.5 py-3 text-left">Selesai Diperbaiki</th>
                    <th className="px-3.5 py-3 text-right">Durasi</th>
                    <th className="px-3.5 py-3 text-left">Status</th>
                    {(canResolveDamage || isAdmin) && (
                      <th className="px-3.5 py-3 text-right">Aksi</th>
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
                    const duration = isFixed
                      ? typeof rec.durationDays === 'number'
                        ? rec.durationDays
                        : StorageService.calcDateDiffDays(
                            rec.startDate,
                            rec.fixedDate || rec.startDate
                          )
                      : StorageService.calcDateDiffDays(rec.startDate, selectedDate);

                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors align-top">
                        <td className="px-3.5 py-3 text-center font-bold text-slate-400">
                          {startIndex + idx + 1}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="font-extrabold text-slate-900">{outletName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{areaName}</div>
                        </td>
                        <td className="px-3.5 py-3 font-semibold text-slate-700 whitespace-nowrap">
                          {rec.toiletType === 'Pria' ? 'Toilet Pria' : 'Toilet Wanita'}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="font-extrabold text-slate-900">
                            {rec.itemLabel}
                            {rec.brand ? (
                              <span className="font-semibold text-purple-900"> · {rec.brand}</span>
                            ) : null}
                          </div>
                          {rec.notes && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Temuan: {rec.notes}
                            </div>
                          )}
                          {rec.repairNote && (
                            <div className="text-[11px] text-emerald-700 mt-0.5">
                              Perbaikan: {rec.repairNote}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-900">{rec.startDate}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Show {rec.startShow} · {rec.reportedBy}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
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
                        <td className="px-3.5 py-3 text-right whitespace-nowrap font-extrabold">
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
                        <td className="px-3.5 py-3 whitespace-nowrap">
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
                          <td className="px-3.5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {!isFixed && canResolveDamage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setManualFixModal({
                                      record: rec,
                                      fixedDate: selectedDate,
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
                  {filteredRecords.length} riwayat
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
