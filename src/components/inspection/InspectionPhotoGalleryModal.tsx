import React, { useState, useMemo } from 'react';
import {
  X,
  Camera,
  ExternalLink,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ImageOff,
} from 'lucide-react';
import { CHECKLIST_ITEMS } from '../../lib/constants';
import { ToiletChecklist, ToiletInspectionRecord } from '../../types';

const isSafeImageUrl = (u?: string): boolean => {
  if (!u) return false;
  return u.startsWith('/api/drive/image') || u.startsWith('https://') || u.startsWith('data:image/jpeg;base64,') || u.startsWith('data:image/png;base64,');
};

const isSafeDriveExternalUrl = (u?: string): boolean => {
  if (!u) return false;
  return u.startsWith('https://drive.google.com/') || u.startsWith('https://lh3.googleusercontent.com/');
};

interface InspectionPhotoGalleryModalProps {
  isOpen: boolean;
  onClose: () => void;
  outletName: string;
  date: string;
  toiletType: 'Pria' | 'Wanita';
  initialShowNumber: number;
  recordsByShow: { [showNum: number]: ToiletInspectionRecord | undefined };
  damagedOnly?: boolean;
}

export const InspectionPhotoGalleryModal: React.FC<InspectionPhotoGalleryModalProps> = ({
  isOpen,
  onClose,
  outletName,
  date,
  toiletType,
  initialShowNumber,
  recordsByShow,
  damagedOnly = false,
}) => {
  const [activeShow, setActiveShow] = useState<number>(initialShowNumber || 1);
  const [zoomedIndex, setZoomedIndex] = useState<number | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setActiveShow(initialShowNumber || 1);
      setZoomedIndex(null);
    }
  }, [isOpen, initialShowNumber]);

  const activeRecord = recordsByShow[activeShow];

  const generalPhotoItem = useMemo(() => {
    if (damagedOnly) return null;
    const photo = activeRecord?.photos?.general;
    if (!photo) return null;
    const safeThumb = isSafeImageUrl(photo.thumbnailUrl)
      ? photo.thumbnailUrl
      : isSafeImageUrl(photo.url)
      ? photo.url
      : '';
    const safeFull = isSafeImageUrl(photo.url)
      ? photo.url
      : isSafeImageUrl(photo.thumbnailUrl)
      ? photo.thumbnailUrl
      : '';
    const safeDriveLink = isSafeDriveExternalUrl(photo.viewUrl) ? (photo.viewUrl || '') : '';
    return {
      idx: -1,
      key: 'general' as const,
      label: 'Foto General Toilet',
      status: 'GENERAL',
      photo,
      safeThumb,
      safeFull,
      safeDriveLink,
    };
  }, [activeRecord, damagedOnly]);

  const itemsWithMeta = useMemo(() => {
    const all = CHECKLIST_ITEMS.map((ci, idx) => {
      const key = ci.key as keyof ToiletChecklist;
      const label = ci.key === 'urinoir' && toiletType === 'Wanita' ? 'Dispenser FHU' : ci.label;
      const status = activeRecord?.checklist?.[key] || '';
      const photo = activeRecord?.photos?.[key];
      const safeThumb = isSafeImageUrl(photo?.thumbnailUrl)
        ? photo!.thumbnailUrl
        : isSafeImageUrl(photo?.url)
        ? photo!.url
        : '';
      const safeFull = isSafeImageUrl(photo?.url)
        ? photo!.url
        : isSafeImageUrl(photo?.thumbnailUrl)
        ? photo!.thumbnailUrl
        : '';
      const safeDriveLink = isSafeDriveExternalUrl(photo?.viewUrl) ? (photo?.viewUrl || '') : '';
      return {
        idx,
        key,
        label,
        status,
        photo,
        safeThumb,
        safeFull,
        safeDriveLink,
      };
    });

    if (damagedOnly) {
      return all.filter((item) => item.status === 'R');
    }

    // If this record uses the new General Toilet + Rusak-only mode (or only has sparse photos),
    // show items that have a photo OR are marked R (Rusak) so the gallery stays clean.
    if (generalPhotoItem) {
      return all.filter((item) => Boolean(item.safeThumb || item.safeFull || item.status === 'R'));
    }
    return all;
  }, [activeRecord, toiletType, generalPhotoItem, damagedOnly]);

  const zoomableEntries = useMemo(() => {
    const list: Array<{
      idx: number;
      key: string;
      label: string;
      status: string;
      safeFull: string;
      safeDriveLink: string;
    }> = [];
    if (generalPhotoItem && (generalPhotoItem.safeFull || generalPhotoItem.safeThumb)) {
      list.push({
        idx: -1,
        key: 'general',
        label: generalPhotoItem.label,
        status: 'GENERAL',
        safeFull: generalPhotoItem.safeFull || generalPhotoItem.safeThumb,
        safeDriveLink: generalPhotoItem.safeDriveLink,
      });
    }
    itemsWithMeta.forEach((it) => {
      if (it.safeFull || it.safeThumb) {
        list.push({
          idx: it.idx,
          key: String(it.key),
          label: it.label,
          status: it.status,
          safeFull: it.safeFull || it.safeThumb,
          safeDriveLink: it.safeDriveLink,
        });
      }
    });
    return list;
  }, [generalPhotoItem, itemsWithMeta]);

  if (!isOpen) return null;

  const countPhotosForRecord = (rec?: ToiletInspectionRecord): number => {
    if (!rec?.photos) return 0;
    if (!damagedOnly) return Object.keys(rec.photos).length;
    return Object.entries(rec.checklist || {}).filter(
      ([k, val]) => val === 'R' && Boolean((rec.photos as any)?.[k])
    ).length;
  };

  const photoCount = countPhotosForRecord(activeRecord);
  const zoomedItem = zoomedIndex !== null ? zoomableEntries[zoomedIndex] : null;

  const openZoomByKey = (key: string) => {
    const foundIdx = zoomableEntries.findIndex((z) => z.key === key);
    if (foundIdx >= 0) setZoomedIndex(foundIdx);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className={`p-2.5 rounded-2xl text-white shrink-0 ${damagedOnly ? 'bg-rose-600' : 'bg-amber-500'}`}>
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black uppercase tracking-tight truncate">
                {damagedOnly
                  ? `Foto Item Rusak (R) — ${outletName}`
                  : `Galeri Foto Inspeksi — ${outletName}`}
              </h3>
              <p className="text-[11px] text-slate-300 font-medium truncate">
                {toiletType === 'Pria' ? '🚹 Toilet Pria' : '🚺 Toilet Wanita'} • Tanggal {date} • Show {activeShow} ({photoCount} Foto{damagedOnly ? ' Rusak' : ''})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Show Tabs */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((sh) => {
              const rec = recordsByShow[sh];
              const cnt = countPhotosForRecord(rec);
              const isAct = activeShow === sh;
              return (
                <button
                  key={sh}
                  type="button"
                  onClick={() => {
                    setActiveShow(sh);
                    setZoomedIndex(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer flex items-center space-x-1.5 ${
                    isAct
                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                      : rec
                      ? 'bg-white text-slate-800 border-slate-300 hover:border-amber-400'
                      : 'bg-slate-100 text-slate-400 border-slate-200'
                  }`}
                >
                  <span>Show {sh}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      isAct
                        ? 'bg-white/20 text-white'
                        : cnt > 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {cnt} Foto
                  </span>
                </button>
              );
            })}
          </div>

          {activeRecord && (
            <div className="text-[11px] font-bold text-slate-600 flex items-center space-x-2">
              <span>Pelapor: {activeRecord.inspectorName || '-'}</span>
              <span>•</span>
              <span className="inline-flex items-center space-x-1">
                <Clock className="w-3 h-3 text-amber-600" />
                <span>{activeRecord.time || '-'}</span>
              </span>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {!activeRecord ? (
            <div className="py-16 text-center text-slate-500 space-y-2">
              <ImageOff className="w-10 h-10 mx-auto text-slate-300" />
              <div className="text-sm font-black text-slate-700">
                Belum Ada Laporan Show {activeShow} ({toiletType})
              </div>
              <p className="text-xs text-slate-500">
                Outlet ini belum mengirimkan ceklis Show {activeShow} pada tanggal {date}.
              </p>
            </div>
          ) : (
            <>
              {/* Foto General Toilet Hero Card (if present) */}
              {generalPhotoItem && (
                <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/30 overflow-hidden shadow-xs">
                  <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black">
                        GENERAL TOILET
                      </span>
                      <span className="text-xs font-black text-slate-900">
                        Foto Keseluruhan Area Toilet ({toiletType}) — Show {activeShow}
                      </span>
                    </div>
                    {generalPhotoItem.safeDriveLink && (
                      <a
                        href={generalPhotoItem.safeDriveLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-[10px] font-extrabold text-amber-800 inline-flex items-center space-x-1 transition"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Buka di Google Drive</span>
                      </a>
                    )}
                  </div>
                  {generalPhotoItem.safeThumb && (
                    <div
                      onClick={() => openZoomByKey('general')}
                      className="relative max-h-72 bg-slate-900 overflow-hidden cursor-pointer group flex items-center justify-center"
                    >
                      <img
                        src={generalPhotoItem.safeThumb}
                        alt={`Foto General Toilet Show ${activeShow}`}
                        className="max-h-72 w-full object-contain group-hover:scale-[1.02] transition duration-200"
                      />
                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/25 transition flex items-center justify-center">
                        <span className="opacity-0 group-hover:opacity-100 transition px-3 py-1.5 rounded-xl bg-white/95 text-slate-900 text-xs font-black flex items-center space-x-1.5 shadow-md">
                          <ZoomIn className="w-4 h-4" />
                          <span>Perbesar Foto General</span>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {itemsWithMeta.length === 0 && (generalPhotoItem || damagedOnly) ? (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-600">
                  {damagedOnly
                    ? `Tidak ada item rusak (R) pada Show ${activeShow} (${toiletType}).`
                    : `Seluruh titik ceklis pada Show ${activeShow} tidak memiliki temuan rusak (R) yang perlu difoto terpisah.`}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                  {itemsWithMeta.map((item) => {
                    const isR = item.status === 'R';
                    const isK = item.status === 'K';
                    const isB = item.status === 'B';
                    return (
                      <div
                        key={item.key}
                        className={`rounded-2xl border overflow-hidden flex flex-col bg-white shadow-2xs transition ${
                          isR
                            ? 'border-2 border-rose-400 ring-2 ring-rose-100'
                            : isK
                            ? 'border-amber-300'
                            : 'border-slate-200'
                        }`}
                      >
                        <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-black text-slate-900 truncate">
                            {String(item.idx + 1).padStart(2, '0')}. {item.label}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                              isR
                                ? 'bg-rose-600 text-white'
                                : isK
                                ? 'bg-amber-400 text-slate-950'
                                : isB
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {item.status || '-'}
                          </span>
                        </div>

                        {item.safeThumb ? (
                          <div
                            onClick={() => openZoomByKey(String(item.key))}
                            className="relative aspect-[4/3] bg-slate-100 overflow-hidden cursor-pointer group"
                          >
                            <img
                              src={item.safeThumb}
                              alt={`${item.label} Show ${activeShow}`}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                            />
                            <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition flex items-center justify-center">
                              <span className="opacity-0 group-hover:opacity-100 transition px-2.5 py-1 rounded-xl bg-white/95 text-slate-900 text-[10px] font-black flex items-center space-x-1 shadow-md">
                                <ZoomIn className="w-3.5 h-3.5" />
                                <span>Perbesar</span>
                              </span>
                            </div>
                            {isR && (
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-black flex items-center space-x-1 shadow">
                                <AlertTriangle className="w-3 h-3" />
                                <span>TEMUAN R</span>
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="aspect-[4/3] bg-slate-50 flex flex-col items-center justify-center text-slate-400 p-3 text-center">
                            <ImageOff className="w-6 h-6 mb-1 opacity-60" />
                            <span className="text-[10px] font-bold">Belum ada foto</span>
                          </div>
                        )}

                        {item.safeDriveLink && (
                          <a
                            href={item.safeDriveLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 text-[10px] font-extrabold text-amber-700 hover:text-amber-900 bg-amber-50/50 hover:bg-amber-50 border-t border-slate-100 flex items-center justify-center space-x-1 transition"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Buka di Google Drive</span>
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Lightbox Full Zoom Overlay */}
      {zoomedItem && zoomedItem.safeFull && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 flex flex-col items-center justify-center p-4"
          onClick={() => setZoomedIndex(null)}
        >
          <div
            className="w-full max-w-4xl flex items-center justify-between text-white mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center space-x-2.5">
              <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-xs font-black">
                {zoomedItem.idx >= 0
                  ? `${String(zoomedItem.idx + 1).padStart(2, '0')}. ${zoomedItem.label}`
                  : zoomedItem.label}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-black flex items-center space-x-1 ${
                  zoomedItem.status === 'R'
                    ? 'bg-rose-600 text-white'
                    : zoomedItem.status === 'K'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {zoomedItem.status === 'R' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {zoomedItem.status === 'GENERAL'
                    ? 'General Toilet'
                    : `Status: ${zoomedItem.status || '-'}`}
                </span>
              </span>
            </div>

            <div className="flex items-center space-x-2">
              {zoomedItem.safeDriveLink && (
                <a
                  href={zoomedItem.safeDriveLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center space-x-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Google Drive</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setZoomedIndex(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="relative max-w-4xl w-full flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {zoomableEntries.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setZoomedIndex((prev) =>
                    prev === null ? 0 : (prev - 1 + zoomableEntries.length) % zoomableEntries.length
                  )
                }
                className="absolute left-2 p-2.5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white border border-white/20 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <img
              src={zoomedItem.safeFull}
              alt={zoomedItem.label}
              className="max-h-[78vh] max-w-full rounded-2xl shadow-2xl border border-white/15 object-contain bg-slate-900"
            />

            {zoomableEntries.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setZoomedIndex((prev) =>
                    prev === null ? 0 : (prev + 1) % zoomableEntries.length
                  )
                }
                className="absolute right-2 p-2.5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white border border-white/20 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
