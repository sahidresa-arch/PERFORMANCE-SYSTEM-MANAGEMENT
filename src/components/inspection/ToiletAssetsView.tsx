import React, { useMemo, useState, useEffect } from 'react';
import {
  Area,
  Outlet,
  ToiletAssetCategoryData,
  ToiletAssetRecord,
  ToiletAssetSideData,
} from '../../types';
import { StorageService, normalizeToiletBrandName } from '../../lib/storage';
import { resolveMigratedOutletId } from '../../lib/data/aparExtraOutlets';
import {
  Bath,
  Building2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Droplet,
  Droplets,
  Edit3,
  HardDrive,
  Lock,
  MapPin,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Wrench,
} from 'lucide-react';

interface ToiletAssetsViewProps {
  outlets: Outlet[];
  areas: Area[];
  toiletAssets: ToiletAssetRecord[];
  canEdit: boolean;
  isManagerOrCleaner: boolean;
  isAreaScoped: boolean;
  onEditSide: (outlet: Outlet, toiletType: 'Pria' | 'Wanita') => void;
  showDriveButton?: boolean;
  driveConfigured?: boolean;
  onOpenDriveSetup?: () => void;
  canManageOutlets?: boolean;
  hiddenOutletsCount?: number;
  onOpenManageOutlets?: () => void;
}

const getCategoryTotal = (cat?: ToiletAssetCategoryData): number => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return 0;
  return cat.items.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
};

const hasBidetVariant = (
  cat: ToiletAssetCategoryData | undefined,
  keyword: 'JET' | 'ECO'
): boolean => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return false;
  return cat.items.some((item) => String(item.variant || '').toUpperCase().includes(keyword));
};

const formatCategoryBrandsText = (cat?: ToiletAssetCategoryData): string => {
  if (!cat) return '-';
  if (cat.none || !Array.isArray(cat.items) || cat.items.length === 0) return '-';
  if (cat.items.length === 1) return normalizeToiletBrandName(cat.items[0].brand) || '-';
  return cat.items
    .map((it) => `${normalizeToiletBrandName(it.brand)} (${it.count})`)
    .join(', ');
};

const formatBidetTypesText = (cat?: ToiletAssetCategoryData): string => {
  if (!cat) return '-';
  if (cat.none || !Array.isArray(cat.items) || cat.items.length === 0) return '-';
  const unique = Array.from(
    new Set(cat.items.map((it) => String(it.variant || '').trim().toUpperCase()).filter(Boolean))
  );
  return unique.length > 0 ? unique.join(', ') : '-';
};

const sideMatchesSearch = (
  side: ToiletAssetSideData | undefined,
  q: string,
  includeUrinoir = true
): boolean => {
  if (!side) return false;
  const cats = includeUrinoir
    ? [side.closet, side.urinoir, side.wastafel, side.kran, side.bidet]
    : [side.closet, side.wastafel, side.kran, side.bidet];
  return cats.some(
    (c) =>
      c &&
      Array.isArray(c.items) &&
      c.items.some(
        (it) =>
          it.brand.toLowerCase().includes(q) ||
          String(it.variant || '')
            .toLowerCase()
            .includes(q)
      )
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
  showDriveButton = false,
  driveConfigured = false,
  onOpenDriveSetup,
  canManageOutlets = false,
  hiddenOutletsCount = 0,
  onOpenManageOutlets,
}) => {
  const [selectedAreaId, setSelectedAreaId] = useState<string>(() => {
    try {
      const jumpArea = sessionStorage.getItem('cinema_xxi_assets_jump_area');
      if (jumpArea !== null) {
        sessionStorage.removeItem('cinema_xxi_assets_jump_area');
        return jumpArea;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [statusFilter, setStatusFilter] = useState<'all' | 'complete' | 'partial' | 'empty'>('all');
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    try {
      const jumpSearch = sessionStorage.getItem('cinema_xxi_assets_jump_search');
      if (jumpSearch !== null) {
        sessionStorage.removeItem('cinema_xxi_assets_jump_search');
        return jumpSearch;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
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
      const priaOk = StorageService.isToiletAssetSideComplete(rec?.pria, 'Pria');
      const wanitaOk = StorageService.isToiletAssetSideComplete(rec?.wanita, 'Wanita');

      if (statusFilter === 'complete' && !(priaOk && wanitaOk)) return false;
      if (statusFilter === 'partial' && !((priaOk || wanitaOk) && !(priaOk && wanitaOk))) return false;
      if (statusFilter === 'empty' && (priaOk || wanitaOk)) return false;

      if (q) {
        const areaName = (areaNameById.get(o.areaId) || '').toLowerCase();
        const matchText =
          o.name.toLowerCase().includes(q) ||
          areaName.includes(q) ||
          sideMatchesSearch(rec?.pria, q, true) ||
          sideMatchesSearch(rec?.wanita, q, false);
        if (!matchText) return false;
      }

      return true;
    });
  }, [outlets, areas, selectedAreaId, statusFilter, searchQuery, assetByOutletId, areaNameById]);

  useEffect(() => {
    setPage(1);
  }, [selectedAreaId, statusFilter, searchQuery, pageSize]);

  const effectivePageSize = pageSize >= 9999 ? Math.max(1, filteredOutlets.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredOutlets.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * effectivePageSize;
  const paginatedOutlets = useMemo(
    () => filteredOutlets.slice(startIdx, startIdx + effectivePageSize),
    [filteredOutlets, startIdx, effectivePageSize]
  );

  // KPI & Footer Aggregates across filteredOutlets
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
    let kranPria = 0;
    let kranWanita = 0;
    let bidetOutletCount = 0;
    let jetWasherOutlets = 0;
    let ecoWasherOutlets = 0;

    filteredOutlets.forEach((o) => {
      const rec = assetByOutletId.get(resolveMigratedOutletId(o.id));
      const pOk = StorageService.isToiletAssetSideComplete(rec?.pria, 'Pria');
      const wOk = StorageService.isToiletAssetSideComplete(rec?.wanita, 'Wanita');
      if (pOk) priaFilledCount++;
      if (wOk) wanitaFilledCount++;
      if (pOk && wOk) completeOutlets++;

      if (rec?.pria) {
        closetPria += getCategoryTotal(rec.pria.closet);
        urinoirPria += getCategoryTotal(rec.pria.urinoir);
        wastafelPria += getCategoryTotal(rec.pria.wastafel);
        kranPria += getCategoryTotal(rec.pria.kran);
      }
      if (rec?.wanita) {
        closetWanita += getCategoryTotal(rec.wanita.closet);
        wastafelWanita += getCategoryTotal(rec.wanita.wastafel);
        kranWanita += getCategoryTotal(rec.wanita.kran);
      }

      const hasJet =
        hasBidetVariant(rec?.pria?.bidet, 'JET') || hasBidetVariant(rec?.wanita?.bidet, 'JET');
      const hasEco =
        hasBidetVariant(rec?.pria?.bidet, 'ECO') || hasBidetVariant(rec?.wanita?.bidet, 'ECO');
      if (hasJet || hasEco) bidetOutletCount++;
      if (hasJet) jetWasherOutlets++;
      if (hasEco) ecoWasherOutlets++;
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
      kranTotal: kranPria + kranWanita,
      kranPria,
      kranWanita,
      bidetOutletCount,
      jetWasherOutlets,
      ecoWasherOutlets,
    };
  }, [filteredOutlets, assetByOutletId]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const XLSXMod: any = await import('xlsx-js-style');
      const XLSX = XLSXMod.default || XLSXMod;

      // Exact 3-row grouped header matching the table design (17 cols: OUTLET + 9 PRIA + 7 WANITA)
      const headerRow1 = [
        'OUTLET',
        'TOILET PRIA',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'TOILET WANITA',
        '',
        '',
        '',
        '',
        '',
        '',
      ];
      const headerRow2 = [
        '',
        'URINOIR',
        '',
        'CLOSET',
        '',
        'BIDET',
        'WASTAFEL',
        '',
        'KRAN',
        '',
        'CLOSET',
        '',
        'BIDET',
        'WASTAFEL',
        '',
        'KRAN',
        '',
      ];
      const headerRow3 = [
        '',
        'TOTAL',
        'MERK',
        'TOTAL',
        'MERK',
        'JENIS',
        'TOTAL',
        'MERK',
        'TOTAL',
        'MERK',
        'TOTAL',
        'MERK',
        'JENIS',
        'TOTAL',
        'MERK',
        'TOTAL',
        'MERK',
      ];

      const bodyRows = filteredOutlets.map((o) => {
        const rec = assetByOutletId.get(resolveMigratedOutletId(o.id));
        const pUrinoir = rec?.pria?.urinoir;
        const pCloset = rec?.pria?.closet;
        const pBidet = rec?.pria?.bidet;
        const pWastafel = rec?.pria?.wastafel;
        const pKran = rec?.pria?.kran;
        const wCloset = rec?.wanita?.closet;
        const wBidet = rec?.wanita?.bidet;
        const wWastafel = rec?.wanita?.wastafel;
        const wKran = rec?.wanita?.kran;

        return [
          o.name,
          pUrinoir ? getCategoryTotal(pUrinoir) : '-',
          formatCategoryBrandsText(pUrinoir),
          pCloset ? getCategoryTotal(pCloset) : '-',
          formatCategoryBrandsText(pCloset),
          formatBidetTypesText(pBidet),
          pWastafel ? getCategoryTotal(pWastafel) : '-',
          formatCategoryBrandsText(pWastafel),
          pKran ? getCategoryTotal(pKran) : '-',
          formatCategoryBrandsText(pKran),
          wCloset ? getCategoryTotal(wCloset) : '-',
          formatCategoryBrandsText(wCloset),
          formatBidetTypesText(wBidet),
          wWastafel ? getCategoryTotal(wWastafel) : '-',
          formatCategoryBrandsText(wWastafel),
          wKran ? getCategoryTotal(wKran) : '-',
          formatCategoryBrandsText(wKran),
        ];
      });

      const totalRow = [
        `TOTAL (${filteredOutlets.length} Outlet)`,
        stats.urinoirPria,
        '',
        stats.closetPria,
        '',
        '',
        stats.wastafelPria,
        '',
        stats.kranPria,
        '',
        stats.closetWanita,
        '',
        '',
        stats.wastafelWanita,
        '',
        stats.kranWanita,
        '',
      ];

      const aoa = [headerRow1, headerRow2, headerRow3, ...bodyRows, totalRow];
      const ws = XLSX.utils.aoa_to_sheet(aoa);

      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 2, c: 0 } }, // OUTLET
        { s: { r: 0, c: 1 }, e: { r: 0, c: 9 } }, // TOILET PRIA (9 cols: c1..c9)
        { s: { r: 0, c: 10 }, e: { r: 0, c: 16 } }, // TOILET WANITA (7 cols: c10..c16)
        { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } }, // PRIA URINOIR
        { s: { r: 1, c: 3 }, e: { r: 1, c: 4 } }, // PRIA CLOSET
        { s: { r: 1, c: 6 }, e: { r: 1, c: 7 } }, // PRIA WASTAFEL
        { s: { r: 1, c: 8 }, e: { r: 1, c: 9 } }, // PRIA KRAN
        { s: { r: 1, c: 10 }, e: { r: 1, c: 11 } }, // WANITA CLOSET
        { s: { r: 1, c: 13 }, e: { r: 1, c: 14 } }, // WANITA WASTAFEL
        { s: { r: 1, c: 15 }, e: { r: 1, c: 16 } }, // WANITA KRAN
      ];

      const thinBorder = {
        top: { style: 'thin', color: { rgb: '94A3B8' } },
        bottom: { style: 'thin', color: { rgb: '94A3B8' } },
        left: { style: 'thin', color: { rgb: '94A3B8' } },
        right: { style: 'thin', color: { rgb: '94A3B8' } },
      };

      const headerStyle = (bgHex: string, fgHex = '0F172A') => ({
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: fgHex } },
        fill: { fgColor: { rgb: bgHex } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: {
          top: { style: 'medium', color: { rgb: '334155' } },
          bottom: { style: 'thin', color: { rgb: '334155' } },
          left: { style: 'thin', color: { rgb: '334155' } },
          right: { style: 'thin', color: { rgb: '334155' } },
        },
      });

      const totalCols = new Set([1, 3, 6, 8, 10, 13, 15]);

      for (let r = 0; r < aoa.length; r++) {
        for (let c = 0; c <= 16; c++) {
          const ref = XLSX.utils.encode_cell({ r, c });
          if (!ws[ref]) ws[ref] = { t: 's', v: '' };

          if (r <= 2) {
            const bg = c === 0 ? 'F1F5F9' : c <= 9 ? 'EFF6FF' : 'FFF1F2';
            const fg = c === 0 ? '0F172A' : c <= 9 ? '1E3A8A' : '881337';
            ws[ref].s = headerStyle(bg, fg);
          } else if (r === aoa.length - 1) {
            ws[ref].s = {
              font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
              fill: { fgColor: { rgb: 'FEF3C7' } },
              alignment: { horizontal: c === 0 ? 'left' : 'center', vertical: 'center' },
              border: thinBorder,
            };
          } else {
            const isTotalCol = totalCols.has(c);
            ws[ref].s = {
              font: {
                name: 'Calibri',
                sz: 10,
                bold: c === 0 || isTotalCol,
                color: { rgb: '1E293B' },
              },
              fill: { fgColor: { rgb: r % 2 === 0 ? 'FFFFFF' : 'F8FAFC' } },
              alignment: {
                horizontal: c === 0 ? 'left' : 'center',
                vertical: 'center',
                wrapText: true,
              },
              border: thinBorder,
            };
          }
        }
      }

      ws['!cols'] = [
        { wch: 30 }, // OUTLET
        { wch: 9 }, { wch: 22 }, // PRIA URINOIR
        { wch: 9 }, { wch: 22 }, // PRIA CLOSET
        { wch: 20 }, // PRIA BIDET (JENIS)
        { wch: 9 }, { wch: 22 }, // PRIA WASTAFEL
        { wch: 9 }, { wch: 22 }, // PRIA KRAN
        { wch: 9 }, { wch: 22 }, // WANITA CLOSET
        { wch: 20 }, // WANITA BIDET (JENIS)
        { wch: 9 }, { wch: 22 }, // WANITA WASTAFEL
        { wch: 9 }, { wch: 22 }, // WANITA KRAN
      ];
      ws['!rows'] = [{ hpt: 24 }, { hpt: 22 }, { hpt: 20 }];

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

  // Renders the 2-column pair: [TOTAL | MERK]
  const renderPairCells = (
    cat: ToiletAssetCategoryData | undefined,
    outlet: Outlet,
    toiletType: 'Pria' | 'Wanita',
    isGroupEnd = false
  ) => {
    const total = getCategoryTotal(cat);
    const hasItems = Boolean(
      cat && !cat.none && Array.isArray(cat.items) && cat.items.length > 0 && total > 0
    );
    const cellClickProps = canEdit
      ? {
          onClick: () => onEditSide(outlet, toiletType),
          title: `Klik untuk ${cat ? 'edit' : 'isi'} aset Toilet ${toiletType} (${outlet.name})`,
        }
      : {};

    return (
      <>
        {/* Col 1: TOTAL */}
        <td
          {...cellClickProps}
          className={`px-3 py-2.5 text-center border-b border-r border-slate-300 align-middle tabular-nums whitespace-nowrap ${
            canEdit ? 'cursor-pointer' : ''
          }`}
        >
          {!cat ? (
            <span className="text-xs font-medium text-slate-400">-</span>
          ) : (
            <span
              className={`text-xs font-extrabold ${
                total > 0 ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              {total}
            </span>
          )}
        </td>

        {/* Col 2: MERK */}
        <td
          {...cellClickProps}
          className={`px-3 py-2.5 text-center border-b align-middle ${
            isGroupEnd ? 'border-r-2 border-r-slate-400' : 'border-r border-r-slate-300'
          } border-b-slate-300 ${canEdit ? 'cursor-pointer' : ''}`}
        >
          {!hasItems ? (
            <span className="text-xs font-medium text-slate-400">-</span>
          ) : cat!.items.length === 1 ? (
            <span className="text-[11px] font-bold text-slate-800 uppercase">
              {normalizeToiletBrandName(cat!.items[0].brand)}
            </span>
          ) : (
            <div className="space-y-0.5 leading-tight">
              {cat!.items.map((item) => (
                <div
                  key={item.id || `${item.brand}_${item.count}`}
                  className="text-[11px] font-bold text-slate-800 uppercase whitespace-nowrap"
                >
                  {normalizeToiletBrandName(item.brand)}{' '}
                  <span className="text-slate-500 font-semibold tabular-nums">({item.count})</span>
                </div>
              ))}
            </div>
          )}
        </td>
      </>
    );
  };

  // Renders single JENIS column for BIDET
  const renderBidetTypeCell = (
    cat: ToiletAssetCategoryData | undefined,
    outlet: Outlet,
    toiletType: 'Pria' | 'Wanita'
  ) => {
    const variants =
      cat && !cat.none && Array.isArray(cat.items)
        ? Array.from(
            new Set(
              cat.items
                .map((it) => String(it.variant || '').trim().toUpperCase())
                .filter(Boolean)
            )
          )
        : [];
    const cellClickProps = canEdit
      ? {
          onClick: () => onEditSide(outlet, toiletType),
          title: `Klik untuk ${cat ? 'edit' : 'isi'} Jenis Bidet Toilet ${toiletType} (${outlet.name})`,
        }
      : {};

    return (
      <td
        {...cellClickProps}
        className={`px-2.5 py-2.5 text-center border-b border-r border-slate-300 align-middle ${
          canEdit ? 'cursor-pointer' : ''
        }`}
      >
        {variants.length === 0 ? (
          <span className="text-xs font-medium text-slate-400">-</span>
        ) : (
          <div className="flex flex-col items-center gap-1">
            {variants.map((variant) => {
              const isEco = variant.includes('ECO');
              return (
                <span
                  key={variant}
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase whitespace-nowrap border ${
                    isEco
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-sky-50 text-sky-800 border-sky-200'
                  }`}
                >
                  {variant}
                </span>
              );
            })}
          </div>
        )}
      </td>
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
            <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight">
              Data Aset Toilet Outlet
            </h2>
            <p className="text-xs text-purple-100 mt-1">
              Inventaris jumlah &amp; merk <strong>Closet</strong>, <strong>Urinoir</strong>,{' '}
              <strong>Wastafel</strong>, <strong>Kran</strong>, serta jenis{' '}
              <strong>Bidet (Jet Washer / Eco Washer)</strong> per outlet &middot; Toilet Pria
              &amp; Wanita terpisah
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto shrink-0">
          {!canEdit && (
            <div className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-white/10 border border-white/20 text-[11px] font-bold text-amber-100">
              <Lock className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
              <span>Mode Lihat Saja</span>
            </div>
          )}
          {showDriveButton && onOpenDriveSetup && (
            <button
              type="button"
              onClick={onOpenDriveSetup}
              title="Pengaturan Google Drive Pusat untuk Foto Inspeksi Toilet"
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-extrabold transition cursor-pointer flex items-center space-x-2 shadow-sm whitespace-nowrap shrink-0 ${
                driveConfigured
                  ? 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-950'
                  : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  driveConfigured ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                }`}
              />
              <HardDrive className="w-4 h-4 shrink-0" />
              <span>{driveConfigured ? 'GOOGLE DRIVE AKTIF' : 'SETUP GOOGLE DRIVE'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting || filteredOutlets.length === 0}
            className="px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-amber-300 text-slate-950 text-xs font-black uppercase tracking-wide flex items-center space-x-2 shadow-sm transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Mengunduh...' : 'Export Excel'}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs">
          <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block">
            Outlet Lengkap
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.completeOutlets}{' '}
            <span className="text-xs font-bold text-slate-400">/ {stats.totalOutlets}</span>
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Pria: <strong>{stats.priaFilledCount}</strong> &middot; Wanita:{' '}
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
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Pria: <strong>{stats.closetPria}</strong> &middot; Wanita:{' '}
            <strong>{stats.closetWanita}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-emerald-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider">
              Jenis Bidet Closet
            </span>
            <Sparkles className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.bidetOutletCount}{' '}
            <span className="text-xs font-bold text-slate-400">Outlet</span>
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Jet: <strong>{stats.jetWasherOutlets}</strong> &middot; Eco:{' '}
            <strong>{stats.ecoWasherOutlets}</strong>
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
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Khusus Toilet Pria: <strong>{stats.urinoirPria}</strong>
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
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Pria: <strong>{stats.wastafelPria}</strong> &middot; Wanita:{' '}
            <strong>{stats.wastafelWanita}</strong>
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-amber-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase text-amber-700 tracking-wider">
              Total Kran
            </span>
            <Wrench className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.kranTotal.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-1 tabular-nums">
            Pria: <strong>{stats.kranPria}</strong> &middot; Wanita:{' '}
            <strong>{stats.kranWanita}</strong>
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
            placeholder="Cari nama outlet, area, jenis bidet (Jet/Eco Washer), atau merk..."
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
          <option value={9999}>Semua ({filteredOutlets.length})</option>
        </select>

        {canManageOutlets && onOpenManageOutlets && (
          <button
            type="button"
            onClick={onOpenManageOutlets}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-purple-50 hover:border-purple-400 text-slate-700 hover:text-purple-900 text-xs font-extrabold transition cursor-pointer shadow-2xs whitespace-nowrap"
            title="Atur daftar outlet yang tampil di Dashboard Higienitas, Form Inspeksi & Data Aset Toilet"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Kelola Outlet</span>
            {hiddenOutletsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black">
                {hiddenOutletsCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Structured Spreadsheet Table */}
      {paginatedOutlets.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">Tidak ada outlet yang sesuai filter</p>
          <p className="text-xs text-slate-500">
            Coba ubah kata kunci pencarian atau filter status/area.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-slate-300 shadow-2xs overflow-hidden">
          {canEdit && (
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>
                Klik pada sel <strong>Toilet Pria</strong>, <strong>Toilet Wanita</strong>, atau tombol{' '}
                <strong>Edit</strong> di kolom Aksi untuk mengisi / memperbarui data aset.
              </span>
              <span className="font-semibold text-slate-500 tabular-nums">
                {filteredOutlets.length} Outlet
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                {/* Header Row 1: OUTLET | TOILET PRIA (9) | TOILET WANITA (7) | AKSI */}
                <tr className="text-[11px] font-black uppercase tracking-wider text-slate-900">
                  <th
                    rowSpan={3}
                    className="md:sticky md:left-0 md:z-20 bg-slate-100 px-3.5 py-3 text-left border-b-2 border-r-2 border-slate-400 min-w-[200px] w-[200px] align-middle"
                  >
                    OUTLET
                  </th>
                  <th
                    colSpan={9}
                    className="bg-blue-50 text-blue-950 px-3 py-2 text-center border-b border-r-2 border-slate-400"
                  >
                    TOILET PRIA
                  </th>
                  <th
                    colSpan={7}
                    className={`bg-rose-50 text-rose-950 px-3 py-2 text-center border-b ${
                      canEdit ? 'border-r-2' : ''
                    } border-slate-400`}
                  >
                    TOILET WANITA
                  </th>
                  {canEdit && (
                    <th
                      rowSpan={3}
                      className="bg-slate-100 px-3 py-3 text-center border-b-2 border-slate-400 min-w-[136px] align-middle whitespace-nowrap"
                    >
                      AKSI
                    </th>
                  )}
                </tr>

                {/* Header Row 2: URINOIR | CLOSET | BIDET (1) | WASTAFEL | KRAN (Pria) & CLOSET | BIDET (1) | WASTAFEL | KRAN (Wanita) */}
                <tr className="text-[10.5px] font-black uppercase tracking-wide text-slate-900">
                  <th
                    colSpan={2}
                    className="bg-blue-50/70 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    URINOIR
                  </th>
                  <th
                    colSpan={2}
                    className="bg-blue-50/70 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    CLOSET
                  </th>
                  <th
                    colSpan={1}
                    className="bg-emerald-50/80 text-emerald-950 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    BIDET
                  </th>
                  <th
                    colSpan={2}
                    className="bg-blue-50/70 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    WASTAFEL
                  </th>
                  <th
                    colSpan={2}
                    className="bg-blue-50/70 px-2 py-1.5 text-center border-b border-r-2 border-slate-400"
                  >
                    KRAN
                  </th>

                  <th
                    colSpan={2}
                    className="bg-rose-50/70 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    CLOSET
                  </th>
                  <th
                    colSpan={1}
                    className="bg-emerald-50/80 text-emerald-950 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    BIDET
                  </th>
                  <th
                    colSpan={2}
                    className="bg-rose-50/70 px-2 py-1.5 text-center border-b border-r border-slate-400"
                  >
                    WASTAFEL
                  </th>
                  <th
                    colSpan={2}
                    className={`bg-rose-50/70 px-2 py-1.5 text-center border-b ${
                      canEdit ? 'border-r-2' : ''
                    } border-slate-400`}
                  >
                    KRAN
                  </th>
                </tr>

                {/* Header Row 3: TOTAL | MERK pairs & single JENIS for BIDET */}
                <tr className="text-[10.5px] font-black uppercase tracking-wide text-slate-800">
                  {/* TOILET PRIA: URINOIR */}
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET PRIA: CLOSET */}
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET PRIA: BIDET (JENIS ONLY) */}
                  <th className="bg-emerald-50/50 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[115px]">
                    JENIS
                  </th>

                  {/* TOILET PRIA: WASTAFEL */}
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET PRIA: KRAN */}
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-blue-50/40 px-2.5 py-1.5 text-center border-b-2 border-r-2 border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET WANITA: CLOSET */}
                  <th className="bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET WANITA: BIDET (JENIS ONLY) */}
                  <th className="bg-emerald-50/50 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[115px]">
                    JENIS
                  </th>

                  {/* TOILET WANITA: WASTAFEL */}
                  <th className="bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th className="bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[105px]">
                    MERK
                  </th>

                  {/* TOILET WANITA: KRAN */}
                  <th className="bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 border-r border-slate-400 whitespace-nowrap min-w-[68px]">
                    TOTAL
                  </th>
                  <th
                    className={`bg-rose-50/40 px-2.5 py-1.5 text-center border-b-2 ${
                      canEdit ? 'border-r-2 border-slate-400' : 'border-b-slate-400'
                    } whitespace-nowrap min-w-[105px]`}
                  >
                    MERK
                  </th>
                </tr>
              </thead>

              <tbody>
                {paginatedOutlets.map((outlet, rowIndex) => {
                  const normId = resolveMigratedOutletId(outlet.id);
                  const rec = assetByOutletId.get(normId);
                  const areaName = areaNameById.get(outlet.areaId) || 'Belum Masuk Area';
                  const priaDone = StorageService.isToiletAssetSideComplete(rec?.pria);
                  const wanitaDone = StorageService.isToiletAssetSideComplete(rec?.wanita);
                  const rowBg = rowIndex % 2 === 0 ? 'bg-white' : 'bg-slate-50/60';

                  return (
                    <tr
                      key={outlet.id}
                      className={`${rowBg} hover:bg-amber-50/50 transition-colors`}
                    >
                      <td
                        className={`md:sticky md:left-0 md:z-10 ${rowBg} px-3.5 py-2.5 border-b border-r-2 border-b-slate-300 border-r-slate-400 align-middle`}
                      >
                        <div className="text-xs font-extrabold text-slate-900 uppercase leading-tight">
                          {outlet.name}
                        </div>
                        <div className="text-[10.5px] font-medium text-slate-500 mt-0.5">
                          {areaName}
                        </div>
                      </td>

                      {/* TOILET PRIA: URINOIR -> CLOSET -> BIDET (JENIS) -> WASTAFEL -> KRAN */}
                      {renderPairCells(rec?.pria?.urinoir, outlet, 'Pria', false)}
                      {renderPairCells(rec?.pria?.closet, outlet, 'Pria', false)}
                      {renderBidetTypeCell(rec?.pria?.bidet, outlet, 'Pria')}
                      {renderPairCells(rec?.pria?.wastafel, outlet, 'Pria', false)}
                      {renderPairCells(rec?.pria?.kran, outlet, 'Pria', true)}

                      {/* TOILET WANITA: CLOSET -> BIDET (JENIS) -> WASTAFEL -> KRAN */}
                      {renderPairCells(rec?.wanita?.closet, outlet, 'Wanita', false)}
                      {renderBidetTypeCell(rec?.wanita?.bidet, outlet, 'Wanita')}
                      {renderPairCells(rec?.wanita?.wastafel, outlet, 'Wanita', false)}
                      {renderPairCells(rec?.wanita?.kran, outlet, 'Wanita', canEdit)}

                      {canEdit && (
                        <td className="px-2.5 py-2 border-b border-slate-300 align-middle text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditSide(outlet, 'Pria')}
                              className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                                priaDone
                                  ? 'bg-white hover:bg-blue-50 text-blue-800 border border-blue-300'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-700'
                              }`}
                              title={`${priaDone ? 'Edit' : 'Isi'} Toilet Pria - ${outlet.name}`}
                            >
                              {priaDone ? (
                                <Edit3 className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              <span>Pria</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onEditSide(outlet, 'Wanita')}
                              className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                                wanitaDone
                                  ? 'bg-white hover:bg-rose-50 text-rose-800 border border-rose-300'
                                  : 'bg-rose-600 hover:bg-rose-700 text-white border border-rose-700'
                              }`}
                              title={`${wanitaDone ? 'Edit' : 'Isi'} Toilet Wanita - ${outlet.name}`}
                            >
                              {wanitaDone ? (
                                <Edit3 className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              <span>Wanita</span>
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>

              <tfoot>
                <tr className="bg-amber-50/90 text-slate-900 font-black text-xs border-t-2 border-slate-400">
                  <td className="md:sticky md:left-0 md:z-10 bg-amber-50 px-3.5 py-2.5 border-r-2 border-slate-400 uppercase tracking-wide">
                    Total ({filteredOutlets.length} Outlet)
                  </td>
                  {/* Pria Urinoir Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.urinoirPria.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Pria Closet Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.closetPria.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Pria Bidet JENIS */}
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Pria Wastafel Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.wastafelPria.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Pria Kran Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.kranPria.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r-2 border-slate-400" />

                  {/* Wanita Closet Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.closetWanita.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Wanita Bidet JENIS */}
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Wanita Wastafel Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.wastafelWanita.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 border-r border-slate-300" />
                  {/* Wanita Kran Total */}
                  <td className="px-3 py-2.5 text-center border-r border-slate-300 tabular-nums">
                    {stats.kranWanita.toLocaleString('id-ID')}
                  </td>
                  <td
                    className={`px-3 py-2.5 ${
                      canEdit ? 'border-r-2 border-slate-400' : ''
                    }`}
                  />
                  {canEdit && <td className="px-2.5 py-2.5" />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Pagination Footer */}
      {filteredOutlets.length > 0 && (
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 font-medium tabular-nums">
            Menampilkan{' '}
            <strong className="text-slate-800">{startIdx + 1}</strong> sampai{' '}
            <strong className="text-slate-800">
              {Math.min(startIdx + effectivePageSize, filteredOutlets.length)}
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
