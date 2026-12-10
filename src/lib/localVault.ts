/**
 * Local IndexedDB Snapshot Vault & Universal Offline Pending Sync Queue
 * Memastikan:
 * 1. Data aplikasi tidak pernah kosong/hilang meski kuota localStorage penuh atau server cloud sedang limit (402 / 429).
 * 2. Seluruh inputan dari semua menu tetap tersimpan & masuk ke antrean sinkronisasi otomatis saat offline / Cloudflare Worker rate-limited.
 */

const IDB_NAME = 'CinemaXXIVaultDB';
const IDB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';

const PENDING_UPSERTS_KEY = 'cinema_xxi_universal_pending_upserts_v1';

// Daftar key penting di localStorage yang dicadangkan otomatis ke IndexedDB
export const VAULT_BACKUP_KEYS = [
  'cinema_xxi_user_sales_overrides',
  'cinema_xxi_recent_sales_v1',
  'cinema_xxi_baking_sales',
  'cinema_xxi_recent_inspections_v2',
  'cinema_xxi_toilet_inspections',
  'cinema_xxi_toilet_assets',
  'cinema_xxi_toilet_damage_history',
  'cinema_xxi_outlets',
  'cinema_xxi_areas',
  'cinema_xxi_users_list',
  'cinema_xxi_employees',
  'cinema_xxi_employee_kpis',
  'cinema_xxi_maintenance_records',
  'cinema_xxi_lost_and_found',
  'cinema_xxi_bopo_records',
  'cinema_xxi_outlet_administration',
  'cinema_xxi_cashier_performance_daily',
  'cinema_xxi_cashier_monthly_products',
  'cinema_xxi_daily_section_sales',
  'cinema_xxi_movie_genres',
  'cinema_xxi_movies_history',
  'cinema_xxi_daily_quotes',
  'cinema_xxi_occupancy_manifest',
  'cinema_xxi_config',
  PENDING_UPSERTS_KEY,
] as const;

export interface PendingSyncUpsertEntry {
  key: string; // `${table}::${recordId}`
  table: string;
  record: any;
  queuedAt: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let backupTimer: ReturnType<typeof setTimeout> | null = null;

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbPut(key: string, value: string): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      store.put({ key, value, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAll(): Promise<Record<string, string>> {
  const db = await openVaultDb();
  if (!db) return {};
  return await new Promise<Record<string, string>>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const map: Record<string, string> = {};
        const items = Array.isArray(req.result) ? req.result : [];
        for (const item of items) {
          if (item && typeof item.key === 'string' && typeof item.value === 'string') {
            map[item.key] = item.value;
          }
        }
        resolve(map);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

/**
 * Cadangkan seluruh key penting dari localStorage ke IndexedDB secara debounced (tanpa membebani UI).
 */
export function scheduleLocalVaultBackup(): void {
  if (typeof window === 'undefined') return;
  if (backupTimer) clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupTimer = null;
    void snapshotLocalStorageToVault();
  }, 1500);
}

export async function snapshotLocalStorageToVault(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    for (const key of VAULT_BACKUP_KEYS) {
      const raw = localStorage.getItem(key);
      if (raw && raw !== '[]' && raw !== '{}' && raw !== 'null') {
        await idbPut(key, raw);
      }
    }
    // Backup juga record okupansi per-outlet dari manifest jika ada
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('cinema_xxi_occupancy_records_')) {
        const val = localStorage.getItem(k);
        if (val && val !== '[]') {
          await idbPut(k, val);
        }
      }
    }
  } catch {
    // ignore vault error
  }
}

/**
 * Pulihkan data dari IndexedDB ke localStorage jika ada key penting yang kosong/terhapus oleh browser.
 * Mengembalikan true jika ada data yang berhasil dipulihkan.
 */
export async function restoreLocalVaultIfEmpty(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const vaultMap = await idbGetAll();
    const entries = Object.entries(vaultMap);
    if (entries.length === 0) return false;

    let restoredAny = false;
    for (const [key, value] of entries) {
      if (!value || value === '[]' || value === '{}' || value === 'null') continue;
      const existing = localStorage.getItem(key);
      const isExistingEmpty =
        !existing || existing === '[]' || existing === '{}' || existing === 'null';
      if (isExistingEmpty) {
        try {
          localStorage.setItem(key, value);
          restoredAny = true;
        } catch {
          // localStorage penuh; biarkan yang lain
        }
      }
    }
    if (restoredAny) {
      try {
        window.dispatchEvent(
          new CustomEvent('cinema-xxi-storage-update', { detail: { type: 'vault-restored' } })
        );
      } catch {
        // ignore
      }
    }
    return restoredAny;
  } catch {
    return false;
  }
}

// ==================== UNIVERSAL OFFLINE PENDING UPSERT QUEUE ====================

export function readPendingUpserts(): PendingSyncUpsertEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PENDING_UPSERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingUpserts(entries: PendingSyncUpsertEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (entries.length === 0) {
      localStorage.removeItem(PENDING_UPSERTS_KEY);
    } else {
      // Batasi max 120 item terbaru agar tidak memenuhi kuota localStorage
      localStorage.setItem(PENDING_UPSERTS_KEY, JSON.stringify(entries.slice(-120)));
    }
  } catch {
    // ignore quota error
  }
  try {
    void idbPut(PENDING_UPSERTS_KEY, JSON.stringify(entries.slice(-120)));
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(
      new CustomEvent('cinema-xxi-pending-sync-changed', {
        detail: { count: entries.length },
      })
    );
  } catch {
    // ignore
  }
}

export function getPendingUpsertCount(): number {
  return readPendingUpserts().length;
}

export function queuePendingUpsert(table: string, records: any): void {
  if (typeof window === 'undefined' || !table || !records) return;
  const list = (Array.isArray(records) ? records : [records]).filter(
    (r) => r && typeof r === 'object' && r.id
  );
  if (list.length === 0) return;

  const existing = readPendingUpserts();
  const map = new Map<string, PendingSyncUpsertEntry>();
  for (const item of existing) {
    if (item && item.key) {
      map.set(item.key, item);
    }
  }

  const nowIso = new Date().toISOString();
  for (const rec of list) {
    const entryKey = `${table}::${String(rec.id)}`;
    map.set(entryKey, {
      key: entryKey,
      table,
      record: rec,
      queuedAt: nowIso,
    });
  }

  writePendingUpserts(Array.from(map.values()));
}

export function removePendingUpsertKeys(keysToRemove: string[]): void {
  if (keysToRemove.length === 0) return;
  const removeSet = new Set(keysToRemove);
  const next = readPendingUpserts().filter((item) => !removeSet.has(item.key));
  writePendingUpserts(next);
}
