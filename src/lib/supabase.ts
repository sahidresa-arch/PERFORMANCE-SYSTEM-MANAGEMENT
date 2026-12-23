import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  StorageService,
  normalizeToiletBrandName,
  safeGetLocalStorageItem,
  safeSetLocalStorageItem,
  safeRemoveLocalStorageItem,
} from './storage';
import {
  Area,
  Outlet,
  DailySalesRecord,
  BakingSaleRecord,
  ToiletInspectionRecord,
  Employee,
  EmployeeKpiRecord,
  CashierDailyPerformanceRecord,
  CashierMonthlyProductRecord,
  DailySectionSalesRecord,
  ToiletDamageHistoryRecord,
} from '../types';
import { resolveMigratedOutletId } from './data/aparExtraOutlets';
import {
  queuePendingUpsert,
  readPendingUpserts,
  removePendingUpsertKeys,
  scheduleLocalVaultBackup,
} from './localVault';

let supabaseInstance: SupabaseClient | null = null;
let currentClientKey = '';

/**
 * SQL Schema DDL untuk pembuatan tabel di Supabase Dashboard
 */
export const SUPABASE_SQL_SCHEMA = `-- ===================================================
-- CINEMA XXI EXECUTIVE SUITE - SUPABASE DATABASE DDL
-- Jalankan skrip ini di SQL Editor pada Supabase Dashboard
-- ===================================================

-- 1. Tabel Sales Harian POS Kasir (Show 1 - 5)
CREATE TABLE IF NOT EXISTS public.cinema_sales (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    date DATE NOT NULL,
    shows JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Tabel Rekap Okupansi Studio & Show (Show 1 - 7)
CREATE TABLE IF NOT EXISTS public.cinema_occupancy (
    id TEXT PRIMARY KEY, -- Format: {outlet_id}_{date}
    outlet_id TEXT NOT NULL,
    date DATE NOT NULL,
    rows JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Tabel Penjualan Baking XXI
CREATE TABLE IF NOT EXISTS public.cinema_baking (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    date DATE NOT NULL,
    target_baking NUMERIC DEFAULT 0,
    achieve_baking NUMERIC DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Tabel Card Inspection Toilet (Happy Room Care)
CREATE TABLE IF NOT EXISTS public.cinema_inspections (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    date DATE NOT NULL,
    show_number INT NOT NULL,
    type TEXT NOT NULL,
    inspector_name TEXT NOT NULL,
    time TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT DEFAULT 'Sudah Lapor',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Tabel HC Area - Data Karyawan (cinema_employees)
CREATE TABLE IF NOT EXISTS public.cinema_employees (
    id TEXT PRIMARY KEY,
    nik TEXT NOT NULL,
    name TEXT NOT NULL,
    jabatan TEXT NOT NULL,
    divisi TEXT NOT NULL,
    outlet_id TEXT NOT NULL,
    gender TEXT DEFAULT 'L',
    tanggal_lahir TEXT DEFAULT '-',
    status_kerja TEXT DEFAULT 'Kontrak',
    tanggal_kontrak TEXT DEFAULT '2026-01-01',
    habis_kontrak TEXT DEFAULT '-',
    phone TEXT DEFAULT '-',
    photo_url TEXT DEFAULT '',
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 6. Tabel HC Area - Penilaian KPI Karyawan (cinema_employee_kpis)
CREATE TABLE IF NOT EXISTS public.cinema_employee_kpis (
    id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL,
    month TEXT NOT NULL,
    score NUMERIC DEFAULT 0,
    notes TEXT DEFAULT '',
    graded_by TEXT DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7. Indeks performa pencarian query
CREATE INDEX IF NOT EXISTS idx_cinema_sales_outlet_date ON public.cinema_sales(outlet_id, date);
CREATE INDEX IF NOT EXISTS idx_cinema_occupancy_outlet_date ON public.cinema_occupancy(outlet_id, date);
CREATE INDEX IF NOT EXISTS idx_cinema_inspections_outlet_date ON public.cinema_inspections(outlet_id, date);
CREATE INDEX IF NOT EXISTS idx_cinema_employees_outlet ON public.cinema_employees(outlet_id);
CREATE INDEX IF NOT EXISTS idx_cinema_employees_nik ON public.cinema_employees(nik);
CREATE INDEX IF NOT EXISTS idx_cinema_employee_kpis_emp_month ON public.cinema_employee_kpis(employee_id, month);

-- 8. Aktifkan Row Level Security (RLS) dengan Policy Akses Anon & Authenticated
ALTER TABLE public.cinema_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_occupancy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_baking ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinema_employee_kpis ENABLE ROW LEVEL SECURITY;

-- Pastikan role anon & authenticated memiliki hak akses SELECT/INSERT/UPDATE/DELETE ke tabel asli
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- Policy SELECT eksplisit agar Realtime postgres_changes & user outlet dapat membaca datanya sendiri
DROP POLICY IF EXISTS "Allow outlet select on cinema_sales" ON public.cinema_sales;
CREATE POLICY "Allow outlet select on cinema_sales" ON public.cinema_sales FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_sales" ON public.cinema_sales;
CREATE POLICY "Allow anon all on cinema_sales" ON public.cinema_sales FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow outlet select on cinema_occupancy" ON public.cinema_occupancy;
CREATE POLICY "Allow outlet select on cinema_occupancy" ON public.cinema_occupancy FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_occupancy" ON public.cinema_occupancy;
CREATE POLICY "Allow anon all on cinema_occupancy" ON public.cinema_occupancy FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow outlet select on cinema_baking" ON public.cinema_baking;
CREATE POLICY "Allow outlet select on cinema_baking" ON public.cinema_baking FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_baking" ON public.cinema_baking;
CREATE POLICY "Allow anon all on cinema_baking" ON public.cinema_baking FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow outlet select on cinema_inspections" ON public.cinema_inspections;
CREATE POLICY "Allow outlet select on cinema_inspections" ON public.cinema_inspections FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_inspections" ON public.cinema_inspections;
CREATE POLICY "Allow anon all on cinema_inspections" ON public.cinema_inspections FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow outlet select on cinema_employees" ON public.cinema_employees;
CREATE POLICY "Allow outlet select on cinema_employees" ON public.cinema_employees FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_employees" ON public.cinema_employees;
CREATE POLICY "Allow anon all on cinema_employees" ON public.cinema_employees FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow outlet select on cinema_employee_kpis" ON public.cinema_employee_kpis;
CREATE POLICY "Allow outlet select on cinema_employee_kpis" ON public.cinema_employee_kpis FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Allow anon all on cinema_employee_kpis" ON public.cinema_employee_kpis;
CREATE POLICY "Allow anon all on cinema_employee_kpis" ON public.cinema_employee_kpis FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 9. Aktifkan REPLICA IDENTITY FULL & Supabase Realtime Publication pada Tabel Asli (bukan VIEW)
ALTER TABLE public.cinema_sales REPLICA IDENTITY FULL;
ALTER TABLE public.cinema_occupancy REPLICA IDENTITY FULL;
ALTER TABLE public.cinema_baking REPLICA IDENTITY FULL;
ALTER TABLE public.cinema_inspections REPLICA IDENTITY FULL;
ALTER TABLE public.cinema_employees REPLICA IDENTITY FULL;
ALTER TABLE public.cinema_employee_kpis REPLICA IDENTITY FULL;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH tbl IN ARRAY ARRAY[
    'cinema_sales',
    'cinema_occupancy',
    'cinema_baking',
    'cinema_inspections',
    'cinema_employees',
    'cinema_employee_kpis'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
`;

export function sanitizeSupabaseBaseUrl(rawUrl: string): string {
  return (rawUrl || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

const DEVICE_CLIENT_ID = `dev_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
let hybridClientInstance: SupabaseClient | null = null;
let hybridClientKey = '';
let quotaBackoffUntil = 0;
const SUPA_BLOCKED_UNTIL_KEY = 'cinema_xxi_supa_blocked_until_v1';
const WORKER_429_UNTIL_KEY = 'cinema_xxi_worker_429_until_v1';

let supabaseBillingBlockedUntil = (() => {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(safeGetLocalStorageItem(SUPA_BLOCKED_UNTIL_KEY) || 0) || 0;
  } catch {
    return 0;
  }
})();
let workerGlobalRateLimitUntil = (() => {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(safeGetLocalStorageItem(WORKER_429_UNTIL_KEY) || 0) || 0;
  } catch {
    return 0;
  }
})();
let lastSupabaseMetaPollAt = 0;
let forceBypassSupaMetaSkip = false;

export function isEgressFreeModeActive(): boolean {
  try {
    return StorageService.getConfig().egressFreeMode !== false;
  } catch {
    return true;
  }
}

export function isSupabaseBillingRestricted(): boolean {
  return Date.now() < supabaseBillingBlockedUntil;
}

export function shouldSkipSupabaseCloud(): boolean {
  return isEgressFreeModeActive() || isSupabaseBillingRestricted();
}

export function clearSupabaseBillingBlock(): void {
  supabaseBillingBlockedUntil = 0;
  if (typeof window !== 'undefined') {
    safeRemoveLocalStorageItem(SUPA_BLOCKED_UNTIL_KEY);
  }
}

function markSupabaseBillingRestricted(): void {
  // Block Supabase retries for 6 hours when HTTP 402 / egress quota hits so app never stalls on cloud egress
  supabaseBillingBlockedUntil = Date.now() + 6 * 60 * 60 * 1000;
  if (typeof window !== 'undefined') {
    safeSetLocalStorageItem(SUPA_BLOCKED_UNTIL_KEY, String(supabaseBillingBlockedUntil));
    try {
      window.dispatchEvent(
        new CustomEvent('cinema-xxi-supabase-quota', {
          detail: { restricted: true, blockedUntil: supabaseBillingBlockedUntil },
        })
      );
    } catch {
      // ignore
    }
  }
}

export function isWorkerRateLimited(): boolean {
  return Date.now() < workerGlobalRateLimitUntil;
}

export function getWorkerRateLimitUntil(): number {
  return workerGlobalRateLimitUntil;
}

function markWorkerRateLimited(origin?: string): void {
  const until = Date.now() + 60 * 1000;
  const currentOrigin = typeof window !== 'undefined' ? window.location?.origin || '' : '';
  const isExternalOrigin = Boolean(origin && currentOrigin && origin !== currentOrigin);

  if (origin) {
    workerEndpointBackoffUntil.set(origin, isExternalOrigin ? Date.now() + 30 * 60 * 1000 : until);
  }
  // Jangan blokir mesin sinkronisasi same-origin (Express/Cloud Run/Node) hanya karena Worker eksternal kena 429/1027
  if (isExternalOrigin) {
    return;
  }

  workerGlobalRateLimitUntil = until;
  if (typeof window !== 'undefined') {
    safeSetLocalStorageItem(WORKER_429_UNTIL_KEY, String(until));
    try {
      window.dispatchEvent(
        new CustomEvent('cinema-xxi-worker-ratelimit', { detail: { limited: true, until } })
      );
    } catch {
      // ignore
    }
  }
}

export function clearWorkerRateLimit(): void {
  if (workerGlobalRateLimitUntil === 0) return;
  workerGlobalRateLimitUntil = 0;
  workerEndpointBackoffUntil.clear();
  if (typeof window !== 'undefined') {
    safeRemoveLocalStorageItem(WORKER_429_UNTIL_KEY);
    try {
      window.dispatchEvent(
        new CustomEvent('cinema-xxi-worker-ratelimit', { detail: { limited: false, until: 0 } })
      );
    } catch {
      // ignore
    }
  }
}

function isQuotaOrBillingError(err: any): boolean {
  if (!err) return false;
  const status = Number(err.status || err.code || 0);
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  return (
    status === 402 ||
    msg.includes('exceed_egress_quota') ||
    msg.includes('egress') ||
    msg.includes('quota') ||
    msg.includes('spend cap') ||
    msg.includes('payment required') ||
    msg.includes('restricted')
  );
}

const LIVE_WORKER_ORIGINS = [
  'https://performance-system-management.bdv3.workers.dev',
  'https://performance-system-management-v2.bdv3.workers.dev',
];

const workerEndpointBackoffUntil = new Map<string, number>();

function isExpressBridgeHost(hostname?: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    host.endsWith('.webcontainer.io')
  );
}

function getWorkerSyncEndpoints(
  action: 'query' | 'upsert' | 'status',
  _isSeedMode = false
): string[] {
  const endpoints = [`/api/sync/${action}`];
  // Always use the single same-origin endpoint first to halve request bursts
  // (especially on AI Studio preview where Express already bridges to live workers).
  // callInternalSyncQuery / sendInternalSyncUpsertDirect fall back to LIVE_WORKER_ORIGINS[0] only if primary fails.
  return endpoints;
}

function isPreviewBridgeHost(): boolean {
  if (typeof window === 'undefined') return false;
  return isExpressBridgeHost(window.location?.hostname || '');
}

function mergeSyncRowObjects(rowA: any, rowB: any): any {
  if (!rowA) return rowB;
  if (!rowB) return rowA;
  const tsA = rowA.updated_at ? new Date(rowA.updated_at).getTime() : 0;
  const tsB = rowB.updated_at ? new Date(rowB.updated_at).getTime() : 0;
  const older = tsA <= tsB ? rowA : rowB;
  const newer = tsA <= tsB ? rowB : rowA;

  if (
    Array.isArray(older.shows) &&
    Array.isArray(newer.shows) &&
    (String(newer.id || '').startsWith('__SYSTEM_SYNC_') ||
      String(newer.id || '').startsWith('__INSP_DATE_'))
  ) {
    const firstSample = newer.shows[0] || older.shows[0];
    if (
      firstSample &&
      typeof firstSample === 'object' &&
      !Array.isArray(firstSample) &&
      (firstSample.id ||
        (firstSample.outletId && (firstSample.date || firstSample.month || firstSample.year !== undefined)))
    ) {
      const itemMap = new Map<string, any>();
      const getKey = (item: any, idx: number) => {
        if (!item || typeof item !== 'object') return `idx_${idx}`;
        if (item.outletId && item.date && item.showNumber !== undefined && item.type) {
          return `${item.outletId}-${item.date}-show${Number(item.showNumber)}-${item.type}`;
        }
        if (item.outletId && item.date && Array.isArray(item.shows) && !item.nik) {
          return `${item.outletId}_${item.date}`;
        }
        if (item.outletId && item.year !== undefined && item.month !== undefined) {
          return `${item.outletId}_${item.year}_${item.month}`;
        }
        if (item.id) return String(item.id);
        if (item.outletId && item.date && item.nik) {
          return `${item.outletId}_${item.date}_${item.nik}`;
        }
        if (item.outletId && item.date) {
          return `${item.outletId}_${item.date}`;
        }
        if (item.outletId && item.month) {
          return `${item.outletId}_${item.month}`;
        }
        return `idx_${idx}`;
      };
      const isToiletAssetsRow = String(newer.id || '') === '__SYSTEM_SYNC_TOILET_ASSETS__';
      const putItem = (it: any, idx: number) => {
        const k = getKey(it, idx);
        const prev = itemMap.get(k);
        if (!prev) {
          itemMap.set(k, it);
        } else if (isToiletAssetsRow) {
          const nextPria =
            it.pria && (!prev.pria || (it.pria.updatedAt || '') >= (prev.pria.updatedAt || ''))
              ? it.pria
              : prev.pria;
          const nextWanita =
            it.wanita && (!prev.wanita || (it.wanita.updatedAt || '') >= (prev.wanita.updatedAt || ''))
              ? it.wanita
              : prev.wanita;
          const itLatest = it.updatedAt || '';
          const prevLatest = prev.updatedAt || '';
          itemMap.set(k, {
            id: k,
            outletId: it.outletId || prev.outletId || k,
            pria: nextPria,
            wanita: nextWanita,
            updatedAt: itLatest >= prevLatest ? itLatest : prevLatest,
            updatedBy: itLatest >= prevLatest ? it.updatedBy || prev.updatedBy : prev.updatedBy || it.updatedBy,
          });
        } else {
          const pTs = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
          const nTs = it.updatedAt ? new Date(it.updatedAt).getTime() : 0;
          if (nTs >= pTs) {
            itemMap.set(k, it);
          }
        }
      };
      older.shows.forEach((it: any, i: number) => putItem(it, i));
      newer.shows.forEach((it: any, i: number) => putItem(it, i));
      return {
        ...newer,
        shows: Array.from(itemMap.values()),
      };
    }
  }

  if (Array.isArray(older.rows) || Array.isArray(newer.rows)) {
    const olderHasRows = Array.isArray(older.rows) && older.rows.length > 0;
    const newerHasRows = Array.isArray(newer.rows) && newer.rows.length > 0;
    if (!newerHasRows && olderHasRows) {
      return older;
    }
  }

  return newer;
}

async function callInternalSyncQuery(payload: any): Promise<any> {
  if (isWorkerRateLimited()) {
    return null;
  }
  const endpoints = getWorkerSyncEndpoints('query', false);

  const fetchOne = async (url: string) => {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.status === 429 || (url.startsWith('http') && !contentType.includes('application/json'))) {
        const origin = url.startsWith('http')
          ? new URL(url).origin
          : typeof window !== 'undefined'
          ? window.location.origin
          : undefined;
        markWorkerRateLimited(origin);
        return null;
      }
      if (resp.status >= 500 && url.startsWith('http')) {
        try {
          workerEndpointBackoffUntil.set(new URL(url).origin, Date.now() + 60000);
        } catch {
          // ignore
        }
      }
      if (resp.ok && contentType.includes('application/json')) {
        clearWorkerRateLimit();
        return await resp.json();
      }
    } catch {
      // ignore network error or timeout
    }
    return null;
  };

  if (endpoints.length === 1) {
    const primaryRes = await fetchOne(endpoints[0]);
    if (
      !primaryRes &&
      typeof window !== 'undefined' &&
      window.location?.origin !== LIVE_WORKER_ORIGINS[0] &&
      Date.now() >= (workerEndpointBackoffUntil.get(LIVE_WORKER_ORIGINS[0]) || 0)
    ) {
      return fetchOne(`${LIVE_WORKER_ORIGINS[0]}/api/sync/query`);
    }
    return primaryRes;
  }

  const results = (await Promise.all(endpoints.map(fetchOne))).filter(Boolean);
  if (results.length === 0) return null;
  if (results.length === 1) return results[0];

  if (payload.headOnly) {
    const maxCount = Math.max(...results.map((r: any) => Number(r?.count || 0)));
    return { data: null, count: maxCount, error: null };
  }

  if (payload.singleMode === 'maybeSingle' || payload.singleMode === 'single') {
    let bestRow: any = null;
    for (const res of results) {
      const candidate = res?.data;
      if (!candidate) continue;
      if (!bestRow) {
        bestRow = candidate;
      } else {
        bestRow = mergeSyncRowObjects(bestRow, candidate);
      }
    }
    return { data: bestRow, error: null };
  }

  // Merge array results across endpoints by row.id additively picking newest updated_at
  const mergedMap = new Map<string, any>();
  for (const res of results) {
    const list = Array.isArray(res?.data) ? res.data : [];
    for (const row of list) {
      if (!row || !row.id) continue;
      const key = String(row.id);
      const prev = mergedMap.get(key);
      if (!prev) {
        mergedMap.set(key, row);
      } else {
        mergedMap.set(key, mergeSyncRowObjects(prev, row));
      }
    }
  }

  return { data: Array.from(mergedMap.values()), error: null };
}

async function sendInternalSyncUpsertDirect(payload: any): Promise<{ ok: boolean; data: any }> {
  const endpoints = getWorkerSyncEndpoints('upsert', Boolean(payload?.seedMode));

  const postOne = async (url: string): Promise<{ ok: boolean; data: any }> => {
    try {
      const fetchPromise = fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 15000)
      );
      const resp = await Promise.race([fetchPromise, timeoutPromise]);
      const contentType = resp ? resp.headers.get('content-type') || '' : '';
      if (resp && (resp.status === 429 || (url.startsWith('http') && !contentType.includes('application/json')))) {
        const origin = url.startsWith('http')
          ? new URL(url).origin
          : typeof window !== 'undefined'
          ? window.location.origin
          : undefined;
        markWorkerRateLimited(origin);
        return { ok: false, data: null };
      }
      if (resp && resp.status >= 500 && url.startsWith('http')) {
        try {
          workerEndpointBackoffUntil.set(new URL(url).origin, Date.now() + 60000);
        } catch {
          // ignore
        }
      }
      if (resp && resp.ok && contentType.includes('application/json')) {
        clearWorkerRateLimit();
        const json = await resp.json();
        return { ok: true, data: json.data };
      }
    } catch {
      // try remaining endpoints
    }
    return { ok: false, data: null };
  };

  const settled = await Promise.allSettled(endpoints.map(postOne));
  let primaryOk = false;
  let primaryData: any = null;

  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value.ok) {
      if (!primaryOk) {
        primaryOk = true;
        primaryData = res.value.data;
      }
    }
  }

  if (
    !primaryOk &&
    endpoints.length === 1 &&
    !payload?.seedMode &&
    typeof window !== 'undefined' &&
    window.location?.origin !== LIVE_WORKER_ORIGINS[0] &&
    Date.now() >= (workerEndpointBackoffUntil.get(LIVE_WORKER_ORIGINS[0]) || 0)
  ) {
    const fallbackRes = await postOne(`${LIVE_WORKER_ORIGINS[0]}/api/sync/upsert`);
    if (fallbackRes.ok) {
      return fallbackRes;
    }
  }

  return { ok: primaryOk, data: primaryData };
}

async function callInternalSyncUpsert(payload: any): Promise<{ ok: boolean; data: any }> {
  if (isWorkerRateLimited()) {
    if (!payload?.seedMode && payload?.table && payload?.records) {
      queuePendingUpsert(payload.table, payload.records);
    }
    return { ok: false, data: null };
  }

  const res = await sendInternalSyncUpsertDirect(payload);
  if (!res.ok && !payload?.seedMode && payload?.table && payload?.records) {
    queuePendingUpsert(payload.table, payload.records);
  }
  return res;
}

let isFlushingUniversalPending = false;
export async function flushUniversalPendingUpserts(bypassRateLimit = false): Promise<{
  flushed: number;
  remaining: number;
}> {
  if (isFlushingUniversalPending) {
    return { flushed: 0, remaining: readPendingUpserts().length };
  }
  const pending = readPendingUpserts();
  if (pending.length === 0) return { flushed: 0, remaining: 0 };
  if (!bypassRateLimit && isWorkerRateLimited()) {
    return { flushed: 0, remaining: pending.length };
  }

  isFlushingUniversalPending = true;
  if (bypassRateLimit) {
    clearWorkerRateLimit();
  }
  try {
    // Group pending records by table to minimize Worker HTTP calls
    const byTable = new Map<string, typeof pending>();
    for (const item of pending) {
      const list = byTable.get(item.table) || [];
      list.push(item);
      byTable.set(item.table, list);
    }

    const succeededKeys: string[] = [];
    for (const [table, items] of byTable.entries()) {
      const res = await sendInternalSyncUpsertDirect({
        table,
        records: items.map((it) => it.record),
        clientId: DEVICE_CLIENT_ID,
        returnFull: false,
      });
      if (res.ok) {
        items.forEach((it) => succeededKeys.push(it.key));
      } else {
        break; // Stop if Worker still offline/429
      }
    }

    if (succeededKeys.length > 0) {
      removePendingUpsertKeys(succeededKeys);
    }
    return {
      flushed: succeededKeys.length,
      remaining: readPendingUpserts().length,
    };
  } finally {
    isFlushingUniversalPending = false;
  }
}

function createInternalTableQueryBuilder(table: string, rawSupabase: SupabaseClient | null) {
  let selectCols = '*';
  let headOnly = false;
  const eqFilters: Array<{ col: string; val: any }> = [];
  let inFilter: { col: string; vals: any[] } | null = null;
  let likeFilter: { col: string; pattern: string } | null = null;
  let singleMode: 'none' | 'maybeSingle' | 'single' = 'none';

  const executeSelect = async (): Promise<{ data: any; error: any; count?: number }> => {
    const fetchInternal = () =>
      callInternalSyncQuery({
        table,
        columns: selectCols,
        eqFilters,
        inFilter,
        likeFilter,
        singleMode,
        headOnly,
      });

    // Fetch from Internal Server Sync Engine first; only poll Supabase Cloud for routine metadata checks once every 90s (or when Internal Server is empty) to keep Log Ingestion & Egress near 0
    const isMetaHeartbeat = selectCols.replace(/\s+/g, '') === 'id,updated_at';
    const internalRes = await fetchInternal();
    const hasWarmInternalData =
      internalRes?.data !== null &&
      internalRes?.data !== undefined &&
      (!Array.isArray(internalRes.data) || internalRes.data.length > 0);
    const hasWarmInternalMeta =
      isMetaHeartbeat && Array.isArray(internalRes?.data) && internalRes.data.length > 0;
    const shouldSkipSupaMeta =
      !forceBypassSupaMetaSkip &&
      hasWarmInternalMeta &&
      Date.now() - lastSupabaseMetaPollAt < 15000;

    const isPerDateInspectionQuery =
      likeFilter?.col === 'id' && likeFilter.pattern.startsWith('__INSP_DATE_');

    const fetchSupa = async () => {
      if (!rawSupabase) return null;
      // Mode Bebas Egress / 402 Circuit Breaker: lewati query Supabase agar tidak tergantung kuota egress
      if (shouldSkipSupabaseCloud()) {
        return null;
      }
      // Only honor general circuit-breaker backoff if Internal Server has warm data; on Static Workers or per-date inspection pulls, still query Supabase
      if (!forceBypassSupaMetaSkip && !isPerDateInspectionQuery && hasWarmInternalData && Date.now() < quotaBackoffUntil) {
        return null;
      }
      try {
        let q: any = rawSupabase
          .from(table)
          .select(selectCols, headOnly ? { count: 'exact', head: true } : undefined);
        for (const f of eqFilters) {
          q = q.eq(f.col, f.val);
        }
        if (inFilter) {
          q = q.in(inFilter.col, inFilter.vals);
        }
        if (likeFilter) {
          q = q.like(likeFilter.col, likeFilter.pattern);
        }
        if (singleMode === 'maybeSingle') {
          q = q.maybeSingle();
        } else if (singleMode === 'single') {
          q = q.single();
        }

        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 15000)
        );
        const supaRes: any = await Promise.race([q, timeoutPromise]);
        if (supaRes && !supaRes.error) {
          return supaRes;
        }
        if (isQuotaOrBillingError(supaRes?.error)) {
          markSupabaseBillingRestricted();
        } else if ((!supaRes || supaRes.error) && hasWarmInternalData) {
          quotaBackoffUntil = Date.now() + 45000;
        }
      } catch (err) {
        if (isQuotaOrBillingError(err)) {
          markSupabaseBillingRestricted();
        } else if (hasWarmInternalData) {
          quotaBackoffUntil = Date.now() + 45000;
        }
      }
      return null;
    };

    let supaRes: any = null;
    if (!shouldSkipSupaMeta) {
      if (isMetaHeartbeat) {
        lastSupabaseMetaPollAt = Date.now();
      }
      supaRes = await fetchSupa();
    }

    if (headOnly) {
      const count = Math.max(internalRes?.count ?? 0, supaRes?.count ?? 0);
      return { data: null, error: null, count };
    }

    // Filter out corrupted empty cinema_occupancy rows from Supabase so they never overwrite valid studio data
    const filterValidOccupancy = (input: any): any => {
      if (table !== 'cinema_occupancy' || !input) return input;
      if (Array.isArray(input)) {
        return input.filter(
          (r) =>
            r &&
            Array.isArray(r.rows) &&
            r.rows.length > 0 &&
            !/^20(0\d|1\d)-/.test(String(r.date || ''))
        );
      }
      if (typeof input === 'object') {
        return Array.isArray(input.rows) &&
          input.rows.length > 0 &&
          !/^20(0\d|1\d)-/.test(String(input.date || ''))
          ? input
          : null;
      }
      return input;
    };

    const validSupaData = filterValidOccupancy(supaRes?.data);
    const validIntData = filterValidOccupancy(internalRes?.data);

    // Cache full rows from Supabase into Internal Server so Internal Server always stays warm
    if (
      validSupaData &&
      (selectCols === '*' ||
        selectCols.includes('shows') ||
        selectCols.includes('rows') ||
        selectCols.includes('config'))
    ) {
      const rowsToCache = Array.isArray(validSupaData) ? validSupaData : [validSupaData];
      if (rowsToCache.length > 0 && rowsToCache[0]?.id) {
        callInternalSyncUpsert({
          table,
          records: rowsToCache,
          clientId: DEVICE_CLIENT_ID,
          seedMode: true,
        }).catch(() => {});
      }
    }

    if (singleMode === 'maybeSingle' || singleMode === 'single') {
      const intRow = validIntData || null;
      const supRow = validSupaData || null;
      const chosen = mergeSyncRowObjects(intRow, supRow);
      if (!chosen && singleMode === 'single') {
        return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
      }
      return { data: chosen, error: null };
    }

    const intList = Array.isArray(validIntData) ? validIntData : [];
    const supList = Array.isArray(validSupaData) ? validSupaData : [];

    if (intList.length > 0 && supList.length > 0) {
      const mergedMap = new Map<string, any>();
      for (const r of supList) {
        if (r && r.id) mergedMap.set(String(r.id), r);
      }
      for (const r of intList) {
        if (r && r.id) {
          const key = String(r.id);
          const prev = mergedMap.get(key);
          if (!prev) {
            mergedMap.set(key, r);
          } else {
            mergedMap.set(key, mergeSyncRowObjects(prev, r));
          }
        }
      }
      return { data: Array.from(mergedMap.values()), error: null };
    }

    return {
      data: intList.length > 0 ? intList : supList,
      error: null,
    };
  };

  const builder: any = {
    select(cols = '*', opts?: { count?: string; head?: boolean }) {
      selectCols = cols;
      if (opts?.head) headOnly = true;
      return builder;
    },
    eq(col: string, val: any) {
      eqFilters.push({ col, val });
      return builder;
    },
    in(col: string, vals: any[]) {
      inFilter = { col, vals };
      return builder;
    },
    like(col: string, pattern: string) {
      likeFilter = { col, pattern };
      return builder;
    },
    maybeSingle() {
      singleMode = 'maybeSingle';
      return executeSelect();
    },
    single() {
      singleMode = 'single';
      return executeSelect();
    },
    then(onfulfilled?: (value: any) => any, onrejected?: (reason: any) => any) {
      return executeSelect().then(onfulfilled, onrejected);
    },
    async upsert(records: any, options?: any) {
      const upsertToRawSupabaseSafely = async () => {
        if (!rawSupabase) {
          return { data: null, error: null, cloudSynced: false, billingRestricted: false };
        }
        if (shouldSkipSupabaseCloud()) {
          return {
            data: null,
            error: null,
            cloudSynced: false,
            billingRestricted: isSupabaseBillingRestricted(),
          };
        }
        try {
          const incomingList = (Array.isArray(records) ? records : [records]).filter(Boolean);
          if (incomingList.length === 0) return { data: null, error: null, cloudSynced: false, billingRestricted: false };

          if (table === 'cinema_occupancy') {
            const validOccList = incomingList
              .filter((r) => r && r.id && Array.isArray(r.rows) && r.rows.length > 0)
              .map((r) => ({
                id: r.id,
                outlet_id: r.outlet_id,
                date: r.date,
                rows: r.rows,
                updated_at: r.updated_at || new Date().toISOString(),
              }));
            if (validOccList.length === 0) return { data: null, error: null, cloudSynced: false, billingRestricted: false };
            const payload = Array.isArray(records) ? validOccList : validOccList[0];
            const res = await rawSupabase.from(table).upsert(payload, options);
            const billingErr = isQuotaOrBillingError(res?.error);
            if (billingErr) {
              markSupabaseBillingRestricted();
            }
            return { ...res, cloudSynced: !res?.error, billingRestricted: billingErr };
          }

          if (table === 'cinema_sales') {
            const syncIds = incomingList
              .filter(
                (r) =>
                  r &&
                  typeof r.id === 'string' &&
                  (r.id.startsWith('__SYSTEM_SYNC_') || r.id.startsWith('__INSP_DATE_')) &&
                  Array.isArray(r.shows)
              )
              .map((r) => String(r.id));

            let listToSave = incomingList.map((r) => ({
              id: r.id,
              outlet_id: r.outlet_id,
              date: r.date,
              shows: r.shows,
              updated_at: r.updated_at || new Date().toISOString(),
            }));

            if (syncIds.length > 0) {
              const { data: existingRows, error: fetchErr } = await rawSupabase
                .from('cinema_sales')
                .select('id, shows, updated_at')
                .in('id', syncIds);

              if (fetchErr) {
                if (isQuotaOrBillingError(fetchErr)) {
                  markSupabaseBillingRestricted();
                  return { data: null, error: fetchErr, cloudSynced: false, billingRestricted: true };
                }
                listToSave = listToSave.filter(
                  (r) =>
                    r?.id !== '__SYSTEM_SYNC_INSPECTIONS__' &&
                    r?.id !== '__SYSTEM_SYNC_DAILY_SALES__'
                );
                if (listToSave.length === 0) {
                  return { data: null, error: fetchErr, cloudSynced: false, billingRestricted: false };
                }
              } else {
                const existingMap = new Map<string, any>();
                for (const ex of existingRows || []) {
                  if (ex && ex.id) existingMap.set(String(ex.id), ex);
                }
                listToSave = listToSave.map((inc) => {
                  if (
                    !inc ||
                    !inc.id ||
                    (!String(inc.id).startsWith('__SYSTEM_SYNC_') &&
                      !String(inc.id).startsWith('__INSP_DATE_'))
                  ) {
                    return inc;
                  }
                  const prev = existingMap.get(String(inc.id));
                  if (!prev) return inc;
                  const merged = mergeSyncRowObjects(prev, inc);
                  return {
                    ...inc,
                    shows: merged.shows,
                  };
                });
              }
            }

            const payload = Array.isArray(records) ? listToSave : listToSave[0];
            const res = await rawSupabase.from(table).upsert(payload, options);
            const billingErr = isQuotaOrBillingError(res?.error);
            if (billingErr) {
              markSupabaseBillingRestricted();
            }
            return { ...res, cloudSynced: !res?.error, billingRestricted: billingErr };
          }

          const res = await rawSupabase.from(table).upsert(records, options);
          const billingErr = isQuotaOrBillingError(res?.error);
          if (billingErr) {
            markSupabaseBillingRestricted();
          }
          return { ...res, cloudSynced: !res?.error, billingRestricted: billingErr };
        } catch (err) {
          const billingErr = isQuotaOrBillingError(err);
          if (billingErr) {
            markSupabaseBillingRestricted();
          }
          return { data: null, error: err, cloudSynced: false, billingRestricted: billingErr };
        }
      };

      // 1 & 2. Parallel Dual-Write: Save to Internal Server Sync Engine AND Supabase Cloud simultaneously
      // Await both (with 10s safety cap on Supabase) so Device A's data is immediately visible to Device B across all Cloudflare POPs/devices
      const isSeedPayload = Boolean(
        Array.isArray(records)
          ? records.every((r: any) => String(r?.updated_at || '').startsWith('2020-'))
          : String(records?.updated_at || '').startsWith('2020-')
      );

      if (isSeedPayload) {
        const internalRes = await callInternalSyncUpsert({
          table,
          records,
          clientId: DEVICE_CLIENT_ID,
          returnFull: table === 'cinema_occupancy',
        });
        if (internalRes.ok) {
          return {
            data: internalRes.data,
            error: null,
            cloudSynced: false,
            workerSynced: true,
            billingRestricted: isSupabaseBillingRestricted(),
          };
        }
        return await upsertToRawSupabaseSafely();
      }

      const supaWithTimeout = Promise.race([
        upsertToRawSupabaseSafely(),
        new Promise<{ data: null; error: any; cloudSynced: boolean; billingRestricted: boolean }>((resolve) =>
          setTimeout(() => resolve({ data: null, error: { message: 'timeout' }, cloudSynced: false, billingRestricted: false }), 10000)
        ),
      ]);

      const [internalSettled, supaSettled] = await Promise.allSettled([
        callInternalSyncUpsert({
          table,
          records,
          clientId: DEVICE_CLIENT_ID,
          returnFull: table === 'cinema_occupancy',
        }),
        supaWithTimeout,
      ]);

      const internalRes =
        internalSettled.status === 'fulfilled' ? internalSettled.value : { ok: false, data: null };
      const supaRes: any =
        supaSettled.status === 'fulfilled'
          ? supaSettled.value
          : { data: null, error: { message: 'rejected' }, cloudSynced: false, billingRestricted: false };

      const cloudSynced = Boolean(rawSupabase && supaRes?.cloudSynced === true);
      const billingRestricted = Boolean(supaRes?.billingRestricted || isSupabaseBillingRestricted());

      if (internalRes.ok) {
        return {
          data: internalRes.data,
          error: null,
          cloudSynced,
          workerSynced: true,
          billingRestricted,
        };
      }
      return { ...supaRes, cloudSynced, workerSynced: false, billingRestricted };
    },
  };

  return builder;
}

export function getSupabase(): SupabaseClient | null {
  const config = StorageService.getConfig();
  const url = sanitizeSupabaseBaseUrl(
    config.supabaseUrl || (import.meta as any).env?.VITE_SUPABASE_URL || ''
  );
  const key = (config.supabaseAnonKey || (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '').trim();

  const clientKey = `${url}___${key}`;
  if (url && key && (!supabaseInstance || currentClientKey !== clientKey)) {
    try {
      supabaseInstance = createClient(url, key, {
        auth: { persistSession: true },
      });
      currentClientKey = clientKey;
    } catch (e) {
      console.warn('Failed to initialize Supabase client:', e);
    }
  }

  if (!hybridClientInstance || hybridClientKey !== clientKey) {
    hybridClientKey = clientKey;
    const proxy: any = {
      from(table: string) {
        return createInternalTableQueryBuilder(table, supabaseInstance);
      },
      channel(name: string) {
        if (supabaseInstance) return supabaseInstance.channel(name);
        return {
          on() { return this; },
          subscribe() { return this; },
        };
      },
      removeChannel(ch: any) {
        if (supabaseInstance && ch) return supabaseInstance.removeChannel(ch);
        return Promise.resolve();
      },
    };
    hybridClientInstance = proxy as SupabaseClient;
  }

  return hybridClientInstance;
}

export interface SupabaseConnectionStatus {
  connected: boolean;
  message: string;
  hasTables?: boolean;
}

export async function testSupabaseConnection(
  url: string,
  key: string
): Promise<SupabaseConnectionStatus> {
  const cleanUrl = sanitizeSupabaseBaseUrl(url);
  const cleanKey = (key || '').trim();
  if (!cleanUrl || !cleanKey) {
    return {
      connected: false,
      message: 'URL dan Anon Key Supabase harus diisi.',
    };
  }

  try {
    const client = createClient(cleanUrl, cleanKey);

    // Coba query test ke cinema_sales
    const { error: salesError } = await client
      .from('cinema_sales')
      .select('id', { count: 'exact', head: true });

    // Jika tabel ada dan tidak ada error
    if (!salesError) {
      clearSupabaseBillingBlock();
      return {
        connected: true,
        message: 'Berhasil terhubung ke Supabase! Tabel database cinema_sales siap digunakan.',
        hasTables: true,
      };
    }

    // Jika error karena tabel belum dibuat di Supabase (code 42P01 = undefined_table)
    if (salesError.code === '42P01' || salesError.message?.includes('relation "public.cinema_sales" does not exist')) {
      return {
        connected: true,
        message: 'Koneksi ke Supabase Berhasil! Tabel belum dibuat di SQL Editor (Gunakan DDL Script yang disediakan).',
        hasTables: false,
      };
    }

    // Cek error otentikasi JWT invalid
    if (salesError.message?.includes('JWT') || salesError.code === 'PGRST301') {
      return {
        connected: false,
        message: 'Anon Key tidak valid atau kedaluwarsa. Periksa kembali API Keys di Supabase Project Settings.',
      };
    }

    return {
      connected: true,
      message: `Terhubung ke Supabase (${salesError.message})`,
      hasTables: false,
    };
  } catch (err: any) {
    console.warn('Supabase test error:', err);
    return {
      connected: false,
      message: `Gagal terhubung ke host Supabase: ${err.message || 'Network error'}`,
    };
  }
}

// ============================================================================
// ZERO-WASTE EGRESS & LOG INGESTION ENGINE (PERSISTENT TIMESTAMP REGISTRY)
// ============================================================================
const SYNC_TS_STORAGE_KEY = 'cinema_xxi_sync_timestamps_v5';
const lastSeenSyncTimestamps: Record<string, string> = (() => {
  try {
    const raw = safeGetLocalStorageItem(SYNC_TS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();
const lastLocalWriteTimeByRow: Record<string, number> = {};
const realtimeDebounceTimers: Record<string, any> = {};

function recordSyncTimestamp(rowId: string, updatedAt: string, isLocalWrite = false): void {
  if (!rowId || !updatedAt) return;
  lastSeenSyncTimestamps[rowId] = String(updatedAt);
  if (isLocalWrite) {
    lastLocalWriteTimeByRow[rowId] = Date.now();
  }
  safeSetLocalStorageItem(SYNC_TS_STORAGE_KEY, JSON.stringify(lastSeenSyncTimestamps));
}

function isEchoFromOwnWrite(rowId: string, incomingUpdatedAt?: string): boolean {
  const lastWriteMs = lastLocalWriteTimeByRow[rowId] || 0;
  if (lastWriteMs > 0 && Date.now() - lastWriteMs < 6000) {
    return true;
  }
  if (incomingUpdatedAt && lastSeenSyncTimestamps[rowId] === String(incomingUpdatedAt)) {
    return true;
  }
  return false;
}

function scheduleDebouncedRealtimeMerge(key: string, fn: () => Promise<any>, delayMs = 400): void {
  if (realtimeDebounceTimers[key]) {
    clearTimeout(realtimeDebounceTimers[key]);
  }
  realtimeDebounceTimers[key] = setTimeout(() => {
    delete realtimeDebounceTimers[key];
    fn().catch(() => {});
  }, delayMs);
}

const recentSalesDeltaMap = new Map<string, DailySalesRecord>();
const recentInspectionsDeltaMap = new Map<string, ToiletInspectionRecord>();
const occupancyWriteTimers: Record<string, any> = {};
let salesArchiveTimer: NodeJS.Timeout | null = null;

const pendingSalesArchiveMap = new Map<string, DailySalesRecord>();
const lastAutoPushedSalesMap = new Map<string, number>();

async function flushPendingSalesArchive(): Promise<void> {
  if (salesArchiveTimer) {
    clearTimeout(salesArchiveTimer);
    salesArchiveTimer = null;
  }
  const cl = getSupabase();
  if (!cl || pendingSalesArchiveMap.size === 0) return;

  try {
    const queued = Array.from(pendingSalesArchiveMap.values());
    pendingSalesArchiveMap.clear();

    const overrideMap = new Map<string, DailySalesRecord>();
    for (const loc of StorageService.getUserSalesOverrides()) {
      if (loc && loc.outletId && loc.date && !StorageService.isStaticUneditedSalesRecord(loc)) {
        overrideMap.set(`${loc.outletId}_${loc.date}`, {
          ...loc,
          id: `sales-${loc.outletId}-${loc.date}`,
          isMigrated: false,
        });
      }
    }
    for (const item of queued) {
      if (item && item.outletId && item.date) {
        overrideMap.set(`${item.outletId}_${item.date}`, item);
      }
    }

    const finalOverrides = Array.from(overrideMap.values());
    if (finalOverrides.length === 0) return;

    const archIso = new Date().toISOString();
    recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', archIso, true);
    await cl.from('cinema_sales').upsert(
      [
        {
          id: '__SYSTEM_SYNC_DAILY_SALES__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: finalOverrides as any,
          updated_at: archIso,
        },
      ],
      { onConflict: 'id' }
    );
  } catch (err) {
    console.warn('Sales archive sync error:', err);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (pendingSalesArchiveMap.size > 0) {
      flushPendingSalesArchive().catch(() => {});
    }
  });
}

/**
 * Sinkronisasi Data Sales Harian ke Supabase & Edge Workers (Master Sync + 85-Item Delta Buffer untuk 23 Outlet × 3 Hari)
 */
export async function syncSalesToSupabase(sales: DailySalesRecord[]): Promise<boolean> {
  const client = getSupabase();
  if (!client || sales.length === 0) return false;

  try {
    const nowIso = new Date().toISOString();
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const normalSales = sales.filter(
      (s) =>
        s &&
        s.outletId &&
        s.date &&
        !String(s.id || '').startsWith('__SYSTEM_SYNC_') &&
        !StorageService.isStaticUneditedSalesRecord(s)
    );

    if (normalSales.length === 0) return true;

    // Bersihkan record lama (> 3 hari) agar tidak mendesak sales kemarin & hari ini (23 outlet × 2 hari = 46 item)
    for (const [k, v] of recentSalesDeltaMap.entries()) {
      if (v && v.date && v.date < threeDaysAgo) {
        recentSalesDeltaMap.delete(k);
      }
    }

    // Jika perangkat ini belum pernah sinkronisasi awal, ambil dulu dari server agar tidak menimpa data device lain
    if (!lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES__']) {
      const { data: syncRow } = await client
        .from('cinema_sales')
        .select('id, shows')
        .eq('id', '__SYSTEM_SYNC_DAILY_SALES__')
        .maybeSingle();

      const remoteOverrides: DailySalesRecord[] =
        syncRow && Array.isArray(syncRow.shows) ? syncRow.shows : [];
      if (remoteOverrides.length > 0) {
        StorageService.saveMergedSalesOverrides(remoteOverrides);
      }
    }

    // Seed Delta Buffer dengan sales lokal 3 hari terakhir agar seluruh 23 outlet kemarin & hari ini tetap ikut terjaga
    const localOverrides = StorageService.getUserSalesOverrides();
    for (const loc of localOverrides) {
      if (!loc || !loc.outletId || !loc.date || loc.date < threeDaysAgo) continue;
      const key = `${loc.outletId}_${loc.date}`;
      const existing = recentSalesDeltaMap.get(key);
      const exTs = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
      const locTs = loc.updatedAt ? new Date(loc.updatedAt).getTime() : 0;
      if (!existing || locTs >= exTs) {
        recentSalesDeltaMap.set(key, {
          ...loc,
          id: `sales-${loc.outletId}-${loc.date}`,
          isMigrated: false,
        });
      }
    }

    // Terapkan data sales yang baru saja disimpan sebagai prioritas tertinggi & masukkan ke Delta Buffer & Pending Master
    normalSales.forEach((s) => {
      const key = `${s.outletId}_${s.date}`;
      const normalizedItem: DailySalesRecord = {
        ...s,
        id: `sales-${s.outletId}-${s.date}`,
        isMigrated: false,
        updatedAt: s.updatedAt || nowIso,
      };
      recentSalesDeltaMap.delete(key);
      recentSalesDeltaMap.set(key, normalizedItem);
      pendingSalesArchiveMap.set(key, normalizedItem);
    });

    // Sort kronologis & batasi Delta Buffer maksimal 85 record terbaru (cukup untuk 23 outlet × 3+ hari)
    const sortedDelta = Array.from(recentSalesDeltaMap.values())
      .sort((a, b) => {
        const dA = String(a?.date || '');
        const dB = String(b?.date || '');
        if (dA !== dB) return dA < dB ? -1 : 1;
        return String(a?.updatedAt || '').localeCompare(String(b?.updatedAt || ''));
      })
      .slice(-85);

    recentSalesDeltaMap.clear();
    for (const item of sortedDelta) {
      recentSalesDeltaMap.set(`${item.outletId}_${item.date}`, item);
    }

    // 1. Kirim Delta Sales instan (Server & Workers otomatis cross-merge _DELTA__ ke Master __SYSTEM_SYNC_DAILY_SALES__)
    recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES_DELTA__', nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', nowIso, true);
    const { error: deltaErr } = await client.from('cinema_sales').upsert(
      [
        {
          id: '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: sortedDelta as any,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );

    if (deltaErr) {
      setTimeout(() => {
        flushPendingSalesArchive().catch(() => {});
      }, 2500);
    }

    // 2. Debounce master sales archive (600ms) memakai state terbaru dari StorageService
    if (salesArchiveTimer) clearTimeout(salesArchiveTimer);
    salesArchiveTimer = setTimeout(() => {
      flushPendingSalesArchive().catch(() => {});
    }, 600);

    return !deltaErr;
  } catch (e) {
    console.warn('Supabase sales sync error:', e);
    return false;
  }
}

/**
 * Ambil Data Sales Harian dari Supabase (Menggabungkan Master Archive & Delta Terbaru)
 */
export async function fetchSalesFromSupabase(deltaOnly = false): Promise<DailySalesRecord[] | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    const dedupedMap = new Map<string, DailySalesRecord>();

    if (deltaOnly) {
      const { data: syncRow, error } = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .eq('id', '__SYSTEM_SYNC_DAILY_SALES_DELTA__')
        .maybeSingle();

      if (error) return null;

      if (syncRow) {
        if (syncRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES_DELTA__', String(syncRow.updated_at), false);
        }
        if (Array.isArray(syncRow.shows)) {
          for (const item of syncRow.shows) {
            if (item && item.outletId && item.date) {
              const key = `${item.outletId}_${item.date}`;
              dedupedMap.set(key, {
                id: `sales-${item.outletId}-${item.date}`,
                outletId: item.outletId,
                date: item.date,
                shows: Array.isArray(item.shows) ? item.shows : [],
                isMigrated: false,
                updatedAt: item.updatedAt || syncRow.updated_at || undefined,
              });
            }
          }
        }
      }
    } else {
      const { data: syncRows, error } = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .in('id', ['__SYSTEM_SYNC_DAILY_SALES__', '__SYSTEM_SYNC_DAILY_SALES_DELTA__']);

      if (error || !Array.isArray(syncRows)) return null;

      const masterRow = syncRows.find((r: any) => r.id === '__SYSTEM_SYNC_DAILY_SALES__');
      const deltaRow = syncRows.find((r: any) => r.id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__');

      if (masterRow) {
        if (masterRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', String(masterRow.updated_at), false);
        }
        if (Array.isArray(masterRow.shows)) {
          for (const item of masterRow.shows) {
            if (item && item.outletId && item.date) {
              const key = `${item.outletId}_${item.date}`;
              dedupedMap.set(key, {
                id: `sales-${item.outletId}-${item.date}`,
                outletId: item.outletId,
                date: item.date,
                shows: Array.isArray(item.shows) ? item.shows : [],
                isMigrated: false,
                updatedAt: item.updatedAt || masterRow.updated_at || undefined,
              });
            }
          }
        }
      }

      if (deltaRow) {
        if (deltaRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES_DELTA__', String(deltaRow.updated_at), false);
        }
        if (Array.isArray(deltaRow.shows)) {
          for (const item of deltaRow.shows) {
            if (item && item.outletId && item.date) {
              const key = `${item.outletId}_${item.date}`;
              const existing = dedupedMap.get(key);
              const exTime = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
              const delTime = item.updatedAt ? new Date(item.updatedAt).getTime() : Date.now();
              if (!existing || delTime >= exTime) {
                dedupedMap.set(key, {
                  id: `sales-${item.outletId}-${item.date}`,
                  outletId: item.outletId,
                  date: item.date,
                  shows: Array.isArray(item.shows) ? item.shows : [],
                  isMigrated: false,
                  updatedAt: item.updatedAt || deltaRow.updated_at || undefined,
                });
              }
            }
          }
        }
      }
    }

    return Array.from(dedupedMap.values());
  } catch (e) {
    console.warn('Supabase fetch sales error:', e);
    return null;
  }
}

/**
 * Sinkronisasi Data Okupansi Studio ke Supabase (Dengan Write-Coalescing Debounce 750ms saat mengetik)
 */
export async function syncOccupancyToSupabase(
  outletId: string,
  date: string,
  rows: any[],
  skipMetaPointer = false
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  const id = `${outletId}_${date}`;

  // Jika dipanggil dari ketikan tabel (skipMetaPointer === false), gabungkan ketikan beruntun selama 750ms menjadi 1 request saja
  if (!skipMetaPointer) {
    return new Promise((resolve) => {
      if (occupancyWriteTimers[id]) {
        clearTimeout(occupancyWriteTimers[id]);
      }
      occupancyWriteTimers[id] = setTimeout(async () => {
        delete occupancyWriteTimers[id];
        const ok = await executeOccupancyUpsert(outletId, date, rows, false);
        resolve(ok);
      }, 750);
    });
  }

  return executeOccupancyUpsert(outletId, date, rows, true);
}

async function executeOccupancyUpsert(
  outletId: string,
  date: string,
  rows: any[],
  skipMetaPointer: boolean
): Promise<boolean> {
  if (!outletId || !date || !Array.isArray(rows) || rows.length === 0) return false;
  const client = getSupabase();
  if (!client) return false;

  try {
    const nowIso = new Date().toISOString();
    const id = `${outletId}_${date}`;
    recordSyncTimestamp(id, nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_OCCUPANCY__', nowIso, true);

    const { error } = await client.from('cinema_occupancy').upsert(
      {
        id,
        outlet_id: outletId,
        date,
        rows,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    if (!skipMetaPointer) {
      await client.from('cinema_sales').upsert(
        {
          id: '__SYSTEM_SYNC_OCCUPANCY__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: [{ lastOutletId: outletId, lastDate: date, updatedAt: nowIso }] as any,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
    }

    if (error) {
      console.warn('Sync occupancy to Supabase warning:', error);
      return false;
    }

    return true;
  } catch (e) {
    console.warn('Supabase occupancy sync error:', e);
    return false;
  }
}

/**
 * Ambil Rekap Okupansi dari Supabase
 */
export async function fetchOccupancyFromSupabase(
  outletId?: string,
  date?: string
): Promise<any[] | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    let query = client.from('cinema_occupancy').select('id, outlet_id, date, rows, updated_at');
    if (outletId) query = query.eq('outlet_id', outletId);
    if (date) query = query.eq('date', date);

    const { data, error } = await query;
    if (error || !data) return null;

    return Array.isArray(data)
      ? data.filter(
          (r: any) =>
            r &&
            Array.isArray(r.rows) &&
            r.rows.length > 0 &&
            !/^20(0\d|1\d)-/.test(String(r.date || ''))
        )
      : null;
  } catch (e) {
    console.warn('Supabase fetch occupancy error:', e);
    return null;
  }
}

/**
 * Merges remote sales records into quota-safe local storage (Timestamp-Safe + Auto-Heal for unsynced local records)
 */
export async function mergeRemoteSalesToLocal(deltaOnly = false): Promise<boolean> {
  const remoteSales = await fetchSalesFromSupabase(deltaOnly);
  if (!remoteSales) return false;

  const currentLocal = StorageService.getDailySales();
  const localOverrides = StorageService.getUserSalesOverrides();
  const localByKey = new Map<string, DailySalesRecord>();
  currentLocal.forEach((loc) => {
    if (loc && loc.outletId && loc.date) {
      localByKey.set(`${loc.outletId}_${loc.date}`, loc);
    }
  });

  const overrideMap = new Map<string, DailySalesRecord>();
  localOverrides.forEach((ov) => {
    if (ov && ov.outletId && ov.date) {
      overrideMap.set(`${ov.outletId}_${ov.date}`, ov);
    }
  });

  const remoteMap = new Map<string, DailySalesRecord>();
  remoteSales.forEach((r) => {
    if (r && r.outletId && r.date) {
      remoteMap.set(`${r.outletId}_${r.date}`, r);
    }
  });

  let updated = false;

  remoteMap.forEach((remote, key) => {
    try {
      const localSaveTsRaw = localStorage.getItem(`cinema_xxi_sales_local_save_ts_${key}`);
      if (localSaveTsRaw) {
        const localSaveTs = Number(localSaveTsRaw);
        const remoteTs = remote.updatedAt ? new Date(remote.updatedAt).getTime() : 0;
        if (Date.now() - localSaveTs < 15000 && remoteTs < localSaveTs) {
          return;
        }
      }
    } catch {
      // ignore
    }

    const normalizedRemote: DailySalesRecord = {
      ...remote,
      id: `sales-${remote.outletId}-${remote.date}`,
      isMigrated: false,
    };

    const existingLocal = localByKey.get(key);
    const existingOverride = overrideMap.get(key);

    if (existingLocal) {
      const localTs = existingOverride?.updatedAt
        ? new Date(existingOverride.updatedAt).getTime()
        : existingLocal.updatedAt
        ? new Date(existingLocal.updatedAt).getTime()
        : 0;
      const remoteTs = remote.updatedAt ? new Date(remote.updatedAt).getTime() : 0;
      const localStr = JSON.stringify(existingLocal.shows || []);
      const remoteStr = JSON.stringify(remote.shows || []);

      const isStaticReplaced =
        Boolean(existingLocal.isMigrated) &&
        !existingOverride &&
        !StorageService.isStaticUneditedSalesRecord(normalizedRemote);

      const shouldAccept =
        localStr !== remoteStr &&
        (isStaticReplaced ||
          remoteTs > localTs ||
          (remoteTs === 0 && localTs === 0) ||
          (remoteTs === localTs && !existingOverride));

      if (shouldAccept) {
        if (!StorageService.isStaticUneditedSalesRecord(normalizedRemote)) {
          overrideMap.set(key, normalizedRemote);
        }
        updated = true;
      }
    } else {
      if (!StorageService.isStaticUneditedSalesRecord(normalizedRemote)) {
        overrideMap.set(key, normalizedRemote);
      }
      updated = true;
    }
  });

  const finalOverrides = Array.from(overrideMap.values());
  if (updated) {
    StorageService.saveMergedSalesOverrides(finalOverrides);
    StorageService.broadcastChange('sales');
  }

  // Continuous Auto-Heal (mirip Inspections): dorong ulang sales lokal 3 hari terakhir yang belum ada / lebih baru di Server
  if (finalOverrides.length > 0) {
    const nowMs = Date.now();
    const threeDaysAgo = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const yesterdayStr = new Date(nowMs - 1 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const minDateForMode = deltaOnly ? yesterdayStr : threeDaysAgo;

    const unsyncedRecent = finalOverrides
      .filter((loc) => {
        if (!loc || !loc.outletId || !loc.date || loc.date < minDateForMode) return false;
        if (StorageService.isStaticUneditedSalesRecord(loc)) return false;
        const key = `${loc.outletId}_${loc.date}`;
        const lastAttempt = lastAutoPushedSalesMap.get(key) || 0;
        if (nowMs - lastAttempt < 15000) return false;

        const rem = remoteMap.get(key);
        if (!rem) {
          if (deltaOnly) {
            // Delta hanya memuat ~90 record terbaru; jangan anggap record di luar potongan delta sebagai hilang di server
            // kecuali memang baru disimpan secara lokal pada perangkat ini dalam 24 jam terakhir.
            try {
              const localSaveTsRaw = localStorage.getItem(`cinema_xxi_sales_local_save_ts_${key}`);
              if (!localSaveTsRaw) return false;
              const localSaveTs = Number(localSaveTsRaw);
              return Number.isFinite(localSaveTs) && nowMs - localSaveTs < 24 * 60 * 60 * 1000;
            } catch {
              return false;
            }
          }
          return true;
        }
        const locTs = loc.updatedAt ? new Date(loc.updatedAt).getTime() : 0;
        const remTs = rem.updatedAt ? new Date(rem.updatedAt).getTime() : 0;
        return locTs > remTs;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    if (unsyncedRecent.length > 0) {
      const client = getSupabase();
      if (client) {
        const nowIso = new Date().toISOString();
        const batchToPush = unsyncedRecent.slice(-85).map((item) => ({
          ...item,
          id: `sales-${item.outletId}-${item.date}`,
          isMigrated: false,
          updatedAt: item.updatedAt || nowIso,
        }));
        for (const item of batchToPush) {
          lastAutoPushedSalesMap.set(`${item.outletId}_${item.date}`, nowMs);
        }

        recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES_DELTA__', nowIso, true);
        recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', nowIso, true);

        Promise.resolve(
          client
            .from('cinema_sales')
            .upsert(
              [
                {
                  id: '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
                  outlet_id: '__SYSTEM_SYNC__',
                  date: '2026-01-01',
                  shows: batchToPush as any,
                  updated_at: nowIso,
                },
              ],
              { onConflict: 'id' }
            )
        ).catch(() => {});
      }
    }
  }

  return updated;
}

/**
 * Merges remote occupancy records from Supabase into local storage (Smart Target / Full)
 */
export async function mergeRemoteOccupancyToLocal(
  targetOutletId?: string,
  targetDate?: string
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  // Jika dipanggil dari delta sync tanpa parameter spesifik, cek pointer __SYSTEM_SYNC_OCCUPANCY__ dulu agar hanya unduh 1 baris (~1 KB)
  if (!targetOutletId && !targetDate && hasCompletedInitialPull) {
    try {
      const { data: ptrRow } = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .eq('id', '__SYSTEM_SYNC_OCCUPANCY__')
        .maybeSingle();
      if (ptrRow?.updated_at) {
        recordSyncTimestamp('__SYSTEM_SYNC_OCCUPANCY__', String(ptrRow.updated_at), false);
      }
      const ptr = Array.isArray(ptrRow?.shows) ? ptrRow.shows[0] : null;
      if (ptr && ptr.lastOutletId && ptr.lastDate) {
        targetOutletId = ptr.lastOutletId;
        targetDate = ptr.lastDate;
      }
    } catch {
      // fallback
    }
  }

  const remoteOcc = await fetchOccupancyFromSupabase(targetOutletId, targetDate);
  if (!remoteOcc || remoteOcc.length === 0) return false;

  let updated = false;
  let man: any = null;
  let manLoaded = false;
  const movieSyncBatch: Array<{ outletId: string; date: string; rows: any[] }> = [];

  remoteOcc.forEach((row: any) => {
    const outletId = row.outlet_id;
    const date = StorageService.normalizeDateStr(row.date || '');
    const rows = Array.isArray(row.rows) ? row.rows : [];
    if (outletId && date && rows.length > 0 && !/^20(0\d|1\d)-/.test(date)) {
      try {
        const localSaveTsRaw = localStorage.getItem(`cinema_xxi_occupancy_local_save_ts_${outletId}_${date}`);
        if (localSaveTsRaw) {
          const localSaveTs = Number(localSaveTsRaw);
          const remoteTs = row.updated_at ? new Date(row.updated_at).getTime() : 0;
          if (Date.now() - localSaveTs < 10000 && remoteTs < localSaveTs) {
            return;
          }
        }
      } catch {
        // ignore
      }

      StorageService.cacheOccupancyInMemory(outletId, date, rows);

      const key1 = `cinema_xxi_occupancy_records_${outletId}_${date}`;
      const key2 = `cinema_xxi_occupancy_${outletId}_${date}`;
      const existingRaw = safeGetLocalStorageItem(key1) || safeGetLocalStorageItem(key2);
      const newRaw = JSON.stringify(rows);
      if (existingRaw !== newRaw) {
        safeSetLocalStorageItem(key1, newRaw);
        safeSetLocalStorageItem(key2, newRaw);
        if (!manLoaded) {
          manLoaded = true;
          try {
            const manRaw = safeGetLocalStorageItem('cinema_xxi_occupancy_manifest');
            const parsedMan = manRaw ? JSON.parse(manRaw) : {};
            man = parsedMan && typeof parsedMan === 'object' && !Array.isArray(parsedMan) ? parsedMan : {};
          } catch {
            man = {};
          }
        }
        if (man) {
          if (!man[outletId] || !Array.isArray(man[outletId])) man[outletId] = [];
          if (!man[outletId].includes(date)) {
            man[outletId].push(date);
          }
          man[`${outletId}_${date}`] = {
            outletId,
            date,
            data: rows,
            updatedAt: row.updated_at || new Date().toISOString(),
          };
        }
        movieSyncBatch.push({ outletId, date, rows });
        updated = true;
      }
    }
  });

  if (updated) {
    if (man) {
      safeSetLocalStorageItem('cinema_xxi_occupancy_manifest', JSON.stringify(man));
    }
    if (movieSyncBatch.length > 0) {
      StorageService.syncOccupancyBatchToMovieHistory(movieSyncBatch, true);
    }
    StorageService.broadcastChange('occupancy');
    StorageService.broadcastChange('movies');
  }

  return updated;
}

// Cache tabel opsional yang belum dibuat di SQL Editor agar tidak memicu request 404 berulang (Hemat Log Ingestion)
const missingOptionalTables = new Set<string>();

function isTableMissingError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

let inspectionArchiveTimer: NodeJS.Timeout | null = null;
const pendingArchiveInspections = new Map<string, ToiletInspectionRecord>();

/**
 * Sinkronisasi Satu Record Card Inspection ke Supabase (Delta Instan + Safe Merge Master Archive 1.5 Detik)
 */
function normalizeInspectionItem(item: any): ToiletInspectionRecord | null {
  if (!item || !item.outletId || !item.date || item.showNumber === undefined || !item.type) {
    return null;
  }
  const normOutletId = resolveMigratedOutletId(String(item.outletId));
  const showNum = Number(item.showNumber) || 1;
  const canonicalId = `${normOutletId}-${item.date}-show${showNum}-${item.type}`;
  return {
    ...item,
    outletId: normOutletId,
    id: canonicalId,
    showNumber: showNum,
  };
}

/**
 * Sinkronisasi Satu Record Card Inspection ke Supabase & Edge Sync Engine
 * (Delta Instan Hanya untuk Outlet & Tanggal Aktif + Lightweight Additive Master Sync)
 */
export async function syncInspectionToSupabaseDetailed(
  record: ToiletInspectionRecord
): Promise<{ saved: boolean; cloudSynced: boolean; workerSynced: boolean; billingRestricted: boolean }> {
  const client = getSupabase();
  if (!client || !record) {
    return {
      saved: false,
      cloudSynced: false,
      workerSynced: false,
      billingRestricted: isSupabaseBillingRestricted(),
    };
  }

  try {
    const nowIso = new Date().toISOString();
    const normalizedRecord = normalizeInspectionItem({
      ...record,
      updatedAt: (record as any).updatedAt || nowIso,
    });
    if (!normalizedRecord) {
      return {
        saved: false,
        cloudSynced: false,
        workerSynced: false,
        billingRestricted: isSupabaseBillingRestricted(),
      };
    }

    StorageService.markInspectionPendingSync(normalizedRecord.id);

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    for (const [k, v] of recentInspectionsDeltaMap.entries()) {
      if (v && v.date && v.date < threeDaysAgo) {
        recentInspectionsDeltaMap.delete(k);
      }
    }

    const localList = StorageService.getInspections();
    const sameOutletAndDateShows = localList.filter(
      (l) => l && l.date === normalizedRecord.date && l.outletId === normalizedRecord.outletId
    );
    for (const l of sameOutletAndDateShows) {
      const norm = normalizeInspectionItem(l);
      if (norm) {
        recentInspectionsDeltaMap.set(norm.id, norm);
      }
    }

    recentInspectionsDeltaMap.delete(normalizedRecord.id);
    recentInspectionsDeltaMap.set(normalizedRecord.id, normalizedRecord);

    const sortedDelta = Array.from(recentInspectionsDeltaMap.values()).sort((a, b) => {
      const dA = String(a?.date || '');
      const dB = String(b?.date || '');
      if (dA !== dB) return dA < dB ? -1 : 1;
      const uA = String((a as any)?.updatedAt || '');
      const uB = String((b as any)?.updatedAt || '');
      return uA < uB ? -1 : uA > uB ? 1 : 0;
    });
    const boundedDelta = sortedDelta.slice(-2600);
    recentInspectionsDeltaMap.clear();
    for (const item of boundedDelta) {
      recentInspectionsDeltaMap.set(item.id, item);
    }

    const outletDatePayloadMap = new Map<string, ToiletInspectionRecord>();
    for (const item of sameOutletAndDateShows) {
      const norm = normalizeInspectionItem(item);
      if (norm) outletDatePayloadMap.set(norm.id, norm);
    }
    outletDatePayloadMap.set(normalizedRecord.id, normalizedRecord);
    const lightweightDeltaPayload = Array.from(outletDatePayloadMap.values());
    const perOutletDateRowId = `__INSP_DATE_${normalizedRecord.date}__${normalizedRecord.outletId}`;

    recordSyncTimestamp(perOutletDateRowId, nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', nowIso, true);

    // 1. PRIORITAS UTAMA: Kirim row atomik ~2KB Per-Outlet-Per-Date secara terpisah
    // agar tidak ikut gagal/timeout jika _DELTA__ besar saat sinyal 4G di toilet lemah.
    const perShowBackupRowId = `__INSP_DATE_${normalizedRecord.date}__SHOW_${normalizedRecord.outletId}__${Number(normalizedRecord.showNumber)}_${normalizedRecord.type}`;
    const perShowBackupRow = {
      id: perShowBackupRowId,
      outlet_id: normalizedRecord.outletId,
      date: normalizedRecord.date,
      shows: [normalizedRecord] as any,
      updated_at: nowIso,
    };

    const perDateUpsertRes: any = await client.from('cinema_sales').upsert(
      [
        {
          id: perOutletDateRowId,
          outlet_id: normalizedRecord.outletId,
          date: normalizedRecord.date,
          shows: lightweightDeltaPayload as any,
          updated_at: nowIso,
        },
        perShowBackupRow,
      ],
      { onConflict: 'id' }
    );

    const workerSynced = Boolean(perDateUpsertRes?.workerSynced);
    const cloudSynced = Boolean(perDateUpsertRes?.cloudSynced);
    const billingRestricted = Boolean(
      perDateUpsertRes?.billingRestricted || isSupabaseBillingRestricted()
    );
    const saved = workerSynced || cloudSynced || !perDateUpsertRes?.error;

    // 1b. Hanya kirim cadangan lintas-node jika node utama gagal ATAU saat berjalan dari preview/Express bridge.
    if (!workerSynced || isPreviewBridgeHost()) {
      void broadcastPerShowBackupToCloudNodes([
        {
          id: perOutletDateRowId,
          outlet_id: normalizedRecord.outletId,
          date: normalizedRecord.date,
          shows: lightweightDeltaPayload,
          updated_at: nowIso,
        },
        perShowBackupRow,
      ]);
    }

    if (cloudSynced || workerSynced) {
      StorageService.clearInspectionPendingSync(
        lightweightDeltaPayload.map((item) => item.id)
      );
    } else {
      // Jadwalkan auto-retry di background agar Worker tetap dicoba ulang
      setTimeout(() => {
        flushPendingInspectionSyncs().catch(() => {});
      }, 4000);
      setTimeout(() => {
        flushPendingInspectionSyncs().catch(() => {});
      }, 12000);
    }

    // 2 & 3. Server Worker & Express sudah auto-merge __INSP_DATE_* ke _DELTA__ dan Master secara atomik;
    // hanya kirim request _DELTA__/Master terpisah jika Supabase Cloud aktif atau Worker utama gagal.
    if (!workerSynced || !shouldSkipSupabaseCloud()) {
      Promise.resolve(
        client.from('cinema_sales').upsert(
          [
            {
              id: '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
              outlet_id: '__SYSTEM_SYNC__',
              date: '2026-01-01',
              shows: lightweightDeltaPayload as any,
              updated_at: nowIso,
            },
          ],
          { onConflict: 'id' }
        )
      ).catch(() => {});

      for (const item of lightweightDeltaPayload) {
        pendingArchiveInspections.set(item.id, item);
      }
      if (inspectionArchiveTimer) {
        clearTimeout(inspectionArchiveTimer);
      }
      inspectionArchiveTimer = setTimeout(async () => {
        inspectionArchiveTimer = null;
        try {
          const archiveClient = getSupabase();
          if (!archiveClient || pendingArchiveInspections.size === 0) return;
          const archiveIso = new Date().toISOString();
          const batchToMerge = Array.from(pendingArchiveInspections.values());
          pendingArchiveInspections.clear();

          recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', archiveIso, true);
          await archiveClient.from('cinema_sales').upsert(
            [
              {
                id: '__SYSTEM_SYNC_INSPECTIONS__',
                outlet_id: '__SYSTEM_SYNC__',
                date: '2026-01-01',
                shows: batchToMerge as any,
                updated_at: archiveIso,
              },
            ],
            { onConflict: 'id' }
          );
        } catch (err) {
          console.warn('Debounced inspection archive sync error:', err);
        }
      }, 300);
    }

    return { saved, cloudSynced, workerSynced, billingRestricted };
  } catch (e) {
    console.warn('Supabase inspection sync error:', e);
    setTimeout(() => {
      flushPendingInspectionSyncs().catch(() => {});
    }, 3000);
    return {
      saved: false,
      cloudSynced: false,
      workerSynced: false,
      billingRestricted: isSupabaseBillingRestricted(),
    };
  }
}

export async function syncInspectionToSupabase(record: ToiletInspectionRecord): Promise<boolean> {
  const res = await syncInspectionToSupabaseDetailed(record);
  return res.cloudSynced || res.saved;
}

let inFlightPendingInspectionFlush: Promise<{
  flushed: number;
  remaining: number;
  cloudSynced: boolean;
  workerSynced: boolean;
  billingRestricted: boolean;
}> | null = null;

/**
 * Mengirim ulang seluruh laporan inspeksi di HP yang masih tertunda di antrean lokal
 * agar otomatis masuk ke Server Pusat saat sinyal kembali stabil atau link dibuka ulang.
 */
export async function flushPendingInspectionSyncs(): Promise<{
  flushed: number;
  remaining: number;
  cloudSynced: boolean;
  workerSynced: boolean;
  billingRestricted: boolean;
}> {
  if (inFlightPendingInspectionFlush) {
    return inFlightPendingInspectionFlush;
  }

  inFlightPendingInspectionFlush = (async () => {
    const pendingIds = StorageService.getPendingInspectionSyncIds();
    if (pendingIds.length === 0) {
      return {
        flushed: 0,
        remaining: 0,
        cloudSynced: true,
        workerSynced: true,
        billingRestricted: isSupabaseBillingRestricted(),
      };
    }

    const client = getSupabase();
    if (!client) {
      return {
        flushed: 0,
        remaining: pendingIds.length,
        cloudSynced: false,
        workerSynced: false,
        billingRestricted: isSupabaseBillingRestricted(),
      };
    }

    try {
      const localList = StorageService.getInspections();
      const normalizedById = new Map<string, ToiletInspectionRecord>();
      const byGroup = new Map<string, { date: string; outletId: string; items: ToiletInspectionRecord[] }>();

      for (const raw of localList) {
        const norm = normalizeInspectionItem(raw);
        if (!norm) continue;
        normalizedById.set(norm.id, norm);
        const groupKey = `${norm.date}__${norm.outletId}`;
        const existingGroup = byGroup.get(groupKey);
        if (existingGroup) {
          existingGroup.items.push(norm);
        } else {
          byGroup.set(groupKey, { date: norm.date, outletId: norm.outletId, items: [norm] });
        }
      }

      const orphanIds: string[] = [];
      const targetGroupKeys = new Set<string>();
      for (const id of pendingIds) {
        const rec = normalizedById.get(id);
        if (!rec) {
          orphanIds.push(id);
        } else {
          targetGroupKeys.add(`${rec.date}__${rec.outletId}`);
        }
      }

      if (orphanIds.length > 0) {
        StorageService.clearInspectionPendingSync(orphanIds);
      }

      if (targetGroupKeys.size === 0) {
        return {
          flushed: 0,
          remaining: 0,
          cloudSynced: true,
          workerSynced: true,
          billingRestricted: isSupabaseBillingRestricted(),
        };
      }

      const nowIso = new Date().toISOString();
      const perDateOutletRows: any[] = [];
      const coveredIds: string[] = [];
      const flatPayload: ToiletInspectionRecord[] = [];

      for (const groupKey of targetGroupKeys) {
        const grp = byGroup.get(groupKey);
        if (!grp || grp.items.length === 0) continue;
        const rowId = `__INSP_DATE_${groupKey}`;
        recordSyncTimestamp(rowId, nowIso, true);
        const itemsWithTs = grp.items.map((item) => ({
          ...item,
          updatedAt: (item as any).updatedAt || nowIso,
        }));
        perDateOutletRows.push({
          id: rowId,
          outlet_id: grp.outletId,
          date: grp.date,
          shows: itemsWithTs as any,
          updated_at: nowIso,
        });
        for (const item of itemsWithTs) {
          coveredIds.push(item.id);
          flatPayload.push(item as ToiletInspectionRecord);
          perDateOutletRows.push({
            id: `__INSP_DATE_${item.date}__SHOW_${item.outletId}__${Number(item.showNumber)}_${item.type}`,
            outlet_id: item.outletId,
            date: item.date,
            shows: [item] as any,
            updated_at: nowIso,
          });
        }
      }

      if (perDateOutletRows.length === 0) {
        return {
          flushed: 0,
          remaining: StorageService.getPendingInspectionSyncIds().length,
          cloudSynced: false,
          workerSynced: false,
          billingRestricted: isSupabaseBillingRestricted(),
        };
      }

      const perDateRes: any = await client
        .from('cinema_sales')
        .upsert(perDateOutletRows, { onConflict: 'id' });

      const workerSynced = Boolean(perDateRes?.workerSynced);
      const cloudSynced = Boolean(perDateRes?.cloudSynced);
      const billingRestricted = Boolean(
        perDateRes?.billingRestricted || isSupabaseBillingRestricted()
      );

      if (!workerSynced || isPreviewBridgeHost()) {
        void broadcastPerShowBackupToCloudNodes(perDateOutletRows);
      }

      if (cloudSynced || workerSynced) {
        StorageService.clearInspectionPendingSync(coveredIds);

        // Hanya kirim upsert _DELTA__ terpisah jika Worker gagal atau Supabase Cloud aktif
        if (!workerSynced || !shouldSkipSupabaseCloud()) {
          recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', nowIso, true);
          Promise.resolve(
            client.from('cinema_sales').upsert(
              [
                {
                  id: '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
                  outlet_id: '__SYSTEM_SYNC__',
                  date: '2026-01-01',
                  shows: flatPayload.slice(-500) as any,
                  updated_at: nowIso,
                },
              ],
              { onConflict: 'id' }
            )
          ).catch(() => {});
        }

        return {
          flushed: coveredIds.length,
          remaining: StorageService.getPendingInspectionSyncIds().length,
          cloudSynced,
          workerSynced,
          billingRestricted,
        };
      }

      return {
        flushed: 0,
        remaining: StorageService.getPendingInspectionSyncIds().length,
        cloudSynced: false,
        workerSynced,
        billingRestricted,
      };
    } catch {
      return {
        flushed: 0,
        remaining: StorageService.getPendingInspectionSyncIds().length,
        cloudSynced: false,
        workerSynced: false,
        billingRestricted: isSupabaseBillingRestricted(),
      };
    }
  })().finally(() => {
    inFlightPendingInspectionFlush = null;
  });

  return inFlightPendingInspectionFlush;
}

/**
 * Dorong (Force-Push) seluruh data Card Inspection lokal untuk outlet & tanggal tertentu (atau 3 hari terakhir)
 * ke Server (Per-Outlet-Date __INSP_DATE_ terpisah agar anti-timeout + background Delta/Master Archive)
 * agar data yang tersimpan saat sinyal lemah langsung masuk ke Dashboard.
 */
export async function pushLocalInspectionsForOutletDate(
  outletId?: string,
  date?: string
): Promise<boolean> {
  if (isWorkerRateLimited() && shouldSkipSupabaseCloud()) return false;
  const client = getSupabase();
  if (!client) return false;

  try {
    const localList = StorageService.getInspections();
    if (!Array.isArray(localList) || localList.length === 0) return false;

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const matched: ToiletInspectionRecord[] = [];

    const targetNormOutlet = outletId ? resolveMigratedOutletId(outletId) : undefined;
    for (const raw of localList) {
      const norm = normalizeInspectionItem(raw);
      if (!norm) continue;
      if (targetNormOutlet && norm.outletId !== targetNormOutlet) continue;
      if (date) {
        if (norm.date !== date) continue;
      } else if (norm.date && norm.date < threeDaysAgo) {
        continue;
      }
      matched.push({
        ...norm,
        updatedAt: (norm as any).updatedAt || new Date().toISOString(),
      } as ToiletInspectionRecord);
    }

    if (matched.length === 0) return false;

    const nowIso = new Date().toISOString();
    const payload = matched.slice(-2000);

    // Kelompokkan per (date, outletId) agar masing-masing punya row atomik __INSP_DATE_
    const byDateOutlet = new Map<string, { date: string; outletId: string; items: ToiletInspectionRecord[] }>();
    for (const item of payload) {
      recentInspectionsDeltaMap.set(item.id, item);
      const groupKey = `${item.date}__${item.outletId}`;
      const existing = byDateOutlet.get(groupKey);
      if (existing) {
        existing.items.push(item);
      } else {
        byDateOutlet.set(groupKey, { date: item.date, outletId: item.outletId, items: [item] });
      }
    }

    const perDateOutletRows = Array.from(byDateOutlet.entries()).map(([suffix, grp]) => {
      const id = `__INSP_DATE_${suffix}`;
      recordSyncTimestamp(id, nowIso, true);
      return {
        id,
        outlet_id: grp.outletId,
        date: grp.date,
        shows: grp.items as any,
        updated_at: nowIso,
      };
    });

    // 1. Kirim row atomik __INSP_DATE_ secara terpisah terlebih dahulu agar cepat & anti-timeout
    const perDateRes: any = await client
      .from('cinema_sales')
      .upsert(perDateOutletRows, { onConflict: 'id' });

    const perDateCloudSynced = Boolean(perDateRes?.cloudSynced);
    const perDateWorkerSynced = Boolean(perDateRes?.workerSynced);
    if (perDateCloudSynced || perDateWorkerSynced) {
      StorageService.clearInspectionPendingSync(payload.map((item) => item.id));
    }

    // 2. Jalankan sync _DELTA__ dan Master Archive di background secara terpisah
    recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', nowIso, true);
    Promise.allSettled([
      client.from('cinema_sales').upsert(
        [
          {
            id: '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
            outlet_id: '__SYSTEM_SYNC__',
            date: '2026-01-01',
            shows: payload as any,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'id' }
      ),
      client.from('cinema_sales').upsert(
        [
          {
            id: '__SYSTEM_SYNC_INSPECTIONS__',
            outlet_id: '__SYSTEM_SYNC__',
            date: '2026-01-01',
            shows: payload as any,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'id' }
      ),
    ]).catch(() => {});

    return perDateCloudSynced || perDateWorkerSynced;
  } catch (e) {
    console.warn('Force-push local inspections error:', e);
    return false;
  }
}

/**
 * Ambil Rekap Card Inspection untuk TANGGAL TERTENTU dari seluruh sumber (__INSP_DATE_{date}__% + Delta)
 * agar semua 260+ outlet tampil akurat di Dashboard tanpa pernah terhapus batas 240 item Delta.
 */
export async function fetchInspectionsByDateFromSupabase(
  date: string,
  outletId?: string
): Promise<ToiletInspectionRecord[] | null> {
  const client = getSupabase();
  if (!client || !date) return null;

  try {
    const map = new Map<string, ToiletInspectionRecord>();
    const normScopedOutlet = outletId ? resolveMigratedOutletId(outletId) : '';
    const absorbItem = (rawItem: any) => {
      const item = normalizeInspectionItem(rawItem);
      if (!item || item.date !== date) return;
      if (normScopedOutlet && item.outletId !== normScopedOutlet) return;
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, item);
      } else {
        const prevTs = (prev as any).updatedAt ? new Date((prev as any).updatedAt).getTime() : 0;
        const nextTs = (item as any).updatedAt ? new Date((item as any).updatedAt).getTime() : 0;
        if (nextTs >= prevTs) {
          map.set(item.id, item);
        }
      }
    };

    if (normScopedOutlet) {
      // Cleaner / Manager: cukup 1 query spesifik ke outlet-nya sendiri (~2KB)
      const perOutletRes = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .eq('id', `__INSP_DATE_${date}__${normScopedOutlet}`)
        .maybeSingle();
      if (perOutletRes?.data?.id && perOutletRes?.data?.updated_at) {
        recordSyncTimestamp(String(perOutletRes.data.id), String(perOutletRes.data.updated_at), false);
      }
      if (Array.isArray(perOutletRes?.data?.shows)) {
        for (const item of perOutletRes.data.shows) {
          absorbItem(item);
        }
      }
      return Array.from(map.values());
    }

    // Admin / QC: cukup 1 query __INSP_DATE_{date}__% (tidak perlu double query ke _DELTA__)
    const perDateRes = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .like('id', `__INSP_DATE_${date}__%`);

    if (Array.isArray(perDateRes?.data)) {
      for (const row of perDateRes.data) {
        if (row?.id && row?.updated_at) {
          recordSyncTimestamp(String(row.id), String(row.updated_at), false);
        }
        if (Array.isArray(row?.shows)) {
          for (const item of row.shows) {
            absorbItem(item);
          }
        }
      }
    }

    return Array.from(map.values());
  } catch (e) {
    console.warn('Fetch inspections by date error:', e);
    return null;
  }
}

const lastAutoPushedInspectionMap = new Map<string, number>();
const lastDateInspPullMap = new Map<string, number>();

export async function mergeRemoteInspectionsForDateToLocal(
  date: string,
  force = false,
  outletId?: string
): Promise<boolean> {
  if (!date) return false;
  const normScopedOutlet = outletId ? resolveMigratedOutletId(outletId) : '';
  const pullCacheKey = `${date}::${normScopedOutlet || 'ALL'}`;
  const nowDatePull = Date.now();
  const prevDatePull = lastDateInspPullMap.get(pullCacheKey) || 0;
  if (!force && nowDatePull - prevDatePull < 90000) {
    return false;
  }
  lastDateInspPullMap.set(pullCacheKey, nowDatePull);

  const remoteList = await fetchInspectionsByDateFromSupabase(date, normScopedOutlet || undefined);
  const currentLocal = StorageService.getInspections();

  const remoteMap = new Map<string, ToiletInspectionRecord>();
  if (Array.isArray(remoteList)) {
    for (const r of remoteList) {
      const norm = normalizeInspectionItem(r);
      if (norm) remoteMap.set(norm.id, norm);
    }
  }

  const mergedMap = new Map<string, ToiletInspectionRecord>();
  for (const loc of currentLocal) {
    const norm = normalizeInspectionItem(loc);
    if (norm) mergedMap.set(norm.id, norm);
  }

  let updated = false;
  remoteMap.forEach((remote) => {
    const existing = mergedMap.get(remote.id);
    if (!existing) {
      mergedMap.set(remote.id, remote);
      updated = true;
    } else {
      const exTs = (existing as any).updatedAt ? new Date((existing as any).updatedAt).getTime() : 0;
      const remTs = (remote as any).updatedAt ? new Date((remote as any).updatedAt).getTime() : 0;
      if (remTs > exTs || (remTs === 0 && exTs === 0 && JSON.stringify(existing) !== JSON.stringify(remote))) {
        mergedMap.set(remote.id, remote);
        updated = true;
      }
    }
  });

  const finalList = Array.from(mergedMap.values());
  if (updated) {
    StorageService.saveMergedInspectionsList(finalList);
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    StorageService.broadcastChange('inspection');
  }

  // Auto-heal lokal -> server HANYA untuk item yang memang masih berstatus pending di perangkat ini
  // (mencegah loop N-request per outlet saat Admin membuka dashboard)
  if (Array.isArray(remoteList) && !isWorkerRateLimited()) {
    const pendingSet = new Set(StorageService.getPendingInspectionSyncIds());
    if (pendingSet.size > 0) {
      const nowMs = Date.now();
      const missingForDate = finalList.filter((l) => {
        if (!l || !l.id || l.date !== date || !pendingSet.has(l.id)) return false;
        const lastAttempt = lastAutoPushedInspectionMap.get(l.id) || 0;
        if (nowMs - lastAttempt < 120000) return false;
        const rem = remoteMap.get(l.id);
        if (!rem) return true;
        const locTs = (l as any).updatedAt ? new Date((l as any).updatedAt).getTime() : 0;
        const remTs = (rem as any).updatedAt ? new Date((rem as any).updatedAt).getTime() : 0;
        return locTs > remTs;
      });

      if (missingForDate.length > 0) {
        for (const item of missingForDate) {
          lastAutoPushedInspectionMap.set(item.id, nowMs);
        }
        const groupedOutlets = Array.from(new Set(missingForDate.map((i) => i.outletId)));
        for (const oId of groupedOutlets) {
          pushLocalInspectionsForOutletDate(oId, date).catch(() => {});
        }
      }
    }
  }

  return updated;
}

async function broadcastPerShowBackupToCloudNodes(rows: any[]): Promise<void> {
  if (!Array.isArray(rows) || rows.length === 0) return;
  if (isWorkerRateLimited()) return;
  const currentOrigin = typeof window !== 'undefined' ? window.location?.origin || '' : '';
  const targetOrigin = LIVE_WORKER_ORIGINS[0];
  // Jangan tembak ulang domain yang sama atau worker v2 pada akun Cloudflare yang sama (hemat kuota 100k/hari)
  if (!targetOrigin || targetOrigin === currentOrigin) return;
  if (Date.now() < (workerEndpointBackoffUntil.get(targetOrigin) || 0)) return;

  const payload = JSON.stringify({
    table: 'cinema_sales',
    records: rows,
    clientId: DEVICE_CLIENT_ID,
    returnFull: false,
  });

  await fetch(`${targetOrigin}/api/sync/upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
}

export interface CloudRecoveryShowDetail {
  showNumber: number;
  type: 'Pria' | 'Wanita';
  inspectorName: string;
  time: string;
  status: string;
  record: ToiletInspectionRecord;
}

export interface CloudRecoveryOutletCandidate {
  outletId: string;
  recordsToPull: ToiletInspectionRecord[];
  showsSummary: CloudRecoveryShowDetail[];
  totalCloudShows: number;
  missingInDashboardCount: number;
  sources: string[];
  latestTime: string;
  inspectorNames: string[];
}

export interface CloudRecoveryScanResult {
  date: string;
  scannedPendingOutlets: number;
  checkedSources: string[];
  candidates: CloudRecoveryOutletCandidate[];
}

function isInspectionRecordComplete(rec: ToiletInspectionRecord | undefined | null): boolean {
  if (!rec) return false;
  if (rec.status === 'Sudah Lapor') return true;
  const vals = Object.values(rec.checklist || {});
  return vals.length >= 16 && vals.every((v) => v === 'B' || v === 'K' || v === 'R');
}

/**
 * Pemindaian Cloud Selektif (Khusus Admin):
 * Hanya memeriksa outlet yang statusnya masih Pending / Sebagian di Dashboard Higienitas
 * pada tanggal terpilih, lintas semua sumber cloud (Server Pusat, Cloud Worker 1 & 2, Supabase).
 * Outlet yang sudah lengkap tidak ditarik / disentuh.
 */
export async function scanPendingOutletsInCloudForDate(
  date: string,
  pendingOutletIds: string[],
  localInspectionsForDate: ToiletInspectionRecord[]
): Promise<CloudRecoveryScanResult> {
  const pendingSet = new Set(
    (pendingOutletIds || [])
      .map((id) => resolveMigratedOutletId(String(id || '')))
      .filter(Boolean)
  );

  if (!date || pendingSet.size === 0) {
    return {
      date,
      scannedPendingOutlets: 0,
      checkedSources: [],
      candidates: [],
    };
  }

  // Pastikan client Supabase/hybrid terinisialisasi
  getSupabase();

  const localByCanonicalKey = new Map<string, ToiletInspectionRecord>();
  for (const loc of localInspectionsForDate || []) {
    const norm = normalizeInspectionItem(loc);
    if (!norm || norm.date !== date) continue;
    const canonOutlet = resolveMigratedOutletId(norm.outletId);
    const key = `${canonOutlet}-${norm.date}-show${Number(norm.showNumber)}-${norm.type}`;
    localByCanonicalKey.set(key, { ...norm, outletId: canonOutlet });
  }

  type CloudCollectorItem = {
    record: ToiletInspectionRecord;
    sources: Set<string>;
  };

  const cloudByCanonicalKey = new Map<string, CloudCollectorItem>();
  const checkedSourcesSet = new Set<string>();

  const absorbCloudItem = (raw: any, sourceLabel: string) => {
    const norm = normalizeInspectionItem(raw);
    if (!norm || norm.date !== date) return;
    const canonOutlet = resolveMigratedOutletId(norm.outletId);
    if (!pendingSet.has(canonOutlet)) return; // Selektif: abaikan outlet yang sudah tidak bermasalah

    const canonicalRec: ToiletInspectionRecord = {
      ...norm,
      outletId: canonOutlet,
    };
    const key = `${canonOutlet}-${canonicalRec.date}-show${Number(canonicalRec.showNumber)}-${canonicalRec.type}`;
    const existing = cloudByCanonicalKey.get(key);
    if (!existing) {
      cloudByCanonicalKey.set(key, {
        record: canonicalRec,
        sources: new Set([sourceLabel]),
      });
    } else {
      existing.sources.add(sourceLabel);
      const exTs = (existing.record as any).updatedAt
        ? new Date((existing.record as any).updatedAt).getTime()
        : 0;
      const nextTs = (canonicalRec as any).updatedAt
        ? new Date((canonicalRec as any).updatedAt).getTime()
        : 0;
      if (nextTs > exTs) {
        existing.record = canonicalRec;
      }
    }
  };

  const querySyncEndpoint = async (baseUrl: string, label: string) => {
    const endpoint = baseUrl ? `${baseUrl}/api/sync/query` : '/api/sync/query';
    try {
      const [perDateResp, deltaResp] = await Promise.all([
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            table: 'cinema_sales',
            columns: 'id, shows, updated_at',
            likeFilter: { col: 'id', pattern: `__INSP_DATE_${date}__%` },
          }),
          signal: AbortSignal.timeout(12000),
        }).catch(() => null),
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            table: 'cinema_sales',
            columns: 'id, shows, updated_at',
            eqFilters: [{ col: 'id', val: '__SYSTEM_SYNC_INSPECTIONS_DELTA__' }],
            singleMode: 'maybeSingle',
          }),
          signal: AbortSignal.timeout(10000),
        }).catch(() => null),
      ]);

      let anyOk = false;
      if (perDateResp && perDateResp.ok) {
        const ct = perDateResp.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          anyOk = true;
          const json: any = await perDateResp.json();
          const rows = Array.isArray(json?.data) ? json.data : [];
          for (const row of rows) {
            if (Array.isArray(row?.shows)) {
              for (const item of row.shows) {
                absorbCloudItem(item, label);
              }
            }
          }
        }
      }

      if (deltaResp && deltaResp.ok) {
        const ct = deltaResp.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          anyOk = true;
          const json: any = await deltaResp.json();
          const shows = Array.isArray(json?.data?.shows) ? json.data.shows : [];
          for (const item of shows) {
            absorbCloudItem(item, label);
          }
        }
      }

      if (anyOk) {
        checkedSourcesSet.add(label);
      }
    } catch {
      // ignore unreachable node
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location?.origin || '' : '';
  const tasks: Promise<any>[] = [querySyncEndpoint('', 'Server Pusat')];
  // Pada mode Express/preview, juga cek Worker utama; hindari menembak -v2 otomatis kecuali berbeda origin & non-Express
  if (LIVE_WORKER_ORIGINS[0] && currentOrigin !== LIVE_WORKER_ORIGINS[0]) {
    tasks.push(querySyncEndpoint(LIVE_WORKER_ORIGINS[0], 'Cloud Worker 1'));
  }

  if (supabaseInstance && !isSupabaseBillingRestricted()) {
    tasks.push(
      (async () => {
        try {
          const [perDateRes, deltaRes] = await Promise.all([
            supabaseInstance!
              .from('cinema_sales')
              .select('id, shows, updated_at')
              .like('id', `__INSP_DATE_${date}__%`),
            supabaseInstance!
              .from('cinema_sales')
              .select('id, shows, updated_at')
              .eq('id', '__SYSTEM_SYNC_INSPECTIONS_DELTA__')
              .maybeSingle(),
          ]);

          if (!perDateRes.error || !deltaRes.error) {
            checkedSourcesSet.add('Supabase Cloud');
          }
          if (Array.isArray(perDateRes?.data)) {
            for (const row of perDateRes.data) {
              if (Array.isArray(row?.shows)) {
                for (const item of row.shows) {
                  absorbCloudItem(item, 'Supabase Cloud');
                }
              }
            }
          }
          if (Array.isArray(deltaRes?.data?.shows)) {
            for (const item of deltaRes.data.shows) {
              absorbCloudItem(item, 'Supabase Cloud');
            }
          }
        } catch {
          // ignore Supabase error during manual recovery scan
        }
      })()
    );
  }

  await Promise.allSettled(tasks);

  // Kelompokkan per outlet hanya untuk item yang BELUM masuk / lebih baru dari Dashboard Admin
  const perOutletMap = new Map<
    string,
    {
      allCloudKeys: Set<string>;
      missingRecords: ToiletInspectionRecord[];
      showsSummary: CloudRecoveryShowDetail[];
      sources: Set<string>;
      latestTime: string;
      inspectorNames: Set<string>;
    }
  >();

  for (const [canonKey, entry] of cloudByCanonicalKey.entries()) {
    const cloudRec = entry.record;
    const canonOutlet = resolveMigratedOutletId(cloudRec.outletId);
    const localRec = localByCanonicalKey.get(canonKey);

    let bucket = perOutletMap.get(canonOutlet);
    if (!bucket) {
      bucket = {
        allCloudKeys: new Set<string>(),
        missingRecords: [],
        showsSummary: [],
        sources: new Set<string>(),
        latestTime: '',
        inspectorNames: new Set<string>(),
      };
      perOutletMap.set(canonOutlet, bucket);
    }
    bucket.allCloudKeys.add(canonKey);
    entry.sources.forEach((s) => bucket!.sources.add(s));

    const cloudTs = (cloudRec as any).updatedAt
      ? new Date((cloudRec as any).updatedAt).getTime()
      : 0;
    const localTs = localRec && (localRec as any).updatedAt
      ? new Date((localRec as any).updatedAt).getTime()
      : 0;
    const isMissingInDashboard =
      !localRec ||
      (!isInspectionRecordComplete(localRec) && isInspectionRecordComplete(cloudRec)) ||
      cloudTs > localTs;

    if (isMissingInDashboard) {
      bucket.missingRecords.push(cloudRec);
      bucket.showsSummary.push({
        showNumber: Number(cloudRec.showNumber),
        type: cloudRec.type === 'Wanita' ? 'Wanita' : 'Pria',
        inspectorName: cloudRec.inspectorName || 'Cinema Staff',
        time: cloudRec.time || '-',
        status: cloudRec.status || 'Sudah Lapor',
        record: cloudRec,
      });
      if (cloudRec.inspectorName) {
        bucket.inspectorNames.add(cloudRec.inspectorName);
      }
      if (cloudRec.time && (!bucket.latestTime || cloudRec.time > bucket.latestTime)) {
        bucket.latestTime = cloudRec.time;
      }
    }
  }

  const candidates: CloudRecoveryOutletCandidate[] = [];
  for (const [outletId, bucket] of perOutletMap.entries()) {
    if (bucket.missingRecords.length === 0) continue;
    bucket.showsSummary.sort(
      (a, b) => a.showNumber - b.showNumber || a.type.localeCompare(b.type)
    );
    candidates.push({
      outletId,
      recordsToPull: bucket.missingRecords,
      showsSummary: bucket.showsSummary,
      totalCloudShows: bucket.allCloudKeys.size,
      missingInDashboardCount: bucket.missingRecords.length,
      sources: Array.from(bucket.sources),
      latestTime: bucket.latestTime || '-',
      inspectorNames: Array.from(bucket.inspectorNames),
    });
  }

  candidates.sort((a, b) => b.missingInDashboardCount - a.missingInDashboardCount);

  return {
    date,
    scannedPendingOutlets: pendingSet.size,
    checkedSources: Array.from(checkedSourcesSet),
    candidates,
  };
}

/**
 * Tarik Selektif ke Dashboard Higienitas:
 * Hanya memasukkan data Show dari outlet yang dipilih (bermasalah/hilang) tanpa menyentuh outlet lain.
 */
export async function pullCloudRecoveryOutletsToDashboard(
  candidates: CloudRecoveryOutletCandidate[],
  targetOutletIds?: string[]
): Promise<{ pulledOutlets: number; pulledRecords: number }> {
  const targetSet =
    Array.isArray(targetOutletIds) && targetOutletIds.length > 0
      ? new Set(targetOutletIds.map((id) => resolveMigratedOutletId(id)))
      : null;

  const selectedCandidates = (candidates || []).filter(
    (c) =>
      c.recordsToPull.length > 0 &&
      (!targetSet || targetSet.has(resolveMigratedOutletId(c.outletId)))
  );

  if (selectedCandidates.length === 0) {
    return { pulledOutlets: 0, pulledRecords: 0 };
  }

  const currentLocal = StorageService.getInspections();
  const mergedMap = new Map<string, ToiletInspectionRecord>();
  for (const loc of currentLocal) {
    const norm = normalizeInspectionItem(loc);
    if (norm) mergedMap.set(norm.id, norm);
  }

  let pulledRecordsCount = 0;
  const outletDatesToPush = new Map<string, { outletId: string; date: string }>();

  for (const cand of selectedCandidates) {
    for (const rec of cand.recordsToPull) {
      const norm = normalizeInspectionItem(rec);
      if (!norm) continue;
      mergedMap.set(norm.id, norm);
      pulledRecordsCount += 1;
      outletDatesToPush.set(`${norm.outletId}__${norm.date}`, {
        outletId: norm.outletId,
        date: norm.date,
      });
    }
  }

  if (pulledRecordsCount > 0) {
    const finalList = Array.from(mergedMap.values());
    StorageService.saveMergedInspectionsList(finalList);
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    StorageService.broadcastChange('inspection');

    // Sinkronkan ulang outlet bermasalah tersebut ke server pusat agar Device/Admin lain juga langsung sinkron
    await Promise.allSettled(
      Array.from(outletDatesToPush.values()).map(({ outletId, date }) =>
        pushLocalInspectionsForOutletDate(outletId, date).catch(() => false)
      )
    );
  }

  return {
    pulledOutlets: selectedCandidates.length,
    pulledRecords: pulledRecordsCount,
  };
}

/**
 * Ambil Rekap Card Inspection dari Supabase (Menggabungkan Master Archive & Delta Terbaru secara Aditif)
 */
export async function fetchInspectionsFromSupabase(
  outletId?: string,
  date?: string,
  deltaOnly = false
): Promise<ToiletInspectionRecord[] | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    const map = new Map<string, ToiletInspectionRecord>();
    const absorbItem = (rawItem: any) => {
      const item = normalizeInspectionItem(rawItem);
      if (!item) return;
      if (outletId && item.outletId !== outletId) return;
      if (date && item.date !== date) return;
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, item);
      } else {
        const prevTs = (prev as any).updatedAt ? new Date((prev as any).updatedAt).getTime() : 0;
        const nextTs = (item as any).updatedAt ? new Date((item as any).updatedAt).getTime() : 0;
        if (nextTs >= prevTs) {
          map.set(item.id, item);
        }
      }
    };

    if (deltaOnly) {
      const { data: syncRow, error } = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .eq('id', '__SYSTEM_SYNC_INSPECTIONS_DELTA__')
        .maybeSingle();

      if (error) return null;

      if (syncRow) {
        if (syncRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', String(syncRow.updated_at), false);
        }
        if (Array.isArray(syncRow.shows)) {
          for (const item of syncRow.shows) {
            absorbItem(item);
          }
        }
      }
    } else {
      // Ambil sekaligus Master Archive DAN Delta terbaru agar 100% up-to-date
      const { data: syncRows, error } = await client
        .from('cinema_sales')
        .select('id, shows, updated_at')
        .in('id', ['__SYSTEM_SYNC_INSPECTIONS__', '__SYSTEM_SYNC_INSPECTIONS_DELTA__']);

      if (error || !Array.isArray(syncRows)) return null;

      const masterRow = syncRows.find((r: any) => r.id === '__SYSTEM_SYNC_INSPECTIONS__');
      const deltaRow = syncRows.find((r: any) => r.id === '__SYSTEM_SYNC_INSPECTIONS_DELTA__');

      if (masterRow) {
        if (masterRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', String(masterRow.updated_at), false);
        }
        if (Array.isArray(masterRow.shows)) {
          for (const item of masterRow.shows) {
            absorbItem(item);
          }
        }
      }

      if (deltaRow) {
        if (deltaRow.updated_at) {
          recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', String(deltaRow.updated_at), false);
        }
        if (Array.isArray(deltaRow.shows)) {
          for (const item of deltaRow.shows) {
            absorbItem(item);
          }
        }
      }
    }

    return Array.from(map.values());
  } catch (e) {
    console.warn('Supabase fetch inspections error:', e);
    return null;
  }
}

/**
 * Merges remote inspection records from Supabase & Internal Server into local storage additively,
 * and continuously auto-pushes any recent local inspection (from Device A) that is missing or newer than the remote server.
 */
export async function mergeRemoteInspectionsToLocal(deltaOnly = false): Promise<boolean> {
  const initialLocal = StorageService.getInspections();
  // Fast-track on New Browser (empty local storage): immediately pull lightweight DELTA first so today's shows appear in <200ms
  if (!deltaOnly && initialLocal.length === 0) {
    try {
      const fastDelta = await fetchInspectionsFromSupabase(undefined, undefined, true);
      if (Array.isArray(fastDelta) && fastDelta.length > 0) {
        const fastNorm = fastDelta
          .map((r) => normalizeInspectionItem(r))
          .filter(Boolean) as ToiletInspectionRecord[];
        if (fastNorm.length > 0) {
          StorageService.saveMergedInspectionsList(fastNorm);
          StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
          StorageService.broadcastChange('inspection');
        }
      }
    } catch {
      // continue to full fetch
    }
  }

  const remoteInspections = await fetchInspectionsFromSupabase(undefined, undefined, deltaOnly);
  const currentLocal = StorageService.getInspections();

  const remoteMap = new Map<string, ToiletInspectionRecord>();
  if (Array.isArray(remoteInspections)) {
    remoteInspections.forEach((r) => {
      const norm = normalizeInspectionItem(r);
      if (norm) remoteMap.set(norm.id, norm);
    });
  }

  const mergedMap = new Map<string, ToiletInspectionRecord>();
  currentLocal.forEach((loc) => {
    const norm = normalizeInspectionItem(loc);
    if (norm) mergedMap.set(norm.id, norm);
  });

  let updated = false;

  remoteMap.forEach((remote) => {
    const existing = mergedMap.get(remote.id);
    if (!existing) {
      mergedMap.set(remote.id, remote);
      updated = true;
    } else {
      const exTs = (existing as any).updatedAt ? new Date((existing as any).updatedAt).getTime() : 0;
      const remTs = (remote as any).updatedAt ? new Date((remote as any).updatedAt).getTime() : 0;
      if (remTs > exTs || (remTs === 0 && exTs === 0 && JSON.stringify(existing) !== JSON.stringify(remote))) {
        mergedMap.set(remote.id, remote);
        updated = true;
      }
    }
  });

  const finalList = Array.from(mergedMap.values());

  if (updated) {
    StorageService.saveMergedInspectionsList(finalList);
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    StorageService.broadcastChange('inspection');
  }

  // Continuous Auto-Heal (Tanpa One-Shot Lock):
  // Setiap siklus sinkronisasi, periksa apakah ada Card Inspection lokal (3 hari terakhir)
  // yang belum masuk ke Server atau lebih baru di lokal dibanding Server.
  if (Array.isArray(remoteInspections) && finalList.length > 0 && !isWorkerRateLimited()) {
    const nowMs = Date.now();
    const threeDaysAgo = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const todayStr = new Date(nowMs).toISOString().slice(0, 10);
    const minDateForMode = deltaOnly ? todayStr : threeDaysAgo;

    const missingRecentItems = finalList
      .filter((l) => {
        if (!l || !l.id || (l.date && l.date < minDateForMode)) return false;
        const lastAttempt = lastAutoPushedInspectionMap.get(l.id) || 0;
        if (nowMs - lastAttempt < 60000) return false;

        const rem = remoteMap.get(l.id);
        if (!rem) return true;

        const locTs = (l as any).updatedAt ? new Date((l as any).updatedAt).getTime() : 0;
        const remTs = (rem as any).updatedAt ? new Date((rem as any).updatedAt).getTime() : 0;
        return locTs > remTs;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    if (missingRecentItems.length > 0) {
      const client = getSupabase();
      if (client) {
        const nowIso = new Date().toISOString();
        const batchToPush = missingRecentItems.slice(-2000).map((item) => ({
          ...item,
          updatedAt: (item as any).updatedAt || nowIso,
        }));

        const byDateOutlet = new Map<string, { date: string; outletId: string; items: ToiletInspectionRecord[] }>();
        for (const item of batchToPush) {
          lastAutoPushedInspectionMap.set(item.id, nowMs);
          const groupKey = `${item.date}__${item.outletId}`;
          const grp = byDateOutlet.get(groupKey);
          if (grp) grp.items.push(item);
          else byDateOutlet.set(groupKey, { date: item.date, outletId: item.outletId, items: [item] });
        }

        const perDateOutletRows = Array.from(byDateOutlet.entries()).map(([suffix, grp]) => {
          const id = `__INSP_DATE_${suffix}`;
          recordSyncTimestamp(id, nowIso, true);
          return {
            id,
            outlet_id: grp.outletId,
            date: grp.date,
            shows: grp.items as any,
            updated_at: nowIso,
          };
        });

        recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', nowIso, true);
        recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS_DELTA__', nowIso, true);

        Promise.resolve(
          client
            .from('cinema_sales')
            .upsert(perDateOutletRows, { onConflict: 'id' })
        )
          .then((res: any) => {
            if (res?.cloudSynced) {
              StorageService.clearInspectionPendingSync(batchToPush.map((item) => item.id));
            }
          })
          .catch(() => {});

        Promise.allSettled([
          client.from('cinema_sales').upsert(
            [
              {
                id: '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
                outlet_id: '__SYSTEM_SYNC__',
                date: '2026-01-01',
                shows: batchToPush as any,
                updated_at: nowIso,
              },
            ],
            { onConflict: 'id' }
          ),
          client.from('cinema_sales').upsert(
            [
              {
                id: '__SYSTEM_SYNC_INSPECTIONS__',
                outlet_id: '__SYSTEM_SYNC__',
                date: '2026-01-01',
                shows: batchToPush as any,
                updated_at: nowIso,
              },
            ],
            { onConflict: 'id' }
          ),
        ]).catch(() => {});
      }
    }
  }

  return updated;
}

/**
 * Sinkronisasi Data Karyawan & Daftar Karyawan Dihapus ke Supabase (1 Batch Request)
 */
export async function syncEmployeesToSupabase(
  employees?: Employee[],
  deletedIds?: string[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const empList = employees || StorageService.getEmployees();
    const delRaw = safeGetLocalStorageItem('cinema_xxi_deleted_employee_ids');
    let parsedDel: string[] = [];
    try {
      const p = delRaw ? JSON.parse(delRaw) : [];
      if (Array.isArray(p)) parsedDel = p;
    } catch {
      parsedDel = [];
    }
    const delList: string[] = deletedIds || parsedDel;
    const nowIso = new Date().toISOString();

    recordSyncTimestamp('__SYSTEM_SYNC_EMPLOYEES__', nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_DELETED_EMPLOYEES__', nowIso, true);

    const payload = [
      {
        id: '__SYSTEM_SYNC_EMPLOYEES__',
        outlet_id: '__SYSTEM_SYNC_EMPLOYEES__',
        date: '2000-01-01',
        shows: empList as any,
        updated_at: nowIso,
      },
      {
        id: '__SYSTEM_SYNC_DELETED_EMPLOYEES__',
        outlet_id: '__SYSTEM_SYNC_DELETED_EMPLOYEES__',
        date: '2000-01-01',
        shows: delList as any,
        updated_at: nowIso,
      },
    ];

    const { error } = await client.from('cinema_sales').upsert(payload, { onConflict: 'id' });
    if (error) {
      console.warn('Sync employees to Supabase warning:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('Supabase employees sync error:', e);
    return false;
  }
}

/**
 * Ambil & Gabungkan Data Karyawan dari Supabase ke Local Storage (Strict Read-Only: Tanpa Loop Push-Back)
 */
export async function mergeRemoteEmployeesToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const localEmployees = StorageService.getEmployees();
    const localDelRaw = safeGetLocalStorageItem('cinema_xxi_deleted_employee_ids');
    let localDeletedIds: string[] = [];
    try {
      const p = localDelRaw ? JSON.parse(localDelRaw) : [];
      if (Array.isArray(p)) localDeletedIds = p;
    } catch {
      localDeletedIds = [];
    }

    let remoteEmployees: Employee[] = [];
    const remoteDeletedIds: string[] = [];

    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .in('id', ['__SYSTEM_SYNC_EMPLOYEES__', '__SYSTEM_SYNC_DELETED_EMPLOYEES__']);

    if (error || !data) return false;

    const empRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_EMPLOYEES__');
    const delRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_DELETED_EMPLOYEES__');

    if (empRow?.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_EMPLOYEES__', String(empRow.updated_at), false);
    }
    if (delRow?.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_DELETED_EMPLOYEES__', String(delRow.updated_at), false);
    }

    if (delRow && Array.isArray(delRow.shows)) {
      remoteDeletedIds.push(...delRow.shows);
    }

    if (empRow && Array.isArray(empRow.shows) && empRow.shows.length > 0) {
      remoteEmployees = empRow.shows;
    }

    if (remoteEmployees.length === 0) {
      return false;
    }

    const delUpdatedMs = delRow?.updated_at ? new Date(String(delRow.updated_at)).getTime() : 0;
    const isSupersededByNewerEdit = (emp: Employee | undefined): boolean => {
      if (!emp) return false;
      const empMs = (emp as any).updatedAt ? new Date(String((emp as any).updatedAt)).getTime() : 0;
      return empMs > 0 && (delUpdatedMs === 0 || empMs > delUpdatedMs);
    };

    const mergedDeletedSet = new Set<string>([...localDeletedIds, ...remoteDeletedIds]);

    const localById = new Map<string, Employee>();
    const localByNik = new Map<string, Employee>();
    localEmployees.forEach((le) => {
      if (le && le.id) localById.set(le.id, le);
      const cleanNik = le?.nik ? le.nik.trim() : '';
      if (cleanNik && cleanNik !== '-') localByNik.set(cleanNik, le);
      if (isSupersededByNewerEdit(le)) {
        mergedDeletedSet.delete(le.id);
        if (cleanNik && cleanNik !== '-') mergedDeletedSet.delete(cleanNik);
      }
    });

    const mergedDeletedList = Array.from(mergedDeletedSet);
    safeSetLocalStorageItem('cinema_xxi_deleted_employee_ids', JSON.stringify(mergedDeletedList));

    const mergedList: Employee[] = [];
    const seenIds = new Set<string>();
    const seenNiks = new Set<string>();

    for (const rem of remoteEmployees) {
      if (!rem || !rem.id) continue;
      const cleanNik = rem.nik ? rem.nik.trim() : '';
      const loc = localById.get(rem.id) || (cleanNik ? localByNik.get(cleanNik) : undefined);

      if (
        (mergedDeletedSet.has(rem.id) || (cleanNik && mergedDeletedSet.has(cleanNik))) &&
        !isSupersededByNewerEdit(rem) &&
        !isSupersededByNewerEdit(loc)
      ) {
        continue;
      }

      let chosen: Employee = { ...rem };

      if (loc) {
        const remTime = (rem as any).updatedAt ? new Date((rem as any).updatedAt).getTime() : 0;
        const locTime = (loc as any).updatedAt ? new Date((loc as any).updatedAt).getTime() : 0;

        if (locTime > remTime) {
          chosen = { ...rem, ...loc };
        } else {
          const remHasDob = rem.tanggalLahir && rem.tanggalLahir !== '-';
          const locHasDob = loc.tanggalLahir && loc.tanggalLahir !== '-';
          if (!remHasDob && locHasDob && remTime === 0) {
            chosen = { ...rem, tanggalLahir: loc.tanggalLahir };
          }
        }
      }

      if (!seenIds.has(chosen.id) && (!cleanNik || cleanNik === '-' || !seenNiks.has(cleanNik))) {
        seenIds.add(chosen.id);
        if (cleanNik && cleanNik !== '-') seenNiks.add(cleanNik);
        mergedList.push(chosen);
      }
    }

    for (const loc of localEmployees) {
      if (!loc || !loc.id) continue;
      const cleanNik = loc.nik ? loc.nik.trim() : '';
      if (
        (mergedDeletedSet.has(loc.id) || (cleanNik && mergedDeletedSet.has(cleanNik))) &&
        !isSupersededByNewerEdit(loc)
      ) {
        continue;
      }
      const alreadyIncluded =
        seenIds.has(loc.id) || (cleanNik && cleanNik !== '-' && seenNiks.has(cleanNik));
      if (!alreadyIncluded) {
        const isCustomOrEdited =
          Boolean((loc as any).updatedAt) ||
          String(loc.id).startsWith('emp_') ||
          (loc.tanggalLahir && loc.tanggalLahir !== '-');
        if (isCustomOrEdited) {
          seenIds.add(loc.id);
          if (cleanNik && cleanNik !== '-') seenNiks.add(cleanNik);
          mergedList.unshift(loc);
        }
      }
    }

    const currentRaw = safeGetLocalStorageItem('cinema_xxi_employees') || '';
    const mergedRaw = JSON.stringify(mergedList);

    if (currentRaw !== mergedRaw && mergedList.length > 0) {
      safeSetLocalStorageItem('cinema_xxi_employees', mergedRaw);
      safeSetLocalStorageItem('EMPLOYEES_INITIALIZED_V6', 'true');
      StorageService.broadcastChange('employees');
      return true;
    }

    return false;
  } catch (e) {
    console.warn('Merge remote employees error:', e);
    return false;
  }
}

/**
 * Sinkronisasi Data KPI Karyawan ke Supabase (1 Query __SYSTEM_SYNC_EMPLOYEE_KPIS__)
 */
export async function syncEmployeeKpisToSupabase(records?: EmployeeKpiRecord[]): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const list = records || StorageService.getEmployeeKpis();
    const nowIso = new Date().toISOString();

    recordSyncTimestamp('__SYSTEM_SYNC_EMPLOYEE_KPIS__', nowIso, true);

    const { error } = await client.from('cinema_sales').upsert(
      {
        id: '__SYSTEM_SYNC_EMPLOYEE_KPIS__',
        outlet_id: '__SYSTEM_SYNC_EMPLOYEE_KPIS__',
        date: '2000-01-01',
        shows: list as any,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Sync employee KPIs to Supabase warning:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('Supabase employee KPIs sync error:', e);
    return false;
  }
}

/**
 * Ambil & Gabungkan Data KPI Karyawan dari Supabase ke Local Storage (Read-Only)
 */
export async function mergeRemoteEmployeeKpisToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const localKpis = StorageService.getEmployeeKpis();

    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .eq('id', '__SYSTEM_SYNC_EMPLOYEE_KPIS__')
      .maybeSingle();

    if (error || !data) return false;

    if (data.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_EMPLOYEE_KPIS__', String(data.updated_at), false);
    }

    const remoteKpis: EmployeeKpiRecord[] = Array.isArray(data.shows) ? data.shows : [];
    if (remoteKpis.length === 0) return false;

    const kpiMap = new Map<string, EmployeeKpiRecord>();
    localKpis.forEach((k) => {
      if (k && k.id) kpiMap.set(k.id, k);
    });
    remoteKpis.forEach((rk) => {
      if (rk && rk.id) kpiMap.set(rk.id, rk);
    });

    const merged = Array.from(kpiMap.values());
    const currentRaw = safeGetLocalStorageItem('cinema_xxi_employee_kpis') || '[]';
    const mergedRaw = JSON.stringify(merged);

    if (currentRaw !== mergedRaw) {
      safeSetLocalStorageItem('cinema_xxi_employee_kpis', mergedRaw);
      StorageService.broadcastChange('employee-kpis');
      return true;
    }
    return false;
  } catch (e) {
    console.warn('Merge remote employee KPIs error:', e);
    return false;
  }
}

/**
 * Sinkronisasi Performance SDM (5 Show Kasir & Tabel Item Produk) ke Supabase Realtime
 */
export async function syncCashierPerformanceToSupabase(
  records?: CashierDailyPerformanceRecord[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const nowIso = new Date().toISOString();
    const allLocal = records || StorageService.getCashierDailyPerformanceAll();
    const map = new Map<string, CashierDailyPerformanceRecord>();

    if (!lastSeenSyncTimestamps['__SYSTEM_SYNC_SDM_PERFORMANCE__']) {
      const { data } = await client
        .from('cinema_sales')
        .select('id, shows')
        .eq('id', '__SYSTEM_SYNC_SDM_PERFORMANCE__')
        .maybeSingle();

      const remoteList: CashierDailyPerformanceRecord[] =
        data && Array.isArray(data.shows) ? data.shows : [];
      remoteList.forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    } else {
      StorageService.getCashierDailyPerformanceAll().forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    }

    allLocal.forEach((lr) => {
      if (lr && lr.id) {
        const existing = map.get(lr.id);
        if (!existing || (lr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(lr.id, lr);
        }
      }
    });

    const finalList = Array.from(map.values());
    recordSyncTimestamp('__SYSTEM_SYNC_SDM_PERFORMANCE__', nowIso, true);

    await client.from('cinema_sales').upsert(
      {
        id: '__SYSTEM_SYNC_SDM_PERFORMANCE__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: finalList,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return true;
  } catch (e) {
    console.warn('Sync SDM performance error:', e);
    return false;
  }
}

export async function mergeRemoteCashierPerformanceToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .eq('id', '__SYSTEM_SYNC_SDM_PERFORMANCE__')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.shows)) return false;
    if (data.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_SDM_PERFORMANCE__', String(data.updated_at), false);
    }

    const remoteList: CashierDailyPerformanceRecord[] = data.shows;
    if (remoteList.length === 0) return false;

    const localList = StorageService.getCashierDailyPerformanceAll();
    const map = new Map<string, CashierDailyPerformanceRecord>();
    localList.forEach((r) => {
      if (r && r.id) map.set(r.id, r);
    });
    remoteList.forEach((rr) => {
      if (rr && rr.id) {
        const existing = map.get(rr.id);
        if (!existing || (rr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(rr.id, rr);
        }
      }
    });

    const merged = Array.from(map.values());
    const currentRaw = safeGetLocalStorageItem('cinema_xxi_cashier_performance_daily') || '[]';
    const mergedRaw = JSON.stringify(merged);
    if (currentRaw !== mergedRaw) {
      safeSetLocalStorageItem('cinema_xxi_cashier_performance_daily', mergedRaw);
      StorageService.broadcastChange('sdm-performance');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function syncCashierProductsToSupabase(
  records?: CashierMonthlyProductRecord[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const nowIso = new Date().toISOString();
    const allLocal = records || StorageService.getCashierMonthlyProductsAll();
    const map = new Map<string, CashierMonthlyProductRecord>();

    if (!lastSeenSyncTimestamps['__SYSTEM_SYNC_SDM_PRODUCTS__']) {
      const { data } = await client
        .from('cinema_sales')
        .select('id, shows')
        .eq('id', '__SYSTEM_SYNC_SDM_PRODUCTS__')
        .maybeSingle();

      const remoteList: CashierMonthlyProductRecord[] =
        data && Array.isArray(data.shows) ? data.shows : [];
      remoteList.forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    } else {
      StorageService.getCashierMonthlyProductsAll().forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    }

    allLocal.forEach((lr) => {
      if (lr && lr.id) {
        const existing = map.get(lr.id);
        if (!existing || (lr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(lr.id, lr);
        }
      }
    });

    const finalList = Array.from(map.values());
    recordSyncTimestamp('__SYSTEM_SYNC_SDM_PRODUCTS__', nowIso, true);

    await client.from('cinema_sales').upsert(
      {
        id: '__SYSTEM_SYNC_SDM_PRODUCTS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: finalList,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return true;
  } catch (e) {
    console.warn('Sync SDM products error:', e);
    return false;
  }
}

export async function mergeRemoteCashierProductsToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .eq('id', '__SYSTEM_SYNC_SDM_PRODUCTS__')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.shows)) return false;
    if (data.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_SDM_PRODUCTS__', String(data.updated_at), false);
    }

    const remoteList: CashierMonthlyProductRecord[] = data.shows;
    if (remoteList.length === 0) return false;

    const localList = StorageService.getCashierMonthlyProductsAll();
    const map = new Map<string, CashierMonthlyProductRecord>();
    localList.forEach((r) => {
      if (r && r.id) map.set(r.id, r);
    });
    remoteList.forEach((rr) => {
      if (rr && rr.id) {
        const existing = map.get(rr.id);
        if (!existing || (rr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(rr.id, rr);
        }
      }
    });

    const merged = Array.from(map.values());
    const currentRaw = safeGetLocalStorageItem('cinema_xxi_cashier_monthly_products') || '[]';
    const mergedRaw = JSON.stringify(merged);
    if (currentRaw !== mergedRaw) {
      safeSetLocalStorageItem('cinema_xxi_cashier_monthly_products', mergedRaw);
      StorageService.broadcastChange('sdm-products');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

let bakingWriteTimer: NodeJS.Timeout | null = null;
let pendingBakingRecords: BakingSaleRecord[] = [];

export async function syncBakingSalesToSupabase(
  records?: BakingSaleRecord[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  if (records && records.length > 0) {
    pendingBakingRecords.push(...records);
  }

  return new Promise((resolve) => {
    if (bakingWriteTimer) {
      clearTimeout(bakingWriteTimer);
    }
    bakingWriteTimer = setTimeout(async () => {
      bakingWriteTimer = null;
      const recsToSync = pendingBakingRecords.length > 0 ? [...pendingBakingRecords] : undefined;
      pendingBakingRecords = [];
      const ok = await executeBakingSalesUpsert(recsToSync);
      resolve(ok);
    }, 750);
  });
}

async function executeBakingSalesUpsert(
  records?: BakingSaleRecord[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const nowIso = new Date().toISOString();
    const localList = StorageService.getBakingSales();
    const map = new Map<string, BakingSaleRecord>();
    const makeKey = (r: BakingSaleRecord) => `${r.outletId}_${r.year}_${r.month}`;

    if (!lastSeenSyncTimestamps['__SYSTEM_SYNC_BAKING_SALES__']) {
      const { data } = await client
        .from('cinema_sales')
        .select('id, shows')
        .eq('id', '__SYSTEM_SYNC_BAKING_SALES__')
        .maybeSingle();

      const remoteList: BakingSaleRecord[] =
        data && Array.isArray(data.shows) ? data.shows : [];
      remoteList.forEach((r) => {
        if (r && r.outletId && r.year && r.month) {
          map.set(makeKey(r), r);
        }
      });
    } else {
      localList.forEach((r) => {
        if (r && r.outletId && r.year && r.month) {
          map.set(makeKey(r), r);
        }
      });
    }

    const toMerge = records && records.length > 0 ? records : localList;
    toMerge.forEach((lr) => {
      if (!lr || !lr.outletId || !lr.year || !lr.month) return;
      const key = makeKey(lr);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, lr);
      } else {
        const mergedDaily: { [day: number]: { [productId: number]: number } } = {
          ...(existing.dailySales || {}),
        };
        Object.entries(lr.dailySales || {}).forEach(([dayStr, prodMap]) => {
          const d = Number(dayStr);
          mergedDaily[d] = {
            ...(mergedDaily[d] || {}),
            ...(prodMap || {}),
          };
        });
        map.set(key, {
          ...existing,
          ...lr,
          dailySales: mergedDaily,
          productTargets: {
            ...(existing.productTargets || {}),
            ...(lr.productTargets || {}),
          },
          updatedAt: lr.updatedAt || nowIso,
        });
      }
    });

    const finalArray = Array.from(map.values());
    recordSyncTimestamp('__SYSTEM_SYNC_BAKING_SALES__', nowIso, true);

    const { error } = await client.from('cinema_sales').upsert(
      {
        id: '__SYSTEM_SYNC_BAKING_SALES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: finalArray,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Sync baking sales warning:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('Sync baking sales error:', e);
    return false;
  }
}

export async function mergeRemoteBakingSalesToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .eq('id', '__SYSTEM_SYNC_BAKING_SALES__')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.shows)) {
      return false;
    }

    if (data.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_BAKING_SALES__', String(data.updated_at), false);
    }

    const remoteList: BakingSaleRecord[] = data.shows;
    if (remoteList.length === 0) return false;

    const localList = StorageService.getBakingSales();
    const map = new Map<string, BakingSaleRecord>();
    const makeKey = (r: BakingSaleRecord) => `${r.outletId}_${r.year}_${r.month}`;

    localList.forEach((r) => {
      if (r && r.outletId && r.year && r.month) {
        map.set(makeKey(r), r);
      }
    });

    remoteList.forEach((rr) => {
      if (!rr || !rr.outletId || !rr.year || !rr.month) return;
      const key = makeKey(rr);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, rr);
      } else {
        const isRemoteNewer = (rr.updatedAt || '') >= (existing.updatedAt || '');
        const mergedDaily: { [day: number]: { [productId: number]: number } } = {};
        const allDays = new Set([
          ...Object.keys(existing.dailySales || {}),
          ...Object.keys(rr.dailySales || {}),
        ]);
        allDays.forEach((dayStr) => {
          const d = Number(dayStr);
          mergedDaily[d] = isRemoteNewer
            ? { ...(existing.dailySales?.[d] || {}), ...(rr.dailySales?.[d] || {}) }
            : { ...(rr.dailySales?.[d] || {}), ...(existing.dailySales?.[d] || {}) };
        });

        map.set(key, {
          ...(isRemoteNewer ? existing : rr),
          ...(isRemoteNewer ? rr : existing),
          dailySales: mergedDaily,
          productTargets: {
            ...(existing.productTargets || {}),
            ...(rr.productTargets || {}),
          },
        });
      }
    });

    const merged = Array.from(map.values());
    const currentRaw = safeGetLocalStorageItem('cinema_xxi_baking_sales') || '[]';
    const mergedRaw = JSON.stringify(merged);
    if (currentRaw !== mergedRaw) {
      safeSetLocalStorageItem('cinema_xxi_baking_sales', mergedRaw);
      StorageService.broadcastChange('baking');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function syncDailySectionSalesToSupabase(
  records?: DailySectionSalesRecord[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const nowIso = new Date().toISOString();
    const allLocal = records || StorageService.getDailySectionSalesAll();
    const map = new Map<string, DailySectionSalesRecord>();

    if (!lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SECTION__']) {
      const { data } = await client
        .from('cinema_sales')
        .select('id, shows')
        .eq('id', '__SYSTEM_SYNC_DAILY_SECTION__')
        .maybeSingle();

      const remoteList: DailySectionSalesRecord[] =
        data && Array.isArray(data.shows) ? data.shows : [];
      remoteList.forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    } else {
      StorageService.getDailySectionSalesAll().forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
    }

    allLocal.forEach((lr) => {
      if (lr && lr.id) {
        const existing = map.get(lr.id);
        if (!existing || (lr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(lr.id, lr);
        }
      }
    });

    const finalList = Array.from(map.values());
    recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SECTION__', nowIso, true);

    await client.from('cinema_sales').upsert(
      {
        id: '__SYSTEM_SYNC_DAILY_SECTION__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: finalList,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return true;
  } catch (e) {
    console.warn('Sync daily section error:', e);
    return false;
  }
}

export async function mergeRemoteDailySectionSalesToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .eq('id', '__SYSTEM_SYNC_DAILY_SECTION__')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.shows)) return false;
    if (data.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SECTION__', String(data.updated_at), false);
    }

    const remoteList: DailySectionSalesRecord[] = data.shows;
    if (remoteList.length === 0) return false;

    const localList = StorageService.getDailySectionSalesAll();
    const map = new Map<string, DailySectionSalesRecord>();
    localList.forEach((r) => {
      if (r && r.id) map.set(r.id, r);
    });
    remoteList.forEach((rr) => {
      if (rr && rr.id) {
        const existing = map.get(rr.id);
        if (!existing || (rr.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(rr.id, rr);
        }
      }
    });

    const merged = Array.from(map.values());
    const currentRaw = safeGetLocalStorageItem('cinema_xxi_daily_section_sales') || '[]';
    const mergedRaw = JSON.stringify(merged);
    if (currentRaw !== mergedRaw) {
      safeSetLocalStorageItem('cinema_xxi_daily_section_sales', mergedRaw);
      StorageService.broadcastChange('sdm-section');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function syncOutletsAndAreasToSupabase(
  outlets?: Outlet[],
  areas?: Area[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const localOutlets = outlets || StorageService.getOutlets();
    const localAreas = areas || StorageService.getAreas();
    const nowIso = new Date().toISOString();

    recordSyncTimestamp('__SYSTEM_SYNC_OUTLETS__', nowIso, true);
    recordSyncTimestamp('__SYSTEM_SYNC_AREAS__', nowIso, true);

    await client.from('cinema_sales').upsert(
      [
        {
          id: '__SYSTEM_SYNC_OUTLETS__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: localOutlets as any,
          updated_at: nowIso,
        },
        {
          id: '__SYSTEM_SYNC_AREAS__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: localAreas as any,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );
    return true;
  } catch (e) {
    console.warn('Sync outlets and areas error:', e);
    return false;
  }
}

export async function mergeRemoteOutletsAndAreasToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .in('id', ['__SYSTEM_SYNC_OUTLETS__', '__SYSTEM_SYNC_AREAS__']);

    if (error || !data) return false;

    let updated = false;
    const outletsRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_OUTLETS__');
    const areasRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_AREAS__');

    if (outletsRow?.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_OUTLETS__', String(outletsRow.updated_at), false);
    }
    if (areasRow?.updated_at) {
      recordSyncTimestamp('__SYSTEM_SYNC_AREAS__', String(areasRow.updated_at), false);
    }

    if (outletsRow && Array.isArray(outletsRow.shows) && outletsRow.shows.length > 0) {
      const remoteOutlets: Outlet[] = outletsRow.shows;
      const localOutlets = StorageService.getOutlets();
      const map = new Map<string, Outlet>();
      localOutlets.forEach((o) => {
        if (o && o.id) map.set(o.id, o);
      });
      let needsResyncClassV3 = false;
      remoteOutlets.forEach((ro: any) => {
        if (ro && ro.id) {
          const existing: any = map.get(ro.id);
          if (!existing) {
            map.set(ro.id, { ...ro, classMigratedV3: true });
          } else if ((ro.updatedAt || '') >= (existing.updatedAt || '')) {
            const keepLocalClass = existing.classMigratedV3 && !ro.classMigratedV3;
            if (keepLocalClass && existing.class !== ro.class) {
              needsResyncClassV3 = true;
            }
            map.set(ro.id, {
              ...existing,
              ...ro,
              class: keepLocalClass ? existing.class : (ro.class ?? existing.class),
              classMigratedV3: true,
            });
          }
        }
      });
      const mergedOutlets = Array.from(map.values());
      const currentRaw = safeGetLocalStorageItem('cinema_xxi_outlets') || '[]';
      const mergedRaw = JSON.stringify(mergedOutlets);
      if (currentRaw !== mergedRaw) {
        safeSetLocalStorageItem('cinema_xxi_outlets', mergedRaw);
        safeSetLocalStorageItem('cinema_xxi_outlets_target_synced_v2_db', 'true');
        safeSetLocalStorageItem('cinema_xxi_outlets_class_v3_migrated', 'true');
        StorageService.broadcastChange('outlets');
        updated = true;
      }
      if (needsResyncClassV3) {
        syncOutletsAndAreasToSupabase(mergedOutlets, StorageService.getAreas()).catch(() => {});
      }
    }

    if (areasRow && Array.isArray(areasRow.shows) && areasRow.shows.length > 0) {
      const remoteAreas: Area[] = areasRow.shows;
      const localAreas = StorageService.getAreas();
      const map = new Map<string, Area>();
      localAreas.forEach((a) => {
        if (a && a.id) map.set(a.id, a);
      });
      remoteAreas.forEach((ra: any) => {
        if (ra && ra.id) {
          const existing: any = map.get(ra.id);
          if (!existing || (ra.updatedAt || '') >= (existing.updatedAt || '')) {
            map.set(ra.id, { ...(existing || {}), ...ra });
          }
        }
      });
      const mergedAreas = Array.from(map.values());
      const currentRaw = safeGetLocalStorageItem('cinema_xxi_areas') || '[]';
      const mergedRaw = JSON.stringify(mergedAreas);
      if (currentRaw !== mergedRaw) {
        safeSetLocalStorageItem('cinema_xxi_areas', mergedRaw);
        safeSetLocalStorageItem('cinema_xxi_areas_synced_v2_db', 'true');
        StorageService.broadcastChange('areas');
        updated = true;
      }
    }

    return updated;
  } catch {
    return false;
  }
}

let additionalModulesTimer: NodeJS.Timeout | null = null;
const pendingAdditionalModules = new Set<
  | 'users'
  | 'genres'
  | 'administration'
  | 'bopo'
  | 'lost_found'
  | 'warehouse'
  | 'maintenance'
  | 'daily_quotes'
  | 'iot_monitoring'
  | 'toilet_assets'
  | 'toilet_damage_history'
  | 'inspection_hidden_outlets'
>();

/**
 * Sinkronisasi Modul Tambahan (Users, Genre Film, Administrasi, BOPO, Lost & Found, Gudang/Inventory, Maintenance, Kata-kata Hari Ini, IoT Monitoring, Data Aset Toilet) dengan Debounce
 */
export async function syncAdditionalModulesToSupabase(
  modules: Array<
    | 'users'
    | 'genres'
    | 'administration'
    | 'bopo'
    | 'lost_found'
    | 'warehouse'
    | 'maintenance'
    | 'daily_quotes'
    | 'iot_monitoring'
    | 'toilet_assets'
    | 'toilet_damage_history'
    | 'inspection_hidden_outlets'
  > = [
    'users',
    'genres',
    'administration',
    'bopo',
    'lost_found',
    'warehouse',
    'maintenance',
    'daily_quotes',
    'iot_monitoring',
    'toilet_assets',
    'toilet_damage_history',
    'inspection_hidden_outlets',
  ]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  modules.forEach((m) => pendingAdditionalModules.add(m));

  return new Promise((resolve) => {
    if (additionalModulesTimer) {
      clearTimeout(additionalModulesTimer);
    }
    additionalModulesTimer = setTimeout(async () => {
      additionalModulesTimer = null;
      const modulesToRun = Array.from(pendingAdditionalModules);
      pendingAdditionalModules.clear();
      const ok = await executeAdditionalModulesUpsert(modulesToRun);
      resolve(ok);
    }, 500);
  });
}

async function executeAdditionalModulesUpsert(
  modules: Array<
    | 'users'
    | 'genres'
    | 'administration'
    | 'bopo'
    | 'lost_found'
    | 'warehouse'
    | 'maintenance'
    | 'daily_quotes'
    | 'iot_monitoring'
    | 'toilet_assets'
    | 'toilet_damage_history'
    | 'inspection_hidden_outlets'
  >
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const nowIso = new Date().toISOString();
    const rowsToUpsert: Array<{
      id: string;
      outlet_id: string;
      date: string;
      shows: any;
      updated_at: string;
    }> = [];

    if (modules.includes('users')) {
      const users = StorageService.getUsersList();
      const deletedUsersRaw = localStorage.getItem('cinema_xxi_deleted_user_ids');
      const deletedUsers = deletedUsersRaw ? JSON.parse(deletedUsersRaw) : [];
      recordSyncTimestamp('__SYSTEM_SYNC_USERS__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_USERS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: [{ users, deletedUsers, updatedAt: nowIso }],
        updated_at: nowIso,
      });
    }

    if (modules.includes('genres')) {
      const genres = StorageService.getFilmGenreRegistry();
      recordSyncTimestamp('__SYSTEM_SYNC_FILM_GENRES__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_FILM_GENRES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: [genres],
        updated_at: nowIso,
      });
    }

    if (modules.includes('administration')) {
      const admins = StorageService.getOutletAdministrations();
      recordSyncTimestamp('__SYSTEM_SYNC_ADMINISTRATION__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_ADMINISTRATION__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: admins,
        updated_at: nowIso,
      });
    }

    if (modules.includes('bopo')) {
      const bopo = StorageService.getBopoRecords();
      recordSyncTimestamp('__SYSTEM_SYNC_BOPO__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_BOPO__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: bopo,
        updated_at: nowIso,
      });
    }

    if (modules.includes('lost_found')) {
      const lostFound = StorageService.getLostAndFoundRecords();
      recordSyncTimestamp('__SYSTEM_SYNC_LOST_FOUND__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_LOST_FOUND__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: lostFound,
        updated_at: nowIso,
      });
    }

    if (modules.includes('warehouse')) {
      const items = StorageService.getWarehouseItems();
      const txs = StorageService.getStockTransactions();
      const opname = StorageService.getStockOpnameHistory();
      const drafts = StorageService.getAllStockOpnameDrafts();
      recordSyncTimestamp('__SYSTEM_SYNC_WAREHOUSE__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_WAREHOUSE__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: [{ items, txs, opname, drafts, updatedAt: nowIso }],
        updated_at: nowIso,
      });
    }

    if (modules.includes('maintenance')) {
      const maintenance = StorageService.getMaintenanceRecords();
      recordSyncTimestamp('__SYSTEM_SYNC_MAINTENANCE__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_MAINTENANCE__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: maintenance,
        updated_at: nowIso,
      });
    }

    if (modules.includes('daily_quotes')) {
      const quotes = StorageService.getDailyQuotes(true);
      recordSyncTimestamp('__SYSTEM_SYNC_DAILY_QUOTES__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_DAILY_QUOTES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: quotes,
        updated_at: nowIso,
      });
    }

    if (modules.includes('iot_monitoring')) {
      const devices = StorageService.getIotDevices(true);
      const readings = StorageService.getIotReadings();
      const byDevice = new Map<string, any[]>();
      readings.forEach((r) => {
        const list = byDevice.get(r.deviceId) || [];
        if (list.length < 30) {
          list.push(r);
          byDevice.set(r.deviceId, list);
        }
      });
      const iotShows: any[] = [
        ...devices.map((d) => ({
          id: `iotdev_${d.deviceId}`,
          recordType: 'device',
          updatedAt: d.updatedAt || nowIso,
          payload: d,
        })),
        ...Array.from(byDevice.entries()).map(([deviceId, list]) => ({
          id: `iothist_${deviceId}`,
          recordType: 'history',
          deviceId,
          updatedAt: list[0]?.recordedAt || nowIso,
          readings: list,
        })),
      ];
      recordSyncTimestamp('__SYSTEM_SYNC_IOT_MONITORING__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_IOT_MONITORING__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: iotShows,
        updated_at: nowIso,
      });
    }

    if (modules.includes('toilet_assets')) {
      const toiletAssets = StorageService.getToiletAssets();
      recordSyncTimestamp('__SYSTEM_SYNC_TOILET_ASSETS__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_TOILET_ASSETS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: toiletAssets,
        updated_at: nowIso,
      });
    }

    if (modules.includes('toilet_damage_history')) {
      let remoteDamageShows: any[] = [];
      try {
        const { data: remoteDmgRow } = await client
          .from('cinema_sales')
          .select('shows')
          .eq('id', '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__')
          .maybeSingle();
        if (remoteDmgRow && Array.isArray(remoteDmgRow.shows)) {
          remoteDamageShows = remoteDmgRow.shows;
        }
      } catch {
        // fallback to local list if pre-fetch fails
      }

      const mergedDamageHistory = mergeToiletDamageHistoryPayload(
        StorageService.getToiletDamageHistory(),
        remoteDamageShows
      );

      const curDmgRaw = localStorage.getItem('cinema_xxi_toilet_damage_history') || '[]';
      const nextDmgRaw = JSON.stringify(mergedDamageHistory);
      if (curDmgRaw !== nextDmgRaw) {
        StorageService.saveToiletDamageHistoryList(mergedDamageHistory, true);
      }

      recordSyncTimestamp('__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__', nowIso, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: mergedDamageHistory,
        updated_at: nowIso,
      });
    }

    if (modules.includes('inspection_hidden_outlets')) {
      const hiddenState = StorageService.getInspectionHiddenOutletsState();
      const payloadUpdatedAt = hiddenState.updatedAt || nowIso;
      recordSyncTimestamp('__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__', payloadUpdatedAt, true);
      rowsToUpsert.push({
        id: '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: [{ ids: hiddenState.ids, updatedAt: payloadUpdatedAt }],
        updated_at: payloadUpdatedAt,
      });
    }

    if (rowsToUpsert.length > 0) {
      await client.from('cinema_sales').upsert(rowsToUpsert, { onConflict: 'id' });
    }
    return true;
  } catch (e) {
    console.warn('Sync additional modules error:', e);
    return false;
  }
}

export async function syncDailyQuotesNow(): Promise<boolean> {
  return executeAdditionalModulesUpsert(['daily_quotes']);
}

export async function pullDailyQuotesNow(): Promise<boolean> {
  const prevBypass = forceBypassSupaMetaSkip;
  forceBypassSupaMetaSkip = true;
  try {
    return await mergeRemoteAdditionalModulesToLocal(['__SYSTEM_SYNC_DAILY_QUOTES__']);
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
  }
}

export async function pullIotMonitoringNow(): Promise<boolean> {
  const prevBypass = forceBypassSupaMetaSkip;
  forceBypassSupaMetaSkip = true;
  try {
    return await mergeRemoteAdditionalModulesToLocal(['__SYSTEM_SYNC_IOT_MONITORING__']);
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
  }
}

export async function pullToiletAssetsNow(): Promise<boolean> {
  const prevBypass = forceBypassSupaMetaSkip;
  forceBypassSupaMetaSkip = true;
  try {
    return await mergeRemoteAdditionalModulesToLocal(['__SYSTEM_SYNC_TOILET_ASSETS__']);
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
  }
}

export async function pullToiletDamageHistoryNow(): Promise<boolean> {
  const prevBypass = forceBypassSupaMetaSkip;
  forceBypassSupaMetaSkip = true;
  try {
    return await mergeRemoteAdditionalModulesToLocal(['__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__']);
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
  }
}

function hasFilledMaintenanceMonths(rec: any): boolean {
  if (!rec || !rec.months || typeof rec.months !== 'object') return false;
  return Object.values(rec.months).some(
    (m: any) => m && (m.customExpiryDate || m.quantity || m.aparBrand || m.date)
  );
}

function applyRemoteMaintenanceRowToLocal(maintRow: any): boolean {
  if (!maintRow || !Array.isArray(maintRow.shows)) return false;
  const localMaint = StorageService.getMaintenanceRecords();
  const map = new Map<string, any>();
  localMaint.forEach((m) => {
    if (m && m.id) map.set(m.id, m);
  });
  const rowTs = String(maintRow.updated_at || '');
  maintRow.shows.forEach((rm: any) => {
    if (rm && rm.outletId && rm.category && rm.year !== undefined) {
      const id = rm.id || `${rm.outletId}_${rm.category}_${rm.year}`;
      const existing = map.get(id);
      if (!existing) {
        map.set(id, { ...rm, id });
        return;
      }
      const rmTs = String(rm.updatedAt || rowTs || '');
      const exTs = String(existing.updatedAt || '');
      if (!rm.updatedAt && exTs) {
        return;
      }
      if (rmTs >= exTs) {
        // Avoid accidentally blanking out a filled local record with an un-dated empty placeholder
        if (!rm.updatedAt && hasFilledMaintenanceMonths(existing) && !hasFilledMaintenanceMonths(rm)) {
          return;
        }
        map.set(id, { ...rm, id });
      }
    }
  });
  const mergedMaint = Array.from(map.values());
  const curRaw = safeGetLocalStorageItem('cinema_xxi_maintenance_records') || '[]';
  const nextRaw = JSON.stringify(mergedMaint);
  if (curRaw !== nextRaw) {
    safeSetLocalStorageItem('cinema_xxi_maintenance_records', nextRaw);
    StorageService.broadcastChange('maintenance');
    return true;
  }
  return false;
}

export async function pullMaintenanceNow(): Promise<{
  ok: boolean;
  updated: boolean;
  aparOutletCount: number;
  totalAparQty: number;
  newestUpdatedAt: string | null;
}> {
  const prevBypass = forceBypassSupaMetaSkip;
  forceBypassSupaMetaSkip = true;
  let updated = false;
  let bridgeOk = false;
  let newestUpdatedAt: string | null = null;

  try {
    if (typeof window !== 'undefined') {
      const host = window.location?.hostname || '';
      if (isExpressBridgeHost(host)) {
        try {
          const bridgeResp = await fetch('/api/sync/pull-live', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ids: [
                '__SYSTEM_SYNC_MAINTENANCE__',
                '__SYSTEM_SYNC_OUTLETS__',
                '__SYSTEM_SYNC_AREAS__',
              ],
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (bridgeResp.ok) {
            bridgeOk = true;
            const bridgeJson: any = await bridgeResp.json();
            if (bridgeJson?.updated_at) {
              newestUpdatedAt = String(bridgeJson.updated_at);
            }
            const returnedRows: any[] = Array.isArray(bridgeJson?.rows) ? bridgeJson.rows : [];
            const maintRow = returnedRows.find((r) => r && r.id === '__SYSTEM_SYNC_MAINTENANCE__');
            if (maintRow) {
              if (maintRow.updated_at) {
                recordSyncTimestamp('__SYSTEM_SYNC_MAINTENANCE__', String(maintRow.updated_at), false);
                newestUpdatedAt = String(maintRow.updated_at);
              }
              if (applyRemoteMaintenanceRowToLocal(maintRow)) {
                updated = true;
              }
            }
          }
        } catch {
          // ignore if local server bridge unavailable
        }
      }
    }

    const [outletsUpdated, maintUpdated] = await Promise.all([
      mergeRemoteOutletsAndAreasToLocal().catch(() => false),
      mergeRemoteAdditionalModulesToLocal(['__SYSTEM_SYNC_MAINTENANCE__']).catch(() => false),
    ]);
    if (outletsUpdated || maintUpdated) {
      updated = true;
    }

    const localMaint = StorageService.getMaintenanceRecords();
    const latestAparByOutlet = new Map<string, { qty: number; updatedAt: string; exp: string }>();
    localMaint.forEach((r) => {
      if (!r || r.category !== 'apar' || !r.months) return;
      const entries = Object.values(r.months).filter(
        (m: any) => m && (m.customExpiryDate || m.quantity || m.aparBrand)
      ) as any[];
      if (entries.length === 0) return;
      entries.sort((a, b) => {
        const cmpDate = String(b.customExpiryDate || b.date || '').localeCompare(
          String(a.customExpiryDate || a.date || '')
        );
        if (cmpDate !== 0) return cmpDate;
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      const latestEntry = entries[0];
      const ts = String(latestEntry.updatedAt || r.updatedAt || '');
      const exp = String(latestEntry.customExpiryDate || latestEntry.date || '');
      if (ts && (!newestUpdatedAt || ts > newestUpdatedAt)) {
        newestUpdatedAt = ts;
      }
      const prev = latestAparByOutlet.get(r.outletId);
      if (!prev || exp > prev.exp || (exp === prev.exp && ts >= prev.updatedAt)) {
        latestAparByOutlet.set(r.outletId, {
          qty: Number(latestEntry.quantity) || 0,
          updatedAt: ts,
          exp,
        });
      }
    });

    let totalAparQty = 0;
    latestAparByOutlet.forEach((v) => {
      totalAparQty += v.qty;
    });

    return {
      ok: Boolean(bridgeOk || outletsUpdated || maintUpdated || latestAparByOutlet.size > 0),
      updated,
      aparOutletCount: latestAparByOutlet.size,
      totalAparQty,
      newestUpdatedAt,
    };
  } catch {
    return {
      ok: false,
      updated: false,
      aparOutletCount: 0,
      totalAparQty: 0,
      newestUpdatedAt: null,
    };
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
  }
}

let inFlightSalesPull: Promise<boolean> | null = null;
let lastSalesPullNowMs = 0;
const SALES_MENU_PULL_COOLDOWN_MS = isPreviewBridgeHost() ? 45000 : 90000;
const SALES_DELTA_MAX_GAP_MS = 48 * 60 * 60 * 1000;

function canUseDeltaOnlySalesSync(
  masterUpdatedAt?: string,
  deltaUpdatedAt?: string,
  forceFull = false
): boolean {
  if (forceFull) return false;
  const prevMasterTs = lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES__'];
  if (!prevMasterTs) return false;
  if (StorageService.getUserSalesOverrides().length === 0) return false;
  const deltaChanged =
    Boolean(deltaUpdatedAt) &&
    lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES_DELTA__'] !== deltaUpdatedAt;
  if (!deltaChanged) return false;
  if (masterUpdatedAt) {
    const prevMs = new Date(prevMasterTs).getTime();
    const nextMs = new Date(masterUpdatedAt).getTime();
    if (
      Number.isFinite(prevMs) &&
      Number.isFinite(nextMs) &&
      nextMs - prevMs > SALES_DELTA_MAX_GAP_MS
    ) {
      return false;
    }
  }
  return true;
}

export async function pullSalesNow(includeBaking = true): Promise<boolean> {
  if (inFlightSalesPull) return inFlightSalesPull;
  if (isWorkerRateLimited() && shouldSkipSupabaseCloud()) {
    return false;
  }
  const now = Date.now();
  if (now - lastSalesPullNowMs < SALES_MENU_PULL_COOLDOWN_MS) {
    return false;
  }
  lastSalesPullNowMs = now;

  inFlightSalesPull = (async () => {
    try {
      const hasLocalSales = StorageService.getUserSalesOverrides().length > 0;
      const hasMasterBaseline = Boolean(lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES__']);
      const client = getSupabase();

      if (hasLocalSales && hasMasterBaseline && client) {
        const metaIds = includeBaking
          ? [
              '__SYSTEM_SYNC_DAILY_SALES__',
              '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
              '__SYSTEM_SYNC_BAKING_SALES__',
            ]
          : ['__SYSTEM_SYNC_DAILY_SALES__', '__SYSTEM_SYNC_DAILY_SALES_DELTA__'];

        const { data: metaRows, error: metaErr } = await client
          .from('cinema_sales')
          .select('id, updated_at')
          .in('id', metaIds);

        if (metaErr || !Array.isArray(metaRows) || metaRows.length === 0) {
          return false;
        }

        const masterRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_DAILY_SALES__');
        const deltaRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__');
        const bakingRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_BAKING_SALES__');

        const masterUpdatedAt = masterRow?.updated_at ? String(masterRow.updated_at) : undefined;
        const deltaUpdatedAt = deltaRow?.updated_at ? String(deltaRow.updated_at) : undefined;
        const bakingUpdatedAt = bakingRow?.updated_at ? String(bakingRow.updated_at) : undefined;

        const masterChanged =
          Boolean(masterUpdatedAt) &&
          lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES__'] !== masterUpdatedAt;
        const deltaChanged =
          Boolean(deltaUpdatedAt) &&
          lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES_DELTA__'] !== deltaUpdatedAt;
        const bakingChanged =
          includeBaking &&
          Boolean(bakingUpdatedAt) &&
          lastSeenSyncTimestamps['__SYSTEM_SYNC_BAKING_SALES__'] !== bakingUpdatedAt;

        if (!masterChanged && !deltaChanged && !bakingChanged) {
          return false;
        }

        const tasks: Promise<boolean>[] = [];
        if (masterChanged || deltaChanged) {
          if (canUseDeltaOnlySalesSync(masterUpdatedAt, deltaUpdatedAt, false)) {
            tasks.push(
              mergeRemoteSalesToLocal(true).then((didUpdate) => {
                if (
                  deltaUpdatedAt &&
                  lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES_DELTA__'] === deltaUpdatedAt &&
                  masterUpdatedAt
                ) {
                  recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', masterUpdatedAt, false);
                }
                return didUpdate;
              })
            );
          } else if (masterChanged) {
            tasks.push(mergeRemoteSalesToLocal(false));
          } else if (deltaChanged) {
            tasks.push(mergeRemoteSalesToLocal(true));
          }
        }
        if (bakingChanged) {
          tasks.push(
            mergeRemoteBakingSalesToLocal().then((didUpdate) => {
              if (bakingUpdatedAt) {
                recordSyncTimestamp('__SYSTEM_SYNC_BAKING_SALES__', bakingUpdatedAt, false);
              }
              return didUpdate;
            })
          );
        }

        const results = await Promise.allSettled(tasks);
        return results.some((r) => r.status === 'fulfilled' && r.value);
      }

      const tasks: Promise<boolean>[] = [mergeRemoteSalesToLocal(false)];
      if (includeBaking) {
        tasks.push(mergeRemoteBakingSalesToLocal());
      }
      const results = await Promise.allSettled(tasks);
      return results.some((r) => r.status === 'fulfilled' && r.value);
    } finally {
      inFlightSalesPull = null;
    }
  })();

  return inFlightSalesPull;
}

export async function mergeRemoteAdditionalModulesToLocal(
  specificIds?: string[]
): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const idsToFetch =
      specificIds && specificIds.length > 0
        ? specificIds
        : [
            '__SYSTEM_SYNC_USERS__',
            '__SYSTEM_SYNC_FILM_GENRES__',
            '__SYSTEM_SYNC_ADMINISTRATION__',
            '__SYSTEM_SYNC_BOPO__',
            '__SYSTEM_SYNC_LOST_FOUND__',
            '__SYSTEM_SYNC_WAREHOUSE__',
            '__SYSTEM_SYNC_MAINTENANCE__',
            '__SYSTEM_SYNC_DAILY_QUOTES__',
            '__SYSTEM_SYNC_IOT_MONITORING__',
            '__SYSTEM_SYNC_TOILET_ASSETS__',
            '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
            '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
          ];

    const { data, error } = await client
      .from('cinema_sales')
      .select('id, shows, updated_at')
      .in('id', idsToFetch);

    if (error || !data) return false;
    let updated = false;

    data.forEach((r: any) => {
      if (r && r.id && r.updated_at) {
        recordSyncTimestamp(String(r.id), String(r.updated_at), false);
      }
    });

    const usersRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_USERS__');
    if (usersRow && Array.isArray(usersRow.shows) && usersRow.shows[0]) {
      const payload = usersRow.shows[0];
      if (Array.isArray(payload.deletedUsers)) {
        const curDelRaw = safeGetLocalStorageItem('cinema_xxi_deleted_user_ids') || '[]';
        let curDel: string[] = [];
        try {
          const parsedDel = JSON.parse(curDelRaw);
          if (Array.isArray(parsedDel)) curDel = parsedDel;
        } catch {
          curDel = [];
        }
        const mergedDel = Array.from(new Set([...curDel, ...payload.deletedUsers]));
        if (JSON.stringify(mergedDel) !== curDelRaw) {
          safeSetLocalStorageItem('cinema_xxi_deleted_user_ids', JSON.stringify(mergedDel));
        }
      }
      if (Array.isArray(payload.users) && payload.users.length > 0) {
        const localUsers = StorageService.getUsersList();
        let curDelList: string[] = [];
        try {
          const parsed = JSON.parse(safeGetLocalStorageItem('cinema_xxi_deleted_user_ids') || '[]');
          if (Array.isArray(parsed)) curDelList = parsed;
        } catch {
          curDelList = [];
        }
        const delSet = new Set<string>(curDelList);
        const map = new Map<string, any>();
        localUsers.forEach((u) => {
          if (u && u.id && !delSet.has(u.id) && !delSet.has(u.username)) {
            map.set(u.id, u);
          }
        });
        let needsUsersResync = false;
        payload.users.forEach((ru: any) => {
          if (ru && ru.id && !delSet.has(ru.id) && !delSet.has(ru.username)) {
            const existing = map.get(ru.id);
            if (!existing) {
              map.set(ru.id, { ...ru, classMigratedV3: true });
            } else if ((ru.updatedAt || '') >= (existing.updatedAt || '')) {
              const keepLocalClass = existing.classMigratedV3 && !ru.classMigratedV3;
              if (keepLocalClass && existing.class !== ru.class) {
                needsUsersResync = true;
              }
              map.set(ru.id, {
                ...existing,
                ...ru,
                class: keepLocalClass ? existing.class : (ru.class ?? existing.class),
                classMigratedV3: true,
              });
            }
          }
        });
        const mergedUsers = Array.from(map.values());
        const curRaw = safeGetLocalStorageItem('cinema_xxi_users_list') || '[]';
        const nextRaw = JSON.stringify(mergedUsers);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_users_list', nextRaw);
          StorageService.broadcastChange('users');
          updated = true;
        }
        if (needsUsersResync) {
          syncAdditionalModulesToSupabase(['users']).catch(() => {});
        }
      }
    }

    const genresRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_FILM_GENRES__');
    if (genresRow && Array.isArray(genresRow.shows) && genresRow.shows[0]) {
      const remoteGenres = genresRow.shows[0];
      if (remoteGenres && typeof remoteGenres === 'object') {
        const localGenres = StorageService.getFilmGenreRegistry();
        const mergedGenres = { ...localGenres, ...remoteGenres };
        const curRaw = safeGetLocalStorageItem('cinema_xxi_movie_genres') || '{}';
        const nextRaw = JSON.stringify(mergedGenres);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_movie_genres', nextRaw);
          StorageService.broadcastChange('genre-updated');
          updated = true;
        }
      }
    }

    const adminRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_ADMINISTRATION__');
    if (adminRow && Array.isArray(adminRow.shows)) {
      const localAdmins = StorageService.getOutletAdministrations();
      const map = new Map<string, any>();
      localAdmins.forEach((a) => map.set(`${a.outletId}_${a.month}`, a));
      adminRow.shows.forEach((ra: any) => {
        if (ra && ra.outletId && ra.month) {
          map.set(`${ra.outletId}_${ra.month}`, ra);
        }
      });
      const merged = Array.from(map.values());
      const curRaw = safeGetLocalStorageItem('cinema_xxi_outlet_administration') || '[]';
      const nextRaw = JSON.stringify(merged);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_outlet_administration', nextRaw);
        StorageService.broadcastChange('administration');
        updated = true;
      }
    }

    const bopoRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_BOPO__');
    if (bopoRow && Array.isArray(bopoRow.shows)) {
      const localBopo = StorageService.getBopoRecords();
      const map = new Map<string, any>();
      localBopo.forEach((b) => map.set(`${b.outletId}_${b.month}`, b));
      bopoRow.shows.forEach((rb: any) => {
        if (rb && rb.outletId && rb.month) {
          map.set(`${rb.outletId}_${rb.month}`, rb);
        }
      });
      const merged = Array.from(map.values());
      const curRaw = safeGetLocalStorageItem('cinema_xxi_bopo_records') || '[]';
      const nextRaw = JSON.stringify(merged);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_bopo_records', nextRaw);
        StorageService.broadcastChange('bopo');
        updated = true;
      }
    }

    const lfRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_LOST_FOUND__');
    if (lfRow && Array.isArray(lfRow.shows)) {
      const curRaw = safeGetLocalStorageItem('cinema_xxi_lost_and_found') || '[]';
      const nextRaw = JSON.stringify(lfRow.shows);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_lost_and_found', nextRaw);
        StorageService.broadcastChange('lost-found');
        updated = true;
      }
    }

    const whRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_WAREHOUSE__');
    if (whRow && Array.isArray(whRow.shows) && whRow.shows[0]) {
      const payload = whRow.shows[0];
      if (Array.isArray(payload.items)) {
        const curRaw = safeGetLocalStorageItem('cinema_xxi_warehouse_items') || '[]';
        const nextRaw = JSON.stringify(payload.items);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_warehouse_items', nextRaw);
          StorageService.broadcastChange('warehouse-items');
          updated = true;
        }
      }
      if (Array.isArray(payload.txs)) {
        const curRaw = safeGetLocalStorageItem('cinema_xxi_stock_transactions') || '[]';
        const nextRaw = JSON.stringify(payload.txs);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_stock_transactions', nextRaw);
          StorageService.broadcastChange('stock-transactions');
          updated = true;
        }
      }
      if (Array.isArray(payload.opname)) {
        const curRaw = safeGetLocalStorageItem('cinema_xxi_stock_opname_history') || '[]';
        const nextRaw = JSON.stringify(payload.opname);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_stock_opname_history', nextRaw);
          StorageService.broadcastChange('stock-opname');
          updated = true;
        }
      }
      if (payload.drafts && typeof payload.drafts === 'object') {
        const curRaw = safeGetLocalStorageItem('cinema_xxi_stock_opname_drafts') || '{}';
        const nextRaw = JSON.stringify(payload.drafts);
        if (curRaw !== nextRaw) {
          safeSetLocalStorageItem('cinema_xxi_stock_opname_drafts', nextRaw);
          StorageService.broadcastChange('stock-opname-drafts');
          updated = true;
        }
      }
    }

    const maintRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_MAINTENANCE__');
    if (maintRow && Array.isArray(maintRow.shows)) {
      if (applyRemoteMaintenanceRowToLocal(maintRow)) {
        updated = true;
      }
    }

    const quotesRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_DAILY_QUOTES__');
    if (quotesRow && Array.isArray(quotesRow.shows)) {
      const localQuotes = StorageService.getDailyQuotes(true);
      const map = new Map<string, any>();
      localQuotes.forEach((q) => {
        if (q && q.id) map.set(q.id, q);
      });
      quotesRow.shows.forEach((rq: any) => {
        if (rq && rq.outletId && rq.date) {
          const id = rq.id || `${rq.outletId}_${rq.date}`;
          const existing = map.get(id);
          if (!existing || (rq.updatedAt || '') >= (existing.updatedAt || '')) {
            map.set(id, { ...rq, id });
          }
        }
      });
      const mergedQuotes = Array.from(map.values());
      const curRaw = safeGetLocalStorageItem('cinema_xxi_daily_quotes') || '[]';
      const nextRaw = JSON.stringify(mergedQuotes);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_daily_quotes', nextRaw);
        StorageService.broadcastChange('daily-quotes');
        updated = true;
      }
    }

    const iotRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_IOT_MONITORING__');
    if (iotRow && Array.isArray(iotRow.shows)) {
      const localDevices = StorageService.getIotDevices(true);
      const devMap = new Map<string, any>();
      localDevices.forEach((d) => {
        if (d && d.deviceId) devMap.set(d.deviceId.toUpperCase(), d);
      });

      const localReadings = StorageService.getIotReadings();
      const readingMap = new Map<string, any>();
      localReadings.forEach((r) => {
        if (r && r.id) readingMap.set(r.id, r);
      });

      iotRow.shows.forEach((entry: any) => {
        if (!entry || typeof entry !== 'object') return;
        if (entry.recordType === 'device' && entry.payload && entry.payload.deviceId) {
          const rDev = entry.payload;
          const key = String(rDev.deviceId).toUpperCase();
          const cur = devMap.get(key);
          if (!cur || (rDev.updatedAt || '') >= (cur.updatedAt || '')) {
            devMap.set(key, rDev);
          }
        } else if (entry.recordType === 'history' && Array.isArray(entry.readings)) {
          entry.readings.forEach((rr: any) => {
            if (rr && rr.id) {
              readingMap.set(rr.id, rr);
            }
          });
        }
      });

      const mergedDevices = Array.from(devMap.values());
      const curDevRaw = safeGetLocalStorageItem('cinema_xxi_iot_devices') || '[]';
      const nextDevRaw = JSON.stringify(mergedDevices);
      if (curDevRaw !== nextDevRaw) {
        safeSetLocalStorageItem('cinema_xxi_iot_devices', nextDevRaw);
        updated = true;
      }

      const sortedReadings = Array.from(readingMap.values())
        .sort((a: any, b: any) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')))
        .slice(0, 240);
      const curReadRaw = safeGetLocalStorageItem('cinema_xxi_iot_readings') || '[]';
      const nextReadRaw = JSON.stringify(sortedReadings);
      if (curReadRaw !== nextReadRaw) {
        safeSetLocalStorageItem('cinema_xxi_iot_readings', nextReadRaw);
        updated = true;
      }

      if (updated) {
        StorageService.broadcastChange('iot-monitoring');
      }
    }

    const toiletAssetsRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_TOILET_ASSETS__');
    if (toiletAssetsRow && Array.isArray(toiletAssetsRow.shows)) {
      const localAssets = StorageService.getToiletAssets();
      const map = new Map<string, any>();
      localAssets.forEach((a) => {
        if (a && a.outletId) {
          const normId = resolveMigratedOutletId(a.outletId);
          map.set(normId, { ...a, id: normId, outletId: normId });
        }
      });
      toiletAssetsRow.shows.forEach((ra: any) => {
        if (!ra || !ra.outletId) return;
        const normId = resolveMigratedOutletId(String(ra.outletId));
        const existing = map.get(normId);
        if (!existing) {
          map.set(normId, { ...ra, id: normId, outletId: normId });
          return;
        }
        const nextPria =
          ra.pria && (!existing.pria || (ra.pria.updatedAt || '') >= (existing.pria.updatedAt || ''))
            ? ra.pria
            : existing.pria;
        const nextWanita =
          ra.wanita && (!existing.wanita || (ra.wanita.updatedAt || '') >= (existing.wanita.updatedAt || ''))
            ? ra.wanita
            : existing.wanita;
        const raLatest = ra.updatedAt || '';
        const exLatest = existing.updatedAt || '';
        map.set(normId, {
          id: normId,
          outletId: normId,
          pria: nextPria,
          wanita: nextWanita,
          updatedAt: raLatest >= exLatest ? raLatest : exLatest,
          updatedBy: raLatest >= exLatest ? ra.updatedBy || existing.updatedBy : existing.updatedBy || ra.updatedBy,
        });
      });
      const mergedAssets = Array.from(map.values());
      const curRaw = safeGetLocalStorageItem('cinema_xxi_toilet_assets') || '[]';
      const nextRaw = JSON.stringify(mergedAssets);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_toilet_assets', nextRaw);
        StorageService.broadcastChange('toilet-assets');
        updated = true;
      }
    }

    const damageHistoryRow = data.find((r: any) => r.id === '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__');
    if (damageHistoryRow && Array.isArray(damageHistoryRow.shows)) {
      const mergedHistory = mergeToiletDamageHistoryPayload(
        StorageService.getToiletDamageHistory(),
        damageHistoryRow.shows
      );
      const curRaw = safeGetLocalStorageItem('cinema_xxi_toilet_damage_history') || '[]';
      const nextRaw = JSON.stringify(mergedHistory);
      if (curRaw !== nextRaw) {
        safeSetLocalStorageItem('cinema_xxi_toilet_damage_history', nextRaw);
        StorageService.broadcastChange('toilet-damage-history');
        updated = true;
      }
    }

    const hiddenOutletsRow = data.find(
      (r: any) => r.id === '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__'
    );
    if (hiddenOutletsRow && Array.isArray(hiddenOutletsRow.shows) && hiddenOutletsRow.shows[0]) {
      const payload = hiddenOutletsRow.shows[0];
      if (payload && Array.isArray(payload.ids)) {
        const remoteUpdatedAt = String(payload.updatedAt || hiddenOutletsRow.updated_at || '');
        const localState = StorageService.getInspectionHiddenOutletsState();
        const remoteMs = remoteUpdatedAt ? Date.parse(remoteUpdatedAt) : 0;
        const localMs = localState.updatedAt ? Date.parse(localState.updatedAt) : 0;
        if (!localState.updatedAt || remoteMs >= localMs) {
          const cleanRemoteIds: string[] = Array.from(
            new Set<string>(payload.ids.map((v: any) => String(v || '').trim()).filter(Boolean))
          );
          if (
            JSON.stringify(cleanRemoteIds) !== JSON.stringify(localState.ids) ||
            remoteUpdatedAt !== localState.updatedAt
          ) {
            StorageService.saveInspectionHiddenOutletIds(cleanRemoteIds, true, remoteUpdatedAt);
            updated = true;
          }
        }
      }
    }

    return updated;
  } catch {
    return false;
  }
}

let hasCompletedInitialPull = false;
let isPullInFlight = false;
let lastDeltaPullMs = 0;
const MIN_PULL_COOLDOWN_MS = isPreviewBridgeHost() ? 120000 : 180000;

const activeSyncProfile = {
  isAuthenticated: false,
  userRole: '',
  outletId: '',
};

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export async function pullAllRemoteToLocal(forceFull = false): Promise<void> {
  const client = getSupabase();
  if (!client || isPullInFlight) return;
  if (!forceFull && isWorkerRateLimited() && shouldSkipSupabaseCloud()) {
    return;
  }

  const nowMs = Date.now();
  if (!forceFull && hasCompletedInitialPull && nowMs - lastDeltaPullMs < MIN_PULL_COOLDOWN_MS) {
    // Cooldown aktif: cegah spam HTTP saat klik pindah-pindah menu / tab focus
    return;
  }

  isPullInFlight = true;
  lastDeltaPullMs = nowMs;
  const prevBypass = forceBypassSupaMetaSkip;
  if (forceFull) {
    forceBypassSupaMetaSkip = true;
  }

  try {
    const isUnauth = !activeSyncProfile.isAuthenticated && !forceFull;
    const isCleanerOnly =
      activeSyncProfile.isAuthenticated &&
      activeSyncProfile.userRole === 'cleaner' &&
      !forceFull;
    const todayStr = getLocalTodayIso();
    const cleanerOutletId = activeSyncProfile.outletId
      ? resolveMigratedOutletId(activeSyncProfile.outletId)
      : '';
    const cleanerInspRowId = cleanerOutletId ? `__INSP_DATE_${todayStr}__${cleanerOutletId}` : '';

    // 1. Query metadata ringan sesuai peran user (hemat 80%+ traffic untuk 700 user!)
    let metaRes: any;
    if (isUnauth) {
      metaRes = await client
        .from('cinema_sales')
        .select('id, updated_at')
        .in('id', ['__SYSTEM_SYNC_USERS__', '__SYSTEM_SYNC_OUTLETS__', '__SYSTEM_SYNC_AREAS__']);
    } else if (isCleanerOnly) {
      const cleanerMetaIds = [
        '__SYSTEM_SYNC_USERS__',
        '__SYSTEM_SYNC_OUTLETS__',
        '__SYSTEM_SYNC_AREAS__',
        '__SYSTEM_SYNC_TOILET_ASSETS__',
        '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
        ...(cleanerInspRowId ? [cleanerInspRowId] : []),
      ];
      metaRes = await client
        .from('cinema_sales')
        .select('id, updated_at')
        .in('id', cleanerMetaIds);
    } else {
      metaRes = await client
        .from('cinema_sales')
        .select('id, updated_at')
        .like('id', '__SYSTEM_SYNC_%');
    }

    const metaRows = metaRes?.data;
    const metaErr = metaRes?.error;
    if (metaErr || !Array.isArray(metaRows)) return;

    // Jika database benar-benar masih kosong (0 baris __SYSTEM_SYNC_), inisialisasi sekali saja
    if (metaRows.length === 0 && !isUnauth && !isCleanerOnly) {
      const seedKey = `cinema_xxi_db_seeded_${StorageService.getConfig().supabaseUrl}`;
      if (localStorage.getItem(seedKey) !== 'true') {
        localStorage.setItem(seedKey, 'true');
        await uploadAllLocalToSupabase();
      }
      hasCompletedInitialPull = true;
      return;
    }

    // Bandingkan timestamp server dengan timestamp yang sudah tersimpan di perangkat ini
    const changedIds = new Set<string>();
    for (const row of metaRows) {
      const id = String(row.id || '');
      const updatedAt = String(row.updated_at || '');
      if (!id) continue;
      if (lastSeenSyncTimestamps[id] !== updatedAt) {
        changedIds.add(id);
      }
    }

    const isInitialPullNow = !hasCompletedInitialPull || forceFull;
    if (isInitialPullNow) {
      const serverIds = new Set(metaRows.map((r: any) => String(r?.id || '')));
      if (isUnauth) {
        ['__SYSTEM_SYNC_USERS__', '__SYSTEM_SYNC_OUTLETS__', '__SYSTEM_SYNC_AREAS__'].forEach((syncId) => {
          if (serverIds.has(syncId) && !lastSeenSyncTimestamps[syncId]) {
            changedIds.add(syncId);
          }
        });
      } else if (isCleanerOnly) {
        [
          '__SYSTEM_SYNC_USERS__',
          '__SYSTEM_SYNC_OUTLETS__',
          '__SYSTEM_SYNC_AREAS__',
          '__SYSTEM_SYNC_TOILET_ASSETS__',
          '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
          ...(cleanerInspRowId ? [cleanerInspRowId] : []),
        ].forEach((syncId) => {
          if (serverIds.has(syncId) && !lastSeenSyncTimestamps[syncId]) {
            changedIds.add(syncId);
          }
        });
      } else {
        const isSalesEmpty = StorageService.getUserSalesOverrides().length === 0;
        const isInspEmpty = StorageService.getInspections().length === 0;
        const isOccManifestEmpty = !localStorage.getItem('cinema_xxi_occupancy_manifest');
        [
          '__SYSTEM_SYNC_DAILY_SALES__',
          '__SYSTEM_SYNC_OUTLETS__',
          '__SYSTEM_SYNC_SDM_PERFORMANCE__',
          '__SYSTEM_SYNC_SDM_PRODUCTS__',
          '__SYSTEM_SYNC_BAKING_SALES__',
          '__SYSTEM_SYNC_EMPLOYEES__',
          '__SYSTEM_SYNC_DAILY_QUOTES__',
          '__SYSTEM_SYNC_MAINTENANCE__',
          '__SYSTEM_SYNC_LOST_FOUND__',
          '__SYSTEM_SYNC_BOPO__',
          '__SYSTEM_SYNC_ADMINISTRATION__',
          '__SYSTEM_SYNC_USERS__',
          '__SYSTEM_SYNC_FILM_GENRES__',
          '__SYSTEM_SYNC_TOILET_ASSETS__',
          '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
          '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
        ].forEach((syncId) => {
          if (!serverIds.has(syncId)) return;
          const missingTs = !lastSeenSyncTimestamps[syncId];
          const missingCriticalLocal = syncId === '__SYSTEM_SYNC_DAILY_SALES__' && isSalesEmpty;
          if (forceFull || missingTs || missingCriticalLocal) {
            changedIds.add(syncId);
          }
        });
        if (
          (serverIds.has('__SYSTEM_SYNC_INSPECTIONS__') ||
            serverIds.has('__SYSTEM_SYNC_INSPECTIONS_DELTA__')) &&
          (forceFull || !lastSeenSyncTimestamps['__SYSTEM_SYNC_INSPECTIONS__'] || isInspEmpty)
        ) {
          changedIds.add('__SYSTEM_SYNC_INSPECTIONS__');
        }
        if (forceFull || !lastSeenSyncTimestamps['__SYSTEM_SYNC_OCCUPANCY__'] || isOccManifestEmpty) {
          changedIds.add('__SYSTEM_SYNC_OCCUPANCY__');
        }
      }
    }

    if (changedIds.size === 0) {
      hasCompletedInitialPull = true;
      return;
    }

    const tasks: Promise<any>[] = [];

    if (changedIds.has('__SYSTEM_SYNC_OUTLETS__') || changedIds.has('__SYSTEM_SYNC_AREAS__')) {
      tasks.push(mergeRemoteOutletsAndAreasToLocal());
    }

    const changedAdditional = [
      '__SYSTEM_SYNC_USERS__',
      '__SYSTEM_SYNC_FILM_GENRES__',
      '__SYSTEM_SYNC_ADMINISTRATION__',
      '__SYSTEM_SYNC_BOPO__',
      '__SYSTEM_SYNC_LOST_FOUND__',
      '__SYSTEM_SYNC_MAINTENANCE__',
      '__SYSTEM_SYNC_DAILY_QUOTES__',
      '__SYSTEM_SYNC_TOILET_ASSETS__',
      '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
      '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__',
    ].filter((id) => changedIds.has(id));

    if (changedAdditional.length > 0) {
      tasks.push(mergeRemoteAdditionalModulesToLocal(changedAdditional));
    }

    if (isCleanerOnly && cleanerInspRowId && changedIds.has(cleanerInspRowId) && cleanerOutletId) {
      tasks.push(mergeRemoteInspectionsForDateToLocal(todayStr, true, cleanerOutletId));
    }

    if (!isUnauth && !isCleanerOnly) {
      const hasSalesMasterChange = changedIds.has('__SYSTEM_SYNC_DAILY_SALES__');
      const hasSalesDeltaChange = changedIds.has('__SYSTEM_SYNC_DAILY_SALES_DELTA__');
      if (hasSalesMasterChange || hasSalesDeltaChange) {
        const salesMasterRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_DAILY_SALES__');
        const salesDeltaRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__');
        const masterUpdatedAt = salesMasterRow?.updated_at ? String(salesMasterRow.updated_at) : undefined;
        const deltaUpdatedAt = salesDeltaRow?.updated_at ? String(salesDeltaRow.updated_at) : undefined;

        if (canUseDeltaOnlySalesSync(masterUpdatedAt, deltaUpdatedAt, forceFull)) {
          tasks.push(
            mergeRemoteSalesToLocal(true).then((didUpdate) => {
              if (
                deltaUpdatedAt &&
                lastSeenSyncTimestamps['__SYSTEM_SYNC_DAILY_SALES_DELTA__'] === deltaUpdatedAt &&
                masterUpdatedAt
              ) {
                recordSyncTimestamp('__SYSTEM_SYNC_DAILY_SALES__', masterUpdatedAt, false);
              }
              return didUpdate;
            })
          );
        } else if (hasSalesMasterChange) {
          tasks.push(mergeRemoteSalesToLocal(false));
        } else if (hasSalesDeltaChange) {
          tasks.push(mergeRemoteSalesToLocal(true));
        }
      }
      if (changedIds.has('__SYSTEM_SYNC_BAKING_SALES__')) {
        tasks.push(mergeRemoteBakingSalesToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_OCCUPANCY__')) {
        tasks.push(mergeRemoteOccupancyToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_INSPECTIONS__')) {
        const canUseLightweightInspSync =
          !isInitialPullNow && StorageService.getInspections().length > 0;
        if (canUseLightweightInspSync) {
          const masterRow = metaRows.find((r: any) => r?.id === '__SYSTEM_SYNC_INSPECTIONS__');
          if (masterRow?.updated_at) {
            recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', String(masterRow.updated_at), false);
          }
          tasks.push(mergeRemoteInspectionsToLocal(true));
        } else {
          tasks.push(mergeRemoteInspectionsToLocal(false));
        }
      } else if (changedIds.has('__SYSTEM_SYNC_INSPECTIONS_DELTA__')) {
        tasks.push(mergeRemoteInspectionsToLocal(true));
      }
      if (
        changedIds.has('__SYSTEM_SYNC_EMPLOYEES__') ||
        changedIds.has('__SYSTEM_SYNC_DELETED_EMPLOYEES__')
      ) {
        tasks.push(mergeRemoteEmployeesToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_EMPLOYEE_KPIS__')) {
        tasks.push(mergeRemoteEmployeeKpisToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_SDM_PERFORMANCE__')) {
        tasks.push(mergeRemoteCashierPerformanceToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_SDM_PRODUCTS__')) {
        tasks.push(mergeRemoteCashierProductsToLocal());
      }
      if (changedIds.has('__SYSTEM_SYNC_DAILY_SECTION__')) {
        tasks.push(mergeRemoteDailySectionSalesToLocal());
      }
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
      scheduleLocalVaultBackup();
    }

    hasCompletedInitialPull = true;

    for (const row of metaRows) {
      const id = String(row.id || '');
      const updatedAt = String(row.updated_at || '');
      if (
        !id ||
        !updatedAt ||
        !changedIds.has(id) ||
        id === '__SYSTEM_SYNC_DAILY_SALES__' ||
        id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__' ||
        id === '__SYSTEM_SYNC_INSPECTIONS__' ||
        id === '__SYSTEM_SYNC_INSPECTIONS_DELTA__'
      ) {
        continue;
      }
      recordSyncTimestamp(id, updatedAt, false);
    }
  } finally {
    forceBypassSupaMetaSkip = prevBypass;
    isPullInFlight = false;
  }
}

/**
 * Auto-Seed Internal Server Sync Engine from Local Device Storage on Startup
 * Memastikan data yang sudah ada di Device A (misal Card Inspection atau Sales) otomatis masuk ke Internal Server dan langsung terbaca oleh Device B
 */
async function seedInternalServerFromLocalDevice(): Promise<void> {
  try {
    // Gunakan timestamp historis yang sudah tercatat (atau fallback awal) agar tidak menimpa timestamp baru dari perangkat lain
    const getSeedTs = (id: string) => lastSeenSyncTimestamps[id] || '2020-01-01T00:00:00.000Z';
    const batchRecords: any[] = [];

    // 1. Inspections
    const inspections = StorageService.getInspections();
    if (inspections.length > 0) {
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const recentDeltaList = inspections
        .filter((ins) => ins && (!ins.date || ins.date >= threeDaysAgo))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
        .slice(-2000);
      if (recentDeltaList.length > 0) {
        const byDateOutlet = new Map<string, { date: string; outletId: string; items: ToiletInspectionRecord[] }>();
        for (const ins of recentDeltaList) {
          const groupKey = `${ins.date}__${ins.outletId}`;
          const grp = byDateOutlet.get(groupKey);
          if (grp) grp.items.push(ins);
          else byDateOutlet.set(groupKey, { date: ins.date, outletId: ins.outletId, items: [ins] });
        }
        for (const [suffix, grp] of byDateOutlet.entries()) {
          const rowId = `__INSP_DATE_${suffix}`;
          batchRecords.push({
            id: rowId,
            outlet_id: grp.outletId,
            date: grp.date,
            shows: grp.items,
            updated_at: getSeedTs(rowId),
          });
        }
        batchRecords.push({
          id: '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: recentDeltaList,
          updated_at: getSeedTs('__SYSTEM_SYNC_INSPECTIONS_DELTA__'),
        });
      }
    }

    // 2. User Sales Overrides
    const salesOverrides = StorageService.getUserSalesOverrides();
    if (salesOverrides.length > 0) {
      const threeDaysAgoSales = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const recentSalesDelta = salesOverrides
        .filter((s) => s && (!s.date || s.date >= threeDaysAgoSales))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
        .slice(-85);

      batchRecords.push({
        id: '__SYSTEM_SYNC_DAILY_SALES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: salesOverrides,
        updated_at: getSeedTs('__SYSTEM_SYNC_DAILY_SALES__'),
      });
      if (recentSalesDelta.length > 0) {
        batchRecords.push({
          id: '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: recentSalesDelta,
          updated_at: getSeedTs('__SYSTEM_SYNC_DAILY_SALES_DELTA__'),
        });
      }
    }

    // 3. Baking Sales
    const baking = StorageService.getBakingSales();
    if (baking.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_BAKING_SALES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: baking,
        updated_at: getSeedTs('__SYSTEM_SYNC_BAKING_SALES__'),
      });
    }

    // 4. Employees & KPIs & SDM
    const kpis = StorageService.getEmployeeKpis();
    if (kpis.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_EMPLOYEE_KPIS__',
        outlet_id: '__SYSTEM_SYNC_EMPLOYEE_KPIS__',
        date: '2000-01-01',
        shows: kpis,
        updated_at: getSeedTs('__SYSTEM_SYNC_EMPLOYEE_KPIS__'),
      });
    }

    const sdmPerf = StorageService.getCashierDailyPerformanceAll();
    if (sdmPerf.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_SDM_PERFORMANCE__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: sdmPerf,
        updated_at: getSeedTs('__SYSTEM_SYNC_SDM_PERFORMANCE__'),
      });
    }

    // 5. Additional Modules (Outlets, Areas, Employees, SDM, Admin, BOPO, Lost & Found, Warehouse)
    const outlets = StorageService.getOutlets();
    if (outlets.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_OUTLETS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: outlets,
        updated_at: getSeedTs('__SYSTEM_SYNC_OUTLETS__'),
      });
    }
    const areas = StorageService.getAreas();
    if (areas.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_AREAS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: areas,
        updated_at: getSeedTs('__SYSTEM_SYNC_AREAS__'),
      });
    }
    const employees = StorageService.getEmployees();
    if (employees.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_EMPLOYEES__',
        outlet_id: '__SYSTEM_SYNC_EMPLOYEES__',
        date: '2000-01-01',
        shows: employees,
        updated_at: getSeedTs('__SYSTEM_SYNC_EMPLOYEES__'),
      });
    }
    const sdmProd = StorageService.getCashierMonthlyProductsAll();
    if (sdmProd.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_SDM_PRODUCTS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: sdmProd,
        updated_at: getSeedTs('__SYSTEM_SYNC_SDM_PRODUCTS__'),
      });
    }
    const dailySec = StorageService.getDailySectionSalesAll();
    if (dailySec.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_DAILY_SECTION__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: dailySec,
        updated_at: getSeedTs('__SYSTEM_SYNC_DAILY_SECTION__'),
      });
    }
    const maintRecords = StorageService.getMaintenanceRecords();
    if (maintRecords.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_MAINTENANCE__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: maintRecords,
        updated_at: getSeedTs('__SYSTEM_SYNC_MAINTENANCE__'),
      });
    }
    const dailyQuotes = StorageService.getDailyQuotes(true);
    if (dailyQuotes.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_DAILY_QUOTES__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: dailyQuotes,
        updated_at: getSeedTs('__SYSTEM_SYNC_DAILY_QUOTES__'),
      });
    }
    const lostFound = StorageService.getLostAndFoundRecords();
    if (lostFound.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_LOST_FOUND__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: lostFound,
        updated_at: getSeedTs('__SYSTEM_SYNC_LOST_FOUND__'),
      });
    }
    if (isWorkerRateLimited() && shouldSkipSupabaseCloud()) {
      return;
    }
    const LAST_SEED_KEY = 'cinema_xxi_last_seed_ms_v2';
    try {
      const lastSeedMs = Number(localStorage.getItem(LAST_SEED_KEY) || 0);
      if (lastSeedMs > 0 && Date.now() - lastSeedMs < 12 * 60 * 60 * 1000) {
        return;
      }
      localStorage.setItem(LAST_SEED_KEY, String(Date.now()));
    } catch {
      // ignore
    }

    const toiletAssets = StorageService.getToiletAssets();
    if (toiletAssets.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_TOILET_ASSETS__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: toiletAssets,
        updated_at: getSeedTs('__SYSTEM_SYNC_TOILET_ASSETS__'),
      });
    }

    const damageHistory = StorageService.getToiletDamageHistory();
    if (damageHistory.length > 0) {
      batchRecords.push({
        id: '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows: damageHistory,
        updated_at: getSeedTs('__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__'),
      });
    }

    if (batchRecords.length > 0) {
      await callInternalSyncUpsert({
        table: 'cinema_sales',
        records: batchRecords,
        clientId: DEVICE_CLIENT_ID,
        seedMode: true,
      });
    }

    // 6. Self-Heal & Seed Occupancy Records from local manifest / localStorage
    const occMap = new Map<string, { id: string; outlet_id: string; date: string; rows: any[]; updated_at: string }>();
    try {
      const manRaw = localStorage.getItem('cinema_xxi_occupancy_manifest');
      if (manRaw) {
        const man = JSON.parse(manRaw);
        Object.values(man).forEach((entry: any) => {
          if (entry && entry.outletId && entry.date) {
            const normDate = StorageService.normalizeDateStr(String(entry.date));
            if (/^20(0\d|1\d)-/.test(normDate)) return;
            const rows = Array.isArray(entry.data)
              ? entry.data
              : Array.isArray(entry.rows)
              ? entry.rows
              : [];
            if (rows.length > 0) {
              const id = `${entry.outletId}_${normDate}`;
              occMap.set(id, {
                id,
                outlet_id: entry.outletId,
                date: normDate,
                rows,
                updated_at: entry.updatedAt || new Date().toISOString(),
              });
              // Restore primary localStorage key if it was previously wiped to "[]"
              const key1 = `cinema_xxi_occupancy_records_${entry.outletId}_${normDate}`;
              const curRaw = localStorage.getItem(key1);
              if (!curRaw || curRaw === '[]') {
                try {
                  localStorage.setItem(key1, JSON.stringify(rows));
                } catch {
                  // ignore
                }
              }
            }
          }
        });
      }
    } catch {
      // ignore
    }

    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('cinema_xxi_occupancy_records_')) {
          const keyBody = k.replace('cinema_xxi_occupancy_records_', '');
          const underscoreIdx = keyBody.lastIndexOf('_');
          if (underscoreIdx > 0) {
            const outletId = keyBody.substring(0, underscoreIdx);
            const normDate = StorageService.normalizeDateStr(keyBody.substring(underscoreIdx + 1));
            if (/^20(0\d|1\d)-/.test(normDate)) return;
            const id = `${outletId}_${normDate}`;
            if (!occMap.has(id)) {
              const raw = localStorage.getItem(k);
              if (raw && raw !== '[]') {
                try {
                  const parsed = JSON.parse(raw);
                  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
                  if (rows.length > 0) {
                    occMap.set(id, {
                      id,
                      outlet_id: outletId,
                      date: normDate,
                      rows,
                      updated_at: '2020-01-01T00:00:00.000Z',
                    });
                  }
                } catch {
                  // ignore
                }
              }
            }
          }
        }
      });
    } catch {
      // ignore
    }

    if (occMap.size > 0) {
      const occList = Array.from(occMap.values());
      const client = getSupabase();
      if (client) {
        await client.from('cinema_occupancy').upsert(occList, { onConflict: 'id' });
      }
      StorageService.broadcastChange('occupancy');
      StorageService.broadcastChange('movies');
    }
  } catch {
    // ignore
  }
}

function mergeAndBroadcastRealtimeInspections(items: ToiletInspectionRecord[]): boolean {
  if (!Array.isArray(items) || items.length === 0) return false;
  const currentLocal = StorageService.getInspections(true);
  const mergedMap = new Map<string, ToiletInspectionRecord>();
  for (const loc of currentLocal) {
    const norm = normalizeInspectionItem(loc);
    if (norm) mergedMap.set(norm.id, norm);
  }

  let updated = false;
  for (const raw of items) {
    const norm = normalizeInspectionItem(raw);
    if (!norm) continue;
    const existing = mergedMap.get(norm.id);
    if (!existing) {
      mergedMap.set(norm.id, norm);
      recentInspectionsDeltaMap.set(norm.id, norm);
      updated = true;
    } else {
      const exTs = (existing as any).updatedAt ? new Date((existing as any).updatedAt).getTime() : 0;
      const remTs = (norm as any).updatedAt ? new Date((norm as any).updatedAt).getTime() : 0;
      if (
        remTs > exTs ||
        (remTs === 0 && exTs === 0 && JSON.stringify(existing) !== JSON.stringify(norm))
      ) {
        mergedMap.set(norm.id, norm);
        recentInspectionsDeltaMap.set(norm.id, norm);
        updated = true;
      }
    }
  }

  if (updated) {
    StorageService.saveMergedInspectionsList(Array.from(mergedMap.values()));
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    StorageService.broadcastChange('inspection');
  }
  return updated;
}

function absorbRealtimeCinemaInspectionsRow(row: any): void {
  if (!row || typeof row !== 'object') return;
  const norm = normalizeInspectionItem({
    id: row.id,
    outletId: row.outlet_id ?? row.outletId,
    date: row.date,
    showNumber: row.show_number ?? row.showNumber,
    type: row.type,
    inspectorName: row.inspector_name ?? row.inspectorName ?? '',
    time: row.time ?? '',
    notes: row.notes ?? '',
    checklist: row.checklist || {},
    status: row.status || 'Sudah Lapor',
    updatedAt: row.updated_at ?? row.updatedAt ?? new Date().toISOString(),
  });
  if (!norm) return;
  if (isEchoFromOwnWrite(norm.id, (norm as any).updatedAt)) return;
  mergeAndBroadcastRealtimeInspections([norm]);
}

function absorbRealtimeInspectionShows(rowId: string, shows: any[], updatedAt?: string): void {
  if (!Array.isArray(shows) || shows.length === 0) return;
  if (updatedAt) {
    recordSyncTimestamp(rowId, String(updatedAt), false);
  }
  const normalizedItems = shows
    .map((item) => normalizeInspectionItem(item))
    .filter(Boolean) as ToiletInspectionRecord[];
  if (normalizedItems.length > 0) {
    mergeAndBroadcastRealtimeInspections(normalizedItems);
  }
}

function absorbRealtimeToiletAssets(shows: any[], updatedAt?: string): void {
  if (!Array.isArray(shows)) return;
  if (updatedAt) {
    recordSyncTimestamp('__SYSTEM_SYNC_TOILET_ASSETS__', String(updatedAt), false);
  }
  const localAssets = StorageService.getToiletAssets();
  const map = new Map<string, any>();
  localAssets.forEach((a) => {
    if (a && a.outletId) {
      const normId = resolveMigratedOutletId(a.outletId);
      map.set(normId, { ...a, id: normId, outletId: normId });
    }
  });
  shows.forEach((ra: any) => {
    if (!ra || !ra.outletId) return;
    const normId = resolveMigratedOutletId(String(ra.outletId));
    const existing = map.get(normId);
    if (!existing) {
      map.set(normId, { ...ra, id: normId, outletId: normId });
      return;
    }
    const nextPria =
      ra.pria && (!existing.pria || (ra.pria.updatedAt || '') >= (existing.pria.updatedAt || ''))
        ? ra.pria
        : existing.pria;
    const nextWanita =
      ra.wanita && (!existing.wanita || (ra.wanita.updatedAt || '') >= (existing.wanita.updatedAt || ''))
        ? ra.wanita
        : existing.wanita;
    const raLatest = ra.updatedAt || '';
    const exLatest = existing.updatedAt || '';
    map.set(normId, {
      id: normId,
      outletId: normId,
      pria: nextPria,
      wanita: nextWanita,
      updatedAt: raLatest >= exLatest ? raLatest : exLatest,
      updatedBy: raLatest >= exLatest ? ra.updatedBy || existing.updatedBy : existing.updatedBy || ra.updatedBy,
    });
  });
  const curRaw = safeGetLocalStorageItem('cinema_xxi_toilet_assets') || '[]';
  const nextRaw = JSON.stringify(Array.from(map.values()));
  if (curRaw !== nextRaw) {
    safeSetLocalStorageItem('cinema_xxi_toilet_assets', nextRaw);
    StorageService.broadcastChange('toilet-assets');
  }
}

function mergeToiletDamageHistoryPayload(
  localHistory: ToiletDamageHistoryRecord[],
  remoteShows: any[]
): ToiletDamageHistoryRecord[] {
  const deletedSet = StorageService.getDeletedDamageSignatures();
  const byId = new Map<string, ToiletDamageHistoryRecord>();

  const absorb = (raw: any, preferNewerEqual: boolean) => {
    if (!raw || !raw.id || !raw.outletId || !raw.itemKey) return;
    const normOutletId = resolveMigratedOutletId(String(raw.outletId));
    const toiletType: 'Pria' | 'Wanita' = raw.toiletType === 'Wanita' ? 'Wanita' : 'Pria';
    const sig = `${normOutletId}_${toiletType}_${String(raw.itemKey)}_${String(raw.startDate || '')}`;
    if (deletedSet.has(String(raw.id)) || deletedSet.has(sig)) return;

    const normalizedBrand = normalizeToiletBrandName(raw.brand);
    const normalized: ToiletDamageHistoryRecord = {
      ...raw,
      id: String(raw.id),
      outletId: normOutletId,
      brand: normalizedBrand || undefined,
      status: raw.status === 'FIXED' ? 'FIXED' : 'OPEN',
      toiletType,
      startShow: Number(raw.startShow) || 1,
      lastDamagedShow: Number(raw.lastDamagedShow) || Number(raw.startShow) || 1,
      updatedAt: String(raw.updatedAt || raw.fixedDate || raw.lastDamagedDate || raw.startDate || ''),
    };
    const existing = byId.get(normalized.id);
    if (!existing) {
      byId.set(normalized.id, normalized);
      return;
    }
    const incomingNewer = preferNewerEqual
      ? normalized.updatedAt >= existing.updatedAt
      : normalized.updatedAt > existing.updatedAt;
    if (incomingNewer) {
      byId.set(normalized.id, {
        ...normalized,
        outletName: normalized.outletName || existing.outletName,
        brand: normalized.brand || existing.brand,
      });
    } else if (!existing.outletName || !existing.brand) {
      byId.set(normalized.id, {
        ...existing,
        outletName: existing.outletName || normalized.outletName,
        brand: existing.brand || normalized.brand,
      });
    }
  };

  localHistory.forEach((h) => absorb(h, false));
  (Array.isArray(remoteShows) ? remoteShows : []).forEach((rh) => absorb(rh, true));

  const deduped = new Map<string, ToiletDamageHistoryRecord>();
  const openByKey = new Map<string, string>();
  Array.from(byId.values()).forEach((rec) => {
    if (rec.status === 'OPEN') {
      const openKey = `${rec.outletId}_${rec.toiletType}_${String(rec.itemKey)}`;
      const existingOpenId = openByKey.get(openKey);
      if (existingOpenId) {
        const cur = deduped.get(existingOpenId);
        if (cur && cur.status === 'OPEN') {
          const isOlderStart =
            rec.startDate < cur.startDate ||
            (rec.startDate === cur.startDate && rec.startShow < cur.startShow);
          const isNewerDmg =
            rec.lastDamagedDate > cur.lastDamagedDate ||
            (rec.lastDamagedDate === cur.lastDamagedDate &&
              rec.lastDamagedShow >= cur.lastDamagedShow);
          deduped.set(existingOpenId, {
            ...cur,
            outletName: cur.outletName || rec.outletName,
            brand: cur.brand || rec.brand,
            startDate: isOlderStart ? rec.startDate : cur.startDate,
            startShow: isOlderStart ? rec.startShow : cur.startShow,
            reportedBy: isOlderStart ? rec.reportedBy : cur.reportedBy,
            lastDamagedDate: isNewerDmg ? rec.lastDamagedDate : cur.lastDamagedDate,
            lastDamagedShow: isNewerDmg ? rec.lastDamagedShow : cur.lastDamagedShow,
            notes: cur.notes || rec.notes,
            updatedAt: rec.updatedAt >= cur.updatedAt ? rec.updatedAt : cur.updatedAt,
          });
          return;
        }
      }
      openByKey.set(openKey, rec.id);
    }
    deduped.set(rec.id, rec);
  });

  return Array.from(deduped.values()).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
    const cmpDate = (b.startDate || '').localeCompare(a.startDate || '');
    if (cmpDate !== 0) return cmpDate;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

function absorbRealtimeToiletDamageHistory(shows: any[], updatedAt?: string): void {
  if (!Array.isArray(shows)) return;
  if (updatedAt) {
    recordSyncTimestamp('__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__', String(updatedAt), false);
  }
  const mergedHistory = mergeToiletDamageHistoryPayload(
    StorageService.getToiletDamageHistory(),
    shows
  );
  const curRaw = safeGetLocalStorageItem('cinema_xxi_toilet_damage_history') || '[]';
  const nextRaw = JSON.stringify(mergedHistory);
  if (curRaw !== nextRaw) {
    safeSetLocalStorageItem('cinema_xxi_toilet_damage_history', nextRaw);
    StorageService.broadcastChange('toilet-damage-history');
  }
}

function handleRealtimeRowTrigger(
  rowId: string,
  incomingUpdatedAt?: string,
  senderClientId?: string,
  payloadRow?: any
): void {
  if (!rowId) return;
  if (rowId.startsWith('__INSP_DATE_')) {
    if (senderClientId && senderClientId === DEVICE_CLIENT_ID) return;
    if (!senderClientId && isEchoFromOwnWrite(rowId, incomingUpdatedAt)) return;
    if (Array.isArray(payloadRow?.shows)) {
      absorbRealtimeInspectionShows(rowId, payloadRow.shows, incomingUpdatedAt || payloadRow.updated_at);
      return;
    }
    const datePart = rowId.slice(12, 22);
    if (datePart) {
      scheduleDebouncedRealtimeMerge(`insp_date_${datePart}`, () => mergeRemoteInspectionsForDateToLocal(datePart));
    }
    return;
  }
  if (!rowId.startsWith('__SYSTEM_SYNC_')) return;
  if (senderClientId && senderClientId === DEVICE_CLIENT_ID) return;
  if (!senderClientId && isEchoFromOwnWrite(rowId, incomingUpdatedAt)) return;

  if (rowId === '__SYSTEM_SYNC_TOILET_ASSETS__' && Array.isArray(payloadRow?.shows)) {
    absorbRealtimeToiletAssets(payloadRow.shows, incomingUpdatedAt || payloadRow.updated_at);
    return;
  }
  if (rowId === '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__' && Array.isArray(payloadRow?.shows)) {
    absorbRealtimeToiletDamageHistory(payloadRow.shows, incomingUpdatedAt || payloadRow.updated_at);
    return;
  }
  if (
    (rowId === '__SYSTEM_SYNC_INSPECTIONS_DELTA__' || rowId === '__SYSTEM_SYNC_INSPECTIONS__') &&
    Array.isArray(payloadRow?.shows)
  ) {
    absorbRealtimeInspectionShows(rowId, payloadRow.shows, incomingUpdatedAt || payloadRow.updated_at);
    return;
  }

  if (rowId === '__SYSTEM_SYNC_OUTLETS__' || rowId === '__SYSTEM_SYNC_AREAS__') {
    scheduleDebouncedRealtimeMerge('outlets_areas', () => mergeRemoteOutletsAndAreasToLocal());
    return;
  }
  if (
    rowId === '__SYSTEM_SYNC_USERS__' ||
    rowId === '__SYSTEM_SYNC_FILM_GENRES__' ||
    rowId === '__SYSTEM_SYNC_ADMINISTRATION__' ||
    rowId === '__SYSTEM_SYNC_BOPO__' ||
    rowId === '__SYSTEM_SYNC_LOST_FOUND__' ||
    rowId === '__SYSTEM_SYNC_WAREHOUSE__' ||
    rowId === '__SYSTEM_SYNC_MAINTENANCE__' ||
    rowId === '__SYSTEM_SYNC_DAILY_QUOTES__' ||
    rowId === '__SYSTEM_SYNC_IOT_MONITORING__' ||
    rowId === '__SYSTEM_SYNC_TOILET_ASSETS__' ||
    rowId === '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__' ||
    rowId === '__SYSTEM_SYNC_INSPECTION_HIDDEN_OUTLETS__'
  ) {
    scheduleDebouncedRealtimeMerge(`add_${rowId}`, () => mergeRemoteAdditionalModulesToLocal([rowId]));
    return;
  }
  if (rowId === '__SYSTEM_SYNC_EMPLOYEES__' || rowId === '__SYSTEM_SYNC_DELETED_EMPLOYEES__') {
    scheduleDebouncedRealtimeMerge('employees', () => mergeRemoteEmployeesToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_EMPLOYEE_KPIS__') {
    scheduleDebouncedRealtimeMerge('kpis', () => mergeRemoteEmployeeKpisToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_BAKING_SALES__') {
    scheduleDebouncedRealtimeMerge('baking', () => mergeRemoteBakingSalesToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_INSPECTIONS_DELTA__') {
    scheduleDebouncedRealtimeMerge('inspections_delta', () => mergeRemoteInspectionsToLocal(true));
    return;
  }
  if (rowId === '__SYSTEM_SYNC_INSPECTIONS__') {
    scheduleDebouncedRealtimeMerge('inspections', () => mergeRemoteInspectionsToLocal(false));
    return;
  }
  if (rowId === '__SYSTEM_SYNC_SDM_PERFORMANCE__') {
    scheduleDebouncedRealtimeMerge('sdm_perf', () => mergeRemoteCashierPerformanceToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_SDM_PRODUCTS__') {
    scheduleDebouncedRealtimeMerge('sdm_prod', () => mergeRemoteCashierProductsToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_DAILY_SECTION__') {
    scheduleDebouncedRealtimeMerge('daily_sec', () => mergeRemoteDailySectionSalesToLocal());
    return;
  }
  if (rowId === '__SYSTEM_SYNC_DAILY_SALES_DELTA__') {
    scheduleDebouncedRealtimeMerge('daily_sales_delta', () => mergeRemoteSalesToLocal(true));
    return;
  }
  if (rowId === '__SYSTEM_SYNC_DAILY_SALES__') {
    scheduleDebouncedRealtimeMerge('daily_sales', () => mergeRemoteSalesToLocal(false));
    return;
  }
  if (rowId === '__SYSTEM_SYNC_OCCUPANCY__') {
    scheduleDebouncedRealtimeMerge('occupancy', () => mergeRemoteOccupancyToLocal());
    return;
  }
}

export interface RealtimeSyncOptions {
  outletId?: string;
  isOutletScoped?: boolean;
  isAuthenticated?: boolean;
  userRole?: string;
}

/**
 * Setup Realtime channel listener: Internal Server Sync Engine (SSE /api/sync/stream) + Supabase Realtime (tabel asli + filter outlet_id)
 */
export function setupSupabaseRealtimeSync(options?: RealtimeSyncOptions): () => void {
  const client = getSupabase();
  if (!client) {
    return () => {};
  }

  const normOutletId = options?.outletId ? resolveMigratedOutletId(options.outletId) : '';
  const isOutletScoped = Boolean(options?.isOutletScoped && normOutletId);
  const isAuthenticated = options?.isAuthenticated !== false;
  const userRole = String(options?.userRole || '').toLowerCase();

  const wasAuthenticated = activeSyncProfile.isAuthenticated;
  activeSyncProfile.isAuthenticated = isAuthenticated;
  activeSyncProfile.userRole = userRole;
  activeSyncProfile.outletId = normOutletId;
  if (isAuthenticated && !wasAuthenticated) {
    hasCompletedInitialPull = false;
    lastDeltaPullMs = 0;
  }

  const isPreviewMode = isPreviewBridgeHost();
  // Hemat kuota Cloudflare Workers (target aman < 45k req/hari untuk 700 user):
  // - Belum login: tidak ada polling interval
  // - Cleaner (~600 user): polling tiap 15 menit (900 detik)
  // - Manager: polling tiap 10 menit (600 detik)
  // - Admin/QC/Supervisor: polling tiap 5 menit (300 detik)
  const pollIntervalMs =
    userRole === 'cleaner'
      ? 900000
      : isOutletScoped
      ? 600000
      : 300000;
  let initialSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;

  const runInitialSync = () => {
    if (cancelled) return;
    flushPendingInspectionSyncs().catch(() => {});
    flushUniversalPendingUpserts().catch(() => {});
    pullAllRemoteToLocal(false).finally(() => {
      if (!cancelled && isAuthenticated) {
        seedInternalServerFromLocalDevice();
      }
    });
  };

  // 1. Beri jeda di preview agar seluruh modul selesai dimuat sebelum sinkronisasi berjalan
  if (isPreviewMode) {
    initialSyncTimer = setTimeout(runInitialSync, 1800);
  } else {
    runInitialSync();
  }

  const clearInitialSyncTimer = () => {
    if (initialSyncTimer) {
      clearTimeout(initialSyncTimer);
      initialSyncTimer = null;
    }
  };

  if (!isAuthenticated) {
    return () => {
      cancelled = true;
      clearInitialSyncTimer();
    };
  }

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      flushPendingInspectionSyncs().catch(() => {});
      flushUniversalPendingUpserts().catch(() => {});
      pullAllRemoteToLocal(false);
    }
  };
  const handleFocus = () => {
    // Dihandle oleh visibilitychange + cooldown agar tidak spam request saat pindah jendela
  };
  const handleOnline = () => {
    clearWorkerRateLimit();
    flushPendingInspectionSyncs().catch(() => {});
    flushUniversalPendingUpserts(true).catch(() => {});
    pullAllRemoteToLocal(false);
  };
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('focus', handleFocus);
  window.addEventListener('online', handleOnline);

  const applyRealtimeOccupancyUpdate = (outletIdRaw: string, dateRaw: string, rows: any[], updatedAt?: string) => {
    if (!outletIdRaw || !dateRaw || !Array.isArray(rows) || rows.length === 0) return;
    const outletId = String(outletIdRaw);
    const date = StorageService.normalizeDateStr(String(dateRaw));
    if (/^20(0\d|1\d)-/.test(date)) return;
    if (isEchoFromOwnWrite(`${outletId}_${date}`, updatedAt)) return;

    StorageService.cacheOccupancyInMemory(outletId, date, rows);

    const key1 = `cinema_xxi_occupancy_records_${outletId}_${date}`;
    const key2 = `cinema_xxi_occupancy_${outletId}_${date}`;
    const serialized = JSON.stringify(rows);
    safeSetLocalStorageItem(key1, serialized);
    safeSetLocalStorageItem(key2, serialized);
    try {
      const manRaw = safeGetLocalStorageItem('cinema_xxi_occupancy_manifest');
      const parsedMan = manRaw ? JSON.parse(manRaw) : {};
      const man = parsedMan && typeof parsedMan === 'object' && !Array.isArray(parsedMan) ? parsedMan : {};
      if (!man[outletId] || !Array.isArray(man[outletId])) man[outletId] = [];
      if (!man[outletId].includes(date)) {
        man[outletId].push(date);
      }
      man[`${outletId}_${date}`] = {
        outletId,
        date,
        data: rows,
        updatedAt: updatedAt || new Date().toISOString(),
      };
      safeSetLocalStorageItem('cinema_xxi_occupancy_manifest', JSON.stringify(man));
    } catch {
      // ignore
    }
    StorageService.syncOccupancyToMovieHistory(outletId, date, rows);
    StorageService.broadcastChange('occupancy');
    StorageService.broadcastChange('movies');
  };

  // 2. Internal Server Sync Engine Real-Time Stream (aktif di Cloud Run, Render, Railway, VPS, AI Studio; skip di workers.dev / pages.dev)
  let eventSource: EventSource | null = null;
  const hostName = typeof window !== 'undefined' ? String(window.location?.hostname || '').toLowerCase() : '';
  const isEdgeStaticHost = hostName.endsWith('.workers.dev') || hostName.endsWith('.pages.dev');
  if (!isEdgeStaticHost) {
    try {
      eventSource = new EventSource('/api/sync/stream');
      eventSource.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (!msg) return;
          if (msg.type === 'CONNECTED' && msg.mode === 'edge-serverless') {
            eventSource?.close();
            eventSource = null;
            return;
          }
        if (msg.type !== 'ROW_UPDATED') return;
        if (msg.clientId && msg.clientId === DEVICE_CLIENT_ID) return;

        if (msg.table === 'cinema_inspections' && msg.row) {
          absorbRealtimeCinemaInspectionsRow(msg.row);
        } else if (msg.table === 'cinema_sales' && msg.id) {
          handleRealtimeRowTrigger(String(msg.id), msg.updated_at, msg.clientId, {
            id: msg.id,
            outlet_id: msg.outlet_id,
            date: msg.date,
            updated_at: msg.updated_at,
            shows: msg.shows,
          });
        } else if (msg.table === 'cinema_occupancy' && msg.outlet_id && msg.date) {
          applyRealtimeOccupancyUpdate(msg.outlet_id, msg.date, msg.rows, msg.updated_at);
        }
      } catch {
          // ignore parse errors
        }
      };
    } catch {
      // ignore SSE init errors
    }
  }

  // Mode Bebas Egress / 402: jalankan polling meta ringan (90s di preview / 60s di produksi) tanpa membuka WebSocket Supabase
  if (shouldSkipSupabaseCloud()) {
    const intervalId = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        !isWorkerRateLimited()
      ) {
        flushUniversalPendingUpserts().catch(() => {});
        pullAllRemoteToLocal(false);
      }
    }, pollIntervalMs);
    return () => {
      cancelled = true;
      clearInitialSyncTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {
          // ignore
        }
      }
      clearInterval(intervalId);
    };
  }

  // 3. Supabase Realtime Postgres Changes pada TABEL ASLI (schema public, bukan VIEW) + filter outlet_id
  const handleSalesPostgresChange = (payload: any) => {
    const newRow = payload?.new;
    if (!newRow || !newRow.id) return;
    const rowId = String(newRow.id);
    const incomingUpdatedAt = newRow.updated_at ? String(newRow.updated_at) : undefined;
    handleRealtimeRowTrigger(rowId, incomingUpdatedAt, undefined, newRow);
  };

  const handleInspectionTablePostgresChange = (payload: any) => {
    if (!payload?.new) return;
    absorbRealtimeCinemaInspectionsRow(payload.new);
  };

  try {
    const channelName = isOutletScoped
      ? `cinema_xxi_realtime_${normOutletId}`
      : 'cinema_xxi_realtime_changes';
    let channel: any = client.channel(channelName);

    // 3a. Tabel asli public.cinema_inspections (INSERT & UPDATE, dengan filter outlet_id jika user outlet)
    const inspFilterOpts = isOutletScoped ? { filter: `outlet_id=eq.${normOutletId}` } : {};
    channel = channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'cinema_inspections',
          ...inspFilterOpts,
        },
        handleInspectionTablePostgresChange
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'cinema_inspections',
          ...inspFilterOpts,
        },
        handleInspectionTablePostgresChange
      );

    // 3b. Tabel asli public.cinema_sales (menyimpan __INSP_DATE_* per outlet & __SYSTEM_SYNC_*)
    if (isOutletScoped) {
      channel = channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'cinema_sales',
            filter: `outlet_id=eq.${normOutletId}`,
          },
          handleSalesPostgresChange
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'cinema_sales',
            filter: `outlet_id=eq.${normOutletId}`,
          },
          handleSalesPostgresChange
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'cinema_sales',
            filter: 'outlet_id=eq.__SYSTEM_SYNC__',
          },
          handleSalesPostgresChange
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'cinema_sales',
            filter: 'outlet_id=eq.__SYSTEM_SYNC__',
          },
          handleSalesPostgresChange
        );
    } else {
      channel = channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'cinema_sales',
          },
          handleSalesPostgresChange
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'cinema_sales',
          },
          handleSalesPostgresChange
        );
    }

    // 3c. Tabel asli public.cinema_occupancy
    channel = channel
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'cinema_occupancy',
          ...(isOutletScoped ? { filter: `outlet_id=eq.${normOutletId}` } : {}),
        },
        (payload: any) => {
          if (payload.new && payload.new.outlet_id && payload.new.date) {
            applyRealtimeOccupancyUpdate(
              payload.new.outlet_id,
              payload.new.date,
              payload.new.rows,
              payload.new.updated_at
            );
          }
        }
      )
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          pullAllRemoteToLocal(false);
        }
      });

    // Heartbeat delta check ringan HANYA saat tab aktif/terlihat (90s di preview / 60s di produksi)
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        flushUniversalPendingUpserts().catch(() => {});
        pullAllRemoteToLocal(false);
      }
    }, pollIntervalMs);

    return () => {
      cancelled = true;
      clearInitialSyncTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {
          // ignore
        }
      }
      try {
        client.removeChannel(channel);
      } catch {
        // ignore
      }
      clearInterval(intervalId);
    };
  } catch (e) {
    console.warn('Realtime subscription error:', e);
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        flushUniversalPendingUpserts().catch(() => {});
        pullAllRemoteToLocal(false);
      }
    }, pollIntervalMs);
    return () => {
      cancelled = true;
      clearInitialSyncTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {
          // ignore
        }
      }
      clearInterval(intervalId);
    };
  }
}

/**
 * Push Semua Data Local ke Supabase (Batch Mode: Tanpa Loop Ratusan Request!)
 */
export async function uploadAllLocalToSupabase(): Promise<{
  success: boolean;
  salesCount: number;
  occupancyCount: number;
  inspectionCount: number;
  employeeCount?: number;
  error?: string;
}> {
  const client = getSupabase();
  if (!client) {
    return {
      success: false,
      salesCount: 0,
      occupancyCount: 0,
      inspectionCount: 0,
      error: 'Supabase belum terhubung.',
    };
  }

  try {
    const nowIso = new Date().toISOString();
    await syncOutletsAndAreasToSupabase();
    await syncAdditionalModulesToSupabase();

    // 1. Upload Data Sales (1 Request Batch)
    const allSales = StorageService.getDailySales();
    const userSales = allSales.filter(
      (s) =>
        s.isMigrated === false &&
        !String(s.id || '').startsWith('mig_') &&
        !StorageService.isStaticUneditedSalesRecord(s)
    );
    let salesCount = 0;
    if (userSales.length > 0) {
      const ok = await syncSalesToSupabase(userSales);
      if (ok) salesCount = userSales.length;
    }

    // 2. Upload Baking Sales (1 Request Batch)
    const bakingSales = StorageService.getBakingSales();
    if (bakingSales.length > 0) {
      await syncBakingSalesToSupabase(bakingSales);
    }

    // 3. Upload Occupancy Records dalam 1 Batch Request (Bukan loop satu-satu!)
    let occupancyCount = 0;
    const occupancyPayloads = new Map<string, any>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('cinema_xxi_occupancy_')) {
        const cleanKey = k.replace(/^cinema_xxi_occupancy_(records_)?/, '');
        if (cleanKey === 'manifest') continue;
        const parts = cleanKey.split('_');
        const date = parts.pop() || '';
        let outletId = parts.join('_');
        if (outletId.startsWith('records_')) {
          outletId = outletId.replace(/^records_/, '');
        }
        const raw = localStorage.getItem(k);
        if (raw && outletId && date) {
          try {
            const parsed = JSON.parse(raw);
            const rows = Array.isArray(parsed) ? parsed : parsed.rows || [];
            if (rows.length > 0) {
              const id = `${outletId}_${date}`;
              occupancyPayloads.set(id, {
                id,
                outlet_id: outletId,
                date,
                rows,
                updated_at: nowIso,
              });
            }
          } catch {
            // ignore
          }
        }
      }
    }

    if (occupancyPayloads.size > 0) {
      const batchOcc = Array.from(occupancyPayloads.values());
      await client.from('cinema_occupancy').upsert(batchOcc, { onConflict: 'id' });
      occupancyCount = batchOcc.length;
    }

    // 4. Upload Inspections dalam 1 Single Batch Request (Pruned to 14 hari terakhir)
    let inspectionCount = 0;
    const inspections = StorageService.getInspections();
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const activeInspections = inspections.filter((ins) => !ins.date || ins.date >= fourteenDaysAgo);
    if (activeInspections.length > 0) {
      recordSyncTimestamp('__SYSTEM_SYNC_INSPECTIONS__', nowIso, true);
      const { error: insErr } = await client.from('cinema_sales').upsert(
        {
          id: '__SYSTEM_SYNC_INSPECTIONS__',
          outlet_id: '__SYSTEM_SYNC__',
          date: '2026-01-01',
          shows: activeInspections as any,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
      if (!insErr) inspectionCount = activeInspections.length;
    }

    // 5. Upload Data Karyawan, KPI, dan SDM (Masing-masing 1 Batch Request)
    const employees = StorageService.getEmployees();
    let employeeCount = 0;
    if (employees.length > 0) {
      const okEmp = await syncEmployeesToSupabase(employees);
      if (okEmp) employeeCount = employees.length;
    }
    const employeeKpis = StorageService.getEmployeeKpis();
    if (employeeKpis.length > 0) {
      await syncEmployeeKpisToSupabase(employeeKpis);
    }
    const sdmPerf = StorageService.getCashierDailyPerformanceAll();
    if (sdmPerf.length > 0) {
      await syncCashierPerformanceToSupabase(sdmPerf);
    }
    const sdmProd = StorageService.getCashierMonthlyProductsAll();
    if (sdmProd.length > 0) {
      await syncCashierProductsToSupabase(sdmProd);
    }
    const dailySec = StorageService.getDailySectionSalesAll();
    if (dailySec.length > 0) {
      await syncDailySectionSalesToSupabase(dailySec);
    }

    return {
      success: true,
      salesCount,
      occupancyCount,
      inspectionCount,
      employeeCount,
    };
  } catch (err: any) {
    return {
      success: false,
      salesCount: 0,
      occupancyCount: 0,
      inspectionCount: 0,
      error: err.message,
    };
  }
}

/**
 * Sinkronisasi Global System Config (API Keys & Settings) ke Supabase
 */
export async function syncConfigToSupabase(config: any): Promise<boolean> {
  const client = getSupabase();
  if (!client || missingOptionalTables.has('cinema_config')) return false;

  try {
    const { error } = await client
      .from('cinema_config')
      .upsert({ id: 'global', config, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) {
      if (isTableMissingError(error)) {
        missingOptionalTables.add('cinema_config');
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Tarik Global Config dari Supabase dan simpan ke Local Storage jika ada API Key baru
 */
export async function mergeRemoteConfigToLocal(): Promise<boolean> {
  const client = getSupabase();
  if (!client || missingOptionalTables.has('cinema_config')) return false;

  try {
    const { data, error } = await client
      .from('cinema_config')
      .select('config')
      .eq('id', 'global')
      .single();

    if (error) {
      if (isTableMissingError(error)) {
        missingOptionalTables.add('cinema_config');
      }
      return false;
    }

    if (data && data.config) {
      const remoteConfig = data.config;
      const currentConfig = StorageService.getConfig();

      let changed = false;
      if (remoteConfig.mistralApiKey && remoteConfig.mistralApiKey !== currentConfig.mistralApiKey) {
        currentConfig.mistralApiKey = remoteConfig.mistralApiKey;
        currentConfig.ocrProvider = 'mistral';
        changed = true;
      }

      if (changed) {
        safeSetLocalStorageItem('cinema_xxi_config', JSON.stringify(currentConfig));
        StorageService.broadcastChange('config');
      }
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}
