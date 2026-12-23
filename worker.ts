/**
 * Cloudflare Worker Entry Point (Full-Stack Worker + Static Assets)
 * Melayani:
 * 1. Backend Internal Server Sync Engine (/api/sync/status, /api/sync/upsert, /api/sync/query, /api/sync/stream)
 *    menggunakan Cloudflare Edge Memory + Cloudflare Edge Cache API + Opsional SYNC_KV
 * 2. Seluruh aset statis React SPA (./dist) melalui env.ASSETS
 */

interface SyncStoreData {
  cinema_sales: Record<string, any>;
  cinema_occupancy: Record<string, any>;
  cinema_config: Record<string, any>;
}

const g = globalThis as any;
if (!g.__CINEMA_XXI_EDGE_STORE__) {
  g.__CINEMA_XXI_EDGE_STORE__ = {
    cinema_sales: {},
    cinema_occupancy: {},
    cinema_config: {},
    hydrated: false,
    lastD1Watermark: '',
    lastEdgeCachePersistAt: 0,
  };
}

const EDGE_CACHE_URL = 'https://internal-sync.cinemaxxi.local/store-v1';

const MERGE_BY_ID_ROWS = new Set([
  '__SYSTEM_SYNC_INSPECTIONS__',
  '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
  '__SYSTEM_SYNC_BAKING_SALES__',
  '__SYSTEM_SYNC_EMPLOYEES__',
  '__SYSTEM_SYNC_EMPLOYEE_KPIS__',
  '__SYSTEM_SYNC_SDM_PERFORMANCE__',
  '__SYSTEM_SYNC_SDM_PRODUCTS__',
  '__SYSTEM_SYNC_DAILY_SECTION__',
  '__SYSTEM_SYNC_BOPO__',
  '__SYSTEM_SYNC_LOST_FOUND__',
  '__SYSTEM_SYNC_MAINTENANCE__',
  '__SYSTEM_SYNC_DAILY_QUOTES__',
  '__SYSTEM_SYNC_IOT_MONITORING__',
  '__SYSTEM_SYNC_TOILET_ASSETS__',
]);

const MERGE_BY_OUTLET_DATE_ROWS = new Set([
  '__SYSTEM_SYNC_DAILY_SALES__',
  '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
  '__SYSTEM_SYNC_ADMINISTRATION__',
]);

function fastTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  const t = Date.parse(String(val));
  return Number.isNaN(t) ? 0 : t;
}

function isNewerOrEqualIso(nextVal: any, prevVal: any): boolean {
  if (!prevVal) return true;
  if (!nextVal) return false;
  const sNext = String(nextVal);
  const sPrev = String(prevVal);
  if (sNext.length === sPrev.length && sNext.includes('T') && sPrev.includes('T')) {
    return sNext >= sPrev;
  }
  return fastTimestampMs(sNext) >= fastTimestampMs(sPrev);
}

function sortAndBoundInspectionShows(shows: any[], isDelta: boolean): any[] {
  const maxItems = isDelta ? 2200 : 2400;
  const cutoffDate = new Date(Date.now() - (isDelta ? 3 : 14) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const filtered = shows.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (isDelta && item.date && String(item.date) < cutoffDate) return false;
    return true;
  });

  const baseList = filtered.length > 0 ? filtered : shows;
  if (baseList.length <= maxItems) {
    return baseList;
  }

  baseList.sort((a: any, b: any) => {
    const dA = String(a?.date || '');
    const dB = String(b?.date || '');
    if (dA !== dB) return dA < dB ? -1 : 1;
    const tA = String(a?.updatedAt || '');
    const tB = String(b?.updatedAt || '');
    if (tA !== tB) return tA < tB ? -1 : 1;
    return (Number(a?.showNumber) || 0) - (Number(b?.showNumber) || 0);
  });

  return baseList.slice(-maxItems);
}

function smartMergeSalesRow(existingRow: any, incomingRow: any): any {
  if (!existingRow || !Array.isArray(existingRow.shows) || !Array.isArray(incomingRow.shows)) {
    return incomingRow;
  }

  const rowId = String(incomingRow.id || existingRow.id || '');
  const bestUpdatedAt = isNewerOrEqualIso(incomingRow.updated_at, existingRow.updated_at)
    ? incomingRow.updated_at
    : existingRow.updated_at;

  const isPerDateInspRow = rowId.startsWith('__INSP_DATE_');
  const isInspectionRow =
    rowId === '__SYSTEM_SYNC_INSPECTIONS__' ||
    rowId === '__SYSTEM_SYNC_INSPECTIONS_DELTA__' ||
    isPerDateInspRow;

  const getCanonicalKey = (item: any): string => {
    if (!item || typeof item !== 'object') return '';
    if (
      isInspectionRow &&
      item.outletId &&
      item.date &&
      item.showNumber !== undefined &&
      item.type
    ) {
      return `${item.outletId}-${item.date}-show${Number(item.showNumber)}-${item.type}`;
    }
    return item.id ? String(item.id) : '';
  };

  if (MERGE_BY_ID_ROWS.has(rowId) || isPerDateInspRow) {
    const mergedMap = new Map<string, any>();
    for (const item of existingRow.shows) {
      const key = getCanonicalKey(item);
      if (key) {
        mergedMap.set(key, item);
      }
    }
    for (const item of incomingRow.shows) {
      const key = getCanonicalKey(item);
      if (key) {
        const prev = mergedMap.get(key);
        if (rowId === '__SYSTEM_SYNC_TOILET_ASSETS__' && prev) {
          const nextPria =
            item.pria && (!prev.pria || isNewerOrEqualIso(item.pria.updatedAt, prev.pria.updatedAt))
              ? item.pria
              : prev.pria;
          const nextWanita =
            item.wanita && (!prev.wanita || isNewerOrEqualIso(item.wanita.updatedAt, prev.wanita.updatedAt))
              ? item.wanita
              : prev.wanita;
          const useIncomingMeta = isNewerOrEqualIso(item.updatedAt, prev.updatedAt);
          mergedMap.set(key, {
            id: key,
            outletId: item.outletId || prev.outletId || key,
            pria: nextPria,
            wanita: nextWanita,
            updatedAt: useIncomingMeta ? item.updatedAt : prev.updatedAt,
            updatedBy: useIncomingMeta ? item.updatedBy || prev.updatedBy : prev.updatedBy || item.updatedBy,
          });
          continue;
        }
        const incomingTs =
          rowId === '__SYSTEM_SYNC_EMPLOYEES__'
            ? item.updatedAt
            : item.updatedAt || incomingRow.updated_at;
        const normalizedItem =
          rowId === '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__' &&
          item &&
          typeof item.brand === 'string' &&
          item.brand.trim().toUpperCase() === 'INA'
            ? { ...item, brand: 'INAX' }
            : item;
        if (!prev || isNewerOrEqualIso(incomingTs, prev.updatedAt)) {
          mergedMap.set(
            key,
            isInspectionRow
              ? { ...normalizedItem, id: key, showNumber: Number(normalizedItem.showNumber) || 1 }
              : normalizedItem
          );
        }
      }
    }
    let finalShows = Array.from(mergedMap.values());
    if (rowId === '__SYSTEM_SYNC_INSPECTIONS__' || rowId === '__SYSTEM_SYNC_INSPECTIONS_DELTA__') {
      finalShows = sortAndBoundInspectionShows(finalShows, rowId.endsWith('_DELTA__'));
    } else if (rowId.endsWith('_DELTA__') && finalShows.length > 150) {
      finalShows = finalShows.slice(-150);
    }
    return {
      ...existingRow,
      ...incomingRow,
      updated_at: bestUpdatedAt,
      shows: finalShows,
    };
  }

  if (MERGE_BY_OUTLET_DATE_ROWS.has(rowId)) {
    const mergedMap = new Map<string, any>();
    for (const item of existingRow.shows) {
      if (item && item.outletId && item.date) {
        mergedMap.set(`${item.outletId}_${item.date}`, item);
      } else if (item && item.id) {
        mergedMap.set(String(item.id), item);
      }
    }
    for (const item of incomingRow.shows) {
      if (item && item.outletId && item.date) {
        const key = `${item.outletId}_${item.date}`;
        const prev = mergedMap.get(key);
        if (!prev || isNewerOrEqualIso(item.updatedAt || incomingRow.updated_at, prev.updatedAt)) {
          mergedMap.set(key, item);
        }
      } else if (item && item.id) {
        mergedMap.set(String(item.id), item);
      }
    }
    let finalShows = Array.from(mergedMap.values());
    if (rowId.endsWith('_DELTA__')) {
      finalShows.sort((a: any, b: any) => {
        const dA = String(a?.date || '');
        const dB = String(b?.date || '');
        if (dA !== dB) return dA < dB ? -1 : 1;
        return String(a?.updatedAt || '').localeCompare(String(b?.updatedAt || ''));
      });
      if (finalShows.length > 90) {
        finalShows = finalShows.slice(-90);
      }
    }
    return {
      ...existingRow,
      ...incomingRow,
      updated_at: bestUpdatedAt,
      shows: finalShows,
    };
  }

  return {
    ...incomingRow,
    updated_at: bestUpdatedAt,
  };
}

function mergeStoreTables(target: SyncStoreData, incoming: any): void {
  if (!incoming || typeof incoming !== 'object') return;

  if (incoming.cinema_sales && typeof incoming.cinema_sales === 'object') {
    for (const [id, incRow] of Object.entries<any>(incoming.cinema_sales)) {
      if (!incRow || !id) continue;
      const existing = target.cinema_sales[id];
      if (!existing) {
        target.cinema_sales[id] = incRow;
      } else if (
        existing.updated_at &&
        incRow.updated_at &&
        existing.updated_at === incRow.updated_at &&
        Array.isArray(existing.shows) &&
        Array.isArray(incRow.shows) &&
        existing.shows.length === incRow.shows.length
      ) {
        // Fast O(1) skip when row is identical
        continue;
      } else {
        if (isNewerOrEqualIso(incRow.updated_at, existing.updated_at)) {
          target.cinema_sales[id] = smartMergeSalesRow(existing, incRow);
        } else {
          target.cinema_sales[id] = smartMergeSalesRow(incRow, existing);
        }
      }
    }
  }

  if (incoming.cinema_occupancy && typeof incoming.cinema_occupancy === 'object') {
    for (const [id, incRow] of Object.entries<any>(incoming.cinema_occupancy)) {
      if (!incRow || !id) continue;
      const incHasRows = Array.isArray(incRow.rows) && incRow.rows.length > 0;
      const existing = target.cinema_occupancy[id];
      const existingHasRows = existing && Array.isArray(existing.rows) && existing.rows.length > 0;
      if (!incHasRows && existingHasRows) continue;
      if (!incHasRows && !existing) continue;
      if (!existing || !existingHasRows || isNewerOrEqualIso(incRow.updated_at, existing.updated_at)) {
        target.cinema_occupancy[id] = incRow;
      }
    }
  }

  if (incoming.cinema_config && typeof incoming.cinema_config === 'object') {
    for (const [id, incRow] of Object.entries<any>(incoming.cinema_config)) {
      if (!incRow || !id) continue;
      const existing = target.cinema_config[id];
      const incTs = incRow.updated_at || incRow.updatedAt;
      const exTs = existing?.updated_at || existing?.updatedAt;
      if (!existing || isNewerOrEqualIso(incTs, exTs)) {
        target.cinema_config[id] = incRow;
      }
    }
  }
}

const D1_CHUNK_SIZE = 400_000;

interface DirtyD1Entry {
  table: 'cinema_sales' | 'cinema_occupancy' | 'cinema_config';
  id: string;
  record: any; // null = delete
}

async function ensureD1Table(db: any): Promise<void> {
  if (!g.__CINEMA_XXI_D1_READY__) {
    await db
      .prepare(
        'CREATE TABLE IF NOT EXISTS cinema_xxi_sync_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)'
      )
      .run();
    g.__CINEMA_XXI_D1_READY__ = true;
  }
}

async function getD1StoreData(
  env: any,
  sinceIso?: string
): Promise<{ data: any | null; isEmpty: boolean; maxUpdatedAt: string }> {
  const db = env?.DB || env?.SYNC_DB;
  if (!db || typeof db.prepare !== 'function') {
    return { data: null, isEmpty: false, maxUpdatedAt: sinceIso || '' };
  }
  try {
    await ensureD1Table(db);
    let rows: Array<{ key: string; value: string; updated_at?: string }> = [];
    if (sinceIso) {
      const res: any = await db
        .prepare(
          "SELECT key, value, updated_at FROM cinema_xxi_sync_kv WHERE updated_at >= ? AND key NOT LIKE '%::chunk::%'"
        )
        .bind(sinceIso)
        .all();
      rows = Array.isArray(res?.results) ? res.results : [];
      if (rows.length === 0) {
        return { data: null, isEmpty: false, maxUpdatedAt: sinceIso };
      }
    } else {
      const res: any = await db
        .prepare('SELECT key, value, updated_at FROM cinema_xxi_sync_kv')
        .all();
      rows = Array.isArray(res?.results) ? res.results : [];
      if (rows.length === 0) return { data: null, isEmpty: true, maxUpdatedAt: '' };
    }

    const rowMap = new Map<string, string>();
    let maxUpdatedAt = sinceIso || '';
    for (const r of rows) {
      if (r && typeof r.key === 'string' && typeof r.value === 'string') {
        rowMap.set(r.key, r.value);
        if (r.updated_at && String(r.updated_at) > maxUpdatedAt) {
          maxUpdatedAt = String(r.updated_at);
        }
      }
    }

    const result: SyncStoreData = {
      cinema_sales: {},
      cinema_occupancy: {},
      cinema_config: {},
    };

    // Backward-compatible read for legacy single-row key if present
    const legacyRaw = rowMap.get('CINEMA_XXI_STORE');
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw);
        if (legacy && typeof legacy === 'object') {
          mergeStoreTables(result, legacy);
        }
      } catch {
        // ignore malformed legacy row
      }
    }

    for (const [key, value] of rowMap.entries()) {
      if (key === 'CINEMA_XXI_STORE' || key.includes('::chunk::')) continue;
      const sepIdx = key.indexOf('::');
      if (sepIdx <= 0) continue;
      const table = key.slice(0, sepIdx);
      const id = key.slice(sepIdx + 2);
      if (
        table !== 'cinema_sales' &&
        table !== 'cinema_occupancy' &&
        table !== 'cinema_config'
      ) {
        continue;
      }

      try {
        let record: any = null;
        if (value.startsWith('{"__d1Chunked":true')) {
          const parsedMeta = JSON.parse(value);
          const count = Number(parsedMeta?.count || 0);
          if (count > 0) {
            const parts: string[] = [];
            let complete = true;
            for (let i = 0; i < count; i++) {
              const chunkKey = `${key}::chunk::${i}`;
              let slice = rowMap.get(chunkKey);
              if (typeof slice !== 'string' && sinceIso) {
                const chunkRow: any = await db
                  .prepare('SELECT value FROM cinema_xxi_sync_kv WHERE key = ?')
                  .bind(chunkKey)
                  .first();
                slice = typeof chunkRow?.value === 'string' ? chunkRow.value : undefined;
              }
              if (typeof slice !== 'string') {
                complete = false;
                break;
              }
              parts.push(slice);
            }
            if (!complete) continue;
            record = JSON.parse(parts.join(''));
          }
        } else {
          record = JSON.parse(value);
        }
        if (record && typeof record === 'object') {
          (result as any)[table][id] = record;
        }
      } catch {
        // skip corrupted row
      }
    }

    return { data: result, isEmpty: false, maxUpdatedAt };
  } catch {
    return { data: null, isEmpty: false, maxUpdatedAt: sinceIso || '' };
  }
}

async function putD1Entries(env: any, entries: DirtyD1Entry[]): Promise<void> {
  const db = env?.DB || env?.SYNC_DB;
  if (!db || typeof db.prepare !== 'function' || entries.length === 0) return;
  try {
    await ensureD1Table(db);
    const nowIso = new Date().toISOString();
    const upsertStmt = db.prepare(
      'INSERT INTO cinema_xxi_sync_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    const deleteStmt = db.prepare('DELETE FROM cinema_xxi_sync_kv WHERE key = ? OR key LIKE ?');

    const stmts: any[] = [];
    for (const entry of entries) {
      const baseKey = `${entry.table}::${entry.id}`;
      if (!entry.record) {
        stmts.push(deleteStmt.bind(baseKey, `${baseKey}::chunk::%`));
        continue;
      }
      const raw = JSON.stringify(entry.record);
      if (raw.length <= D1_CHUNK_SIZE) {
        stmts.push(upsertStmt.bind(baseKey, raw, nowIso));
      } else {
        const count = Math.ceil(raw.length / D1_CHUNK_SIZE);
        stmts.push(
          upsertStmt.bind(baseKey, JSON.stringify({ __d1Chunked: true, count }), nowIso)
        );
        for (let i = 0; i < count; i++) {
          const slice = raw.slice(i * D1_CHUNK_SIZE, (i + 1) * D1_CHUNK_SIZE);
          stmts.push(upsertStmt.bind(`${baseKey}::chunk::${i}`, slice, nowIso));
        }
      }
    }

    for (let i = 0; i < stmts.length; i += 40) {
      await db.batch(stmts.slice(i, i + 40));
    }
  } catch {
    // ignore D1 error
  }
}

function collectAllStoreEntries(store: SyncStoreData): DirtyD1Entry[] {
  const entries: DirtyD1Entry[] = [];
  (['cinema_sales', 'cinema_occupancy', 'cinema_config'] as const).forEach((tbl) => {
    for (const [id, record] of Object.entries(store[tbl] || {})) {
      if (id && record) {
        entries.push({ table: tbl, id, record });
      }
    }
  });
  return entries;
}

async function getHydratedStore(env: any, forceRefresh = false): Promise<SyncStoreData> {
  const store = g.__CINEMA_XXI_EDGE_STORE__;
  const now = Date.now();
  const hasD1 = Boolean(env?.DB || env?.SYNC_DB);

  if (store.hydrated && !forceRefresh && now - (store.lastHydratedAt || 0) < 12000) {
    return store;
  }

  // 1. When Cloudflare D1 is bound, use D1 full hydration on cold start and fast incremental delta queries on warm isolates
  if (hasD1) {
    const canIncremental = Boolean(store.hydrated && !forceRefresh && store.lastD1Watermark);
    const sinceIso = canIncremental
      ? new Date(Math.max(0, Date.parse(store.lastD1Watermark) - 5000)).toISOString()
      : undefined;
    const { data: d1Raw, isEmpty, maxUpdatedAt } = await getD1StoreData(env, sinceIso);
    if (d1Raw && typeof d1Raw === 'object') {
      mergeStoreTables(store, d1Raw);
      if (maxUpdatedAt) {
        store.lastD1Watermark = maxUpdatedAt;
      }
      store.lastD1HydratedAt = now;
    } else if (isEmpty) {
      // Fallback: check Edge Cache if D1 is brand new/empty
      try {
        const cache = (globalThis as any).caches?.default;
        if (cache) {
          const cachedResp = await cache.match(EDGE_CACHE_URL);
          if (cachedResp) {
            const raw = await cachedResp.json();
            if (raw && typeof raw === 'object') {
              mergeStoreTables(store, raw);
            }
          }
        }
      } catch {
        // ignore cache error
      }
      const warmEntries = collectAllStoreEntries(store);
      if (warmEntries.length > 0 && !g.__CINEMA_XXI_D1_BACKFILL__) {
        g.__CINEMA_XXI_D1_BACKFILL__ = true;
        await putD1Entries(env, warmEntries);
      }
      store.lastD1Watermark = new Date(now).toISOString();
      store.lastD1HydratedAt = now;
    } else if (!store.lastD1Watermark) {
      store.lastD1Watermark = new Date(now).toISOString();
      store.lastD1HydratedAt = now;
    }

    store.hydrated = true;
    store.lastHydratedAt = Date.now();
    return store;
  }

  // 2. Fallback when D1 is NOT bound: Cloudflare Edge Cache API + Optional SYNC_KV
  let loadedFromCache = false;
  try {
    const cache = (globalThis as any).caches?.default;
    if (cache) {
      const cachedResp = await cache.match(EDGE_CACHE_URL);
      if (cachedResp) {
        const raw = await cachedResp.json();
        if (raw && typeof raw === 'object') {
          mergeStoreTables(store, raw);
          loadedFromCache = true;
        }
      }
    }
  } catch {
    // ignore cache error
  }

  if (
    env &&
    env.SYNC_KV &&
    typeof env.SYNC_KV.get === 'function' &&
    (!store.hydrated || !loadedFromCache || now - (store.lastKvHydratedAt || 0) > 60000)
  ) {
    try {
      const raw = await env.SYNC_KV.get('CINEMA_XXI_STORE', 'json');
      if (raw && typeof raw === 'object') {
        mergeStoreTables(store, raw);
        store.lastKvHydratedAt = now;
      }
    } catch {
      // ignore KV error
    }
  }

  store.hydrated = true;
  store.lastHydratedAt = Date.now();
  return store;
}

async function persistEdgeStore(
  store: SyncStoreData,
  env: any,
  ctx: any,
  dirtyEntries?: DirtyD1Entry[]
): Promise<void> {
  const saveTask = async () => {
    const hasD1 = Boolean(env?.DB || env?.SYNC_DB);
    if (hasD1) {
      const entriesToSave =
        dirtyEntries && dirtyEntries.length > 0 ? dirtyEntries : collectAllStoreEntries(store);
      await putD1Entries(env, entriesToSave);
      g.__CINEMA_XXI_EDGE_STORE__.lastD1Watermark = new Date().toISOString();
    }

    // Throttle expensive full-store JSON.stringify for Edge Cache / KV when D1 is already bound
    const now = Date.now();
    const shouldWriteEdgeSnapshot =
      !hasD1 || now - (g.__CINEMA_XXI_EDGE_STORE__.lastEdgeCachePersistAt || 0) >= 180000;
    const shouldWriteKv =
      Boolean(env && env.SYNC_KV && typeof env.SYNC_KV.put === 'function') &&
      now - (g.__CINEMA_XXI_EDGE_STORE__.lastKvPersistAt || 0) >= 90000;

    if (!shouldWriteEdgeSnapshot && !shouldWriteKv) {
      return;
    }

    const payload = JSON.stringify({
      cinema_sales: store.cinema_sales,
      cinema_occupancy: store.cinema_occupancy,
      cinema_config: store.cinema_config,
    });

    if (shouldWriteEdgeSnapshot) {
      g.__CINEMA_XXI_EDGE_STORE__.lastEdgeCachePersistAt = now;
      try {
        const cache = (globalThis as any).caches?.default;
        if (cache) {
          const resp = new Response(payload, {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=2592000',
            },
          });
          await cache.put(EDGE_CACHE_URL, resp);
        }
      } catch {
        // ignore
      }
    }

    if (shouldWriteKv) {
      g.__CINEMA_XXI_EDGE_STORE__.lastKvPersistAt = now;
      try {
        await env.SYNC_KV.put('CINEMA_XXI_STORE', payload);
      } catch {
        // ignore
      }
    }
  };

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(saveTask());
  } else {
    await saveTask();
  }
}

export default {
  async fetch(request: Request, env: any, ctx: any): Promise<Response> {
    const url = new URL(request.url);

    // When deployed as a dedicated QC Worker (e.g. cinema-quality-inspection), forward all /api/* calls
    // via Cloudflare Service Binding MAIN_APP to the primary Worker so D1, Edge Cache, Drive, and IoT share the exact same state.
    if (env?.MAIN_APP && typeof env.MAIN_APP.fetch === 'function' && url.pathname.startsWith('/api/')) {
      return env.MAIN_APP.fetch(request);
    }

    // Handle /api/maps-* routes inside Cloudflare Worker
    if (
      url.pathname === '/api/maps-config' ||
      url.pathname === '/api/maps-place' ||
      url.pathname === '/api/maps-place-photo'
    ) {
      const apiKey =
        env?.VITE_GOOGLE_MAPS_API_KEY ||
        env?.GOOGLE_MAPS_API_KEY ||
        '';
      const jsonHeaders = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: jsonHeaders });
      }

      if (url.pathname === '/api/maps-config') {
        return new Response(JSON.stringify({ apiKey }), {
          status: 200,
          headers: jsonHeaders,
        });
      }

      if (url.pathname === '/api/maps-place-photo') {
        const name = String(url.searchParams.get('name') || '').trim();
        if (!name || !name.startsWith('places/') || !apiKey) {
          return new Response(null, { status: 400 });
        }
        try {
          const mediaUrl = `https://places.googleapis.com/v1/${name}/media?maxWidthPx=800&key=${encodeURIComponent(
            apiKey
          )}`;
          const upstream = await fetch(mediaUrl);
          if (!upstream.ok) {
            return new Response(null, { status: upstream.status });
          }
          const contentType = upstream.headers.get('content-type') || 'image/jpeg';
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': contentType,
              'Cache-Control': 'public, max-age=3600',
              'Access-Control-Allow-Origin': '*',
            },
          });
        } catch {
          return new Response(null, { status: 502 });
        }
      }

      // /api/maps-place
      const query = String(url.searchParams.get('q') || '').trim();
      if (!query) {
        return new Response(JSON.stringify({ error: 'Missing query parameter q' }), {
          status: 400,
          headers: jsonHeaders,
        });
      }
      if (!apiKey) {
        return new Response(JSON.stringify({ error: 'Maps API key not configured' }), {
          status: 503,
          headers: jsonHeaders,
        });
      }
      try {
        const upstream = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': [
              'places.id',
              'places.displayName',
              'places.formattedAddress',
              'places.location',
              'places.rating',
              'places.userRatingCount',
              'places.googleMapsUri',
              'places.websiteUri',
              'places.nationalPhoneNumber',
              'places.primaryTypeDisplayName',
              'places.regularOpeningHours',
              'places.photos',
              'places.reviews',
            ].join(','),
          },
          body: JSON.stringify({
            textQuery: query,
            languageCode: 'id',
            regionCode: 'ID',
            pageSize: 1,
          }),
        });
        const payload: any = await upstream.json();
        if (!upstream.ok) {
          const errStatus = payload?.error?.status || '';
          return new Response(
            JSON.stringify({
              error: payload?.error?.message || 'Places API request failed',
              status: errStatus,
              quotaExceeded: upstream.status === 429 || errStatus === 'RESOURCE_EXHAUSTED',
            }),
            { status: upstream.status, headers: jsonHeaders }
          );
        }
        const p = payload?.places?.[0];
        if (!p) {
          return new Response(JSON.stringify({ place: null }), {
            status: 200,
            headers: jsonHeaders,
          });
        }
        const photoName = p.photos?.[0]?.name || null;
        const reviews = Array.isArray(p.reviews)
          ? p.reviews.map((r: any) => ({
              authorName: r?.authorAttribution?.displayName || 'Pengguna Google',
              authorPhotoUrl: r?.authorAttribution?.photoUri || undefined,
              authorUri: r?.authorAttribution?.uri || undefined,
              rating: typeof r?.rating === 'number' ? r.rating : 0,
              relativeTime: r?.relativePublishTimeDescription || '',
              text: r?.text?.text || r?.originalText?.text || '',
            }))
          : [];
        return new Response(
          JSON.stringify({
            place: {
              id: p.id,
              displayName: p.displayName?.text || query,
              formattedAddress: p.formattedAddress || '',
              location: p.location
                ? { lat: Number(p.location.latitude), lng: Number(p.location.longitude) }
                : null,
              rating: typeof p.rating === 'number' ? p.rating : undefined,
              userRatingCount:
                typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
              googleMapsURI: p.googleMapsUri || undefined,
              websiteURI: p.websiteUri || undefined,
              nationalPhoneNumber: p.nationalPhoneNumber || undefined,
              primaryTypeDisplayName: p.primaryTypeDisplayName?.text || undefined,
              weekdayDescriptions: Array.isArray(p.regularOpeningHours?.weekdayDescriptions)
                ? p.regularOpeningHours.weekdayDescriptions
                : undefined,
              openNow:
                typeof p.regularOpeningHours?.openNow === 'boolean'
                  ? p.regularOpeningHours.openNow
                  : undefined,
              photoUrl: photoName
                ? `/api/maps-place-photo?name=${encodeURIComponent(photoName)}`
                : undefined,
              reviews,
            },
          }),
          { status: 200, headers: jsonHeaders }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || 'Failed to query Places API' }),
          { status: 502, headers: jsonHeaders }
        );
      }
    }

    // Handle /api/sync/* routes inside Cloudflare Worker
    if (url.pathname.startsWith('/api/sync/')) {
      const action = url.pathname.replace(/^\/api\/sync\//, '').split('/')[0].toLowerCase();

      const jsonHeaders = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: jsonHeaders });
      }

      const store = await getHydratedStore(env);

      if (action === 'status') {
        return new Response(
          JSON.stringify({
            online: true,
            engine: 'Cloudflare Worker Edge Sync Engine + Hybrid Offline-First',
            connectedDevices: 2,
            salesKeys: Object.keys(store.cinema_sales).length,
            occupancyKeys: Object.keys(store.cinema_occupancy).length,
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      if (action === 'stream') {
        const body = `data: ${JSON.stringify({ type: 'CONNECTED', mode: 'edge-serverless', ts: new Date().toISOString() })}\n\n`;
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      if (action === 'upsert' && request.method === 'POST') {
        try {
          const body: any = await request.json();
          const { table, records, seedMode, returnFull } = body || {};
          if (!table || !records) {
            return new Response(JSON.stringify({ error: 'Missing table or records' }), {
              status: 400,
              headers: jsonHeaders,
            });
          }

          const targetTable =
            table === 'cinema_occupancy'
              ? store.cinema_occupancy
              : table === 'cinema_config'
              ? store.cinema_config
              : store.cinema_sales;

          const targetTblName: 'cinema_sales' | 'cinema_occupancy' | 'cinema_config' =
            table === 'cinema_occupancy'
              ? 'cinema_occupancy'
              : table === 'cinema_config'
              ? 'cinema_config'
              : 'cinema_sales';

          const list = Array.isArray(records) ? records : [records];
          const nowIso = new Date().toISOString();
          const updatedMeta: any[] = [];
          const dirtyD1Map = new Map<string, DirtyD1Entry>();
          const markDirty = (tbl: 'cinema_sales' | 'cinema_occupancy' | 'cinema_config', recId: string, recVal: any) => {
            dirtyD1Map.set(`${tbl}::${recId}`, { table: tbl, id: recId, record: recVal });
          };

          for (const item of list) {
            if (!item || !item.id) continue;
            const id = String(item.id);
            const existing = targetTable[id];

            if (
              seedMode &&
              existing &&
              table === 'cinema_sales' &&
              !MERGE_BY_ID_ROWS.has(id) &&
              !MERGE_BY_OUTLET_DATE_ROWS.has(id)
            ) {
              continue;
            }

            const normalized = {
              ...item,
              id,
              updated_at: item.updated_at || nowIso,
            };

            if (table === 'cinema_sales') {
              targetTable[id] = smartMergeSalesRow(existing, normalized);
              markDirty('cinema_sales', id, targetTable[id]);

              // Atomic Server-Side Cross-Merge:
              // - __INSP_DATE_* merges into _DELTA__ and Master in 1 request so cleaner submits don't need extra HTTP calls.
              if (id.startsWith('__INSP_DATE_')) {
                for (const targetSyncId of [
                  '__SYSTEM_SYNC_INSPECTIONS_DELTA__',
                  '__SYSTEM_SYNC_INSPECTIONS__',
                ]) {
                  const targetExisting = targetTable[targetSyncId] || {
                    id: targetSyncId,
                    outlet_id: '__SYSTEM_SYNC__',
                    date: '2026-01-01',
                    shows: [],
                    updated_at: normalized.updated_at,
                  };
                  targetTable[targetSyncId] = smartMergeSalesRow(targetExisting, {
                    ...normalized,
                    id: targetSyncId,
                  });
                  markDirty('cinema_sales', targetSyncId, targetTable[targetSyncId]);
                }
              } else if (id === '__SYSTEM_SYNC_INSPECTIONS_DELTA__') {
                const masterId = '__SYSTEM_SYNC_INSPECTIONS__';
                const masterExisting = targetTable[masterId] || {
                  id: masterId,
                  outlet_id: '__SYSTEM_SYNC__',
                  date: '2026-01-01',
                  shows: [],
                  updated_at: normalized.updated_at,
                };
                targetTable[masterId] = smartMergeSalesRow(masterExisting, {
                  ...normalized,
                  id: masterId,
                });
                markDirty('cinema_sales', masterId, targetTable[masterId]);
              } else if (id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__') {
                const masterId = '__SYSTEM_SYNC_DAILY_SALES__';
                const masterExisting = targetTable[masterId] || {
                  id: masterId,
                  outlet_id: '__SYSTEM_SYNC__',
                  date: '2026-01-01',
                  shows: [],
                  updated_at: normalized.updated_at,
                };
                targetTable[masterId] = smartMergeSalesRow(masterExisting, {
                  ...normalized,
                  id: masterId,
                });
                markDirty('cinema_sales', masterId, targetTable[masterId]);
              }
            } else if (table === 'cinema_occupancy') {
              const incHasRows = Array.isArray(normalized.rows) && normalized.rows.length > 0;
              const existingHasRows = existing && Array.isArray(existing.rows) && existing.rows.length > 0;
              if (!incHasRows && existingHasRows) {
                targetTable[id] = existing;
              } else if (incHasRows) {
                targetTable[id] = normalized;
                markDirty('cinema_occupancy', id, targetTable[id]);
              } else {
                continue;
              }
            } else {
              targetTable[id] = normalized;
              markDirty(targetTblName, id, targetTable[id]);
            }

            const saved = targetTable[id];
            if (!saved) continue;
            updatedMeta.push(
              returnFull || table === 'cinema_occupancy'
                ? saved
                : {
                    id: saved.id,
                    outlet_id: saved.outlet_id,
                    date: saved.date,
                    updated_at: saved.updated_at,
                    count: Array.isArray(saved.shows) ? saved.shows.length : undefined,
                  }
            );
          }

          await persistEdgeStore(store, env, ctx, Array.from(dirtyD1Map.values()));

          return new Response(JSON.stringify({ data: updatedMeta, error: null }), {
            status: 200,
            headers: jsonHeaders,
          });
        } catch (err: any) {
          return new Response(
            JSON.stringify({ data: null, error: { message: err?.message || 'Worker upsert error' } }),
            { status: 500, headers: jsonHeaders }
          );
        }
      }

      if (action === 'query' && request.method === 'POST') {
        try {
          const body: any = await request.json();
          const { table, columns, eqFilters, inFilter, likeFilter, singleMode, headOnly } = body || {};
          const targetTable =
            table === 'cinema_occupancy'
              ? store.cinema_occupancy
              : table === 'cinema_config'
              ? store.cinema_config
              : store.cinema_sales;

          let rows = Object.values(targetTable);

          if (Array.isArray(eqFilters)) {
            for (const f of eqFilters) {
              if (f && f.col) {
                rows = rows.filter((r) => String(r?.[f.col] ?? '') === String(f.val ?? ''));
              }
            }
          }

          if (inFilter && inFilter.col && Array.isArray(inFilter.vals)) {
            const set = new Set(inFilter.vals.map((v: any) => String(v)));
            rows = rows.filter((r) => set.has(String(r?.[inFilter.col] ?? '')));
          }

          if (likeFilter && likeFilter.col && typeof likeFilter.pattern === 'string') {
            const prefix = likeFilter.pattern.replace(/%+$/, '');
            rows = rows.filter((r) => String(r?.[likeFilter.col] ?? '').startsWith(prefix));
          }

          if (headOnly) {
            return new Response(JSON.stringify({ data: null, count: rows.length, error: null }), {
              status: 200,
              headers: jsonHeaders,
            });
          }

          const colStr = typeof columns === 'string' ? columns.trim() : '*';
          if (colStr && colStr !== '*') {
            const wantedCols = colStr
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean);
            rows = rows.map((r) => {
              const projected: Record<string, any> = {};
              for (const c of wantedCols) {
                if (r && c in r) projected[c] = r[c];
              }
              return projected;
            });
          }

          if (singleMode === 'maybeSingle') {
            return new Response(JSON.stringify({ data: rows[0] || null, error: null }), {
              status: 200,
              headers: jsonHeaders,
            });
          }

          if (singleMode === 'single') {
            if (rows.length === 0) {
              return new Response(
                JSON.stringify({ data: null, error: { code: 'PGRST116', message: 'No rows found' } }),
                { status: 200, headers: jsonHeaders }
              );
            }
            return new Response(JSON.stringify({ data: rows[0], error: null }), {
              status: 200,
              headers: jsonHeaders,
            });
          }

          return new Response(JSON.stringify({ data: rows, error: null }), {
            status: 200,
            headers: jsonHeaders,
          });
        } catch (err: any) {
          return new Response(
            JSON.stringify({ data: null, error: { message: err?.message || 'Worker query error' } }),
            { status: 500, headers: jsonHeaders }
          );
        }
      }
    }

    if (url.pathname.startsWith('/api/iot/')) {
      const action = url.pathname.replace('/api/iot/', '').toLowerCase();
      const jsonHeaders = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: jsonHeaders });
      }

      const store = await getHydratedStore(env);

      if (action === 'readings' && request.method === 'GET') {
        const row = store.cinema_sales['__SYSTEM_SYNC_IOT_MONITORING__'];
        const shows: any[] = Array.isArray(row?.shows) ? row.shows : [];
        const devices = shows
          .filter((s) => s && s.recordType === 'device' && s.payload && !s.payload.deleted)
          .map((s) => s.payload);
        const readings = shows
          .filter((s) => s && s.recordType === 'history' && Array.isArray(s.readings))
          .flatMap((s) => s.readings)
          .sort((a: any, b: any) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')));
        return new Response(
          JSON.stringify({ ok: true, devices, readings, updatedAt: row?.updated_at || null }),
          { status: 200, headers: jsonHeaders }
        );
      }

      if (action === 'telemetry' && request.method === 'POST') {
        try {
          const body: any = await request.json();
          const rawDeviceId = String(body.deviceId || body.device_id || '').trim().toUpperCase();
          const tempVal = Number(body.temperature ?? body.temp);
          if (!rawDeviceId || Number.isNaN(tempVal)) {
            return new Response(
              JSON.stringify({ ok: false, error: 'deviceId dan temperature (angka) wajib diisi.' }),
              { status: 400, headers: jsonHeaders }
            );
          }

          const nowIso = new Date().toISOString();
          const rowId = '__SYSTEM_SYNC_IOT_MONITORING__';
          const existingRow = store.cinema_sales[rowId] || {
            id: rowId,
            outlet_id: '__SYSTEM_SYNC__',
            date: '2026-01-01',
            shows: [],
            updated_at: nowIso,
          };
          const shows: any[] = Array.isArray(existingRow.shows) ? [...existingRow.shows] : [];

          const devKey = `iotdev_${rawDeviceId}`;
          const existingDevIdx = shows.findIndex((s) => s && s.id === devKey);
          const existingDev = existingDevIdx >= 0 ? shows[existingDevIdx]?.payload : null;

          const roomType = String(body.roomType || body.room_type || existingDev?.roomType || 'server');
          const roomName = String(body.roomName || body.room_name || existingDev?.roomName || rawDeviceId);
          const outletId = String(body.outletId || body.outlet_id || existingDev?.outletId || 'the-park-sawangan-xxi');
          const tempRounded = Math.round(tempVal * 10) / 10;
          const rawHum = body.humidity ?? body.hum;
          const humRounded =
            roomType === 'projector' && rawHum !== undefined && rawHum !== null && !Number.isNaN(Number(rawHum))
              ? Math.round(Number(rawHum) * 10) / 10
              : null;
          const rssiVal = body.rssi !== undefined && body.rssi !== null && !Number.isNaN(Number(body.rssi))
            ? Number(body.rssi)
            : existingDev?.signalRssi ?? null;

          const occVal =
            body.occupancyPct !== undefined && body.occupancyPct !== null && !Number.isNaN(Number(body.occupancyPct))
              ? Number(body.occupancyPct)
              : existingDev?.occupancyOverridePct ?? null;
          const isHighOccStudio = roomType === 'studio' && occVal !== null && occVal > 50;
          const sopMinTemp = isHighOccStudio ? 22.0 : 23.0;
          const sopMaxTemp = isHighOccStudio ? 23.5 : 24.0;
          const isTempWithinSop = tempRounded >= sopMinTemp && tempRounded <= sopMaxTemp;
          const isHumidityWithinSop =
            roomType === 'projector' && humRounded !== null ? humRounded >= 40 && humRounded <= 60 : null;

          const nextDevice = {
            id: existingDev?.id || `dev-${rawDeviceId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            outletId,
            deviceId: rawDeviceId,
            roomName,
            roomType,
            connectionType: body.connectionType || existingDev?.connectionType || 'ethernet',
            sensorModel: body.sensorModel || existingDev?.sensorModel || 'ESP32 + SHT31',
            occupancyOverridePct: existingDev?.occupancyOverridePct ?? null,
            notes: existingDev?.notes || '',
            lastTemperature: tempRounded,
            lastHumidity: humRounded,
            lastSeenAt: nowIso,
            lastSource: body.source || 'hardware',
            signalRssi: rssiVal,
            updatedAt: nowIso,
            deleted: false,
          };

          const devWrapper = {
            id: devKey,
            recordType: 'device',
            updatedAt: nowIso,
            payload: nextDevice,
          };
          if (existingDevIdx >= 0) {
            shows[existingDevIdx] = devWrapper;
          } else {
            shows.push(devWrapper);
          }

          const reading = {
            id: `iot_${rawDeviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            outletId,
            deviceId: rawDeviceId,
            roomName,
            roomType,
            temperature: tempRounded,
            humidity: humRounded,
            source: body.source || 'hardware',
            occupancyPct: roomType === 'studio' ? occVal : null,
            sopMinTemp,
            sopMaxTemp,
            isTempWithinSop,
            isHumidityWithinSop,
            recordedAt: nowIso,
          };

          const histKey = `iothist_${rawDeviceId}`;
          const histIdx = shows.findIndex((s) => s && s.id === histKey);
          const prevReadings = histIdx >= 0 && Array.isArray(shows[histIdx]?.readings) ? shows[histIdx].readings : [];
          const histWrapper = {
            id: histKey,
            recordType: 'history',
            deviceId: rawDeviceId,
            updatedAt: nowIso,
            readings: [reading, ...prevReadings].slice(0, 30),
          };
          if (histIdx >= 0) {
            shows[histIdx] = histWrapper;
          } else {
            shows.push(histWrapper);
          }

          store.cinema_sales[rowId] = {
            id: rowId,
            outlet_id: '__SYSTEM_SYNC__',
            date: '2026-01-01',
            shows,
            updated_at: nowIso,
          };

          await persistEdgeStore(store, env, ctx);

          return new Response(
            JSON.stringify({
              ok: true,
              deviceId: rawDeviceId,
              roomName,
              temperature: tempRounded,
              humidity: humRounded,
              sopMinTemp,
              sopMaxTemp,
              isTempWithinSop,
              isHumidityWithinSop,
              recordedAt: nowIso,
            }),
            { status: 200, headers: jsonHeaders }
          );
        } catch (err: any) {
          return new Response(
            JSON.stringify({ ok: false, error: err?.message || 'Worker IoT telemetry error' }),
            { status: 500, headers: jsonHeaders }
          );
        }
      }
    }

    // Handle /api/drive/* routes inside Cloudflare Worker
    if (url.pathname.startsWith('/api/drive/')) {
      const action = url.pathname.replace(/^\/api\/drive\//, '').split('/')[0].toLowerCase();
      const jsonHeaders = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-user-role',
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: jsonHeaders });
      }

      const DRIVE_CONFIG_KEY = '__GOOGLE_DRIVE_CONFIG__';
      const DEFAULT_DRIVE_ROOT_FOLDER = 'Inspeksi Toilet XXI';

      const validateGasUrl = (rawUrl: string) => {
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed) return { valid: false, cleanUrl: '', error: 'URL Web App Google Apps Script wajib diisi.' };
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
            return { valid: false, cleanUrl: '', error: 'URL harus HTTPS dari domain script.google.com.' };
          }
          if (!parsed.pathname.startsWith('/macros/s/') || !parsed.pathname.endsWith('/exec')) {
            return { valid: false, cleanUrl: '', error: 'Format URL harus /macros/s/.../exec.' };
          }
          return { valid: true, cleanUrl: parsed.toString() };
        } catch {
          return { valid: false, cleanUrl: '', error: 'Format URL tidak valid.' };
        }
      };

      const maskUrl = (u: string) =>
        !u ? '' : u.length <= 42 ? u : `${u.slice(0, 34)}...${u.slice(-10)}`;

      const store = await getHydratedStore(env);
      const getActiveCfg = () => {
        const envUrl = String(env?.GOOGLE_DRIVE_WEBHOOK_URL || '').trim();
        const envFolder = String(env?.GOOGLE_DRIVE_ROOT_FOLDER || '').trim();
        const stored = store.cinema_config[DRIVE_CONFIG_KEY];
        const storedUrl = String(stored?.webhookUrl || '').trim();
        const storedFolder = String(stored?.rootFolder || '').trim();
        const activeUrl = storedUrl || envUrl;
        const rootFolder = storedFolder || envFolder || DEFAULT_DRIVE_ROOT_FOLDER;
        const source = storedUrl ? 'config' : envUrl ? 'env' : 'none';
        return {
          webhookUrl: activeUrl,
          rootFolder,
          source,
          updatedAt: stored?.updatedAt || null,
          updatedBy: stored?.updatedBy || null,
        };
      };

      const isAdminReq = String(request.headers.get('x-user-role') || '').toLowerCase() === 'admin';

      if (action === 'config' && request.method === 'GET') {
        const cfg = getActiveCfg();
        return new Response(
          JSON.stringify({
            configured: Boolean(cfg.webhookUrl),
            rootFolder: cfg.rootFolder,
            source: cfg.source,
            updatedAt: cfg.updatedAt,
            updatedBy: cfg.updatedBy,
            webhookUrlMasked: cfg.webhookUrl ? maskUrl(cfg.webhookUrl) : '',
            ...(isAdminReq ? { webhookUrl: cfg.webhookUrl } : {}),
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      if (action === 'config' && request.method === 'POST') {
        if (!isAdminReq) {
          return new Response(
            JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat mengubah konfigurasi Google Drive.' }),
            { status: 403, headers: jsonHeaders }
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const rawUrl = String(body?.webhookUrl || '').trim();
        const rawFolder = String(body?.rootFolder || DEFAULT_DRIVE_ROOT_FOLDER)
          .replace(/[\\/:*?"<>|]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        const updatedBy = String(body?.updatedBy || 'Admin').slice(0, 80);

        if (rawUrl) {
          const check = validateGasUrl(rawUrl);
          if (!check.valid) {
            return new Response(JSON.stringify({ ok: false, error: check.error }), {
              status: 400,
              headers: jsonHeaders,
            });
          }
          const nowIso = new Date().toISOString();
          store.cinema_config[DRIVE_CONFIG_KEY] = {
            id: DRIVE_CONFIG_KEY,
            webhookUrl: check.cleanUrl,
            rootFolder: rawFolder || DEFAULT_DRIVE_ROOT_FOLDER,
            updated_at: nowIso,
            updatedAt: nowIso,
            updatedBy,
          };
          await persistEdgeStore(store, env, ctx, [
            {
              table: 'cinema_config',
              id: DRIVE_CONFIG_KEY,
              record: store.cinema_config[DRIVE_CONFIG_KEY],
            },
          ]);
          return new Response(
            JSON.stringify({
              ok: true,
              configured: true,
              rootFolder: rawFolder || DEFAULT_DRIVE_ROOT_FOLDER,
              webhookUrlMasked: maskUrl(check.cleanUrl),
              updatedAt: nowIso,
            }),
            { status: 200, headers: jsonHeaders }
          );
        }

        delete store.cinema_config[DRIVE_CONFIG_KEY];
        await persistEdgeStore(store, env, ctx, [
          { table: 'cinema_config', id: DRIVE_CONFIG_KEY, record: null },
        ]);
        const fallback = getActiveCfg();
        return new Response(
          JSON.stringify({
            ok: true,
            configured: Boolean(fallback.webhookUrl),
            rootFolder: fallback.rootFolder,
            webhookUrlMasked: fallback.webhookUrl ? maskUrl(fallback.webhookUrl) : '',
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      if (action === 'test' && request.method === 'POST') {
        if (!isAdminReq) {
          return new Response(
            JSON.stringify({ ok: false, error: 'Hanya Admin yang dapat mengetes koneksi Google Drive.' }),
            { status: 403, headers: jsonHeaders }
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const cfg = getActiveCfg();
        const candidateUrl = String(body?.webhookUrl || cfg.webhookUrl || '').trim();
        const check = validateGasUrl(candidateUrl);
        if (!check.valid) {
          return new Response(JSON.stringify({ ok: false, error: check.error }), {
            status: 400,
            headers: jsonHeaders,
          });
        }
        const rootFolder =
          String(body?.rootFolder || cfg.rootFolder || DEFAULT_DRIVE_ROOT_FOLDER)
            .replace(/[\\/:*?"<>|]/g, ' ')
            .trim() || DEFAULT_DRIVE_ROOT_FOLDER;

        try {
          const upstream = await fetch(check.cleanUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'test', rootFolder }),
            redirect: 'follow',
          });
          const text = await upstream.text();
          let parsed: any = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          if (!upstream.ok || !parsed?.ok) {
            let diagError = parsed?.error || '';
            if (!diagError) {
              const lowerText = text.toLowerCase();
              if (
                upstream.status === 401 ||
                upstream.status === 403 ||
                String(upstream.url || '').includes('accounts.google.com') ||
                lowerText.includes('servicelogin')
              ) {
                diagError =
                  `Akses Apps Script ditolak (HTTP ${upstream.status}) karena masih meminta login Google! Di script.google.com pastikan "Execute as" = Me (${'"'}Saya${'"'}) dan "Who has access" = Anyone (${'"'}Siapa saja${'"'}), lalu Deploy ulang dan pastikan URL /exec yang dipakai berasal dari deployment tersebut.`;
              } else {
                diagError = `Apps Script merespons HTTP ${upstream.status}, namun belum mengembalikan status OK.`;
              }
            }
            return new Response(JSON.stringify({ ok: false, error: diagError }), {
              status: 502,
              headers: jsonHeaders,
            });
          }
          return new Response(
            JSON.stringify({
              ok: true,
              message: parsed.message || `Koneksi berhasil! Folder "${rootFolder}" siap di Google Drive.`,
              folderUrl: parsed.folderUrl || undefined,
            }),
            { status: 200, headers: jsonHeaders }
          );
        } catch (err: any) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: `Gagal menghubungi Google Apps Script: ${err?.message || 'Timeout'}`,
            }),
            { status: 502, headers: jsonHeaders }
          );
        }
      }

      if (action === 'upload-inspection-photos' && request.method === 'POST') {
        const cfg = getActiveCfg();
        if (!cfg.webhookUrl) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: 'DRIVE_NOT_CONFIGURED',
              error: 'Google Drive belum disambungkan oleh Admin.',
            }),
            { status: 503, headers: jsonHeaders }
          );
        }
        const check = validateGasUrl(cfg.webhookUrl);
        if (!check.valid) {
          return new Response(
            JSON.stringify({ ok: false, error: 'Konfigurasi URL Google Drive tidak valid.' }),
            { status: 500, headers: jsonHeaders }
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const date = String(body.date || '').trim();
        const outletName = String(body.outletName || body.outletId || 'OUTLET')
          .replace(/[\\/:*?"<>|]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 100);
        const toiletType = body.toiletType === 'Wanita' ? 'Wanita' : 'Pria';
        const showNumber = Math.min(5, Math.max(1, Number(body.showNumber) || 1));
        const inspectorName = String(body.inspectorName || 'Cinema Staff').slice(0, 80);
        const photos = Array.isArray(body.photos) ? body.photos : [];

        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || photos.length === 0 || photos.length > 16) {
          return new Response(
            JSON.stringify({ ok: false, error: 'Parameter tanggal atau daftar foto tidak valid.' }),
            { status: 400, headers: jsonHeaders }
          );
        }

        const cleanFiles = [];
        for (const p of photos) {
          const itemKey = String(p?.itemKey || '').trim();
          const itemLabel = String(p?.itemLabel || itemKey).slice(0, 60);
          const fileName = String(p?.fileName || `${itemKey}.jpg`)
            .replace(/[^A-Za-z0-9_.-]/g, '_')
            .slice(0, 80);
          const mimeType =
            p?.mimeType === 'image/png' || p?.mimeType === 'image/webp' ? p.mimeType : 'image/jpeg';
          const base64 = String(p?.base64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
          if (!/^[a-zA-Z0-9_]{1,32}$/.test(itemKey) || !base64 || base64.length > 2_000_000) {
            return new Response(
              JSON.stringify({ ok: false, error: `Data foto tidak valid untuk "${itemLabel}".` }),
              { status: 400, headers: jsonHeaders }
            );
          }
          cleanFiles.push({ itemKey, itemLabel, fileName, mimeType, base64 });
        }

        try {
          const upstream = await fetch(check.cleanUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'uploadBatch',
              rootFolder: cfg.rootFolder,
              date,
              outletName,
              toiletType,
              showNumber,
              inspectorName,
              files: cleanFiles,
            }),
            redirect: 'follow',
          });
          const rawText = await upstream.text();
          let parsed: any = null;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = null;
          }
          if (!upstream.ok || !parsed?.ok || !Array.isArray(parsed?.results)) {
            let diagError = parsed?.error || '';
            if (!diagError) {
              const finalUrl = String(upstream.url || '');
              const lowerText = rawText.toLowerCase();
              if (
                upstream.status === 401 ||
                upstream.status === 403 ||
                finalUrl.includes('accounts.google.com') ||
                lowerText.includes('servicelogin') ||
                lowerText.includes('accounts.google.com')
              ) {
                diagError =
                  `Akses Apps Script ditolak (HTTP ${upstream.status}) karena belum dibuka untuk publik! Buka script.google.com -> Deploy -> Manage deployments -> ubah "Who has access" menjadi "Anyone" (Siapa saja), lalu Deploy ulang.`;
              } else if (lowerText.includes('script function not found: dopost')) {
                diagError =
                  'Fungsi doPost belum ditemukan di Google Apps Script. Pastikan Code.gs sudah di-paste, di-Save (Ctrl+S), lalu Deploy -> New version.';
              } else if (lowerText.includes('authorization') || lowerText.includes('permission')) {
                diagError =
                  'Google Apps Script belum mendapat izin akses Google Drive. Buka script.google.com, jalankan/deploy ulang, lalu klik Allow pada layar izin Google.';
              } else if (lowerText.includes('<!doctype') || lowerText.includes('<html')) {
                diagError = `Google Apps Script membalas HTML (HTTP ${upstream.status}), bukan JSON. Pastikan Code.gs sudah di-Save, "Who has access: Anyone", dan sudah Deploy New version.`;
              } else {
                diagError = `Gagal menyimpan foto ke Google Drive (HTTP ${upstream.status}). Periksa deployment Apps Script Anda.`;
              }
            }
            return new Response(
              JSON.stringify({
                ok: false,
                error: diagError,
              }),
              { status: 502, headers: jsonHeaders }
            );
          }
          const uploaded = parsed.results.map((r: any) => {
            const fileId = String(r.fileId || '').trim();
            return {
              itemKey: String(r.itemKey || ''),
              fileId,
              fileName: String(r.fileName || ''),
              url: fileId ? `/api/drive/image?id=${encodeURIComponent(fileId)}&sz=w1200` : String(r.viewUrl || ''),
              thumbnailUrl: fileId ? `/api/drive/image?id=${encodeURIComponent(fileId)}&sz=w400` : String(r.thumbnailUrl || ''),
              viewUrl: fileId ? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view` : String(r.viewUrl || ''),
            };
          });
          return new Response(JSON.stringify({ ok: true, results: uploaded }), {
            status: 200,
            headers: jsonHeaders,
          });
        } catch (err: any) {
          return new Response(
            JSON.stringify({ ok: false, error: `Upload Google Drive gagal: ${err?.message || 'Timeout'}` }),
            { status: 502, headers: jsonHeaders }
          );
        }
      }

      if (action === 'image' && request.method === 'GET') {
        const fileId = String(url.searchParams.get('id') || '').trim();
        const rawSz = String(url.searchParams.get('sz') || 'w1000').trim();
        const sz = rawSz === 'w400' ? 'w400' : rawSz === 'w1200' ? 'w1200' : 'w1000';
        if (!/^[A-Za-z0-9_-]{10,120}$/.test(fileId)) {
          return new Response(null, { status: 400 });
        }
        const candidates = [
          `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${sz}`,
          `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=${sz}`,
        ];
        for (const targetUrl of candidates) {
          try {
            const upstream = await fetch(targetUrl, { redirect: 'follow' });
            const contentType = upstream.headers.get('content-type') || '';
            if (upstream.ok && contentType.startsWith('image/')) {
              return new Response(upstream.body, {
                status: 200,
                headers: {
                  'Content-Type': contentType,
                  'Cache-Control': 'public, max-age=86400',
                  'Access-Control-Allow-Origin': '*',
                },
              });
            }
          } catch {
            // continue
          }
        }
        return new Response(null, { status: 404 });
      }
    }

    // Rewrite HTML title & OpenGraph preview tags for Quality Control custom domains or /qc links
    const normalizedPath = url.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    const reqHost = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      url.hostname ||
      ''
    )
      .trim()
      .toLowerCase()
      .split(':')[0];
    const isQcDomain =
      reqHost.includes('quality-inspection') ||
      reqHost.includes('qualityinspection') ||
      reqHost.includes('cinema-quality') ||
      reqHost.includes('cinemaquality') ||
      reqHost.startsWith('qc.') ||
      reqHost.startsWith('inspection.') ||
      reqHost.startsWith('quality.') ||
      String(env?.QC_HOSTNAMES || '')
        .split(',')
        .map((s: string) => s.trim().toLowerCase())
        .filter(Boolean)
        .includes(reqHost);
    const qcParam = String(
      url.searchParams.get('mode') ||
        url.searchParams.get('portal') ||
        url.searchParams.get('view') ||
        url.searchParams.get('app') ||
        ''
    )
      .trim()
      .toLowerCase();
    const isQcLink =
      ((normalizedPath === '/' || normalizedPath === '/index.html') && isQcDomain) ||
      normalizedPath === '/qc' ||
      normalizedPath.startsWith('/qc/') ||
      qcParam === 'qc' ||
      qcParam === 'quality-control' ||
      qcParam === 'inspection';

    if (
      request.method === 'GET' &&
      isQcLink &&
      env &&
      env.ASSETS &&
      typeof env.ASSETS.fetch === 'function'
    ) {
      try {
        const shellResp = await env.ASSETS.fetch(
          new Request(new URL('/', url.origin), {
            method: 'GET',
            headers: { Accept: 'text/html' },
          })
        );
        const contentType = shellResp.headers.get('content-type') || '';
        if (shellResp.ok && contentType.includes('text/html')) {
          const rawHtml = await shellResp.text();
          const qcTitle = 'Cinema Quality Inspection';
          const qcDesc =
            'Cinema Quality Inspection — Sistem inspeksi higienitas toilet, aset studio, dan pemeliharaan outlet Cinema XXI.';
          const rewrittenHtml = rawHtml
            .replace(/<title>[\s\S]*?<\/title>/i, `<title>${qcTitle}</title>`)
            .replace(
              /<meta\s+property=["']og:title["'][^>]*>/i,
              `<meta property="og:title" content="${qcTitle}" />`
            )
            .replace(
              /<meta\s+name=["']description["'][^>]*>/i,
              `<meta name="description" content="${qcDesc}" />`
            )
            .replace(
              /<meta\s+property=["']og:description["'][^>]*>/i,
              `<meta property="og:description" content="${qcDesc}" />`
            );

          return new Response(rewrittenHtml, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store, no-cache, must-revalidate',
            },
          });
        }
      } catch {
        // fallback to normal asset fetch
      }
    }

    // Serve static frontend assets (./dist)
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
