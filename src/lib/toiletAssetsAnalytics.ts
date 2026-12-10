import {
  Area,
  Outlet,
  ToiletAssetCategoryData,
  ToiletAssetRecord,
  ToiletDamageHistoryRecord,
} from '../types';
import { StorageService } from './storage';
import { resolveMigratedOutletId } from './data/aparExtraOutlets';

export interface BrandCountItem {
  brand: string;
  count: number;
  pria: number;
  wanita: number;
}

export interface AreaAssetSummary {
  areaId: string;
  areaName: string;
  outletCount: number;
  completeOutlets: number;
  partialOutlets: number;
  emptyOutlets: number;
  closet: number;
  urinoir: number;
  wastafel: number;
  kran: number;
  priaUnits: number;
  wanitaUnits: number;
  totalUnits: number;
  completionRate: number;
}

export interface OutletAssetSummary {
  outletId: string;
  outletName: string;
  areaId: string;
  areaName: string;
  priaComplete: boolean;
  wanitaComplete: boolean;
  isComplete: boolean;
  closetPria: number;
  closetWanita: number;
  closetTotal: number;
  urinoirPria: number;
  urinoirWanita: number;
  urinoirTotal: number;
  wastafelPria: number;
  wastafelWanita: number;
  wastafelTotal: number;
  kranPria: number;
  kranWanita: number;
  kranTotal: number;
  priaUnits: number;
  wanitaUnits: number;
  totalUnits: number;
  bidetLabel: string;
  hasJet: boolean;
  hasEco: boolean;
}

export interface CategoryTotalsPair {
  pria: number;
  wanita: number;
  total: number;
}

export interface ToiletAssetAnalyticsResult {
  totalOutlets: number;
  completeOutlets: number;
  partialOutlets: number;
  emptyOutlets: number;
  priaFilledCount: number;
  wanitaFilledCount: number;
  completionRate: number;

  closet: CategoryTotalsPair;
  urinoir: CategoryTotalsPair;
  wastafel: CategoryTotalsPair;
  kran: CategoryTotalsPair;
  totalAllUnits: number;
  totalPriaUnits: number;
  totalWanitaUnits: number;

  bidet: {
    bothCount: number;
    jetOnlyOutlets: number;
    ecoOnlyOutlets: number;
    jetAndEcoOutlets: number;
    jetOutlets: number;
    ecoOutlets: number;
    noneOrEmptyOutlets: number;
    priaJetUnits: number;
    priaEcoUnits: number;
    wanitaJetUnits: number;
    wanitaEcoUnits: number;
  };

  brandsByCategory: {
    wastafel: BrandCountItem[];
    kran: BrandCountItem[];
    closet: BrandCountItem[];
    urinoir: BrandCountItem[];
    overall: BrandCountItem[];
  };

  areaSummaries: AreaAssetSummary[];
  outletSummaries: OutletAssetSummary[];
}

const getCategoryTotal = (cat?: ToiletAssetCategoryData): number => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return 0;
  return cat.items.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
};

const normalizeBrandLabel = (raw?: string): string => {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const upper = cleaned.toUpperCase();
  if (upper === 'TOTO') return 'TOTO';
  if (upper === 'AMSTAD' || upper === 'AMERICAN STANDARD' || upper === 'AMERIKAN STANDARD') {
    return 'American Standard';
  }
  if (upper === 'KOHLER') return 'Kohler';
  if (upper === 'INA' || upper === 'INAX') return 'INAX';
  if (upper === 'OULU') return 'Oulu';
  if (upper === 'WASSER') return 'Wasser';
  if (upper === 'GROHE') return 'Grohe';
  if (upper === 'ONDA') return 'Onda';
  if (upper === 'SAN-EI' || upper === 'SANEI') return 'San-Ei';
  if (upper === 'AER') return 'Aer';
  if (upper === 'PALOMA') return 'Paloma';
  if (upper === 'ROCA') return 'Roca';
  if (upper === 'TIDAL') return 'Tidal';
  if (upper === 'ICEPOL') return 'Icepol';
  if (upper === 'KIA') return 'KIA';
  if (upper === 'VONE') return 'Vone';
  if (upper === 'FIORENTINO') return 'Fiorentino';
  if (upper === 'SOLIGEN') return 'Soligen';
  if (upper === 'KRIS') return 'Kris';
  if (upper === 'GERMANY BRILLIANT') return 'Germany Brilliant';
  if (upper === 'ZEHN') return 'Zehn';
  if (upper === 'COTTO') return 'Cotto';
  if (upper === 'SLOAN') return 'Sloan';
  return cleaned
    .split(/\s+/)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
};

const addBrandCounts = (
  map: Map<string, BrandCountItem>,
  cat: ToiletAssetCategoryData | undefined,
  side: 'pria' | 'wanita'
) => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return;
  for (const item of cat.items) {
    const qty = Number(item.count) || 0;
    if (qty <= 0) continue;
    const label = normalizeBrandLabel(item.brand) || 'Lainnya';
    const existing = map.get(label) || { brand: label, count: 0, pria: 0, wanita: 0 };
    existing.count += qty;
    if (side === 'pria') existing.pria += qty;
    else existing.wanita += qty;
    map.set(label, existing);
  }
};

const hasBidetKeyword = (cat: ToiletAssetCategoryData | undefined, kw: 'JET' | 'ECO'): boolean => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return false;
  return cat.items.some((it) => String(it.variant || '').toUpperCase().includes(kw));
};

const sumBidetKeywordUnits = (cat: ToiletAssetCategoryData | undefined, kw: 'JET' | 'ECO'): number => {
  if (!cat || cat.none || !Array.isArray(cat.items)) return 0;
  return cat.items.reduce((acc, it) => {
    if (String(it.variant || '').toUpperCase().includes(kw)) {
      return acc + (Number(it.count) || 0);
    }
    return acc;
  }, 0);
};

const sortBrands = (map: Map<string, BrandCountItem>): BrandCountItem[] =>
  Array.from(map.values()).sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));

export function computeToiletAssetAnalytics(
  outlets: Outlet[],
  areas: Area[],
  toiletAssets: ToiletAssetRecord[]
): ToiletAssetAnalyticsResult {
  const areaNameById = new Map<string, string>();
  areas.forEach((a) => areaNameById.set(a.id, a.name));

  const assetByOutletId = new Map<string, ToiletAssetRecord>();
  toiletAssets.forEach((rec) => {
    if (rec && rec.outletId) {
      assetByOutletId.set(resolveMigratedOutletId(rec.outletId), rec);
    }
  });

  let completeOutlets = 0;
  let partialOutlets = 0;
  let emptyOutlets = 0;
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

  let jetOutlets = 0;
  let ecoOutlets = 0;
  let jetOnlyOutlets = 0;
  let ecoOnlyOutlets = 0;
  let jetAndEcoOutlets = 0;
  let noneOrEmptyOutlets = 0;
  let priaJetUnits = 0;
  let priaEcoUnits = 0;
  let wanitaJetUnits = 0;
  let wanitaEcoUnits = 0;

  const brandMaps = {
    wastafel: new Map<string, BrandCountItem>(),
    kran: new Map<string, BrandCountItem>(),
    closet: new Map<string, BrandCountItem>(),
    urinoir: new Map<string, BrandCountItem>(),
    overall: new Map<string, BrandCountItem>(),
  };

  const areaAccum = new Map<string, AreaAssetSummary>();
  const outletSummaries: OutletAssetSummary[] = [];

  for (const outlet of outlets) {
    const normId = resolveMigratedOutletId(outlet.id);
    const rec = assetByOutletId.get(normId);
    const priaOk = StorageService.isToiletAssetSideComplete(rec?.pria);
    const wanitaOk = StorageService.isToiletAssetSideComplete(rec?.wanita);
    const isComplete = priaOk && wanitaOk;
    const isPartial = (priaOk || wanitaOk) && !isComplete;

    if (priaOk) priaFilledCount++;
    if (wanitaOk) wanitaFilledCount++;
    if (isComplete) completeOutlets++;
    else if (isPartial) partialOutlets++;
    else emptyOutlets++;

    const cP = getCategoryTotal(rec?.pria?.closet);
    const cW = getCategoryTotal(rec?.wanita?.closet);
    const uP = getCategoryTotal(rec?.pria?.urinoir);
    const uW = getCategoryTotal(rec?.wanita?.urinoir);
    const wP = getCategoryTotal(rec?.pria?.wastafel);
    const wW = getCategoryTotal(rec?.wanita?.wastafel);
    const kP = getCategoryTotal(rec?.pria?.kran);
    const kW = getCategoryTotal(rec?.wanita?.kran);

    closetPria += cP;
    closetWanita += cW;
    urinoirPria += uP;
    urinoirWanita += uW;
    wastafelPria += wP;
    wastafelWanita += wW;
    kranPria += kP;
    kranWanita += kW;

    addBrandCounts(brandMaps.closet, rec?.pria?.closet, 'pria');
    addBrandCounts(brandMaps.closet, rec?.wanita?.closet, 'wanita');
    addBrandCounts(brandMaps.urinoir, rec?.pria?.urinoir, 'pria');
    addBrandCounts(brandMaps.urinoir, rec?.wanita?.urinoir, 'wanita');
    addBrandCounts(brandMaps.wastafel, rec?.pria?.wastafel, 'pria');
    addBrandCounts(brandMaps.wastafel, rec?.wanita?.wastafel, 'wanita');
    addBrandCounts(brandMaps.kran, rec?.pria?.kran, 'pria');
    addBrandCounts(brandMaps.kran, rec?.wanita?.kran, 'wanita');

    addBrandCounts(brandMaps.overall, rec?.pria?.closet, 'pria');
    addBrandCounts(brandMaps.overall, rec?.wanita?.closet, 'wanita');
    addBrandCounts(brandMaps.overall, rec?.pria?.urinoir, 'pria');
    addBrandCounts(brandMaps.overall, rec?.wanita?.urinoir, 'wanita');
    addBrandCounts(brandMaps.overall, rec?.pria?.wastafel, 'pria');
    addBrandCounts(brandMaps.overall, rec?.wanita?.wastafel, 'wanita');
    addBrandCounts(brandMaps.overall, rec?.pria?.kran, 'pria');
    addBrandCounts(brandMaps.overall, rec?.wanita?.kran, 'wanita');

    const hasJet =
      hasBidetKeyword(rec?.pria?.bidet, 'JET') || hasBidetKeyword(rec?.wanita?.bidet, 'JET');
    const hasEco =
      hasBidetKeyword(rec?.pria?.bidet, 'ECO') || hasBidetKeyword(rec?.wanita?.bidet, 'ECO');

    if (hasJet) jetOutlets++;
    if (hasEco) ecoOutlets++;
    if (hasJet && hasEco) jetAndEcoOutlets++;
    else if (hasJet) jetOnlyOutlets++;
    else if (hasEco) ecoOnlyOutlets++;
    else noneOrEmptyOutlets++;

    priaJetUnits += sumBidetKeywordUnits(rec?.pria?.bidet, 'JET');
    priaEcoUnits += sumBidetKeywordUnits(rec?.pria?.bidet, 'ECO');
    wanitaJetUnits += sumBidetKeywordUnits(rec?.wanita?.bidet, 'JET');
    wanitaEcoUnits += sumBidetKeywordUnits(rec?.wanita?.bidet, 'ECO');

    const bidetLabel =
      hasJet && hasEco
        ? 'Jet & Eco Washer'
        : hasJet
        ? 'Jet Washer'
        : hasEco
        ? 'Eco Washer'
        : '-';

    const pUnits = cP + uP + wP + kP;
    const wUnits = cW + uW + wW + kW;
    const totalUnits = pUnits + wUnits;

    const knownAreaName = outlet.areaId ? areaNameById.get(outlet.areaId) : undefined;
    const areaId = knownAreaName ? outlet.areaId : 'unassigned';
    const areaName = knownAreaName || 'Belum Masuk Area';

    outletSummaries.push({
      outletId: outlet.id,
      outletName: outlet.name,
      areaId,
      areaName,
      priaComplete: priaOk,
      wanitaComplete: wanitaOk,
      isComplete,
      closetPria: cP,
      closetWanita: cW,
      closetTotal: cP + cW,
      urinoirPria: uP,
      urinoirWanita: uW,
      urinoirTotal: uP + uW,
      wastafelPria: wP,
      wastafelWanita: wW,
      wastafelTotal: wP + wW,
      kranPria: kP,
      kranWanita: kW,
      kranTotal: kP + kW,
      priaUnits: pUnits,
      wanitaUnits: wUnits,
      totalUnits,
      bidetLabel,
      hasJet,
      hasEco,
    });

    const areaRow = areaAccum.get(areaId) || {
      areaId,
      areaName,
      outletCount: 0,
      completeOutlets: 0,
      partialOutlets: 0,
      emptyOutlets: 0,
      closet: 0,
      urinoir: 0,
      wastafel: 0,
      kran: 0,
      priaUnits: 0,
      wanitaUnits: 0,
      totalUnits: 0,
      completionRate: 0,
    };

    areaRow.outletCount += 1;
    if (isComplete) areaRow.completeOutlets += 1;
    else if (isPartial) areaRow.partialOutlets += 1;
    else areaRow.emptyOutlets += 1;
    areaRow.closet += cP + cW;
    areaRow.urinoir += uP + uW;
    areaRow.wastafel += wP + wW;
    areaRow.kran += kP + kW;
    areaRow.priaUnits += pUnits;
    areaRow.wanitaUnits += wUnits;
    areaRow.totalUnits += totalUnits;
    areaAccum.set(areaId, areaRow);
  }

  const areaSummaries = Array.from(areaAccum.values())
    .map((a) => ({
      ...a,
      completionRate: a.outletCount > 0 ? Math.round((a.completeOutlets / a.outletCount) * 100) : 0,
    }))
    .sort((a, b) => b.totalUnits - a.totalUnits || a.areaName.localeCompare(b.areaName));

  const totalOutlets = outlets.length;
  const totalPriaUnits = closetPria + urinoirPria + wastafelPria + kranPria;
  const totalWanitaUnits = closetWanita + urinoirWanita + wastafelWanita + kranWanita;

  return {
    totalOutlets,
    completeOutlets,
    partialOutlets,
    emptyOutlets,
    priaFilledCount,
    wanitaFilledCount,
    completionRate: totalOutlets > 0 ? Math.round((completeOutlets / totalOutlets) * 100) : 0,
    closet: { pria: closetPria, wanita: closetWanita, total: closetPria + closetWanita },
    urinoir: { pria: urinoirPria, wanita: urinoirWanita, total: urinoirPria + urinoirWanita },
    wastafel: { pria: wastafelPria, wanita: wastafelWanita, total: wastafelPria + wastafelWanita },
    kran: { pria: kranPria, wanita: kranWanita, total: kranPria + kranWanita },
    totalAllUnits: totalPriaUnits + totalWanitaUnits,
    totalPriaUnits,
    totalWanitaUnits,
    bidet: {
      bothCount: jetOutlets + ecoOutlets - jetAndEcoOutlets,
      jetOnlyOutlets,
      ecoOnlyOutlets,
      jetAndEcoOutlets,
      jetOutlets,
      ecoOutlets,
      noneOrEmptyOutlets,
      priaJetUnits,
      priaEcoUnits,
      wanitaJetUnits,
      wanitaEcoUnits,
    },
    brandsByCategory: {
      wastafel: sortBrands(brandMaps.wastafel),
      kran: sortBrands(brandMaps.kran),
      closet: sortBrands(brandMaps.closet),
      urinoir: sortBrands(brandMaps.urinoir),
      overall: sortBrands(brandMaps.overall),
    },
    areaSummaries,
    outletSummaries: outletSummaries.sort(
      (a, b) => b.totalUnits - a.totalUnits || a.outletName.localeCompare(b.outletName)
    ),
  };
}

export interface DamageItemStat {
  itemKey: string;
  itemLabel: string;
  totalCases: number;
  openCount: number;
  fixedCount: number;
  avgRepairDays: number;
  topBrand?: string;
}

export interface DamageBrandStat {
  brand: string;
  damageCount: number;
  openCount: number;
  fixedCount: number;
  installedUnits: number;
  failureRatePct: number;
  avgRepairDays: number;
  categories: string[];
}

export interface LongestOpenDamageItem {
  id: string;
  outletId: string;
  outletName: string;
  areaName: string;
  toiletType: 'Pria' | 'Wanita';
  itemLabel: string;
  brand?: string;
  startDate: string;
  ageDays: number;
}

export interface ToiletDamageAnalyticsResult {
  totalCases: number;
  openCases: number;
  fixedCases: number;
  avgRepairDays: number;
  avgOpenAgeDays: number;
  topDamagedItems: DamageItemStat[];
  topDamagedBrands: DamageBrandStat[];
  longestOpenCases: LongestOpenDamageItem[];
}

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function computeToiletDamageAnalytics(
  outlets: Outlet[],
  areas: Area[],
  assetAnalytics: ToiletAssetAnalyticsResult,
  damageHistory: ToiletDamageHistoryRecord[],
  referenceDate: string = getTodayIso()
): ToiletDamageAnalyticsResult {
  const outletById = new Map<string, Outlet>();
  outlets.forEach((o) => outletById.set(resolveMigratedOutletId(o.id), o));
  const areaNameById = new Map<string, string>();
  areas.forEach((a) => areaNameById.set(a.id, a.name));

  const scoped = damageHistory.filter((rec) =>
    outletById.has(resolveMigratedOutletId(rec.outletId))
  );

  let openCases = 0;
  let fixedCases = 0;
  let fixedDaysSum = 0;
  let openAgeSum = 0;

  const itemAccum = new Map<
    string,
    {
      itemKey: string;
      itemLabel: string;
      totalCases: number;
      openCount: number;
      fixedCount: number;
      fixedDaysSum: number;
      brandCounts: Map<string, number>;
    }
  >();

  const brandAccum = new Map<
    string,
    {
      brand: string;
      damageCount: number;
      openCount: number;
      fixedCount: number;
      fixedDaysSum: number;
      categories: Set<string>;
    }
  >();

  const longestOpenCases: LongestOpenDamageItem[] = [];

  for (const rec of scoped) {
    const normOutletId = resolveMigratedOutletId(rec.outletId);
    const outletObj = outletById.get(normOutletId);
    const outletName = outletObj?.name || rec.outletName || rec.outletId;
    const areaName =
      (outletObj?.areaId && areaNameById.get(outletObj.areaId)) || 'Belum Masuk Area';

    const isFixed = rec.status === 'FIXED';
    const repairDays = isFixed
      ? typeof rec.durationDays === 'number'
        ? rec.durationDays
        : StorageService.calcDateDiffDays(rec.startDate, rec.fixedDate || rec.startDate)
      : 0;
    const openAge = !isFixed
      ? StorageService.calcDateDiffDays(rec.startDate, referenceDate)
      : 0;

    if (isFixed) {
      fixedCases++;
      fixedDaysSum += repairDays;
    } else {
      openCases++;
      openAgeSum += openAge;
      longestOpenCases.push({
        id: rec.id,
        outletId: normOutletId,
        outletName,
        areaName,
        toiletType: rec.toiletType,
        itemLabel: rec.itemLabel,
        brand: rec.brand ? normalizeBrandLabel(rec.brand) : undefined,
        startDate: rec.startDate,
        ageDays: openAge,
      });
    }

    const itemKey = String(rec.itemKey || rec.itemLabel);
    const itemEntry = itemAccum.get(itemKey) || {
      itemKey,
      itemLabel: rec.itemLabel,
      totalCases: 0,
      openCount: 0,
      fixedCount: 0,
      fixedDaysSum: 0,
      brandCounts: new Map<string, number>(),
    };
    itemEntry.totalCases += 1;
    if (isFixed) {
      itemEntry.fixedCount += 1;
      itemEntry.fixedDaysSum += repairDays;
    } else {
      itemEntry.openCount += 1;
    }
    const normBrand = rec.brand && rec.brand.trim() ? normalizeBrandLabel(rec.brand) : '';
    if (normBrand && normBrand !== 'Tidak Diketahui') {
      itemEntry.brandCounts.set(normBrand, (itemEntry.brandCounts.get(normBrand) || 0) + 1);
    }
    itemAccum.set(itemKey, itemEntry);

    if (normBrand && normBrand !== 'Tidak Diketahui') {
      const bEntry = brandAccum.get(normBrand) || {
        brand: normBrand,
        damageCount: 0,
        openCount: 0,
        fixedCount: 0,
        fixedDaysSum: 0,
        categories: new Set<string>(),
      };
      bEntry.damageCount += 1;
      if (isFixed) {
        bEntry.fixedCount += 1;
        bEntry.fixedDaysSum += repairDays;
      } else {
        bEntry.openCount += 1;
      }
      bEntry.categories.add(rec.itemLabel);
      brandAccum.set(normBrand, bEntry);
    }
  }

  // Installed units per brand across Closet, Urinoir, and Wastafel (the 3 checklist-linked categories)
  const installedUnitsByBrand = new Map<string, number>();
  [
    ...assetAnalytics.brandsByCategory.closet,
    ...assetAnalytics.brandsByCategory.urinoir,
    ...assetAnalytics.brandsByCategory.wastafel,
  ].forEach((b) => {
    const label = normalizeBrandLabel(b.brand);
    installedUnitsByBrand.set(label, (installedUnitsByBrand.get(label) || 0) + b.count);
  });

  const topDamagedItems: DamageItemStat[] = Array.from(itemAccum.values())
    .map((it) => {
      const topBrandEntry = Array.from(it.brandCounts.entries()).sort(
        (a, b) => b[1] - a[1]
      )[0];
      return {
        itemKey: it.itemKey,
        itemLabel: it.itemLabel,
        totalCases: it.totalCases,
        openCount: it.openCount,
        fixedCount: it.fixedCount,
        avgRepairDays:
          it.fixedCount > 0 ? Number((it.fixedDaysSum / it.fixedCount).toFixed(1)) : 0,
        topBrand: topBrandEntry?.[0],
      };
    })
    .sort((a, b) => b.totalCases - a.totalCases || b.openCount - a.openCount || a.itemLabel.localeCompare(b.itemLabel));

  const topDamagedBrands: DamageBrandStat[] = Array.from(brandAccum.values())
    .map((b) => {
      const installedUnits = installedUnitsByBrand.get(b.brand) || 0;
      const failureRatePct =
        installedUnits > 0
          ? Number(((b.damageCount / installedUnits) * 100).toFixed(1))
          : 0;
      return {
        brand: b.brand,
        damageCount: b.damageCount,
        openCount: b.openCount,
        fixedCount: b.fixedCount,
        installedUnits,
        failureRatePct,
        avgRepairDays:
          b.fixedCount > 0 ? Number((b.fixedDaysSum / b.fixedCount).toFixed(1)) : 0,
        categories: Array.from(b.categories),
      };
    })
    .sort((a, b) => b.damageCount - a.damageCount || b.failureRatePct - a.failureRatePct || a.brand.localeCompare(b.brand));

  longestOpenCases.sort((a, b) => b.ageDays - a.ageDays || a.startDate.localeCompare(b.startDate));

  return {
    totalCases: scoped.length,
    openCases,
    fixedCases,
    avgRepairDays: fixedCases > 0 ? Number((fixedDaysSum / fixedCases).toFixed(1)) : 0,
    avgOpenAgeDays: openCases > 0 ? Number((openAgeSum / openCases).toFixed(1)) : 0,
    topDamagedItems,
    topDamagedBrands,
    longestOpenCases,
  };
}
