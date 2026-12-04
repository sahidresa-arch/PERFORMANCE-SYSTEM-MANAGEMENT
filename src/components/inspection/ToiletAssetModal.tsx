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

const COMMON_SANITARY_BRANDS = [
  'TOTO',
  'American Standard',
  'Kohler',
  'INA',
  'Oulu',
  'Wasser',
  'Grohe',
  'Tidal',
  'Icepol',
  'Roca',
  'Kris',
  'Germany Brilliant',
  'KIA',
  'Zehn',
];

const createEmptyRow = (): ToiletAssetBrandEntry => ({
  id: `brand_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  brand: '',
  count: 0,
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
      brand: it.brand || '',
      count: Number(it.count) || 0,
    })),
  };
};

type CategoryKey = 'closet' | 'urinoir' | 'wastafel';

const CATEGORY_META: Array<{
  key: CategoryKey;
  number: string;
  label: string;
  question: string;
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
];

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
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCloset(normalizeCategoryState(initialData?.closet));
      setUrinoir(normalizeCategoryState(initialData?.urinoir));
      setWastafel(normalizeCategoryState(initialData?.wastafel));
      setErrorMsg('');
    }
  }, [isOpen, initialData, outletName, toiletType]);

  if (!isOpen) return null;

  const getCatState = (key: CategoryKey): ToiletAssetCategoryData => {
    if (key === 'closet') return closet;
    if (key === 'urinoir') return urinoir;
    return wastafel;
  };

  const setCatState = (
    key: CategoryKey,
    updater: (prev: ToiletAssetCategoryData) => ToiletAssetCategoryData
  ) => {
    if (key === 'closet') setCloset(updater);
    else if (key === 'urinoir') setUrinoir(updater);
    else setWastafel(updater);
  };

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

  const handleUpdateRow = (
    key: CategoryKey,
    rowId: string,
    field: 'brand' | 'count',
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
        const parsed = parseInt(value.replace(/\D/g, ''), 10);
        return { ...item, count: Number.isNaN(parsed) ? 0 : Math.max(0, parsed) };
      }),
    }));
    setErrorMsg('');
  };

  const validateCategory = (label: string, cat: ToiletAssetCategoryData): string | null => {
    if (cat.none) return null;
    const rows = cat.items || [];
    if (cat.hasMultipleBrands) {
      if (rows.length < 2) {
        return `Pada pertanyaan ${label} ("Lebih dari 1 merk"), wajib mengisi minimal 2 merk berbeda beserta jumlahnya.`;
      }
      for (let i = 0; i < rows.length; i++) {
        if (!rows[i].brand.trim()) {
          return `Nama merk ${label} baris ke-${i + 1} masih kosong.`;
        }
        if (!rows[i].count || rows[i].count <= 0) {
          return `Jumlah unit ${label} untuk merk "${rows[i].brand.trim()}" wajib lebih dari 0.`;
        }
      }
      return null;
    }

    const first = rows[0];
    if (!first || !first.brand.trim()) {
      return `Mohon isi merk ${label} (atau pilih "Tidak ada (0 unit)" jika tidak tersedia).`;
    }
    if (!first.count || first.count <= 0) {
      return `Mohon isi jumlah unit ${label} minimal 1 (atau pilih "Tidak ada (0 unit)").`;
    }
    return null;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const errs = [
      validateCategory('1. Closet', closet),
      validateCategory('2. Urinoir', urinoir),
      validateCategory('3. Wastafel', wastafel),
    ].filter(Boolean) as string[];

    if (errs.length > 0) {
      setErrorMsg(errs[0]);
      return;
    }

    const prepareCategory = (cat: ToiletAssetCategoryData): ToiletAssetCategoryData => {
      if (cat.none) {
        return { hasMultipleBrands: false, none: true, items: [] };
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

    onSave({
      closet: prepareCategory(closet),
      urinoir: prepareCategory(urinoir),
      wastafel: prepareCategory(wastafel),
    });
  };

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
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs leading-relaxed">
              <p className="font-extrabold text-amber-900 uppercase text-[11px] mb-0.5">
                {hasPendingInspection
                  ? `Cukup Diisi 1 Kali Sebelum Kirim Show ${showNumber}`
                  : 'Cukup Diisi 1 Kali Saja Untuk Outlet Ini'}
              </p>
              <p className="font-medium">
                Jawab 3 pertanyaan aset sanitasi untuk{' '}
                <strong>Toilet {toiletType}</strong> di outlet ini. Data akan tersimpan ke menu{' '}
                <strong>Data Aset Toilet</strong> dan tidak akan ditanyakan ulang pada hari
                berikutnya.
              </p>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200 text-purple-950 text-xs font-medium">
              Perbarui rincian jumlah dan merk <strong>Closet</strong>, <strong>Urinoir</strong>,
              dan <strong>Wastafel</strong> untuk <strong>Toilet {toiletType}</strong> pada outlet{' '}
              <strong>{outletName}</strong>.
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <datalist id="toilet-sanitary-brands">
            {COMMON_SANITARY_BRANDS.map((brand) => (
              <option key={brand} value={brand} />
            ))}
          </datalist>

          <div className="space-y-4">
            {CATEGORY_META.map((catMeta) => {
              const state = getCatState(catMeta.key);
              const totalUnits = state.none
                ? 0
                : state.items.reduce((acc, it) => acc + (Number(it.count) || 0), 0);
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
                        <div className="flex items-center space-x-2">
                          <span className="text-[11px] font-black uppercase text-slate-900">
                            {catMeta.number}. {catMeta.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white border border-slate-200 text-slate-700 tabular-nums">
                            {state.none
                              ? '0 unit (Tidak ada)'
                              : `Total: ${totalUnits} unit`}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-700 mt-0.5">
                          {catMeta.question}
                        </p>
                      </div>
                    </div>

                    {/* Controls: Lebih dari 1 merk & Tidak ada */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-purple-400 text-[11px] font-bold text-slate-800 cursor-pointer select-none shadow-2xs">
                        <input
                          type="checkbox"
                          checked={state.hasMultipleBrands && !state.none}
                          onChange={() => handleToggleMultiple(catMeta.key)}
                          className="rounded border-slate-300 text-purple-700 focus:ring-purple-500 cursor-pointer"
                        />
                        <span>Lebih dari 1 merk</span>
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

                  {/* Brand & Count Rows */}
                  {state.none ? (
                    <div className="px-3.5 py-2.5 rounded-xl bg-white/80 border border-dashed border-slate-300 text-[11px] font-semibold text-slate-500">
                      Ditandai <strong>Tidak ada {catMeta.label} (0 unit)</strong> untuk Toilet{' '}
                      {toiletType} outlet ini.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleRows.map((row, idx) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200/90 shadow-2xs"
                        >
                          <div className="col-span-7 sm:col-span-7">
                            <label className="text-[10px] font-extrabold text-slate-500 uppercase block mb-1">
                              {state.hasMultipleBrands
                                ? `Merk Ke-${idx + 1}`
                                : `Merk ${catMeta.label}`}
                            </label>
                            <input
                              type="text"
                              list="toilet-sanitary-brands"
                              value={row.brand}
                              onChange={(e) =>
                                handleUpdateRow(catMeta.key, row.id, 'brand', e.target.value)
                              }
                              placeholder="Contoh: TOTO, American Standard, INA..."
                              className="w-full text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600"
                            />
                          </div>

                          <div
                            className={
                              state.hasMultipleBrands && visibleRows.length > 2
                                ? 'col-span-3 sm:col-span-4'
                                : 'col-span-5 sm:col-span-5'
                            }
                          >
                            <label className="text-[10px] font-extrabold text-slate-500 uppercase block mb-1">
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
                            <div className="col-span-2 sm:col-span-1 flex justify-end pt-4">
                              <button
                                type="button"
                                onClick={() => handleRemoveBrandRow(catMeta.key, row.id)}
                                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Hapus baris merk ini"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}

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
