import React, { useState, useEffect } from 'react';
import {
  ToiletAssetBrandEntry,
  ToiletAssetCategoryData,
  ToiletAssetSideData,
} from '../../types';
import {
  Bath,
  Droplet,
  Droplets,
  Plus,
  Trash2,
  X,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  Building2,
  Wrench,
  AlertCircle,
} from 'lucide-react';

interface ToiletAssetModalProps {
  isOpen: boolean;
  mode: 'prompt' | 'edit';
  outletName: string;
  toiletType: 'Pria' | 'Wanita';
  showNumber?: number;
  hasPendingInspection?: boolean;
  initialData?: ToiletAssetSideData;
  onClose: () => void;
  onSave: (data: ToiletAssetSideData) => void;
}

const SANITARY_WARE_BRANDS = [
  'TOTO',
  'American Standard',
  'Kohler',
  'INAX',
  'Oulu',
  'Roca',
  'Tidal',
  'Icepol',
  'KIA',
  'Wasser',
  'Onda',
  'Grohe',
  'San-Ei',
  'Germany Brilliant',
  'Vone',
  'Aer',
  'Fiorentino',
  'Soligen',
  'Kris',
  'Paloma',
  'Zehn',
  'Cotto',
  'Sloan',
];

const FAUCET_BRANDS = [
  'Onda',
  'Wasser',
  'Grohe',
  'San-Ei',
  'TOTO',
  'Paloma',
  'Aer',
  'Germany Brilliant',
  'Fiorentino',
  'Soligen',
  'Kris',
  'American Standard',
  'Kohler',
  'Vone',
  'Roca',
  'Tidal',
  'Icepol',
  'INAX',
  'Oulu',
  'KIA',
  'Zehn',
  'Cotto',
  'Sloan',
];

const OTHER_BRAND_VALUE = '__OTHER__';

const BRAND_ALIAS_MAP: Record<string, string> = {
  TOTO: 'TOTO',
  AMSTAD: 'American Standard',
  'AMERICAN STANDARD': 'American Standard',
  'AMERIKAN STANDARD': 'American Standard',
  KOHLER: 'Kohler',
  INAX: 'INAX',
  INA: 'INAX',
  OULU: 'Oulu',
  ONDA: 'Onda',
  WASSER: 'Wasser',
  GROHE: 'Grohe',
  'SAN-EI': 'San-Ei',
  SANEI: 'San-Ei',
  FIORENTINO: 'Fiorentino',
  SOLIGEN: 'Soligen',
  VONE: 'Vone',
  AER: 'Aer',
  TIDAL: 'Tidal',
  ICEPOL: 'Icepol',
  ROCA: 'Roca',
  KRIS: 'Kris',
  'GERMANY BRILLIANT': 'Germany Brilliant',
  KIA: 'KIA',
  ZEHN: 'Zehn',
  PALOMA: 'Paloma',
  COTTO: 'Cotto',
  SLOAN: 'Sloan',
};

const KNOWN_BRAND_SET = new Set(SANITARY_WARE_BRANDS);

const canonicalizeBrandValue = (raw?: string): string => {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const upper = cleaned.toUpperCase();
  if (BRAND_ALIAS_MAP[upper]) return BRAND_ALIAS_MAP[upper];
  const matched = SANITARY_WARE_BRANDS.find((b) => b.toUpperCase() === upper);
  return matched || cleaned;
};

const getBrandsForCategory = (key: CategoryKey): string[] =>
  key === 'kran' ? FAUCET_BRANDS : SANITARY_WARE_BRANDS;

const BIDET_TYPE_OPTIONS = [
  { value: 'JET WASHER', label: 'Jet Washer (Semprotan Selang)' },
  { value: 'ECO WASHER', label: 'Eco Washer (Bidet Duduk / Mekanik)' },
];

const createEmptyRow = (): ToiletAssetBrandEntry => ({
  id: `brand_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  brand: '',
  count: 0,
  variant: '',
});

const normalizeCategoryState = (cat?: ToiletAssetCategoryData): ToiletAssetCategoryData => {
  if (!cat) {
    return {
      hasMultipleBrands: false,
      none: false,
      items: [createEmptyRow()],
    };
  }
  if (cat.none || !Array.isArray(cat.items) || cat.items.length === 0) {
    return {
      hasMultipleBrands: false,
      none: Boolean(cat.none),
      items: [createEmptyRow()],
    };
  }
  return {
    hasMultipleBrands: Boolean(cat.hasMultipleBrands || cat.items.length > 1),
    none: false,
    items: cat.items.map((it, idx) => ({
      id: it.id || `row_${idx}_${Date.now()}`,
      brand: canonicalizeBrandValue(it.brand),
      count: Number(it.count) || 0,
      variant: it.variant ? String(it.variant).toUpperCase() : '',
    })),
  };
};

type CategoryKey = 'closet' | 'urinoir' | 'wastafel' | 'kran' | 'bidet';

const CATEGORY_META: Array<{
  key: CategoryKey;
  number: string;
  label: string;
  question: string;
  noticeText?: string;
  icon: React.ReactNode;
  accentClass: string;
}> = [
  {
    key: 'closet',
    number: '1',
    label: 'Closet',
    question: 'Berapa jumlah Closet dan apa merk-nya?',
    icon: <Bath className="w-4 h-4 text-indigo-600" />,
    accentClass: 'border-indigo-200 bg-indigo-50/40',
  },
  {
    key: 'urinoir',
    number: '2',
    label: 'Urinoir',
    question: 'Berapa jumlah Urinoir dan apa merk-nya?',
    icon: <Droplet className="w-4 h-4 text-teal-600" />,
    accentClass: 'border-teal-200 bg-teal-50/40',
  },
  {
    key: 'wastafel',
    number: '3',
    label: 'Wastafel',
    question: 'Berapa jumlah Wastafel dan apa merk-nya?',
    icon: <Droplets className="w-4 h-4 text-sky-600" />,
    accentClass: 'border-sky-200 bg-sky-50/40',
  },
  {
    key: 'kran',
    number: '4',
    label: 'Kran',
    question: 'Berapa jumlah Kran Air dan apa merk-nya?',
    noticeText:
      'Pertanyaan Wajib Aset Kran (Toilet Pria & Wanita): Hitung seluruh unit kran air yang terpasang (kran wastafel, kran tembok/wudhu/jet shower) beserta merk-nya.',
    icon: <Wrench className="w-4 h-4 text-amber-600" />,
    accentClass: 'border-amber-300 bg-amber-50/50',
  },
  {
    key: 'bidet',
    number: '5',
    label: 'Bidet Closet',
    question: 'Apa jenis Bidet di Closet? (Jet Washer / Eco Washer)',
    noticeText:
      'Pertanyaan Wajib Bidet Closet (Toilet Pria & Wanita): Cukup pilih jenis bidet yang terpasang pada closet (Jet Washer atau Eco Washer). Jika terdapat keduanya, centang "Lebih dari 1 jenis".',
    icon: <Sparkles className="w-4 h-4 text-emerald-600" />,
    accentClass: 'border-emerald-300 bg-emerald-50/50',
  },
];

const isSavedCategoryComplete = (
  cat?: ToiletAssetCategoryData,
  isBidet = false
): boolean => {
  if (!cat) return false;
  if (cat.none) return true;
  if (!Array.isArray(cat.items) || cat.items.length === 0) return false;
  if (isBidet) {
    return cat.items.every((item) => Boolean(item && String(item.variant || '').trim()));
  }
  return cat.items.every(
    (item) => Boolean(item && String(item.brand || '').trim() && Number(item.count) > 0)
  );
};

export const ToiletAssetModal: React.FC<ToiletAssetModalProps> = ({
  isOpen,
  mode,
  outletName,
  toiletType,
  showNumber = 1,
  hasPendingInspection = false,
  initialData,
  onClose,
  onSave,
}) => {
  const [closet, setCloset] = useState<ToiletAssetCategoryData>(() =>
    normalizeCategoryState(initialData?.closet)
  );
  const [urinoir, setUrinoir] = useState<ToiletAssetCategoryData>(() =>
    normalizeCategoryState(initialData?.urinoir)
  );
  const [wastafel, setWastafel] = useState<ToiletAssetCategoryData>(() =>
    normalizeCategoryState(initialData?.wastafel)
  );
  const [kran, setKran] = useState<ToiletAssetCategoryData>(() =>
    normalizeCategoryState(initialData?.kran)
  );
  const [bidet, setBidet] = useState<ToiletAssetCategoryData>(() =>
    normalizeCategoryState(initialData?.bidet)
  );
  const [customBrandRows, setCustomBrandRows] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      const nextCloset = normalizeCategoryState(initialData?.closet);
      const nextUrinoir = normalizeCategoryState(initialData?.urinoir);
      const nextWastafel = normalizeCategoryState(initialData?.wastafel);
      const nextKran = normalizeCategoryState(initialData?.kran);
      const nextBidet = normalizeCategoryState(initialData?.bidet);

      setCloset(nextCloset);
      setUrinoir(nextUrinoir);
      setWastafel(nextWastafel);
      setKran(nextKran);
      setBidet(nextBidet);

      const customMap: Record<string, boolean> = {};
      [nextCloset, ...(toiletType === 'Pria' ? [nextUrinoir] : []), nextWastafel, nextKran].forEach((cat) => {
        cat.items.forEach((it) => {
          if (it.brand && !KNOWN_BRAND_SET.has(it.brand)) {
            customMap[it.id] = true;
          }
        });
      });
      setCustomBrandRows(customMap);
      setErrorMsg('');
    }
  }, [isOpen, initialData, outletName, toiletType]);

  if (!isOpen) return null;

  const getCatState = (key: CategoryKey): ToiletAssetCategoryData => {
    if (key === 'closet') return closet;
    if (key === 'urinoir') return urinoir;
    if (key === 'wastafel') return wastafel;
    if (key === 'kran') return kran;
    return bidet;
  };

  const setCatState = (
    key: CategoryKey,
    updater: (prev: ToiletAssetCategoryData) => ToiletAssetCategoryData
  ) => {
    if (key === 'closet') setCloset(updater);
    else if (key === 'urinoir') setUrinoir(updater);
    else if (key === 'wastafel') setWastafel(updater);
    else if (key === 'kran') setKran(updater);
    else setBidet(updater);
  };

  const activeCategories = (
    toiletType === 'Wanita'
      ? CATEGORY_META.filter((catMeta) => catMeta.key !== 'urinoir')
      : CATEGORY_META
  ).map((catMeta, idx) => ({
    ...catMeta,
    number: String(idx + 1),
  }));

  const alreadyFilledCategories = activeCategories.filter((catMeta) =>
    isSavedCategoryComplete(initialData?.[catMeta.key], catMeta.key === 'bidet')
  );
  const missingCategories = activeCategories.filter(
    (catMeta) => !isSavedCategoryComplete(initialData?.[catMeta.key], catMeta.key === 'bidet')
  );
  const visibleCategories =
    mode === 'prompt' && missingCategories.length > 0 ? missingCategories : activeCategories;

  const handleToggleNone = (key: CategoryKey) => {
    setCatState(key, (prev) => {
      const nextNone = !prev.none;
      return {
        ...prev,
        none: nextNone,
        hasMultipleBrands: nextNone ? false : prev.hasMultipleBrands,
        items: prev.items.length > 0 ? prev.items : [createEmptyRow()],
      };
    });
    setErrorMsg('');
  };

  const handleToggleMultiple = (key: CategoryKey) => {
    setCatState(key, (prev) => {
      const nextMulti = !prev.hasMultipleBrands;
      let nextItems = prev.items.length > 0 ? [...prev.items] : [createEmptyRow()];
      if (nextMulti && nextItems.length < 2) {
        nextItems.push(createEmptyRow());
      } else if (!nextMulti && nextItems.length > 1) {
        nextItems = [nextItems[0]];
      }
      return {
        none: false,
        hasMultipleBrands: nextMulti,
        items: nextItems,
      };
    });
    setErrorMsg('');
  };

  const handleAddBrandRow = (key: CategoryKey) => {
    setCatState(key, (prev) => ({
      ...prev,
      none: false,
      hasMultipleBrands: true,
      items: [...prev.items, createEmptyRow()],
    }));
  };

  const handleRemoveBrandRow = (key: CategoryKey, rowId: string) => {
    setCatState(key, (prev) => {
      const filtered = prev.items.filter((r) => r.id !== rowId);
      const minRows = prev.hasMultipleBrands ? 2 : 1;
      if (filtered.length < minRows) return prev;
      return {
        ...prev,
        items: filtered,
      };
    });
  };

  const handleSelectBrandOption = (
    key: CategoryKey,
    rowId: string,
    selectedValue: string
  ) => {
    if (selectedValue === OTHER_BRAND_VALUE) {
      setCustomBrandRows((prev) => ({ ...prev, [rowId]: true }));
      setCatState(key, (prev) => ({
        ...prev,
        none: false,
        items: prev.items.map((item) => {
          if (item.id !== rowId) return item;
          const keepExistingCustom =
            item.brand && !KNOWN_BRAND_SET.has(item.brand) ? item.brand : '';
          return { ...item, brand: keepExistingCustom };
        }),
      }));
      setErrorMsg('');
      return;
    }

    setCustomBrandRows((prev) => {
      if (!prev[rowId]) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    handleUpdateRow(key, rowId, 'brand', selectedValue);
  };

  const handleUpdateRow = (
    key: CategoryKey,
    rowId: string,
    field: 'brand' | 'count' | 'variant',
    value: string
  ) => {
    setCatState(key, (prev) => ({
      ...prev,
      none: false,
      items: prev.items.map((item) => {
        if (item.id !== rowId) return item;
        if (field === 'brand') {
          return { ...item, brand: value };
        }
        if (field === 'variant') {
          return { ...item, variant: value };
        }
        const parsed = parseInt(value.replace(/\D/g, ''), 10);
        return { ...item, count: Number.isNaN(parsed) ? 0 : Math.max(0, parsed) };
      }),
    }));
    setErrorMsg('');
  };

  const validateCategory = (
    key: CategoryKey,
    label: string,
    cat: ToiletAssetCategoryData
  ): string | null => {
    if (cat.none) return null;
    const isBidet = key === 'bidet';
    const rows = cat.items || [];

    if (isBidet) {
      if (cat.hasMultipleBrands) {
        if (rows.length < 2) {
          return `Pada pertanyaan ${label} ("Lebih dari 1 jenis"), wajib memilih minimal 2 jenis bidet.`;
        }
        const picked = new Set<string>();
        for (let i = 0; i < rows.length; i++) {
          const v = String(rows[i].variant || '').trim().toUpperCase();
          if (!v) {
            return `Jenis Bidet (Jet Washer / Eco Washer) pada ${label} baris ke-${i + 1} belum dipilih.`;
          }
          if (picked.has(v)) {
            return `Jenis Bidet "${v}" sudah dipilih pada baris lain. Pilih jenis yang berbeda atau matikan "Lebih dari 1 jenis".`;
          }
          picked.add(v);
        }
        return null;
      }

      const first = rows[0];
      if (!first || !String(first.variant || '').trim()) {
        return `Mohon pilih jenis ${label} (Jet Washer atau Eco Washer) — atau centang "Tidak ada (0)" jika tidak tersedia.`;
      }
      return null;
    }

    if (cat.hasMultipleBrands) {
      if (rows.length < 2) {
        return `Pada pertanyaan ${label} ("Lebih dari 1 merk"), wajib mengisi minimal 2 merk berbeda beserta jumlahnya.`;
      }
      const pickedBrands = new Set<string>();
      for (let i = 0; i < rows.length; i++) {
        const cleanBrand = rows[i].brand.trim();
        if (!cleanBrand) {
          return `Nama merk ${label} baris ke-${i + 1} belum dipilih/diisi.`;
        }
        const normBrand = canonicalizeBrandValue(cleanBrand).toUpperCase();
        if (pickedBrands.has(normBrand)) {
          return `Merk "${cleanBrand}" pada ${label} dipilih lebih dari 1 kali. Pilih merk yang berbeda atau matikan "Lebih dari 1 merk".`;
        }
        pickedBrands.add(normBrand);
        if (!rows[i].count || rows[i].count <= 0) {
          return `Jumlah unit ${label} untuk merk "${cleanBrand}" wajib lebih dari 0.`;
        }
      }
      return null;
    }

    const first = rows[0];
    if (!first || !first.brand.trim()) {
      return `Mohon pilih merk ${label} (atau centang "Tidak ada (0)" jika tidak tersedia).`;
    }
    if (!first.count || first.count <= 0) {
      return `Mohon isi jumlah unit ${label} minimal 1 (atau centang "Tidak ada (0)").`;
    }
    return null;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const errs = visibleCategories
      .map((catMeta) =>
        validateCategory(
          catMeta.key,
          `${catMeta.number}. ${catMeta.label}`,
          getCatState(catMeta.key)
        )
      )
      .filter(Boolean) as string[];

    if (errs.length > 0) {
      setErrorMsg(errs[0]);
      return;
    }

    const prepareCategory = (
      key: CategoryKey,
      cat: ToiletAssetCategoryData
    ): ToiletAssetCategoryData => {
      if (cat.none) {
        return { hasMultipleBrands: false, none: true, items: [] };
      }
      if (key === 'bidet') {
        const seen = new Set<string>();
        const cleanBidet = cat.items
          .map((it) => ({
            id: it.id,
            brand: '',
            count: 0,
            variant: String(it.variant || '').trim().toUpperCase(),
          }))
          .filter((it) => {
            if (!it.variant || seen.has(it.variant)) return false;
            seen.add(it.variant);
            return true;
          });
        return {
          hasMultipleBrands: Boolean(cat.hasMultipleBrands || cleanBidet.length > 1),
          none: cleanBidet.length === 0,
          items: cleanBidet,
        };
      }
      const cleanItems = cat.items
        .map((it) => ({
          id: it.id,
          brand: it.brand.trim().toUpperCase(),
          count: Math.max(0, Math.round(Number(it.count) || 0)),
        }))
        .filter((it) => it.brand && it.count > 0);
      return {
        hasMultipleBrands: Boolean(cat.hasMultipleBrands || cleanItems.length > 1),
        none: cleanItems.length === 0,
        items: cleanItems,
      };
    };

    const resolveSavedCategory = (key: CategoryKey): ToiletAssetCategoryData => {
      const existingSaved = initialData?.[key];
      if (
        mode === 'prompt' &&
        existingSaved &&
        isSavedCategoryComplete(existingSaved, key === 'bidet')
      ) {
        return prepareCategory(key, normalizeCategoryState(existingSaved));
      }
      return prepareCategory(key, getCatState(key));
    };

    onSave({
      closet: resolveSavedCategory('closet'),
      ...(toiletType === 'Pria' ? { urinoir: resolveSavedCategory('urinoir') } : {}),
      wastafel: resolveSavedCategory('wastafel'),
      kran: resolveSavedCategory('kran'),
      bidet: resolveSavedCategory('bidet'),
    });
  };

  const isPartialPrompt =
    mode === 'prompt' && alreadyFilledCategories.length > 0 && missingCategories.length > 0;
  const missingNamesText = visibleCategories.map((c) => `${c.number}. ${c.label}`).join(', ');
  const filledNamesText = alreadyFilledCategories.map((c) => c.label).join(', ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-amber-200 shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-4 sm:px-6 sm:py-5 bg-gradient-to-r from-[#3D1A5E] via-[#581c87] to-[#4c1d95] text-white flex items-start justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="p-2.5 rounded-2xl bg-white/15 border border-white/20 shrink-0">
              <Sparkles className="w-5 h-5 text-[#FACC15]" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-base sm:text-lg font-black uppercase tracking-tight">
                  {mode === 'prompt'
                    ? hasPendingInspection
                      ? `Pendataan Wajib Aset Toilet (Show ${showNumber})`
                      : 'Pendataan Wajib Aset Toilet'
                    : 'Revisi Data Aset Toilet'}
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                    toiletType === 'Pria'
                      ? 'bg-blue-500/25 border-blue-300/60 text-blue-100'
                      : 'bg-rose-500/25 border-rose-300/60 text-rose-100'
                  }`}
                >
                  {toiletType === 'Pria' ? '🚹 TOILET PRIA' : '🚺 TOILET WANITA'}
                </span>
              </div>
              <p className="text-xs text-purple-100 mt-1 flex items-center space-x-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                <span className="font-bold">{outletName}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-purple-100 hover:text-white transition cursor-pointer shrink-0"
            title="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {mode === 'prompt' ? (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs leading-relaxed space-y-1.5">
              <p className="font-extrabold text-amber-900 uppercase text-[11px]">
                {isPartialPrompt
                  ? `Cukup Lengkapi Data Yang Belum Diisi (${visibleCategories.length} Pertanyaan)`
                  : hasPendingInspection
                  ? `Cukup Diisi 1 Kali Sebelum Kirim Show ${showNumber}`
                  : 'Wajib Diisi Untuk Outlet Ini (Jika Belum, Form Ceklis Tidak Bisa Disubmit)'}
              </p>
              <p className="font-medium">
                {isPartialPrompt ? (
                  <>
                    Data sebelumnya untuk <strong>Toilet {toiletType}</strong> ({filledNamesText})
                    sudah tersimpan dan <strong>tidak diulang lagi</strong>. Mohon lengkapi hanya{' '}
                    <strong>{missingNamesText}</strong> lalu simpan untuk melanjutkan ceklis.
                  </>
                ) : (
                  <>
                    Jawab {toiletType === 'Pria' ? '5' : '4'} pertanyaan aset sanitasi (
                    <strong>Closet</strong>,{' '}
                    {toiletType === 'Pria' && (
                      <>
                        <strong>Urinoir</strong>,{' '}
                      </>
                    )}
                    <strong>Wastafel</strong>, <strong>Kran</strong>, dan{' '}
                    <strong>Jenis Bidet Closet</strong>) untuk <strong>Toilet {toiletType}</strong> di
                    outlet ini. Data akan tersimpan ke menu <strong>Data Aset Toilet</strong>.
                  </>
                )}
              </p>
              {isPartialPrompt && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {alreadyFilledCategories.map((c) => (
                    <span
                      key={c.key}
                      className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-bold"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                      <span>{c.label} (Sudah Terisi)</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200 text-purple-950 text-xs font-medium">
              Perbarui data <strong>Closet</strong>,{' '}
              {toiletType === 'Pria' && (
                <>
                  <strong>Urinoir</strong>,{' '}
                </>
              )}
              <strong>Wastafel</strong>, <strong>Kran</strong>, dan <strong>Jenis Bidet Closet</strong>{' '}
              untuk <strong>Toilet {toiletType}</strong> pada outlet <strong>{outletName}</strong>.
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-4">
            {visibleCategories.map((catMeta) => {
              const state = getCatState(catMeta.key);
              const isBidet = catMeta.key === 'bidet';
              const isNewMissing =
                (catMeta.key === 'kran' && !initialData?.kran) ||
                (catMeta.key === 'bidet' && !initialData?.bidet);
              const totalUnits = state.none
                ? 0
                : state.items.reduce((acc, it) => acc + (Number(it.count) || 0), 0);
              const bidetVariantsSummary = isBidet
                ? state.items
                    .map((it) => String(it.variant || '').trim())
                    .filter(Boolean)
                    .join(', ')
                : '';
              const visibleRows = state.hasMultipleBrands
                ? state.items
                : [state.items[0] || createEmptyRow()];

              return (
                <div
                  key={catMeta.key}
                  className={`p-4 rounded-2xl border transition ${catMeta.accentClass}`}
                >
                  {/* Question Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                    <div className="flex items-center space-x-2.5">
                      <span className="p-2 rounded-xl bg-white border border-slate-200 shadow-2xs shrink-0">
                        {catMeta.icon}
                      </span>
                      <div>
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="text-[11px] font-black uppercase text-slate-900">
                            {catMeta.number}. {catMeta.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white border border-slate-200 text-slate-700 tabular-nums">
                            {state.none
                              ? isBidet
                                ? 'Tidak ada bidet'
                                : '0 unit (Tidak ada)'
                              : isBidet
                              ? bidetVariantsSummary || 'Belum dipilih'
                              : `Total: ${totalUnits} unit`}
                          </span>
                          {isNewMissing && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase text-white ${
                                catMeta.key === 'bidet' ? 'bg-emerald-600' : 'bg-amber-500'
                              }`}
                            >
                              Baru • Wajib Diisi
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-slate-700 mt-0.5">
                          {catMeta.question}
                        </p>
                      </div>
                    </div>

                    {/* Controls: Lebih dari 1 merk/jenis & Tidak ada */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-purple-400 text-[11px] font-bold text-slate-800 cursor-pointer select-none shadow-2xs">
                        <input
                          type="checkbox"
                          checked={state.hasMultipleBrands && !state.none}
                          onChange={() => handleToggleMultiple(catMeta.key)}
                          className="rounded border-slate-300 text-purple-700 focus:ring-purple-500 cursor-pointer"
                        />
                        <span>{isBidet ? 'Lebih dari 1 jenis' : 'Lebih dari 1 merk'}</span>
                      </label>

                      <label className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 text-[11px] font-bold text-slate-600 cursor-pointer select-none shadow-2xs">
                        <input
                          type="checkbox"
                          checked={Boolean(state.none)}
                          onChange={() => handleToggleNone(catMeta.key)}
                          className="rounded border-slate-300 text-slate-700 focus:ring-slate-500 cursor-pointer"
                        />
                        <span>Tidak ada (0)</span>
                      </label>
                    </div>
                  </div>

                  {/* Optional Question Notice (Kran / Bidet) */}
                  {catMeta.noticeText && (
                    <div
                      className={`mb-3 px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-start space-x-2 ${
                        catMeta.key === 'bidet'
                          ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                          : 'bg-amber-100/80 border-amber-300 text-amber-950'
                      }`}
                    >
                      <AlertCircle
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          catMeta.key === 'bidet' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      />
                      <span>{catMeta.noticeText}</span>
                    </div>
                  )}

                  {/* Rows: Jenis-only for Bidet OR Brand + Count for other categories */}
                  {state.none ? (
                    <div className="px-3.5 py-2.5 rounded-xl bg-white/80 border border-dashed border-slate-300 text-[11px] font-semibold text-slate-500">
                      Ditandai <strong>Tidak ada {catMeta.label}</strong> untuk Toilet{' '}
                      {toiletType} outlet ini.
                    </div>
                  ) : isBidet ? (
                    <div className="space-y-2">
                      {visibleRows.map((row, idx) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200/90 shadow-2xs"
                        >
                          <div
                            className={
                              state.hasMultipleBrands && visibleRows.length > 2
                                ? 'col-span-10 sm:col-span-11'
                                : 'col-span-12'
                            }
                          >
                            <label className="text-[10px] font-extrabold text-slate-500 uppercase block mb-1">
                              {state.hasMultipleBrands
                                ? `Jenis Bidet Ke-${idx + 1}`
                                : 'Jenis Bidet Closet'}
                            </label>
                            <select
                              value={row.variant || ''}
                              onChange={(e) =>
                                handleUpdateRow(catMeta.key, row.id, 'variant', e.target.value)
                              }
                              className="w-full text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                            >
                              <option value="">- Pilih Jenis Bidet (Jet Washer / Eco Washer) -</option>
                              {BIDET_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {state.hasMultipleBrands && visibleRows.length > 2 && (
                            <div className="col-span-2 sm:col-span-1 flex justify-end pt-4">
                              <button
                                type="button"
                                onClick={() => handleRemoveBrandRow(catMeta.key, row.id)}
                                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Hapus baris ini"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}

                      {state.hasMultipleBrands && visibleRows.length < BIDET_TYPE_OPTIONS.length && (
                        <button
                          type="button"
                          onClick={() => handleAddBrandRow(catMeta.key)}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-dashed border-emerald-300 text-emerald-800 text-[11px] font-extrabold transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah Jenis Lain</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleRows.map((row, idx) => {
                        const isCustomBrand = Boolean(
                          customBrandRows[row.id] || (row.brand && !KNOWN_BRAND_SET.has(row.brand))
                        );
                        const selectBrandValue = isCustomBrand
                          ? OTHER_BRAND_VALUE
                          : KNOWN_BRAND_SET.has(row.brand)
                          ? row.brand
                          : '';
                        const categoryBrandOptions = getBrandsForCategory(catMeta.key);
                        const usedOtherRowBrands = new Set(
                          visibleRows
                            .filter((r) => r.id !== row.id && r.brand.trim())
                            .map((r) => canonicalizeBrandValue(r.brand).toUpperCase())
                        );

                        return (
                          <div
                            key={row.id}
                            className="grid grid-cols-12 gap-2 items-start bg-white p-2.5 rounded-xl border border-slate-200/90 shadow-2xs"
                          >
                            <div className="col-span-7 sm:col-span-7 space-y-1.5">
                              <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                                {state.hasMultipleBrands
                                  ? `Merk Ke-${idx + 1}`
                                  : `Merk ${catMeta.label}`}
                              </label>
                              <select
                                value={selectBrandValue}
                                onChange={(e) =>
                                  handleSelectBrandOption(catMeta.key, row.id, e.target.value)
                                }
                                className="w-full text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 cursor-pointer"
                              >
                                <option value="">- Pilih Merk {catMeta.label} -</option>
                                {categoryBrandOptions.map((brandOption) => {
                                  const alreadyPicked =
                                    state.hasMultipleBrands &&
                                    usedOtherRowBrands.has(brandOption.toUpperCase());
                                  return (
                                    <option
                                      key={brandOption}
                                      value={brandOption}
                                      disabled={alreadyPicked}
                                    >
                                      {brandOption}
                                      {alreadyPicked ? ' (Sudah dipilih)' : ''}
                                    </option>
                                  );
                                })}
                                <option value={OTHER_BRAND_VALUE}>
                                  Lainnya (Ketik Manual)
                                </option>
                              </select>

                              {isCustomBrand && (
                                <input
                                  type="text"
                                  value={row.brand}
                                  onChange={(e) =>
                                    handleUpdateRow(catMeta.key, row.id, 'brand', e.target.value)
                                  }
                                  placeholder={`Ketik merk ${catMeta.label} lainnya...`}
                                  autoFocus
                                  className="w-full text-xs font-bold px-3 py-2 rounded-lg border border-purple-300 bg-purple-50/40 text-slate-900 focus:border-purple-600 focus:bg-white focus:ring-1 focus:ring-purple-600"
                                />
                              )}
                            </div>

                            <div
                              className={
                                state.hasMultipleBrands && visibleRows.length > 2
                                  ? 'col-span-3 sm:col-span-4'
                                  : 'col-span-5 sm:col-span-5'
                              }
                            >
                              <label className="text-[10px] font-extrabold text-slate-500 uppercase block mb-1.5">
                                Jumlah Unit
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={row.count > 0 ? row.count : ''}
                                onChange={(e) =>
                                  handleUpdateRow(catMeta.key, row.id, 'count', e.target.value)
                                }
                                placeholder="0"
                                className="w-full text-xs font-black px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 tabular-nums"
                              />
                            </div>

                            {state.hasMultipleBrands && visibleRows.length > 2 && (
                              <div className="col-span-2 sm:col-span-1 flex justify-end pt-5">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBrandRow(catMeta.key, row.id)}
                                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  title="Hapus baris ini"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {state.hasMultipleBrands && (
                        <button
                          type="button"
                          onClick={() => handleAddBrandRow(catMeta.key)}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-purple-50 border border-dashed border-purple-300 text-purple-800 text-[11px] font-extrabold transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah Merk Lain</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Actions Footer */}
          <div className="pt-3 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4A1D6A] via-[#581c87] to-[#6D28D9] hover:from-[#581c87] hover:to-[#7C3AED] text-white text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 shadow-md shadow-purple-500/20 cursor-pointer transition"
            >
              <CheckCircle2 className="w-4 h-4 text-[#FACC15]" />
              <span>
                {mode === 'prompt'
                  ? hasPendingInspection
                    ? `Simpan Data Aset & Kirim Show ${showNumber}`
                    : 'Simpan Data Aset Toilet'
                  : 'Simpan Perubahan Data Aset'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
