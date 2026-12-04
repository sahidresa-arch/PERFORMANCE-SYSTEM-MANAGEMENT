import React, { useMemo, useState, useEffect } from 'react';
import {
  Area,
  Outlet,
  ToiletAssetCategoryData,
  ToiletAssetRecord,
  ToiletAssetSideData,
} from '../../types';
import { StorageService } from '../../lib/storage';
import { resolveMigratedOutletId } from '../../lib/data/aparExtraOutlets';
import {
  Bath,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Droplet,
  Droplets,
  Edit3,
  Lock,
  MapPin,
  PlusCircle,
  Search,
} from 'lucide-react';

interface ToiletAssetsViewProps {
  outlets: Outlet[];
  areas: Area[];
  toiletAssets: ToiletAssetRecord[];
  canEdit: boolean;
  isManagerOrCleaner: boolean;
  isAreaScoped: boolean;
  onEditSide: (outlet: Outlet, toiletType: 'Pria' | 'Wanita') => void;
}

const getCategoryTotal = (cat?: ToiletAssetCategoryData): number => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return 0;
  return cat.items.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
};

const formatCategorySummaryText = (cat?: ToiletAssetCategoryData): string => {
  if (!cat) return '-';
  if (cat.none || !Array.isArray(cat.items) || cat.items.length === 0) return '0 unit';
  const total = getCategoryTotal(cat);
  const brands = cat.items.map((it) => `${it.brand} (${it.count})`).join(', ');
  return `${total} unit • ${brands}`;
};

const sideMatchesSearch = (side: ToiletAssetSideData | undefined, q: string): boolean => {
  if (!side) return false;
  const cats = [side.closet, side.urinoir, side.wastafel];
  return cats.some(
    (c) =>
      c &&
      Array.isArray(c.items) &&
      c.items.some((it) => it.brand.toLowerCase().includes(q))
  );
};

export const ToiletAssetsView: React.FC<ToiletAssetsViewProps> = ({
  outlets,
  areas,
  toiletAssets,
  canEdit,
  isManagerOrCleaner,
  isAreaScoped,
  onEditSide,
}) => {
  const [selectedAreaId, setSelectedAreaId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'complete' | 'partial' | 'empty'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [exporting, setExporting] = useState<boolean>(false);

  const areaNameById = useMemo(() => {
    const map = new Map<string, string>();
    areas.forEach((a) => map.set(a.id, a.name));
    return map;
  }, [areas]);

  const assetByOutletId = useMemo(() => {
    const map = new Map<string, ToiletAssetRecord>();
    toiletAssets.forEach((rec) => {
      if (rec && rec.outletId) {
        map.set(resolveMigratedOutletId(rec.outletId), rec);
      }
    });
    return map;
  }, [toiletAssets]);

  const areaCounts = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    const byAreaId: Record<string, number> = {};
    let unassigned = 0;
    areas.forEach((a) => {
      byAreaId[a.id] = 0;
    });
    outlets.forEach((o) => {
      if (o.areaId && knownAreaIds.has(o.areaId)) {
        byAreaId[o.areaId] = (byAreaId[o.areaId] || 0) + 1;
      } else {
        unassigned += 1;
      }
    });
    return { all: outlets.length, byAreaId, unassigned };
  }, [outlets, areas]);

  const filteredOutlets = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    const q = searchQuery.trim().toLowerCase();

    return outlets.filter((o) => {
      if (selectedAreaId === 'unassigned') {
        if (o.areaId && knownAreaIds.has(o.areaId)) return false;
      } else if (selectedAreaId) {
        if (o.areaId !== selectedAreaId) return false;
      }

      const normId = resolveMigratedOutletId(o.id);
      const rec = assetByOutletId.get(normId);
      const priaOk = StorageService.isToiletAssetSideComplete(rec?.pria);
      const wanitaOk = StorageService.isToiletAssetSideComplete(rec?.wanita);

      if (statusFilter === 'complete' && !(priaOk && wanitaOk)) return false;
      if (statusFilter === 'partial' && !((priaOk || wanitaOk) && !(priaOk && wanitaOk))) return false;
      if (statusFilter === 'empty' && (priaOk || wanitaOk)) return false;

      if (q) {
        const areaName = (areaNameById.get(o.areaId) || '').toLowerCase();
        const matchText =
          o.name.toLowerCase().includes(q) ||
          areaName.includes(q) ||
          sideMatchesSearch(rec?.pria, q) ||
          sideMatchesSearch(rec?.wanita, q);
        if (!matchText) return false;
      }

      return true;
    });
  }, [outlets, areas, selectedAreaId, statusFilter, searchQuery, assetByOutletId, areaNameById]);

  useEffect(() => {
    setPage(1);
  }, [selectedAreaId, statusFilter, searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredOutlets.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedOutlets = useMemo(
    () => filteredOutlets.slice(startIdx, startIdx + pageSize),
    [filteredOutlets, startIdx, pageSize]
  );

  // KPI Aggregates across filteredOutlets
  const stats = useMemo(() => {
    let completeOutlets = 0;
    let priaFilledCount = 0;
    let wanitaFilledCount = 0;
    let closetPria = 0;
    let closetWanita = 0;
    let urinoirPria = 0;
    let urinoirWanita = 0;
    let wastafelPria = 0;
    let wastafelWanita = 0;

    filteredOutlets.forEach((o) => {
      const rec = assetByOutletId.get(resolveMigratedOutletId(o.id));
      const pOk = StorageService.isToiletAssetSideComplete(rec?.pria);
      const wOk = StorageService.isToiletAssetSideComplete(rec?.wanita);
      if (pOk) priaFilledCount++;
      if (wOk) wanitaFilledCount++;
      if (pOk && wOk) completeOutlets++;

      if (rec?.pria) {
        closetPria += getCategoryTotal(rec.pria.closet);
        urinoirPria += getCategoryTotal(rec.pria.urinoir);
        wastafelPria += getCategoryTotal(rec.pria.wastafel);
      }
      if (rec?.wanita) {
        closetWanita += getCategoryTotal(rec.wanita.closet);
        urinoirWanita += getCategoryTotal(rec.wanita.urinoir);
        wastafelWanita += getCategoryTotal(rec.wanita.wastafel);
      }
    });

    return {
      totalOutlets: filteredOutlets.length,
      completeOutlets,
      priaFilledCount,
      wanitaFilledCount,
      closetTotal: closetPria + closetWanita,
      closetPria,
      closetWanita,
      urinoirTotal: urinoirPria + urinoirWanita,
      urinoirPria,
      urinoirWanita,
      wastafelTotal: wastafelPria + wastafelWanita,
      wastafelPria,
      wastafelWanita,
    };
  }, [filteredOutlets, assetByOutletId]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const rows = filteredOutlets.map((o, idx) => {
        const rec = assetByOutletId.get(resolveMigratedOutletId(o.id));
        const areaName = areaNameById.get(o.areaId) || 'Belum Masuk Area';
        return {
          No: idx + 1,
          Area: areaName,
          'Nama Outlet': o.name,
          'Pria - Closet (Unit)': rec?.pria ? getCategoryTotal(rec.pria.closet) : 0,
          'Pria - Merk Closet': formatCategorySummaryText(rec?.pria?.closet),
          'Pria - Urinoir (Unit)': rec?.pria ? getCategoryTotal(rec.pria.urinoir) : 0,
          'Pria - Merk Urinoir': formatCategorySummaryText(rec?.pria?.urinoir),
          'Pria - Wastafel (Unit)': rec?.pria ? getCategoryTotal(rec.pria.wastafel) : 0,
          'Pria - Merk Wastafel': formatCategorySummaryText(rec?.pria?.wastafel),
          'Wanita - Closet (Unit)': rec?.wanita ? getCategoryTotal(rec.wanita.closet) : 0,
          'Wanita - Merk Closet': formatCategorySummaryText(rec?.wanita?.closet),
          'Wanita - Urinoir (Unit)': rec?.wanita ? getCategoryTotal(rec.wanita.urinoir) : 0,
          'Wanita - Merk Urinoir': formatCategorySummaryText(rec?.wanita?.urinoir),
          'Wanita - Wastafel (Unit)': rec?.wanita ? getCategoryTotal(rec.wanita.wastafel) : 0,
          'Wanita - Merk Wastafel': formatCategorySummaryText(rec?.wanita?.wastafel),
          'Diperbarui Oleh': rec?.updatedBy || '-',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data Aset Toilet');
      const today = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Data_Aset_Toilet_XXI_${today}.xlsx`);
    } catch {
      // ignore export error
    } finally {
      setExporting(false);
    }
  };

  const renderCategoryCell = (
    label: string,
    icon: React.ReactNode,
    cat?: ToiletAssetCategoryData
  ) => {
    const total = getCategoryTotal(cat);
    return (
      <div className="p-2.5 rounded-xl bg-white border border-slate-200/80 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center space-x-1.5 text-[11px] font-extrabold text-slate-700">
            {icon}
            <span>{label}</span>
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
              !cat
                ? 'bg-slate-100 text-slate-400'
                : cat.none || total === 0
                ? 'bg-slate-100 text-slate-600'
                : 'bg-amber-100 text-amber-900 border border-amber-200'
            }`}
          >
            {!cat ? 'Belum Diisi' : `${total} Unit`}
          </span>
        </div>

        {cat && (
          <div className="flex flex-wrap gap-1">
            {cat.none || !cat.items || cat.items.length === 0 ? (
              <span className="text-[10px] font-semibold text-slate-400 italic">
                Tidak ada unit
              </span>
            ) : (
              cat.items.map((item) => (
                <span
                  key={item.id || `${item.brand}_${item.count}`}
                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-800"
                >
                  <span>{item.brand}</span>
                  <span className="text-purple-700 font-black tabular-nums">({item.count})</span>
                </span>
              ))
            )}
          </div>
        )}
      </div>
    );
  };

  const renderSidePanel = (
    outlet: Outlet,
    toiletType: 'Pria' | 'Wanita',
    side?: ToiletAssetSideData
  ) => {
    const isPria = toiletType === 'Pria';
    const isFilled = StorageService.isToiletAssetSideComplete(side);

    return (
      <div
        className={`p-3.5 rounded-2xl border space-y-2.5 ${
          isPria
            ? 'bg-blue-50/45 border-blue-200/80'
            : 'bg-rose-50/45 border-rose-200/80'
        }`}
      >
        {/* Side Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <span
              className={`px-2.5 py-1 rounded-xl text-[11px] font-black uppercase ${
                isPria
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-rose-600 text-white shadow-2xs'
              }`}
            >
              {isPria ? '🚹 Toilet Pria' : '🚺 Toilet Wanita'}
            </span>
            {isFilled ? (
              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold">
                <CheckCircle2 className="w-3 h-3" />
                <span>Terdata</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                Belum Terdata
              </span>
            )}
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => onEditSide(outlet, toiletType)}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold flex items-center space-x-1 transition cursor-pointer shadow-2xs ${
                isFilled
                  ? 'bg-white hover:bg-purple-50 text-purple-800 border border-purple-300'
                  : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white border border-amber-600'
              }`}
            >
              {isFilled ? (
                <>
                  <Edit3 className="w-3 h-3" />
                  <span>Edit {toiletType}</span>
                </>
              ) : (
                <>
                  <PlusCircle className="w-3 h-3" />
                  <span>Isi Aset {toiletType}</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Categories */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {renderCategoryCell(
            'Closet',
            <Bath className="w-3.5 h-3.5 text-indigo-600" />,
            side?.closet
          )}
          {renderCategoryCell(
            'Urinoir',
            <Droplet className="w-3.5 h-3.5 text-teal-600" />,
            side?.urinoir
          )}
          {renderCategoryCell(
            'Wastafel',
            <Droplets className="w-3.5 h-3.5 text-sky-600" />,
            side?.wastafel
          )}
        </div>

        {side?.updatedAt && (
          <div className="text-[10px] text-slate-500 font-medium flex items-center justify-between pt-0.5">
            <span>
              Update oleh <strong className="text-slate-700">{side.updatedBy || '-'}</strong>
            </span>
            <span className="tabular-nums">
              {new Date(side.updatedAt).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Banner Header */}
      <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-[#3D1A5E] via-[#581c87] to-[#4c1d95] text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start space-x-3">
          <div className="p-3 rounded-2xl bg-white/15 border border-white/20 shrink-0">
            <Database className="w-6 h-6 text-[#FACC15]" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight">
                Data Aset Toilet Outlet
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FACC15]/20 text-[#FEF08A] border border-[#FACC15]/40">
                PRIA &amp; WANITA TERPISAH
              </span>
            </div>
            <p className="text-xs text-purple-100 mt-1">
              Inventaris jumlah &amp; merk <strong>Closet</strong>, <strong>Urinoir</strong>, dan{' '}
              <strong>Wastafel</strong> per outlet (otomatis terisi dari pendataan Show 1).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto shrink-0">
          {!canEdit && (
            <div className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-2xl bg-white/10 border border-white/20 text-[11px] font-bold text-amber-100">
              <Lock className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
              <span>Mode Lihat Saja (Revisi khusus Admin / Area Manager / Manager)</span>
            </div>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting || filteredOutlets.length === 0}
            className="px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-amber-300 text-slate-950 text-xs font-black uppercase tracking-wide flex items-center space-x-2 shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Mengunduh...' : 'Export Excel'}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs">
          <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block">
            Outlet Terdata Lengkap
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.completeOutlets}{' '}
            <span className="text-xs font-bold text-slate-400">/ {stats.totalOutlets}</span>
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1">
            Pria: <strong>{stats.priaFilledCount}</strong> &bull; Wanita:{' '}
            <strong>{stats.wanitaFilledCount}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-indigo-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-indigo-700 tracking-wider">
              Total Closet
            </span>
            <Bath className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.closetTotal.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1">
            Pria: <strong>{stats.closetPria}</strong> &bull; Wanita:{' '}
            <strong>{stats.closetWanita}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-teal-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-teal-700 tracking-wider">
              Total Urinoir
            </span>
            <Droplet className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.urinoirTotal.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1">
            Pria: <strong>{stats.urinoirPria}</strong> &bull; Wanita:{' '}
            <strong>{stats.urinoirWanita}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-sky-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-sky-700 tracking-wider">
              Total Wastafel
            </span>
            <Droplets className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.wastafelTotal.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1">
            Pria: <strong>{stats.wastafelPria}</strong> &bull; Wanita:{' '}
            <strong>{stats.wastafelWanita}</strong>
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px] relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama outlet, area, atau merk (misal: TOTO, American Standard)..."
            className="w-full text-xs font-semibold pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600"
          />
        </div>

        {!isManagerOrCleaner && !isAreaScoped && (
          <div className="flex items-center space-x-1.5">
            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <select
              value={selectedAreaId}
              onChange={(e) => setSelectedAreaId(e.target.value)}
              className="text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600"
            >
              <option value="">Semua Area ({areaCounts.all})</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({areaCounts.byAreaId[a.id] || 0})
                </option>
              ))}
              {areaCounts.unassigned > 0 && (
                <option value="unassigned">
                  Belum Masuk Area ({areaCounts.unassigned})
                </option>
              )}
            </select>
          </div>
        )}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600"
        >
          <option value="all">Semua Status ({outlets.length})</option>
          <option value="complete">Lengkap (Pria &amp; Wanita)</option>
          <option value="partial">Sebagian Terisi</option>
          <option value="empty">Belum Terdata</option>
        </select>

        <select
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          className="text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700"
        >
          <option value={20}>20 / hal</option>
          <option value={50}>50 / hal</option>
          <option value={100}>100 / hal</option>
        </select>
      </div>

      {/* Outlet Cards List */}
      {paginatedOutlets.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">Tidak ada outlet yang sesuai filter</p>
          <p className="text-xs text-slate-500">
            Coba ubah kata kunci pencarian atau filter status/area.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {paginatedOutlets.map((outlet) => {
            const normId = resolveMigratedOutletId(outlet.id);
            const rec = assetByOutletId.get(normId);
            const areaName = areaNameById.get(outlet.areaId) || 'Belum Masuk Area';
            const priaDone = StorageService.isToiletAssetSideComplete(rec?.pria);
            const wanitaDone = StorageService.isToiletAssetSideComplete(rec?.wanita);

            return (
              <div
                key={outlet.id}
                className="p-4 sm:p-5 rounded-3xl bg-white border border-slate-200/90 shadow-2xs space-y-3.5 hover:border-amber-300 transition"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="p-2 rounded-xl bg-amber-100 text-amber-800">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        {outlet.name}
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500 flex items-center space-x-1">
                        <MapPin className="w-3 h-3 text-rose-500" />
                        <span>{areaName}</span>
                      </span>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border ${
                      priaDone && wanitaDone
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : priaDone || wanitaDone
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {priaDone && wanitaDone
                      ? 'Lengkap (Pria & Wanita)'
                      : priaDone
                      ? 'Baru Toilet Pria'
                      : wanitaDone
                      ? 'Baru Toilet Wanita'
                      : 'Belum Terdata'}
                  </span>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {renderSidePanel(outlet, 'Pria', rec?.pria)}
                  {renderSidePanel(outlet, 'Wanita', rec?.wanita)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {filteredOutlets.length > 0 && (
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 font-medium">
            Menampilkan{' '}
            <strong className="text-slate-800">{startIdx + 1}</strong> sampai{' '}
            <strong className="text-slate-800">
              {Math.min(startIdx + pageSize, filteredOutlets.length)}
            </strong>{' '}
            dari <strong className="text-slate-800">{filteredOutlets.length}</strong> Outlet
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-slate-700 px-2 tabular-nums">
              Hal {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
