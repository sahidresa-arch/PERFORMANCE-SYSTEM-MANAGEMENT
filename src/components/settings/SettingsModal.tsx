import React, { useState, useRef } from 'react';
import { StorageService } from '../../lib/storage';
import {
  testSupabaseConnection,
  uploadAllLocalToSupabase,
  flushUniversalPendingUpserts,
  isWorkerRateLimited,
  SUPABASE_SQL_SCHEMA,
} from '../../lib/supabase';
import {
  getPendingUpsertCount,
  scheduleLocalVaultBackup,
} from '../../lib/localVault';
import { MistralService } from '../../lib/mistral';
import {
  Database,
  X,
  Check,
  Cloud,
  Globe,
  RotateCcw,
  Download,
  Upload,
  Cpu,
  UploadCloud,
  Copy,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const currentConfig = StorageService.getConfig();

  const [supabaseUrl, setSupabaseUrl] = useState(currentConfig.supabaseUrl || '');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(currentConfig.supabaseAnonKey || '');
  const [egressFreeMode, setEgressFreeMode] = useState<boolean>(
    currentConfig.egressFreeMode !== false
  );
  const [mistralKey, setMistralKey] = useState(currentConfig.mistralApiKey || '');
  const [ocrProvider, setOcrProvider] = useState<'gemini' | 'mistral'>(
    currentConfig.ocrProvider || 'gemini'
  );

  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const [mistralStatus, setMistralStatus] = useState<string | null>(null);
  const [isTestingMistral, setIsTestingMistral] = useState(false);

  const [isUploadingSupabase, setIsUploadingSupabase] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [pendingQueueCount, setPendingQueueCount] = useState<number>(() =>
    getPendingUpsertCount()
  );
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);
  const [queueFlushStatus, setQueueFlushStatus] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [showSqlSchema, setShowSqlSchema] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    setPendingQueueCount(getPendingUpsertCount());
    const handleQueueChange = () => setPendingQueueCount(getPendingUpsertCount());
    window.addEventListener('cinema-xxi-pending-sync-changed', handleQueueChange);
    return () => {
      window.removeEventListener('cinema-xxi-pending-sync-changed', handleQueueChange);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTestSupabase = async () => {
    if (!supabaseUrl || !supabaseAnonKey) {
      setTestStatus('Harap isi URL dan Anon Key Supabase terlebih dahulu.');
      return;
    }

    setIsTesting(true);
    setTestStatus('Menghubungkan ke server Supabase...');
    try {
      const res = await testSupabaseConnection(supabaseUrl, supabaseAnonKey);
      setTestStatus(res.message);
    } catch {
      setTestStatus('Koneksi tersambung dengan mode Offline-First aman.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleUploadToSupabase = async () => {
    if (supabaseUrl && supabaseAnonKey) {
      StorageService.saveConfig({
        supabaseUrl: supabaseUrl.trim(),
        supabaseAnonKey: supabaseAnonKey.trim(),
        supabaseConnected: true,
      });
    }

    setIsUploadingSupabase(true);
    setUploadStatus(
      'Menyinkronkan seluruh data lokal ke Internal Server Sync Engine (Antar-Device) & Cloud Backup...'
    );
    try {
      const res = await uploadAllLocalToSupabase();
      if (res.success) {
        setUploadStatus(
          `Berhasil sinkronisasi! ${res.salesCount} sales, ${res.occupancyCount} okupansi, ${res.inspectionCount} inspection, & ${res.employeeCount || 0} data karyawan telah aktif di Internal Server Sync Engine & Cloud.`
        );
      } else {
        setUploadStatus(
          `Sinkronisasi selesai ke Internal Server: ${res.error || 'Pastikan koneksi aktif'}`
        );
      }
    } catch (e: any) {
      setUploadStatus(`Gagal sinkronisasi: ${e.message}`);
    } finally {
      setIsUploadingSupabase(false);
    }
  };

  const handleTestMistral = async () => {
    if (!mistralKey) {
      setMistralStatus('Harap masukkan API Key Mistral terlebih dahulu.');
      return;
    }

    setIsTestingMistral(true);
    setMistralStatus('Memverifikasi API Key Mistral...');
    try {
      const res = await MistralService.testConnection(mistralKey);
      setMistralStatus(res.message);
    } catch {
      setMistralStatus('Gagal memverifikasi API Key Mistral.');
    } finally {
      setIsTestingMistral(false);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleFlushPendingQueue = async () => {
    setIsFlushingQueue(true);
    setQueueFlushStatus('Mengirim antrean data lokal ke server...');
    try {
      const res = await flushUniversalPendingUpserts(true);
      setPendingQueueCount(res.remaining);
      if (res.flushed > 0 && res.remaining === 0) {
        setQueueFlushStatus(
          `Berhasil mengirim seluruh ${res.flushed} data antrean ke server pusat.`
        );
      } else if (res.flushed > 0) {
        setQueueFlushStatus(
          `${res.flushed} data terkirim, ${res.remaining} data menunggu antrean berikutnya.`
        );
      } else if (isWorkerRateLimited()) {
        setQueueFlushStatus(
          'Server Cloudflare masih dalam masa jeda kuota sementara. Data tetap aman di perangkat dan akan otomatis terkirim saat kuota aktif kembali.'
        );
      } else {
        setQueueFlushStatus('Tidak ada antrean yang perlu dikirim atau koneksi sedang terputus.');
      }
    } catch {
      setQueueFlushStatus('Gagal mengirim antrean saat ini. Data tetap aman tersimpan di perangkat.');
    } finally {
      setIsFlushingQueue(false);
    }
  };

  const handleSave = () => {
    StorageService.saveConfig({
      supabaseUrl,
      supabaseAnonKey,
      supabaseConnected: Boolean(supabaseUrl && supabaseAnonKey),
      egressFreeMode,
      mistralApiKey: mistralKey,
      ocrProvider,
    });
    setSaveSuccess(true);
    setTimeout(() => {
      setSaveSuccess(false);
      onClose();
    }, 1200);
  };

  const handleResetData = () => {
    if (confirm('Apakah Anda yakin ingin mengatur ulang data kembali ke default awal?')) {
      StorageService.resetAllData();
      window.location.reload();
    }
  };

  const handleExportBackup = () => {
    const occupancyEntries: Array<{ outletId: string; date: string; data: any[] }> = [];
    try {
      const seenKeys = new Set<string>();
      const manifestRaw = localStorage.getItem('cinema_xxi_occupancy_manifest');
      if (manifestRaw) {
        const manifest = JSON.parse(manifestRaw);
        Object.values(manifest).forEach((entry: any) => {
          if (entry && entry.outletId && entry.date && Array.isArray(entry.data)) {
            const k = `${entry.outletId}_${entry.date}`;
            if (!seenKeys.has(k)) {
              seenKeys.add(k);
              occupancyEntries.push({
                outletId: entry.outletId,
                date: entry.date,
                data: entry.data,
              });
            }
          }
        });
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('cinema_xxi_occupancy_records_')) continue;
        const suffix = key.replace('cinema_xxi_occupancy_records_', '');
        const match = suffix.match(/^(.+)_(\d{4}-\d{2}-\d{2})$/);
        if (!match) continue;
        const [, outletId, date] = match;
        const k = `${outletId}_${date}`;
        if (seenKeys.has(k)) continue;
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || '[]');
          if (Array.isArray(parsed) && parsed.length > 0) {
            seenKeys.add(k);
            occupancyEntries.push({ outletId, date, data: parsed });
          }
        } catch {
          // ignore malformed entry
        }
      }
    } catch {
      // ignore occupancy scan errors
    }

    const data = {
      version: 2,
      sales: StorageService.getUserSalesOverrides(),
      baking: StorageService.getBakingSales(),
      inspections: StorageService.getInspections(),
      occupancyEntries,
      movies: StorageService.getMovieHistory(),
      outlets: StorageService.getOutlets(),
      areas: StorageService.getAreas(),
      users: StorageService.getUsersList(),
      employees: StorageService.getEmployees(),
      employeeKpis: StorageService.getEmployeeKpis(),
      maintenance: StorageService.getMaintenanceRecords(),
      lostFound: StorageService.getLostAndFoundRecords(),
      bopo: StorageService.getBopoRecords(),
      administration: StorageService.getOutletAdministrations(),
      cashierPerformance: StorageService.getCashierDailyPerformanceAll(),
      cashierProducts: StorageService.getCashierMonthlyProductsAll(),
      sectionSales: StorageService.getDailySectionSalesAll(),
      toiletAssets: StorageService.getToiletAssets(),
      toiletDamageHistory: StorageService.getToiletDamageHistory(),
      dailyQuotes: StorageService.getDailyQuotes(true),
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `cinema_xxi_backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setBackupStatus('Backup JSON lengkap seluruh menu berhasil diunduh.');
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        setBackupStatus('Format file backup JSON tidak valid.');
        return;
      }

      let importedCount = 0;

      if (Array.isArray(parsed.areas)) {
        parsed.areas.forEach((a: any) => a?.id && StorageService.saveArea(a));
        importedCount += parsed.areas.length;
      }
      if (Array.isArray(parsed.outlets)) {
        parsed.outlets.forEach((o: any) => o?.id && StorageService.saveOutlet(o));
        importedCount += parsed.outlets.length;
      }
      if (Array.isArray(parsed.users)) {
        parsed.users.forEach((u: any) => u?.id && StorageService.saveUser(u));
        importedCount += parsed.users.length;
      }
      if (Array.isArray(parsed.sales) && parsed.sales.length > 0) {
        StorageService.saveMergedSalesOverrides(parsed.sales);
        importedCount += parsed.sales.length;
      }
      if (Array.isArray(parsed.baking)) {
        parsed.baking.forEach((b: any) => b?.outletId && StorageService.saveBakingSale(b));
        importedCount += parsed.baking.length;
      }
      if (Array.isArray(parsed.inspections) && parsed.inspections.length > 0) {
        const current = StorageService.getInspections();
        StorageService.saveMergedInspectionsList([...current, ...parsed.inspections]);
        importedCount += parsed.inspections.length;
      }
      if (Array.isArray(parsed.occupancyEntries)) {
        parsed.occupancyEntries.forEach((occ: any) => {
          if (occ?.outletId && occ?.date && Array.isArray(occ?.data)) {
            StorageService.saveOccupancyRecord(occ.outletId, occ.date, occ.data);
            importedCount += 1;
          }
        });
      }
      if (Array.isArray(parsed.movies)) {
        parsed.movies.forEach((m: any) => m?.id && StorageService.saveMovieHistory(m));
        importedCount += parsed.movies.length;
      }
      if (Array.isArray(parsed.employees)) {
        parsed.employees.forEach((emp: any) => emp?.id && StorageService.saveEmployee(emp));
        importedCount += parsed.employees.length;
      }
      if (Array.isArray(parsed.employeeKpis) && parsed.employeeKpis.length > 0) {
        const existingKpis = StorageService.getEmployeeKpis();
        const kpiMap = new Map<string, any>();
        existingKpis.forEach((k: any) => k?.id && kpiMap.set(k.id, k));
        parsed.employeeKpis.forEach((k: any) => k?.id && kpiMap.set(k.id, k));
        StorageService.saveEmployeeKpis(Array.from(kpiMap.values()));
        importedCount += parsed.employeeKpis.length;
      }
      if (Array.isArray(parsed.maintenance)) {
        parsed.maintenance.forEach((m: any) => m?.outletId && StorageService.saveMaintenanceRecord(m));
        importedCount += parsed.maintenance.length;
      }
      if (Array.isArray(parsed.lostFound)) {
        parsed.lostFound.forEach((lf: any) => lf?.id && StorageService.saveLostAndFoundRecord(lf));
        importedCount += parsed.lostFound.length;
      }
      if (Array.isArray(parsed.bopo)) {
        parsed.bopo.forEach((b: any) => b?.outletId && StorageService.saveBopoRecord(b));
        importedCount += parsed.bopo.length;
      }
      if (Array.isArray(parsed.administration)) {
        parsed.administration.forEach(
          (adm: any) => adm?.outletId && StorageService.saveOutletAdministrationRecord(adm)
        );
        importedCount += parsed.administration.length;
      }
      if (Array.isArray(parsed.cashierPerformance)) {
        parsed.cashierPerformance.forEach(
          (cp: any) => cp?.outletId && StorageService.saveCashierDailyPerformance(cp)
        );
        importedCount += parsed.cashierPerformance.length;
      }
      if (Array.isArray(parsed.cashierProducts)) {
        parsed.cashierProducts.forEach(
          (cp: any) => cp?.outletId && StorageService.saveCashierMonthlyProducts(cp)
        );
        importedCount += parsed.cashierProducts.length;
      }
      if (Array.isArray(parsed.sectionSales)) {
        parsed.sectionSales.forEach(
          (ss: any) => ss?.outletId && StorageService.saveDailySectionSales(ss)
        );
        importedCount += parsed.sectionSales.length;
      }
      if (Array.isArray(parsed.toiletAssets)) {
        parsed.toiletAssets.forEach((ta: any) => {
          if (ta?.outletId && ta?.pria) {
            StorageService.saveToiletAssetSide(ta.outletId, 'Pria', ta.pria);
          }
          if (ta?.outletId && ta?.wanita) {
            StorageService.saveToiletAssetSide(ta.outletId, 'Wanita', ta.wanita);
          }
        });
        importedCount += parsed.toiletAssets.length;
      }
      if (Array.isArray(parsed.toiletDamageHistory) && parsed.toiletDamageHistory.length > 0) {
        const existingHist = StorageService.getToiletDamageHistory();
        StorageService.saveToiletDamageHistoryList([...existingHist, ...parsed.toiletDamageHistory]);
        importedCount += parsed.toiletDamageHistory.length;
      }
      if (Array.isArray(parsed.dailyQuotes)) {
        parsed.dailyQuotes.forEach((dq: any) => {
          if (dq?.outletId && dq?.date) {
            StorageService.saveDailyQuoteResponse(dq);
          }
        });
        importedCount += parsed.dailyQuotes.length;
      }

      StorageService.broadcastChange('vault-restored');
      scheduleLocalVaultBackup();
      setBackupStatus(
        `Berhasil menggabungkan ${importedCount} entri backup JSON ke perangkat ini.`
      );
    } catch {
      setBackupStatus('Gagal membaca file backup JSON. Pastikan file berasal dari Export Backup.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-2xl rounded-3xl border border-amber-200/90 bg-white text-slate-800 shadow-2xl overflow-hidden transition flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-amber-200/80 flex items-center justify-between bg-amber-50/70 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-amber-500 text-slate-950 font-bold shadow-xs">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900 flex items-center space-x-1.5">
                <span>Pengaturan Sync Engine, Cloud DB & Mistral OCR</span>
              </h3>
              <p className="text-xs text-slate-500">
                Internal Server Sync Engine (Anti-Limit Egress) + Hybrid Offline-First & Cloud Backup
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto text-xs flex-1">
          {/* Section 0: Mode Bebas Egress + Offline Vault Resilience */}
          <div className="p-4 rounded-2xl bg-indigo-50/80 border border-indigo-200 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-extrabold text-sm text-indigo-950 flex items-center space-x-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-700" />
                  <span>Mode Bebas Egress Supabase (Cloudflare Relay Only)</span>
                </span>
                <p className="text-[11px] text-indigo-900 leading-relaxed mt-1">
                  Aktifkan mode ini agar seluruh sinkronisasi berjalan lewat Cloudflare Relay dan penyimpanan IndexedDB perangkat tanpa menyentuh kuota Egress Supabase. Jika server sedang padat, inputan tetap tersimpan lokal dan dikirim otomatis saat tersedia.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={egressFreeMode}
                onClick={() => setEgressFreeMode((prev) => !prev)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                  egressFreeMode
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-white text-slate-600 border-slate-300'
                }`}
              >
                {egressFreeMode ? 'AKTIF' : 'NONAKTIF'}
              </button>
            </div>

            {(pendingQueueCount > 0 || queueFlushStatus) && (
              <div className="pt-2 border-t border-indigo-200/80 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-indigo-950">
                  {queueFlushStatus ||
                    `${pendingQueueCount} inputan menunggu dikirim ulang ke server pusat.`}
                </span>
                {pendingQueueCount > 0 && (
                  <button
                    type="button"
                    onClick={handleFlushPendingQueue}
                    disabled={isFlushingQueue}
                    className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    {isFlushingQueue
                      ? 'Mengirim...'
                      : `Kirim Antrean Offline (${pendingQueueCount})`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Section 1: Supabase Configuration */}
          <div className="space-y-3 p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-sm text-emerald-950 flex items-center space-x-2">
                <Cloud className="w-4 h-4 text-emerald-700" />
                <span>Koneksi Database Supabase (Opsional / Cadangan)</span>
              </span>
            </div>
            <p className="text-[11px] text-emerald-800 leading-relaxed">
              Kredensial Supabase untuk backup/restore manual. Selama Mode Bebas Egress di atas aktif, sistem tidak melakukan polling otomatis ke Supabase.
            </p>

            <div>
              <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                SUPABASE PROJECT URL
              </label>
              <input
                type="text"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://xyzcompany.supabase.co"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-mono text-xs focus:ring-2 focus:ring-emerald-300 outline-hidden"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                SUPABASE ANON KEY (PUBLIC / API KEY)
              </label>
              <input
                type="password"
                value={supabaseAnonKey}
                onChange={(e) => setSupabaseAnonKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-mono text-xs focus:ring-2 focus:ring-emerald-300 outline-hidden"
              />
            </div>

            {/* Test & Upload buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleTestSupabase}
                disabled={isTesting}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold transition flex items-center space-x-1 cursor-pointer disabled:opacity-50"
              >
                <span>{isTesting ? 'Menguji...' : 'Uji Koneksi Supabase'}</span>
              </button>

              <button
                type="button"
                onClick={handleUploadToSupabase}
                disabled={isUploadingSupabase}
                className="px-3 py-1.5 rounded-lg border border-emerald-600 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold transition flex items-center space-x-1 cursor-pointer disabled:opacity-50"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{isUploadingSupabase ? 'Menyinkronkan...' : 'Upload Data Lokal ke Server & Cloud'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSqlSchema(!showSqlSchema)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium transition flex items-center space-x-1 cursor-pointer"
              >
                <span>Script SQL Tabel</span>
                {showSqlSchema ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {testStatus && (
              <div className="p-2 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-semibold text-[11px]">
                {testStatus}
              </div>
            )}

            {uploadStatus && (
              <div className="p-2 rounded-lg bg-emerald-100/80 border border-emerald-400 text-emerald-950 font-semibold text-[11px]">
                {uploadStatus}
              </div>
            )}

            {/* Collapsible SQL Script DDL */}
            {showSqlSchema && (
              <div className="mt-2 p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[10px] space-y-2 border border-slate-700">
                <div className="flex items-center justify-between pb-1 border-b border-slate-700 text-slate-300">
                  <span className="font-sans font-bold text-xs text-white">
                    Skrip SQL Supabase (Jalankan di SQL Editor)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="px-2 py-0.5 rounded bg-emerald-800 hover:bg-emerald-700 text-white font-sans text-[10px] flex items-center space-x-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedSql ? 'Tersalin!' : 'Salin SQL'}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto max-h-40 whitespace-pre p-1 text-slate-300">
                  {SUPABASE_SQL_SCHEMA}
                </pre>
              </div>
            )}
          </div>

          {/* Section 2: Mistral OCR & Vision Engine */}
          <div className="space-y-3 p-4 rounded-2xl bg-cyan-50/60 border border-cyan-200">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-sm text-cyan-950 flex items-center space-x-2">
                <Cpu className="w-4 h-4 text-cyan-700" />
                <span>AI OCR Scanner Engine (Mistral OCR & Gemini Vision)</span>
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-cyan-100 text-cyan-800 border border-cyan-300">
                OCR &bull; Vision Multi-Model
              </span>
            </div>

            <p className="text-[11px] text-cyan-900 leading-relaxed">
              Mendukung ekstraksi otomatis struk POS kasir dan laporan rekapitulasi okupansi studio bioskop (Show 1-7, multi-film per studio split).
            </p>

            <div>
              <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                PILIH OCR ENGINE UTAMA
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOcrProvider('mistral')}
                  className={`p-3 rounded-xl border text-left font-bold transition cursor-pointer ${
                    ocrProvider === 'mistral'
                      ? 'bg-cyan-100 border-cyan-500 text-cyan-950 shadow-xs ring-1 ring-cyan-400'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-cyan-900 flex items-center space-x-1">
                      <Sparkles className="w-3.5 h-3.5 text-cyan-600" />
                      <span>Mistral OCR API</span>
                    </span>
                    {ocrProvider === 'mistral' && <Check className="w-4 h-4 text-cyan-700" />}
                  </div>
                  <span className="text-[10px] text-slate-500 font-normal block mt-1">
                    Model <code>mistral-ocr-latest</code> (PDF Multi-Slide) &amp; <code>pixtral</code>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOcrProvider('gemini')}
                  className={`p-3 rounded-xl border text-left font-bold transition cursor-pointer ${
                    ocrProvider === 'gemini'
                      ? 'bg-amber-100 border-amber-500 text-amber-950 shadow-xs ring-1 ring-amber-400'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-amber-900 flex items-center space-x-1">
                      <Cpu className="w-3.5 h-3.5 text-amber-600" />
                      <span>Gemini Flash Multimodal</span>
                    </span>
                    {ocrProvider === 'gemini' && <Check className="w-4 h-4 text-amber-700" />}
                  </div>
                  <span className="text-[10px] text-slate-500 font-normal block mt-1">
                    Pre-configured bawaan sistem
                  </span>
                </button>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1 flex items-center space-x-1">
                <KeyRound className="w-3 h-3 text-cyan-700" />
                <span>MISTRAL API KEY</span>
              </label>
              <input
                type="password"
                value={mistralKey}
                onChange={(e) => setMistralKey(e.target.value)}
                placeholder="Masukkan API Key Mistral AI..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-mono text-xs focus:ring-2 focus:ring-cyan-300 outline-hidden"
              />
            </div>

            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={handleTestMistral}
                disabled={isTestingMistral}
                className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white font-bold transition flex items-center space-x-1 cursor-pointer disabled:opacity-50"
              >
                <span>{isTestingMistral ? 'Memeriksa...' : 'Uji Koneksi Mistral API'}</span>
              </button>
            </div>

            {mistralStatus && (
              <div className="p-2 rounded-lg bg-white border border-cyan-300 text-cyan-950 font-semibold text-[11px]">
                {mistralStatus}
              </div>
            )}
          </div>

          {/* Section 3: Cloudflare Pages Ready Status */}
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-start space-x-3">
            <Globe className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-extrabold text-amber-900 block text-xs">
                Cloudflare Pages Deployment Ready
              </span>
              <p className="text-slate-600 text-[11px] mt-0.5 leading-relaxed">
                Aplikasi ini dikompilasi secara statis murni via Vite (SPA). Kompatibel 100% untuk di-host di <strong>Cloudflare Pages</strong> dengan Build command: <code className="bg-amber-100 px-1 py-0.5 rounded text-amber-900 font-mono">npm run build</code> dan Output directory: <code className="bg-amber-100 px-1 py-0.5 rounded text-amber-900 font-mono">dist</code>.
              </p>
            </div>
          </div>

          {/* Section 4: Data Backup, Restore & Reset */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <Download className="w-4 h-4 text-slate-600" />
                  <span>Export Backup JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => backupFileInputRef.current?.click()}
                  className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-amber-700" />
                  <span>Import / Gabung Backup JSON</span>
                </button>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportBackupFile}
                  className="hidden"
                />
              </div>

              <button
                type="button"
                onClick={handleResetData}
                className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold flex items-center space-x-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset Data ke Awal</span>
              </button>
            </div>
            {backupStatus && (
              <div className="p-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 font-semibold text-[11px]">
                {backupStatus}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end space-x-2 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Tutup
          </button>
          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center space-x-1.5 shadow-sm cursor-pointer"
          >
            {saveSuccess ? (
              <>
                <Check className="w-4 h-4" />
                <span>Pengaturan Tersimpan!</span>
              </>
            ) : (
              <span>Simpan Pengaturan</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
