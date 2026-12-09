import React, { useState, useEffect } from 'react';
import {
  X,
  HardDrive,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FolderTree,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { DriveConfigStatus, fetchDriveConfigStatus } from '../../lib/photoUtils';

export const GOOGLE_APPS_SCRIPT_CODE = `// =========================================================================
// CINEMA XXI - GOOGLE DRIVE WEBHOOK (16-POINT TOILET INSPECTION PHOTOS)
// Pasang di script.google.com menggunakan akun Google Drive Pusat Anda.
// Struktur Folder: Inspeksi Toilet XXI / YYYY-MM-DD / OUTLET / Toilet / Show X
// Mudah dihapus per minggu cukup dengan menghapus folder tanggal minggu lalu!
// =========================================================================

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'Cinema XXI Drive Photo Receiver' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var rootName = String(payload.rootFolder || 'Inspeksi Toilet XXI').trim() || 'Inspeksi Toilet XXI';
    var rootFolder = getOrCreateSubFolder(DriveApp.getRootFolder(), rootName);

    if (payload.action === 'test') {
      return jsonResponse({
        ok: true,
        message: 'Koneksi sukses! Folder "' + rootName + '" siap digunakan di Google Drive Anda.',
        folderUrl: rootFolder.getUrl(),
      });
    }

    if (payload.action === 'uploadBatch') {
      var dateStr = String(payload.date || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'));
      var outletName = sanitizeFolderName(payload.outletName || 'OUTLET');
      var toiletLabel = payload.toiletType === 'Wanita' ? 'Toilet Wanita' : 'Toilet Pria';
      var showLabel = 'Show ' + String(payload.showNumber || 1);

      var dateFolder = getOrCreateSubFolder(rootFolder, dateStr);
      var outletFolder = getOrCreateSubFolder(dateFolder, outletName);
      var toiletFolder = getOrCreateSubFolder(outletFolder, toiletLabel);
      var showFolder = getOrCreateSubFolder(toiletFolder, showLabel);

      var files = Array.isArray(payload.files) ? payload.files : [];
      var results = [];

      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var bytes = Utilities.base64Decode(f.base64);
        var fileName = String(f.fileName || (f.itemKey + '.jpg'));
        var mimeType = String(f.mimeType || 'image/jpeg');
        var blob = Utilities.newBlob(bytes, mimeType, fileName);

        // Hapus file lama dengan nama sama jika upload ulang Show yang sama
        var existing = showFolder.getFilesByName(fileName);
        while (existing.hasNext()) {
          existing.next().setTrashed(true);
        }

        var created = showFolder.createFile(blob);
        try {
          created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (shareErr) {
          // Abaikan jika domain Workspace membatasi public link
        }

        var fid = created.getId();
        results.push({
          itemKey: f.itemKey,
          fileId: fid,
          fileName: fileName,
          viewUrl: 'https://drive.google.com/file/d/' + fid + '/view',
          thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fid + '&sz=w400',
        });
      }

      return jsonResponse({ ok: true, results: results });
    }

    return jsonResponse({ ok: false, error: 'Action tidak dikenal' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function getOrCreateSubFolder(parent, name) {
  var clean = sanitizeFolderName(name);
  var folders = parent.getFoldersByName(clean);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(clean);
}

function sanitizeFolderName(str) {
  return String(str || 'Folder').replace(/[\\\\/:*?"<>|]/g, ' ').replace(/\\s+/g, ' ').trim();
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;

interface DriveSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  updatedBy: string;
  onSaved: (status: DriveConfigStatus) => void;
}

export const DriveSetupModal: React.FC<DriveSetupModalProps> = ({
  isOpen,
  onClose,
  updatedBy,
  onSaved,
}) => {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [rootFolder, setRootFolder] = useState('Inspeksi Toilet XXI');
  const [statusInfo, setStatusInfo] = useState<DriveConfigStatus | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    fetchDriveConfigStatus(true).then((cfg) => {
      setStatusInfo(cfg);
      if (cfg.webhookUrl) setWebhookUrl(cfg.webhookUrl);
      if (cfg.rootFolder) setRootFolder(cfg.rootFolder);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin otomatis. Silakan blok & salin manual dari kotak kode.' });
    }
  };

  const parseApiResponse = async (resp: Response) => {
    const rawText = await resp.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
    return { rawText, json };
  };

  const handleTestConnection = async () => {
    setFeedback(null);
    setIsTesting(true);
    try {
      const resp = await fetch('/api/drive/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'admin',
        },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          rootFolder: rootFolder.trim() || 'Inspeksi Toilet XXI',
        }),
      });
      const { rawText, json } = await parseApiResponse(resp);
      if (!json) {
        const isHtmlFallback =
          rawText.trim().startsWith('<!') || rawText.trim().toLowerCase().includes('<html');
        setFeedback({
          type: 'error',
          text: isHtmlFallback
            ? `Endpoint server /api/drive/test belum aktif di URL ini (HTTP ${resp.status}). Jika Anda membuka Shared App / Worker lama, pastikan aplikasi sudah di-Publish / Deploy ulang terlebih dahulu.`
            : `Server mengembalikan respons tidak terduga (HTTP ${resp.status}).`,
        });
        return;
      }
      if (!resp.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || `Tes koneksi gagal (HTTP ${resp.status}).` });
      } else {
        setFeedback({ type: 'success', text: json.message || 'Koneksi Google Drive berhasil!' });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Tidak dapat menghubungi server untuk tes koneksi (${err?.message || 'Koneksi terputus'}).`,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSaving(true);
    try {
      const trimmedUrl = webhookUrl.trim();
      const targetFolder = rootFolder.trim() || 'Inspeksi Toilet XXI';

      // Verifikasi otomatis ke Apps Script sebelum menyimpan agar status AKTIF benar-benar siap menerima foto
      if (trimmedUrl) {
        const testResp = await fetch('/api/drive/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-role': 'admin',
          },
          body: JSON.stringify({
            webhookUrl: trimmedUrl,
            rootFolder: targetFolder,
          }),
        });
        const { rawText: testRaw, json: testJson } = await parseApiResponse(testResp);
        if (!testJson) {
          const isHtmlFallback =
            testRaw.trim().startsWith('<!') || testRaw.trim().toLowerCase().includes('<html');
          setFeedback({
            type: 'error',
            text: isHtmlFallback
              ? `Endpoint server /api/drive/test belum aktif di URL ini (HTTP ${testResp.status}). Pastikan aplikasi sudah di-Publish / Deploy ulang.`
              : `Gagal menguji koneksi Drive sebelum menyimpan (HTTP ${testResp.status}).`,
          });
          return;
        }
        if (!testResp.ok || !testJson.ok) {
          setFeedback({
            type: 'error',
            text: `Konfigurasi belum disimpan karena tes koneksi gagal: ${
              testJson.error || `HTTP ${testResp.status}`
            }`,
          });
          return;
        }
      }

      const resp = await fetch('/api/drive/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'admin',
        },
        body: JSON.stringify({
          webhookUrl: trimmedUrl,
          rootFolder: targetFolder,
          updatedBy,
        }),
      });
      const { rawText, json } = await parseApiResponse(resp);
      if (!json) {
        const isHtmlFallback =
          rawText.trim().startsWith('<!') || rawText.trim().toLowerCase().includes('<html');
        setFeedback({
          type: 'error',
          text: isHtmlFallback
            ? `Endpoint server /api/drive/config belum aktif di URL ini (HTTP ${resp.status}). Pastikan aplikasi sudah di-Publish / Deploy ulang.`
            : `Gagal menyimpan konfigurasi (HTTP ${resp.status}).`,
        });
        return;
      }
      if (!resp.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyimpan konfigurasi Drive.' });
        return;
      }
      const nextStatus: DriveConfigStatus = {
        configured: Boolean(json.configured),
        rootFolder: json.rootFolder || 'Inspeksi Toilet XXI',
        source: json.configured ? 'config' : 'none',
        webhookUrlMasked: json.webhookUrlMasked,
        updatedAt: json.updatedAt,
      };
      setStatusInfo(nextStatus);
      onSaved(nextStatus);
      setFeedback({
        type: 'success',
        text: json.configured
          ? 'Tes koneksi sukses & konfigurasi Google Drive berhasil disimpan! Seluruh outlet sekarang siap mengupload foto.'
          : 'Webhook URL dikosongkan.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Terjadi kesalahan saat menyimpan ke server (${err?.message || 'Koneksi terputus'}).`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-amber-500 text-white shadow-sm">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black uppercase tracking-tight">
                Pengaturan Google Drive Pusat (Foto Inspeksi Toilet)
              </h3>
              <p className="text-[11px] text-slate-300 font-medium">
                1 Akun Google Drive Admin untuk seluruh outlet — Cleaner tidak perlu login Google
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
          {/* Status Pill */}
          <div
            className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
              statusInfo?.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-center space-x-2.5">
              {statusInfo?.configured ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <div>
                <div className="font-black uppercase tracking-tight">
                  {statusInfo?.configured
                    ? 'Google Drive Pusat Terhubung & Siap Menerima Foto'
                    : 'Google Drive Pusat Belum Disambungkan'}
                </div>
                <div className="text-[11px] font-medium opacity-85 mt-0.5">
                  {statusInfo?.configured
                    ? `Folder Utama: "${statusInfo.rootFolder}" • Webhook: ${statusInfo.webhookUrlMasked || 'Terkonfigurasi'}`
                    : 'Ikuti 4 langkah mudah di bawah ini untuk menyambungkan Google Drive Anda dalam 3 menit.'}
                </div>
              </div>
            </div>
          </div>

          {/* Weekly Folder Organization Guide */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center space-x-2 font-black text-slate-900 uppercase text-[11px]">
              <FolderTree className="w-4 h-4 text-amber-600" />
              <span>Struktur Folder Otomatis (Mudah Dihapus 1 Minggu Sekali)</span>
            </div>
            <div className="font-mono text-[11px] bg-white p-3 rounded-xl border border-slate-200 text-slate-700 leading-relaxed">
              <div>📁 {rootFolder || 'Inspeksi Toilet XXI'}/</div>
              <div className="pl-4">├── 📁 2026-12-07/ <span className="text-emerald-700 font-sans font-bold">← Cukup hapus folder tanggal ini setiap minggu!</span></div>
              <div className="pl-8">│     ├── 📁 CAFE MARGO CITY XXI/</div>
              <div className="pl-12">│     │     ├── 📁 Toilet Pria/Show 1/01_Bau.jpg ... 16_Calfresh.jpg</div>
              <div className="pl-12">│     │     └── 📁 Toilet Wanita/Show 1/...</div>
              <div className="pl-4">└── 📁 2026-12-08/</div>
            </div>
            <p className="text-[11px] text-slate-500 flex items-center space-x-1.5">
              <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span>
                Setiap foto otomatis dikompresi (±60–85 KB/foto) dengan watermark outlet, tanggal/jam, &amp; Show sehingga hemat kuota Drive.
              </span>
            </p>
          </div>

          {/* 4-Step Setup Instructions + Copyable Script */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-black text-slate-900 uppercase text-[11px] tracking-wider flex items-center space-x-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Langkah Pemasangan di Google Apps Script (1x Setup)</span>
              </h4>
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center space-x-1.5 cursor-pointer transition"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Script Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Kode Code.gs</span>
                  </>
                )}
              </button>
            </div>

            <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-700 bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 font-medium">
              <li>
                Login ke Google Anda (<strong>sahidresa@gmail.com</strong>), lalu buka{' '}
                <span className="font-bold text-slate-900">script.google.com</span> &rarr; klik{' '}
                <strong>New Project</strong>.
              </li>
              <li>
                Hapus isi bawaan di <code>Code.gs</code>, lalu <strong>Paste</strong> kode dari tombol{' '}
                <strong>&quot;Salin Kode Code.gs&quot;</strong> di kanan atas dan tekan <strong>Ctrl+S</strong>.
              </li>
              <li>
                Klik tombol biru <strong>Deploy &rarr; New deployment</strong> &rarr; pilih tipe{' '}
                <strong>Web app</strong> &rarr; Execute as: <strong>Me</strong> &rarr; Who has access:{' '}
                <strong>Anyone</strong> &rarr; klik <strong>Deploy</strong> &amp; izinkan akses Drive.
              </li>
              <li>
                Salin <strong>Web app URL</strong> (yang diawali{' '}
                <code>https://script.google.com/macros/s/.../exec</code>), tempel di form di bawah, lalu klik{' '}
                <strong>Tes Koneksi</strong> &amp; <strong>Simpan</strong>.
              </li>
            </ol>

            <pre className="max-h-36 overflow-auto p-3 rounded-2xl bg-slate-900 text-slate-200 text-[10px] font-mono leading-relaxed border border-slate-800">
              {GOOGLE_APPS_SCRIPT_CODE}
            </pre>
          </div>

          {/* Webhook Form */}
          <form onSubmit={handleSave} className="space-y-3 pt-2 border-t border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                  URL Web App Google Apps Script
                </label>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                  Nama Folder Utama Drive
                </label>
                <input
                  type="text"
                  value={rootFolder}
                  onChange={(e) => setRootFolder(e.target.value)}
                  placeholder="Inspeksi Toilet XXI"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                />
              </div>
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-bold flex items-center space-x-2 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-rose-50 border-rose-300 text-rose-900'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting || (!webhookUrl.trim() && !statusInfo?.configured)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-extrabold flex items-center space-x-1.5 cursor-pointer transition"
              >
                {isTesting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>{isTesting ? 'Mengetes...' : 'Tes Koneksi Drive'}</span>
              </button>

              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white text-xs font-black uppercase tracking-wide cursor-pointer transition shadow-xs"
              >
                {isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi Drive'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
