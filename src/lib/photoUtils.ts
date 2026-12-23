import { ToiletInspectionPhoto, ToiletPhotoSlotKey } from '../types';

export interface CapturedInspectionPhotoDraft {
  itemKey: ToiletPhotoSlotKey;
  itemLabel: string;
  dataUrl: string;
  base64: string;
  fileName: string;
  mimeType: 'image/jpeg';
  sizeKb: number;
  capturedAt: string;
}

export interface PhotoWatermarkMeta {
  outletName: string;
  date: string;
  toiletType: 'Pria' | 'Wanita';
  showNumber: number;
  itemIndex: number; // 0 for general photo, 1..20 for checklist items
  itemKey: ToiletPhotoSlotKey;
  itemLabel: string;
}

export interface DriveConfigStatus {
  configured: boolean;
  rootFolder: string;
  source: 'config' | 'env' | 'none';
  updatedAt?: string | null;
  updatedBy?: string | null;
  webhookUrlMasked?: string;
  webhookUrl?: string;
}

const MAX_DIMENSION_PX = 800;
const JPEG_QUALITY = 0.68;

/**
 * Resize image to max 800px, stamp inspection watermark bar, and compress to ~60-90 KB JPEG.
 */
export async function processInspectionPhoto(
  file: File,
  meta: PhotoWatermarkMeta
): Promise<CapturedInspectionPhotoDraft> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = () => reject(new Error('Gagal membaca file gambar dari kamera/galeri.'));
      imageEl.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width || 800;
    const srcHeight = img.naturalHeight || img.height || 600;
    const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(srcWidth, srcHeight));
    const targetW = Math.max(200, Math.round(srcWidth * scale));
    const targetH = Math.max(200, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan kanvas foto.');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Draw watermark banner at bottom
    const now = new Date();
    const timeStr = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const barHeight = Math.max(46, Math.round(targetH * 0.11));
    const fontSizeTop = Math.max(11, Math.round(targetW * 0.022));
    const fontSizeBottom = Math.max(10, Math.round(targetW * 0.019));
    const padX = Math.max(10, Math.round(targetW * 0.02));

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, targetH - barHeight, targetW, barHeight);

    ctx.fillStyle = '#fbbf24';
    ctx.font = `bold ${fontSizeTop}px system-ui, -apple-system, sans-serif`;
    const topLine = `${meta.outletName.toUpperCase()} • Toilet ${meta.toiletType} • Show ${meta.showNumber}`;
    ctx.fillText(topLine, padX, targetH - barHeight + Math.round(barHeight * 0.42), targetW - padX * 2);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 ${fontSizeBottom}px system-ui, -apple-system, sans-serif`;
    const numStr = String(meta.itemIndex).padStart(2, '0');
    const isGeneral = meta.itemKey === 'general';
    const bottomLine = isGeneral
      ? `General Toilet  |  ${meta.date} • ${timeStr} WIB`
      : `${numStr}. ${meta.itemLabel}  |  ${meta.date} • ${timeStr} WIB`;
    ctx.fillText(bottomLine, padX, targetH - Math.round(barHeight * 0.18), targetW - padX * 2);

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    const approxBytes = Math.round((base64.length * 3) / 4);
    const safeLabel = meta.itemLabel.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const fileName = isGeneral
      ? `00_General_Toilet.jpg`
      : `${numStr}_${safeLabel || meta.itemKey}.jpg`;

    return {
      itemKey: meta.itemKey,
      itemLabel: meta.itemLabel,
      dataUrl,
      base64,
      fileName,
      mimeType: 'image/jpeg',
      sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
      capturedAt: now.toISOString(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

let cachedDriveStatus: { value: DriveConfigStatus; fetchedAt: number } | null = null;
const DRIVE_CFG_CACHE_KEY = 'cinema_xxi_drive_cfg_cache_v1';

export async function fetchDriveConfigStatus(isAdmin = false): Promise<DriveConfigStatus> {
  if (!isAdmin) {
    const now = Date.now();
    if (cachedDriveStatus && now - cachedDriveStatus.fetchedAt < 15 * 60 * 1000) {
      return cachedDriveStatus.value;
    }
    try {
      const raw = sessionStorage.getItem(DRIVE_CFG_CACHE_KEY);
      if (raw) {
        const parsedCache = JSON.parse(raw);
        if (parsedCache?.value && now - Number(parsedCache.fetchedAt || 0) < 15 * 60 * 1000) {
          cachedDriveStatus = parsedCache;
          return parsedCache.value as DriveConfigStatus;
        }
      }
    } catch {
      // ignore
    }
  }
  try {
    const resp = await fetch('/api/drive/config', {
      headers: isAdmin ? { 'x-user-role': 'admin' } : {},
    });
    const text = await resp.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (!resp.ok || !parsed || typeof parsed.configured !== 'boolean') {
      return { configured: false, rootFolder: 'Inspeksi Toilet XXI', source: 'none' };
    }
    const result = parsed as DriveConfigStatus;
    if (!isAdmin) {
      cachedDriveStatus = { value: result, fetchedAt: Date.now() };
      try {
        sessionStorage.setItem(DRIVE_CFG_CACHE_KEY, JSON.stringify(cachedDriveStatus));
      } catch {
        // ignore
      }
    }
    return result;
  } catch {
    return { configured: false, rootFolder: 'Inspeksi Toilet XXI', source: 'none' };
  }
}

export async function uploadInspectionPhotoDraftsToDrive(params: {
  outletId: string;
  outletName: string;
  date: string;
  toiletType: 'Pria' | 'Wanita';
  showNumber: number;
  inspectorName: string;
  drafts: CapturedInspectionPhotoDraft[];
  onProgress?: (uploadedCount: number, totalCount: number) => void;
}): Promise<Partial<Record<ToiletPhotoSlotKey, ToiletInspectionPhoto>>> {
  const { drafts, onProgress } = params;
  const total = drafts.length;
  const resultMap: Partial<Record<ToiletPhotoSlotKey, ToiletInspectionPhoto>> = {};
  if (total === 0) return resultMap;

  // Upload in batches of 8 photos so Google Apps Script stays fast & never hits timeouts on mobile 4G
  const BATCH_SIZE = 8;
  let uploadedSoFar = 0;
  onProgress?.(0, total);

  for (let i = 0; i < total; i += BATCH_SIZE) {
    const chunk = drafts.slice(i, i + BATCH_SIZE);
    const resp = await fetch('/api/drive/upload-inspection-photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outletId: params.outletId,
        outletName: params.outletName,
        date: params.date,
        toiletType: params.toiletType,
        showNumber: params.showNumber,
        inspectorName: params.inspectorName,
        photos: chunk.map((d) => ({
          itemKey: d.itemKey,
          itemLabel: d.itemLabel,
          fileName: d.fileName,
          mimeType: d.mimeType,
          base64: d.base64,
        })),
      }),
    });

    const rawText = await resp.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }

    if (!json) {
      const isHtmlFallback =
        rawText.trim().startsWith('<!') || rawText.trim().toLowerCase().includes('<html');
      throw new Error(
        isHtmlFallback
          ? `Endpoint upload Google Drive belum aktif di server ini (HTTP ${resp.status}). Pastikan aplikasi sudah di-Publish / Deploy ulang.`
          : `Server mengembalikan respons tidak terduga saat upload batch ke-${Math.floor(i / BATCH_SIZE) + 1} (HTTP ${resp.status}).`
      );
    }

    if (!resp.ok || !json?.ok || !Array.isArray(json?.results)) {
      throw new Error(
        json?.error ||
          `Gagal mengupload foto batch ke-${Math.floor(i / BATCH_SIZE) + 1} ke Google Drive.`
      );
    }

    for (const item of json.results) {
      const k = item.itemKey as ToiletPhotoSlotKey;
      const matchingDraft = chunk.find((c) => c.itemKey === k);
      resultMap[k] = {
        fileId: item.fileId,
        url: item.url,
        thumbnailUrl: item.thumbnailUrl,
        viewUrl: item.viewUrl,
        fileName: item.fileName || matchingDraft?.fileName,
        capturedAt: matchingDraft?.capturedAt || new Date().toISOString(),
      };
    }

    uploadedSoFar += chunk.length;
    onProgress?.(uploadedSoFar, total);
  }

  return resultMap;
}
