import React, { useMemo, useState, useEffect } from 'react';
import {
  User,
  ToiletInspectionRecord,
  ToiletChecklist,
  MaintenanceCategory,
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
  ClipboardCheck,
  CheckSquare,
  Wrench,
  Flame,
  AlertTriangle,
  CheckCircle2,
  PackageSearch,
  Database,
  History,
  Calendar,
  Building2,
  ArrowRight,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';

interface ExecutiveDashboardProps {
  currentUser: User | null;
  selectedDate: string;
  onNavigate: (menu: string) => void;
  onDateChange?: (date: string) => void;
}

const MAINT_CATEGORIES: { key: MaintenanceCategory; label: string; menu: string }[] = [
  { key: 'kursi_studio', label: 'Kursi Studio', menu: 'maintenance_kursi' },
  { key: 'karpet', label: 'Karpet', menu: 'maintenance_karpet' },
  { key: 'filter_fluux', label: 'Filter Air', menu: 'maintenance_filter_air' },
  { key: 'lampu_uv', label: 'Lampu UV', menu: 'maintenance_lampu_uv' },
  { key: 'apar', label: 'APAR', menu: 'maintenance_apar' },
];

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  currentUser,
  selectedDate,
  onNavigate,
  onDateChange,
}) => {
  const [syncTick, setSyncTick] = useState(0);
  const [selectedAreaId, setSelectedAreaId] = useState<string>('all');

  useEffect(() => {
    const handleStorageUpdate = () => setSyncTick((t) => t + 1);
    window.addEventListener('cinema-xxi-storage-update', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      window.removeEventListener('cinema-xxi-storage-update', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, []);

  const allAreas = useMemo(() => {
    const base = StorageService.getAreas();
    const merged = [...base];
    EXTRA_MAINTENANCE_AREAS.forEach((ea) => {
      if (
        !merged.some(
          (a) =>
            a.id === ea.id ||
            a.name.trim().toUpperCase() === ea.name.trim().toUpperCase()
        )
      ) {
        merged.push(ea);
      }
    });
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncTick]);

  const hiddenOutletIdSet = useMemo(
    () => new Set(StorageService.getInspectionHiddenOutletIds()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDate, syncTick]
  );

  const allOutlets = useMemo(() => {
    const base = StorageService.getOutlets();
    const merged = [...base];
    const seenIds = new Set(base.map((o) => resolveMigratedOutletId(o.id)));
    const seenNames = new Set(base.map((o) => (o.name || '').trim().toUpperCase()));
    APAR_EXTRA_OUTLETS.forEach((extra) => {
      const normId = resolveMigratedOutletId(extra.id);
      const upper = (extra.name || '').trim().toUpperCase();
      if (!seenIds.has(normId) && !seenNames.has(upper)) {
        seenIds.add(normId);
        seenNames.add(upper);
        merged.push(extra);
      }
    });
    return merged
      .filter(
        (o) =>
          o.id !== 'hs-aeon-sentul-xxi' &&
          o.id !== 'hs-margo-city-xxi' &&
          o.id !== 'premiere-pesona-square-xxi' &&
          !hiddenOutletIdSet.has(resolveMigratedOutletId(o.id))
      )
      .sort(compareOutletsPairedOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenOutletIdSet, syncTick]);

  const filteredOutlets = useMemo(() => {
    let list = allOutlets;
    if (selectedAreaId !== 'all') {
      list = list.filter((o) => o.areaId === selectedAreaId);
    }
    if (
      (currentUser?.role === 'manager' || currentUser?.role === 'cleaner') &&
      currentUser.outletId
    ) {
      const targetId = resolveMigratedOutletId(currentUser.outletId);
      list = list.filter((o) => resolveMigratedOutletId(o.id) === targetId);
    } else if (currentUser?.role === 'area_manager') {
      const assigned =
        currentUser.assignedAreas && currentUser.assignedAreas.length > 0
          ? currentUser.assignedAreas
          : currentUser.areaId
          ? [currentUser.areaId]
          : [];
      if (assigned.length > 0) {
        list = list.filter((o) => assigned.includes(o.areaId));
      }
    }
    return list;
  }, [allOutlets, selectedAreaId, currentUser]);

  const outletIdSet = useMemo(
    () => new Set(filteredOutlets.map((o) => resolveMigratedOutletId(o.id))),
    [filteredOutlets]
  );

  const inspectionsToday = useMemo(() => {
    return StorageService.getInspections()
      .filter((ins: ToiletInspectionRecord) => {
        const normId = resolveMigratedOutletId(ins.outletId);
        return ins.date === selectedDate && outletIdSet.has(normId);
      })
      .map((ins) => ({
        ...ins,
        outletId: resolveMigratedOutletId(ins.outletId),
      }));
  }, [selectedDate, outletIdSet, syncTick]);

  const openDamages = useMemo(() => {
    return StorageService.getToiletDamageHistory().filter(
      (d) =>
        d.status === 'OPEN' && outletIdSet.has(resolveMigratedOutletId(d.outletId))
    );
  }, [outletIdSet, syncTick]);

  const maintenanceRecords = StorageService.getMaintenanceRecords();
  const lostFoundOpenCount = useMemo(() => {
    return StorageService.getLostAndFoundRecords().filter(
      (lf) =>
        lf.status === 'Tersimpan' &&
        outletIdSet.has(resolveMigratedOutletId(lf.outletId))
    ).length;
  }, [outletIdSet, syncTick]);

  // Compute inspection stats
  const inspectionStats = useMemo(() => {
    let totalShowsSubmitted = 0;
    let totalItemsB = 0;
    let totalItemsK = 0;
    let totalItemsR = 0;
    let totalItemsEvaluated = 0;
    const outletShowsMap = new Map<string, { pria: Set<number>; wanita: Set<number> }>();

    filteredOutlets.forEach((o) => {
      outletShowsMap.set(resolveMigratedOutletId(o.id), {
        pria: new Set<number>(),
        wanita: new Set<number>(),
      });
    });

    inspectionsToday.forEach((ins) => {
      if (ins.status !== 'Sudah Lapor') return;
      totalShowsSubmitted += 1;
      const entry = outletShowsMap.get(ins.outletId);
      if (entry) {
        if (ins.type === 'Pria') entry.pria.add(ins.showNumber);
        if (ins.type === 'Wanita') entry.wanita.add(ins.showNumber);
      }
      CHECKLIST_ITEMS.forEach((item) => {
        const val = ins.checklist?.[item.key as keyof ToiletChecklist];
        if (val === 'B' || val === 'K' || val === 'R') {
          totalItemsEvaluated += 1;
          if (val === 'B') totalItemsB += 1;
          if (val === 'K') totalItemsK += 1;
          if (val === 'R') totalItemsR += 1;
        }
      });
    });

    let activeOutletsToday = 0;
    let completeOutletsToday = 0;
    outletShowsMap.forEach((v) => {
      if (v.pria.size > 0 || v.wanita.size > 0) activeOutletsToday += 1;
      if (v.pria.size >= 5 && v.wanita.size >= 5) completeOutletsToday += 1;
    });

    const hygieneScore =
      totalItemsEvaluated > 0
        ? Math.round((totalItemsB / totalItemsEvaluated) * 100)
        : 0;

    return {
      totalShowsSubmitted,
      expectedShows: filteredOutlets.length * 10,
      activeOutletsToday,
      completeOutletsToday,
      hygieneScore,
      totalItemsK,
      totalItemsR,
      outletShowsMap,
    };
  }, [filteredOutlets, inspectionsToday]);

  // Compute Maintenance summary per category
  const maintenanceSummary = useMemo(() => {
    const currentYear = Number(selectedDate.slice(0, 4)) || new Date().getFullYear();
    return MAINT_CATEGORIES.map((cat) => {
      let filledCount = 0;
      filteredOutlets.forEach((o) => {
        const normId = resolveMigratedOutletId(o.id);
        const rec = maintenanceRecords.find(
          (r) =>
            resolveMigratedOutletId(r.outletId) === normId &&
            r.category === cat.key &&
            r.year === currentYear
        );
        if (rec && Object.keys(rec.months || {}).length > 0) {
          filledCount += 1;
        }
      });
      return {
        ...cat,
        filledCount,
        totalCount: filteredOutlets.length,
      };
    });
  }, [filteredOutlets, maintenanceRecords, selectedDate]);

  const toiletAssetsCount = useMemo(() => {
    const assets = StorageService.getToiletAssets();
    let completeCount = 0;
    filteredOutlets.forEach((o) => {
      const normId = resolveMigratedOutletId(o.id);
      const rec = assets.find((a) => resolveMigratedOutletId(a.outletId) === normId);
      if (rec && (rec.pria || rec.wanita)) completeCount += 1;
    });
    return completeCount;
  }, [filteredOutlets]);

  return (
    <div className="space-y-4">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#3D1A5E] via-[#581c87] to-[#4c1d95] text-white p-5 shadow-md border border-purple-700/60">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10px] font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Prioritas Operasional Cinema XXI</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              Dashboard Card Inspection &amp; Maintenance
            </h1>
            <p className="text-xs text-purple-100/90">
              Ringkasan kepatuhan inspeksi toilet harian, riwayat kerusakan aset, jadwal maintenance, dan Lost &amp; Found.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onDateChange && (
              <div className="flex items-center gap-1.5 bg-white/10 border border-white/20 rounded-xl px-3 py-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-300" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="bg-transparent text-xs font-bold text-white outline-hidden cursor-pointer"
                />
              </div>
            )}

            <select
              value={selectedAreaId}
              onChange={(e) => setSelectedAreaId(e.target.value)}
              className="bg-white/10 border border-white/20 rounded-xl px-3 py-2 text-xs font-bold text-white outline-hidden cursor-pointer [&>option]:text-slate-900"
            >
              <option value="all">SEMUA WILAYAH ({allOutlets.length} Outlet)</option>
              {allAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('inspection_dashboard')}
            className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-xs"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Dashboard Higienitas</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inspection_form')}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border border-white/20"
          >
            <CheckSquare className="w-4 h-4 text-amber-300" />
            <span>Form Inspeksi Toilet</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inspection_damage_history')}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border border-white/20"
          >
            <History className="w-4 h-4 text-rose-300" />
            <span>Data Riwayat Asset ({openDamages.length} Open)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('maintenance_apar')}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border border-white/20"
          >
            <Flame className="w-4 h-4 text-orange-300" />
            <span>Maintenance APAR</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>OUTLET MELAPOR HARI INI</span>
            <Building2 className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {inspectionStats.activeOutletsToday}{' '}
            <span className="text-sm font-bold text-slate-400">
              / {filteredOutlets.length} Outlet
            </span>
          </div>
          <div className="text-[11px] text-slate-600 font-medium">
            {inspectionStats.totalShowsSubmitted} dari {inspectionStats.expectedShows} laporan show Pria &amp; Wanita masuk ({inspectionStats.completeOutletsToday} outlet lengkap 5 show).
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>SKOR HIGIENITAS (ITEM B)</span>
            <Sparkles className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">
            {inspectionStats.hygieneScore}%
          </div>
          <div className="text-[11px] text-slate-600 font-medium">
            Temuan hari ini: <strong className="text-amber-700">{inspectionStats.totalItemsK} Kotor</strong> &bull;{' '}
            <strong className="text-rose-700">{inspectionStats.totalItemsR} Rusak</strong>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>KERUSAKAN TOILET OPEN</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-700">
            {openDamages.length}{' '}
            <span className="text-sm font-bold text-slate-400">Temuan</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inspection_damage_history')}
            className="text-[11px] font-bold text-purple-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Lihat Riwayat Kerusakan</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>DATA ASET &amp; LOST N FOUND</span>
            <Database className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-700">
            {toiletAssetsCount}{' '}
            <span className="text-sm font-bold text-slate-400">
              / {filteredOutlets.length} Aset Terdata
            </span>
          </div>
          <div className="text-[11px] text-slate-600 font-medium flex items-center gap-1">
            <PackageSearch className="w-3.5 h-3.5 text-amber-600" />
            <span>{lostFoundOpenCount} barang Lost &amp; Found tersimpan</span>
          </div>
        </div>
      </div>

      {/* Maintenance Modules Summary */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-purple-700" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Ringkasan Jadwal Maintenance Outlet ({selectedDate.slice(0, 4)})
            </h2>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {maintenanceSummary.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.menu)}
              className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-purple-50 hover:border-purple-300 text-left transition cursor-pointer space-y-1"
            >
              <div className="text-xs font-extrabold text-slate-800">{item.label}</div>
              <div className="text-lg font-black text-purple-800">
                {item.filledCount}{' '}
                <span className="text-[11px] font-semibold text-slate-500">
                  / {item.totalCount} outlet
                </span>
              </div>
              <div className="text-[10px] font-bold text-purple-700 inline-flex items-center gap-1">
                <span>Buka Jadwal</span>
                <ArrowRight className="w-3 h-3" />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Outlet Card Inspection Progress Table */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Monitoring Input Card Inspection Outlet ({selectedDate})
            </h2>
            <p className="text-[11px] text-slate-500">
              Menampilkan progres Show 1-5 Toilet Pria &amp; Wanita serta temuan kerusakan terbuka per outlet.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inspection_dashboard')}
            className="px-3 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold transition cursor-pointer"
          >
            Buka Dashboard Higienitas Lengkap
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Outlet</th>
                <th className="px-3 py-2.5 text-center">Toilet Pria (Show 1-5)</th>
                <th className="px-3 py-2.5 text-center">Toilet Wanita (Show 1-5)</th>
                <th className="px-3 py-2.5 text-center">Kerusakan Open</th>
                <th className="px-4 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOutlets.map((outlet) => {
                const normId = resolveMigratedOutletId(outlet.id);
                const shows = inspectionStats.outletShowsMap.get(normId);
                const priaCount = shows?.pria.size || 0;
                const wanitaCount = shows?.wanita.size || 0;
                const outletOpenDmg = openDamages.filter(
                  (d) => resolveMigratedOutletId(d.outletId) === normId
                ).length;
                const isComplete = priaCount >= 5 && wanitaCount >= 5;
                const isPartial = !isComplete && (priaCount > 0 || wanitaCount > 0);

                return (
                  <tr key={outlet.id} className="hover:bg-slate-50/80 transition">
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      {formatCardInspectionOutletName(outlet.name)}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          priaCount >= 5
                            ? 'bg-emerald-100 text-emerald-800'
                            : priaCount > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {priaCount}/5 Show
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          wanitaCount >= 5
                            ? 'bg-emerald-100 text-emerald-800'
                            : wanitaCount > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {wanitaCount}/5 Show
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {outletOpenDmg > 0 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                          {outletOpenDmg} Open
                        </span>
                      ) : (
                        <span className="text-slate-400 font-semibold">0</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isComplete ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Lengkap
                        </span>
                      ) : isPartial ? (
                        <span className="text-amber-700 font-bold text-[11px]">
                          Berjalan ({priaCount + wanitaCount}/10)
                        </span>
                      ) : (
                        <span className="text-slate-400 font-semibold text-[11px]">
                          Belum Lapor
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
