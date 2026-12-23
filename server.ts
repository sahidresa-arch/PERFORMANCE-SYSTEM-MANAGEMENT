import express from 'express';
import fs from 'fs';
import path from 'path';

// Prevent transient stream/socket or Vite pre-warm errors from crashing the server process
process.on('uncaughtException', (err) => {
  console.warn('[Server Warning] Caught uncaughtException:', err?.message || err);
});

process.on('unhandledRejection', (reason: any) => {
  console.warn('[Server Warning] Caught unhandledRejection:', reason?.message || reason);
});

const rawEnvPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT);
const PORT =
  process.env.NODE_ENV === 'production' &&
  rawEnvPort > 0 &&
  rawEnvPort !== nginxPort
    ? rawEnvPort
    : Number(process.env.DEFAULT_APP_PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'cinema_xxi_sync_store.json');

interface SyncStoreData {
  cinema_sales: Record<string, any>;
  cinema_occupancy: Record<string, any>;
  cinema_config: Record<string, any>;
}

const syncStore: SyncStoreData = {
  cinema_sales: {},
  cinema_occupancy: {},
  cinema_config: {},
};

// Load persistent store from disk on startup
function loadStoreFromDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (parsed.cinema_sales && typeof parsed.cinema_sales === 'object') {
          syncStore.cinema_sales = parsed.cinema_sales;
        }
        if (parsed.cinema_occupancy && typeof parsed.cinema_occupancy === 'object') {
          syncStore.cinema_occupancy = parsed.cinema_occupancy;
        }
        if (parsed.cinema_config && typeof parsed.cinema_config === 'object') {
          syncStore.cinema_config = parsed.cinema_config;
        }
      }
    }
  } catch (err) {
    console.warn('Internal Sync Store load warning:', err);
  }
}

let saveDiskTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveStoreToDisk(): void {
  if (saveDiskTimer) clearTimeout(saveDiskTimer);
  saveDiskTimer = setTimeout(() => {
    saveDiskTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STORE_FILE, JSON.stringify(syncStore), 'utf-8');
    } catch (err) {
      console.warn('Internal Sync Store save warning:', err);
    }
  }, 600);
}

loadStoreFromDisk();

// Smart Additive Merge for Array-based Sync Rows so Device A and Device B never overwrite each other's records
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
  '__SYSTEM_SYNC_TOILET_DAMAGE_HISTORY__',
]);

const MERGE_BY_OUTLET_DATE_ROWS = new Set([
  '__SYSTEM_SYNC_DAILY_SALES__',
  '__SYSTEM_SYNC_DAILY_SALES_DELTA__',
  '__SYSTEM_SYNC_ADMINISTRATION__',
]);

function isNewerOrEqualIso(nextIso: any, prevIso: any): boolean {
  if (!prevIso) return true;
  if (!nextIso) return false;
  const a = String(nextIso);
  const b = String(prevIso);
  if (a.length === b.length && a.includes('T')) {
    return a >= b;
  }
  const tA = Date.parse(a);
  const tB = Date.parse(b);
  if (!Number.isNaN(tA) && !Number.isNaN(tB)) {
    return tA >= tB;
  }
  return a >= b;
}

function sortAndBoundInspectionShows(shows: any[], isDelta: boolean): any[] {
  if (!Array.isArray(shows) || shows.length <= 1) return shows || [];
  let list = shows;
  if (isDelta) {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const recentOnly = list.filter((s) => s && (!s.date || String(s.date) >= threeDaysAgo));
    if (recentOnly.length > 0) {
      list = recentOnly;
    }
  }
  list.sort((a, b) => {
    const dA = String(a?.date || '');
    const dB = String(b?.date || '');
    if (dA !== dB) return dA < dB ? -1 : 1;
    const uA = String(a?.updatedAt || '');
    const uB = String(b?.updatedAt || '');
    if (uA !== uB) return uA < uB ? -1 : 1;
    return 0;
  });
  if (isDelta && list.length > 2600) {
    return list.slice(-2600);
  }
  if (!isDelta && list.length > 8000) {
    return list.slice(-8000);
  }
  return list;
}

function smartMergeSalesRow(existingRow: any, incomingRow: any): any {
  if (!existingRow || !Array.isArray(existingRow.shows) || !Array.isArray(incomingRow.shows)) {
    return incomingRow;
  }

  const rowId = String(incomingRow.id || '');
  const bestUpdatedAt = isNewerOrEqualIso(incomingRow.updated_at, existingRow.updated_at)
    ? incomingRow.updated_at
    : existingRow.updated_at;

  const isPerDateInspRow =
    rowId.startsWith('__INSP_DATE_') || rowId.startsWith('__INSP_CLOUD_BACKUP_');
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
    const isToiletAssetsRow = rowId === '__SYSTEM_SYNC_TOILET_ASSETS__';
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
        if (isToiletAssetsRow && prev) {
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
        const incomingItemTs = item.updatedAt || incomingRow.updated_at;
        if (!prev) {
          mergedMap.set(key, item);
        } else if (isNewerOrEqualIso(incomingItemTs, prev.updatedAt)) {
          mergedMap.set(key, item);
        }
      }
    }
    let finalShows = Array.from(mergedMap.values());
    if (rowId === '__SYSTEM_SYNC_INSPECTIONS__' || rowId === '__SYSTEM_SYNC_INSPECTIONS_DELTA__') {
      finalShows = sortAndBoundInspectionShows(finalShows, rowId.endsWith('_DELTA__'));
    } else if (rowId.endsWith('_DELTA__') && finalShows.length > 180) {
      finalShows = finalShows.slice(-180);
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
        if (!prev) {
          mergedMap.set(key, item);
        } else if (isNewerOrEqualIso(item.updatedAt, prev.updatedAt)) {
          mergedMap.set(key, item);
        }
      } else if (item && item.id) {
        mergedMap.set(String(item.id), item);
      }
    }
    let finalShows = Array.from(mergedMap.values());
    if (rowId.endsWith('_DELTA__')) {
      finalShows.sort((a, b) => {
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

const LIVE_WORKER_ENDPOINTS = [
  'https://performance-system-management.bdv3.workers.dev/api/sync/query',
];

const workerEndpointBackoffUntil = new Map<string, number>();
const targetedLikePullAt = new Map<string, number>();
let lastLiveBridgePullAt = 0;
let isLiveBridgePulling = false;

async function pullSalesLikeFromLiveWorkers(prefixPattern: string): Promise<void> {
  const now = Date.now();
  const lastAt = targetedLikePullAt.get(prefixPattern) || 0;
  if (now - lastAt < 60000) return;
  targetedLikePullAt.set(prefixPattern, now);

  const activeEndpoints = LIVE_WORKER_ENDPOINTS.filter(
    (ep) => now >= (workerEndpointBackoffUntil.get(ep) || 0)
  );
  if (activeEndpoints.length === 0) return;

  let changed = false;
  for (const endpoint of activeEndpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table: 'cinema_sales',
          columns: '*',
          likeFilter: { col: 'id', pattern: prefixPattern },
        }),
        signal: AbortSignal.timeout(6000),
      });
      const ct = resp.headers.get('content-type') || '';
      if (resp.status === 429 || !ct.includes('application/json')) {
        workerEndpointBackoffUntil.set(endpoint, Date.now() + 30 * 60 * 1000);
        continue;
      }
      if (resp.status >= 500) {
        workerEndpointBackoffUntil.set(endpoint, Date.now() + 60000);
        continue;
      }
      if (!resp.ok || !(resp.headers.get('content-type') || '').includes('application/json')) {
        continue;
      }
      const json: any = await resp.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      for (const incRow of rows) {
        if (!incRow || !incRow.id) continue;
        const id = String(incRow.id);
        const existing = syncStore.cinema_sales[id];
        if (!existing) {
          syncStore.cinema_sales[id] = incRow;
          changed = true;
        } else {
          const prevLen = Array.isArray(existing.shows) ? existing.shows.length : 0;
          const prevTs = existing.updated_at;
          const merged = isNewerOrEqualIso(incRow.updated_at, existing.updated_at)
            ? smartMergeSalesRow(existing, incRow)
            : smartMergeSalesRow(incRow, existing);
          syncStore.cinema_sales[id] = merged;
          const nextLen = Array.isArray(merged?.shows) ? merged.shows.length : 0;
          if (nextLen !== prevLen || merged?.updated_at !== prevTs) {
            changed = true;
          }
        }
      }
      break;
    } catch {
      // try next fallback endpoint
    }
  }

  if (changed) {
    scheduleSaveStoreToDisk();
  }
}

async function hydrateStoreFromLiveWorkers(force = false): Promise<void> {
  const now = Date.now();
  const hasCachedData =
    Object.keys(syncStore.cinema_sales).length > 0 ||
    Object.keys(syncStore.cinema_occupancy).length > 0;
  const bridgeCooldownMs = hasCachedData ? 600000 : 180000;
  if (isLiveBridgePulling || (!force && now - lastLiveBridgePullAt < bridgeCooldownMs)) {
    return;
  }
  isLiveBridgePulling = true;
  lastLiveBridgePullAt = now;

  try {
    let changed = false;

    for (const endpoint of LIVE_WORKER_ENDPOINTS) {
      if (Date.now() < (workerEndpointBackoffUntil.get(endpoint) || 0)) {
        continue;
      }
      try {
        const [salesResp, occResp] = await Promise.all([
          fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ table: 'cinema_sales', columns: '*' }),
            signal: AbortSignal.timeout(15000),
          }),
          fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ table: 'cinema_occupancy', columns: '*' }),
            signal: AbortSignal.timeout(15000),
          }),
        ]);

        const salesCt = salesResp.headers.get('content-type') || '';
        const occCt = occResp.headers.get('content-type') || '';
        if (
          salesResp.status === 429 ||
          occResp.status === 429 ||
          !salesCt.includes('application/json') ||
          !occCt.includes('application/json')
        ) {
          workerEndpointBackoffUntil.set(endpoint, Date.now() + 30 * 60 * 1000);
        } else if (salesResp.status >= 500 || occResp.status >= 500) {
          workerEndpointBackoffUntil.set(endpoint, Date.now() + 60000);
        }

        if (salesResp.ok) {
          const salesJson: any = await salesResp.json();
          const rows = Array.isArray(salesJson?.data) ? salesJson.data : [];
          for (const incRow of rows) {
            if (!incRow || !incRow.id) continue;
            const id = String(incRow.id);
            const existing = syncStore.cinema_sales[id];
            if (!existing) {
              syncStore.cinema_sales[id] = incRow;
              changed = true;
            } else {
              if (
                existing.updated_at &&
                incRow.updated_at &&
                existing.updated_at === incRow.updated_at &&
                Array.isArray(existing.shows) &&
                Array.isArray(incRow.shows) &&
                existing.shows.length === incRow.shows.length
              ) {
                continue;
              }
              const prevLen = Array.isArray(existing.shows) ? existing.shows.length : 0;
              const prevTs = existing.updated_at;
              if (isNewerOrEqualIso(incRow.updated_at, existing.updated_at)) {
                syncStore.cinema_sales[id] = smartMergeSalesRow(existing, incRow);
              } else {
                syncStore.cinema_sales[id] = smartMergeSalesRow(incRow, existing);
              }
              const nextRow = syncStore.cinema_sales[id];
              const nextLen = Array.isArray(nextRow?.shows) ? nextRow.shows.length : 0;
              if (nextLen !== prevLen || nextRow?.updated_at !== prevTs) {
                changed = true;
              }
            }
          }
          // Cross-merge DELTA into Master so no show or daily sale in DELTA is ever missing in Master
          const deltaInsp = syncStore.cinema_sales['__SYSTEM_SYNC_INSPECTIONS_DELTA__'];
          const masterInsp = syncStore.cinema_sales['__SYSTEM_SYNC_INSPECTIONS__'];
          if (deltaInsp && Array.isArray(deltaInsp.shows) && deltaInsp.shows.length > 0 && masterInsp) {
            const prevMasterLen = Array.isArray(masterInsp.shows) ? masterInsp.shows.length : 0;
            syncStore.cinema_sales['__SYSTEM_SYNC_INSPECTIONS__'] = smartMergeSalesRow(masterInsp, {
              ...masterInsp,
              id: '__SYSTEM_SYNC_INSPECTIONS__',
              shows: deltaInsp.shows,
              updated_at: isNewerOrEqualIso(deltaInsp.updated_at, masterInsp.updated_at)
                ? deltaInsp.updated_at
                : masterInsp.updated_at,
            });
            if ((syncStore.cinema_sales['__SYSTEM_SYNC_INSPECTIONS__']?.shows?.length || 0) !== prevMasterLen) {
              changed = true;
            }
          }

          const deltaSales = syncStore.cinema_sales['__SYSTEM_SYNC_DAILY_SALES_DELTA__'];
          const masterSales = syncStore.cinema_sales['__SYSTEM_SYNC_DAILY_SALES__'];
          if (deltaSales && Array.isArray(deltaSales.shows) && deltaSales.shows.length > 0 && masterSales) {
            const prevSalesTs = masterSales.updated_at;
            const prevSalesLen = Array.isArray(masterSales.shows) ? masterSales.shows.length : 0;
            syncStore.cinema_sales['__SYSTEM_SYNC_DAILY_SALES__'] = smartMergeSalesRow(masterSales, {
              ...masterSales,
              id: '__SYSTEM_SYNC_DAILY_SALES__',
              shows: deltaSales.shows,
              updated_at: isNewerOrEqualIso(deltaSales.updated_at, masterSales.updated_at)
                ? deltaSales.updated_at
                : masterSales.updated_at,
            });
            const nextMasterSales = syncStore.cinema_sales['__SYSTEM_SYNC_DAILY_SALES__'];
            if (
              (nextMasterSales?.shows?.length || 0) !== prevSalesLen ||
              nextMasterSales?.updated_at !== prevSalesTs
            ) {
              changed = true;
            }
          }
        }

        if (occResp.ok) {
          const occJson: any = await occResp.json();
          const occRows = Array.isArray(occJson?.data) ? occJson.data : [];
          for (const incRow of occRows) {
            if (!incRow || !incRow.id) continue;
            const incHasRows = Array.isArray(incRow.rows) && incRow.rows.length > 0;
            if (!incHasRows) continue;
            const id = String(incRow.id);
            const existing = syncStore.cinema_occupancy[id];
            const existingHasRows = existing && Array.isArray(existing.rows) && existing.rows.length > 0;
            if (!existing || !existingHasRows) {
              syncStore.cinema_occupancy[id] = incRow;
              changed = true;
            } else if (
              existing.updated_at !== incRow.updated_at &&
              isNewerOrEqualIso(incRow.updated_at, existing.updated_at)
            ) {
              syncStore.cinema_occupancy[id] = incRow;
              changed = true;
            }
          }
        }
        if (salesResp.ok || occResp.ok) {
          break;
        }
      } catch {
        // ignore transient fetch errors
      }
    }

    if (changed) {
      scheduleSaveStoreToDisk();
    }
  } finally {
    isLiveBridgePulling = false;
  }
}

async function pullSpecificSalesRowsFromLiveWorkers(rowIds: string[]): Promise<{
  rows: any[];
  workerHits: number;
  changed: boolean;
}> {
  const uniqueIds = Array.from(new Set(rowIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { rows: [], workerHits: 0, changed: false };
  }

  let changed = false;
  let workerHits = 0;

  const activeEndpoints = LIVE_WORKER_ENDPOINTS.filter(
    (endpoint) => Date.now() >= (workerEndpointBackoffUntil.get(endpoint) || 0)
  );
  for (const endpoint of activeEndpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table: 'cinema_sales',
          columns: 'id,outlet_id,date,shows,updated_at',
          inFilter: { col: 'id', vals: uniqueIds },
        }),
        signal: AbortSignal.timeout(5500),
      });
      const ct = resp.headers.get('content-type') || '';
      if (resp.status === 429 || !ct.includes('application/json')) {
        workerEndpointBackoffUntil.set(endpoint, Date.now() + 30 * 60 * 1000);
        continue;
      }
      if (!resp.ok) continue;
      const json: any = await resp.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      if (rows.length > 0) workerHits += 1;
      for (const incRow of rows) {
        if (!incRow || !incRow.id) continue;
        const id = String(incRow.id);
        const existing = syncStore.cinema_sales[id];
        if (!existing) {
          syncStore.cinema_sales[id] = incRow;
          changed = true;
        } else {
          const prevSerializedLen = Array.isArray(existing.shows) ? existing.shows.length : 0;
          const prevTs = existing.updated_at;
          const merged = isNewerOrEqualIso(incRow.updated_at, existing.updated_at)
            ? smartMergeSalesRow(existing, incRow)
            : smartMergeSalesRow(incRow, existing);
          syncStore.cinema_sales[id] = merged;
          const nextLen = Array.isArray(merged?.shows) ? merged.shows.length : 0;
          if (
            nextLen !== prevSerializedLen ||
            merged?.updated_at !== prevTs ||
            JSON.stringify(merged?.shows || []) !== JSON.stringify(existing.shows || [])
          ) {
            changed = true;
          }
        }
      }
      break;
    } catch {
      // try next endpoint
    }
  }

  if (changed) {
    scheduleSaveStoreToDisk();
    broadcastSseEvent({
      type: 'SYNC_UPDATE',
      table: 'cinema_sales',
      ids: uniqueIds,
      clientId: 'live-bridge',
      ts: new Date().toISOString(),
    });
  }

  const mergedRows = uniqueIds
    .map((id) => syncStore.cinema_sales[id])
    .filter(Boolean);

  return { rows: mergedRows, workerHits, changed };
}

const hasInitialDiskStore =
  Object.keys(syncStore.cinema_sales).length > 0 ||
  Object.keys(syncStore.cinema_occupancy).length > 0;
if (!hasInitialDiskStore) {
  hydrateStoreFromLiveWorkers(true).catch(() => {});
}

// Active SSE Clients for Real-Time Cross-Device Broadcast
const sseClients = new Set<express.Response>();

function broadcastSseEvent(eventPayload: any): void {
  const dataStr = `data: ${JSON.stringify(eventPayload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(dataStr);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // 1. Health & Status Endpoint
  app.get('/api/sync/status', (_req, res) => {
    res.json({
      online: true,
      engine: 'Internal Server Sync Engine + Hybrid Offline-First',
      connectedDevices: sseClients.size,
      salesKeys: Object.keys(syncStore.cinema_sales).length,
      occupancyKeys: Object.keys(syncStore.cinema_occupancy).length,
      timestamp: new Date().toISOString(),
    });
  });

  // 1b. Runtime Google Maps Platform config endpoint
  app.get('/api/maps-config', (_req, res) => {
    res.json({
      apiKey: process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '',
    });
  });

  // 1c. Server-side Places API (New) proxy for rich Google Maps Place card + reviews + photo
  app.get('/api/maps-place', async (req, res) => {
    const query = String(req.query.q || '').trim();
    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    if (!query) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }
    if (!apiKey) {
      res.status(503).json({ error: 'Maps API key not configured' });
      return;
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
        signal: AbortSignal.timeout(8000),
      });

      const payload: any = await upstream.json();
      if (!upstream.ok) {
        const errStatus = payload?.error?.status || '';
        res.status(upstream.status).json({
          error: payload?.error?.message || 'Places API request failed',
          status: errStatus,
          quotaExceeded: upstream.status === 429 || errStatus === 'RESOURCE_EXHAUSTED',
        });
        return;
      }

      const p = payload?.places?.[0];
      if (!p) {
        res.json({ place: null });
        return;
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

      res.json({
        place: {
          id: p.id,
          displayName: p.displayName?.text || query,
          formattedAddress: p.formattedAddress || '',
          location: p.location
            ? { lat: Number(p.location.latitude), lng: Number(p.location.longitude) }
            : null,
          rating: typeof p.rating === 'number' ? p.rating : undefined,
          userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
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
          photoUrl: photoName ? `/api/maps-place-photo?name=${encodeURIComponent(photoName)}` : undefined,
          reviews,
        },
      });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to query Places API' });
    }
  });

  app.get('/api/maps-place-photo', async (req, res) => {
    const name = String(req.query.name || '').trim();
    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    if (!name || !name.startsWith('places/') || !apiKey) {
      res.status(400).end();
      return;
    }
    try {
      const mediaUrl = `https://places.googleapis.com/v1/${name}/media?maxWidthPx=800&key=${encodeURIComponent(apiKey)}`;
      const upstream = await fetch(mediaUrl, { signal: AbortSignal.timeout(8000) });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // 2. Real-Time SSE Stream Endpoint for Instant Device-to-Device Sync (< 50ms)
  app.get('/api/sync/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const cleanup = () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    };

    req.on('close', cleanup);
    req.on('error', cleanup);
    res.on('error', cleanup);

    try {
      res.write(`data: ${JSON.stringify({ type: 'CONNECTED', ts: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
    } catch {
      cleanup();
      return;
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        cleanup();
      }
    }, 25000);
  });

  // 3. Upsert Endpoint (Supports single object or array of records)
  app.post('/api/sync/upsert', (req, res) => {
    try {
      const { table, records, clientId, seedMode, returnFull } = req.body || {};
      if (!table || !records) {
        res.status(400).json({ error: 'Missing table or records' });
        return;
      }

      const targetTable =
        table === 'cinema_occupancy'
          ? syncStore.cinema_occupancy
          : table === 'cinema_config'
          ? syncStore.cinema_config
          : syncStore.cinema_sales;

      const list = Array.isArray(records) ? records : [records];
      const nowIso = new Date().toISOString();
      const updatedRows: any[] = [];
      const responseMeta: any[] = [];

      for (const item of list) {
        if (!item || !item.id) continue;
        const id = String(item.id);
        const existing = targetTable[id];

        // In startup seedMode, do not overwrite non-mergeable master rows if they already exist on server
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

          // Atomic Server-Side Cross-Merge: whenever DELTA or __INSP_DATE_ is upserted, immediately merge into Master (and _DELTA__)
          if ((id === '__SYSTEM_SYNC_INSPECTIONS_DELTA__' || id.startsWith('__INSP_DATE_')) && Array.isArray(normalized.shows)) {
            const syncTargets = id.startsWith('__INSP_DATE_')
              ? ['__SYSTEM_SYNC_INSPECTIONS__', '__SYSTEM_SYNC_INSPECTIONS_DELTA__']
              : ['__SYSTEM_SYNC_INSPECTIONS__'];
            for (const masterId of syncTargets) {
              const existingMaster = targetTable[masterId] || {
                id: masterId,
                outlet_id: '__SYSTEM_SYNC__',
                date: '2026-01-01',
                shows: [],
                updated_at: normalized.updated_at,
              };
              targetTable[masterId] = smartMergeSalesRow(existingMaster, {
                ...existingMaster,
                id: masterId,
                shows: normalized.shows,
                updated_at: normalized.updated_at,
              });
              updatedRows.push(targetTable[masterId]);
            }
          } else if (id === '__SYSTEM_SYNC_DAILY_SALES_DELTA__' && Array.isArray(normalized.shows)) {
            const masterId = '__SYSTEM_SYNC_DAILY_SALES__';
            const existingMaster = targetTable[masterId] || {
              id: masterId,
              outlet_id: '__SYSTEM_SYNC__',
              date: '2026-01-01',
              shows: [],
              updated_at: normalized.updated_at,
            };
            targetTable[masterId] = smartMergeSalesRow(existingMaster, {
              ...existingMaster,
              id: masterId,
              shows: normalized.shows,
              updated_at: normalized.updated_at,
            });
            updatedRows.push(targetTable[masterId]);
          }
        } else if (table === 'cinema_occupancy') {
          const incHasRows = Array.isArray(normalized.rows) && normalized.rows.length > 0;
          const existingHasRows = existing && Array.isArray(existing.rows) && existing.rows.length > 0;
          if (!incHasRows && existingHasRows) {
            targetTable[id] = existing;
          } else if (incHasRows) {
            targetTable[id] = normalized;
          } else {
            continue;
          }
        } else {
          targetTable[id] = normalized;
        }
        const savedRow = targetTable[id];
        if (!savedRow) continue;
        updatedRows.push(savedRow);
        responseMeta.push(
          returnFull || table === 'cinema_occupancy'
            ? savedRow
            : {
                id: savedRow.id,
                outlet_id: savedRow.outlet_id,
                date: savedRow.date,
                updated_at: savedRow.updated_at,
                count: Array.isArray(savedRow.shows)
                  ? savedRow.shows.length
                  : Array.isArray(savedRow.rows)
                  ? savedRow.rows.length
                  : 1,
              }
        );
      }

      scheduleSaveStoreToDisk();

      // Broadcast to all connected devices immediately
      for (const row of updatedRows) {
        const rowIdStr = String(row.id || '');
        const includeShowsPayload =
          table === 'cinema_sales' &&
          Array.isArray(row.shows) &&
          (rowIdStr.startsWith('__INSP_DATE_') ||
            rowIdStr === '__SYSTEM_SYNC_INSPECTIONS_DELTA__' ||
            rowIdStr === '__SYSTEM_SYNC_TOILET_ASSETS__');
        broadcastSseEvent({
          type: 'ROW_UPDATED',
          table,
          id: row.id,
          updated_at: row.updated_at,
          outlet_id: row.outlet_id,
          date: row.date,
          rows: table === 'cinema_occupancy' ? row.rows : undefined,
          shows: includeShowsPayload ? row.shows : undefined,
          clientId: clientId || null,
        });
      }

      res.json({ data: responseMeta, error: null });
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err?.message || 'Internal Server Error' } });
    }
  });

  // 3b. Force Immediate Hydration from Live Workers (fast targeted pull by default)
  app.post('/api/sync/pull-live', async (req, res) => {
    try {
      const reqBody = req.body || {};
      const runFull = reqBody.full === true;
      const requestedIds: string[] =
        Array.isArray(reqBody.ids) && reqBody.ids.length > 0
          ? reqBody.ids.map((x: any) => String(x))
          : [
              '__SYSTEM_SYNC_MAINTENANCE__',
              '__SYSTEM_SYNC_OUTLETS__',
              '__SYSTEM_SYNC_AREAS__',
            ];

      let workerHits = 0;
      let returnedRows: any[] = [];

      if (runFull) {
        await hydrateStoreFromLiveWorkers(true);
        returnedRows = requestedIds
          .map((id) => syncStore.cinema_sales[id])
          .filter(Boolean);
      } else {
        const pullRes = await pullSpecificSalesRowsFromLiveWorkers(requestedIds);
        workerHits = pullRes.workerHits;
        returnedRows = pullRes.rows;
      }

      const maintRow = syncStore.cinema_sales['__SYSTEM_SYNC_MAINTENANCE__'];
      const shows: any[] = Array.isArray(maintRow?.shows) ? maintRow.shows : [];
      const aparOutlets = new Set(
        shows
          .filter(
            (x) =>
              x &&
              x.category === 'apar' &&
              x.months &&
              Object.values(x.months).some(
                (m: any) => m && (m.customExpiryDate || m.quantity || m.aparBrand)
              )
          )
          .map((x) => x.outletId)
      );
      res.json({
        ok: true,
        updated_at: maintRow?.updated_at || null,
        maintenanceCount: shows.length,
        aparOutletCount: aparOutlets.size,
        workerHits,
        rows: returnedRows,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Pull live error' });
    }
  });

  // 4. Query Endpoint (Supports eq, inList, like, maybeSingle, single, head)
  app.post('/api/sync/query', async (req, res) => {
    try {
      const { table, columns, eqFilters, inFilter, likeFilter, singleMode, headOnly } = req.body || {};
      if (Object.keys(syncStore.cinema_sales).length === 0) {
        await hydrateStoreFromLiveWorkers(false);
      } else if (
        table === 'cinema_sales' &&
        likeFilter?.col === 'id' &&
        typeof likeFilter?.pattern === 'string' &&
        (likeFilter.pattern.startsWith('__INSP_DATE_') ||
          likeFilter.pattern.startsWith('__INSP_CLOUD_BACKUP_'))
      ) {
        await Promise.race([
          pullSalesLikeFromLiveWorkers(likeFilter.pattern),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      } else {
        hydrateStoreFromLiveWorkers(false).catch(() => {});
      }
      const targetTable =
        table === 'cinema_occupancy'
          ? syncStore.cinema_occupancy
          : table === 'cinema_config'
          ? syncStore.cinema_config
          : syncStore.cinema_sales;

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
        res.json({ data: null, count: rows.length, error: null });
        return;
      }

      // Project only requested columns if specified (e.g., 'id, updated_at' to keep metadata check ~400 bytes)
      const colStr = typeof columns === 'string' ? columns.trim() : '*';
      if (colStr && colStr !== '*') {
        const wantedCols = colStr.split(',').map((c) => c.trim()).filter(Boolean);
        rows = rows.map((r) => {
          const projected: Record<string, any> = {};
          for (const c of wantedCols) {
            if (r && c in r) projected[c] = r[c];
          }
          return projected;
        });
      }

      if (singleMode === 'maybeSingle') {
        res.json({ data: rows[0] || null, error: null });
        return;
      }

      if (singleMode === 'single') {
        if (rows.length === 0) {
          res.json({ data: null, error: { code: 'PGRST116', message: 'No rows found' } });
          return;
        }
        res.json({ data: rows[0], error: null });
        return;
      }

      res.json({ data: rows, error: null });
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err?.message || 'Query error' } });
    }
  });

  // 5. IoT Telemetry Ingestion & Readings Endpoints (ESP32 Hardware & Web)
  app.post('/api/iot/telemetry', (req, res) => {
    try {
      const body = req.body || {};
      const rawDeviceId = String(body.deviceId || body.device_id || '').trim().toUpperCase();
      const tempVal = Number(body.temperature ?? body.temp);
      if (!rawDeviceId || Number.isNaN(tempVal)) {
        res.status(400).json({ ok: false, error: 'deviceId dan temperature (angka) wajib diisi.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const rowId = '__SYSTEM_SYNC_IOT_MONITORING__';
      const existingRow = syncStore.cinema_sales[rowId] || {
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

      syncStore.cinema_sales[rowId] = {
        id: rowId,
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        shows,
        updated_at: nowIso,
      };

      scheduleSaveStoreToDisk();
      broadcastSseEvent({
        type: 'ROW_UPDATED',
        table: 'cinema_sales',
        id: rowId,
        updated_at: nowIso,
        outlet_id: '__SYSTEM_SYNC__',
        date: '2026-01-01',
        clientId: null,
      });

      res.json({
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
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'IoT telemetry error' });
    }
  });

  app.get('/api/iot/readings', (_req, res) => {
    const row = syncStore.cinema_sales['__SYSTEM_SYNC_IOT_MONITORING__'];
    const shows: any[] = Array.isArray(row?.shows) ? row.shows : [];
    const devices = shows
      .filter((s) => s && s.recordType === 'device' && s.payload && !s.payload.deleted)
      .map((s) => s.payload);
    const readings = shows
      .filter((s) => s && s.recordType === 'history' && Array.isArray(s.readings))
      .flatMap((s) => s.readings)
      .sort((a: any, b: any) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')));
    res.json({ ok: true, devices, readings, updatedAt: row?.updated_at || null });
  });

  // 6. Google Drive Webhook Proxy for 16-Point Toilet Inspection Photos (Single Central Drive)
  const DRIVE_CONFIG_KEY = '__GOOGLE_DRIVE_CONFIG__';
  const DEFAULT_DRIVE_ROOT_FOLDER = 'Inspeksi Toilet XXI';

  const validateGoogleAppsScriptUrl = (rawUrl: string): { valid: boolean; cleanUrl: string; error?: string } => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { valid: false, cleanUrl: '', error: 'URL Web App Google Apps Script wajib diisi.' };
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        return { valid: false, cleanUrl: '', error: 'URL harus menggunakan HTTPS.' };
      }
      if (parsed.hostname !== 'script.google.com') {
        return {
          valid: false,
          cleanUrl: '',
          error: 'URL tidak valid. Harus berasal dari domain script.google.com.',
        };
      }
      if (!parsed.pathname.startsWith('/macros/s/') || !parsed.pathname.endsWith('/exec')) {
        return {
          valid: false,
          cleanUrl: '',
          error: 'Format URL harus Web App deployment (/macros/s/.../exec).',
        };
      }
      return { valid: true, cleanUrl: parsed.toString() };
    } catch {
      return { valid: false, cleanUrl: '', error: 'Format URL tidak valid.' };
    }
  };

  const maskWebhookUrl = (urlStr: string): string => {
    if (!urlStr) return '';
    if (urlStr.length <= 42) return urlStr;
    return `${urlStr.slice(0, 34)}...${urlStr.slice(-10)}`;
  };

  const getActiveDriveConfig = () => {
    const envUrl = String(process.env.GOOGLE_DRIVE_WEBHOOK_URL || '').trim();
    const envFolder = String(process.env.GOOGLE_DRIVE_ROOT_FOLDER || '').trim();
    const stored = syncStore.cinema_config[DRIVE_CONFIG_KEY];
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

  app.get('/api/drive/config', (req, res) => {
    const cfg = getActiveDriveConfig();
    const isAdminReq = String(req.headers['x-user-role'] || '').toLowerCase() === 'admin';
    res.json({
      configured: Boolean(cfg.webhookUrl),
      rootFolder: cfg.rootFolder,
      source: cfg.source,
      updatedAt: cfg.updatedAt,
      updatedBy: cfg.updatedBy,
      webhookUrlMasked: cfg.webhookUrl ? maskWebhookUrl(cfg.webhookUrl) : '',
      ...(isAdminReq ? { webhookUrl: cfg.webhookUrl } : {}),
    });
  });

  app.post('/api/drive/config', (req, res) => {
    const isAdminReq = String(req.headers['x-user-role'] || '').toLowerCase() === 'admin';
    if (!isAdminReq) {
      res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengubah konfigurasi Google Drive.' });
      return;
    }
    const rawUrl = String(req.body?.webhookUrl || '').trim();
    const rawFolder = String(req.body?.rootFolder || DEFAULT_DRIVE_ROOT_FOLDER)
      .replace(/[\\/:*?"<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    const updatedBy = String(req.body?.updatedBy || 'Admin').slice(0, 80);

    if (rawUrl) {
      const check = validateGoogleAppsScriptUrl(rawUrl);
      if (!check.valid) {
        res.status(400).json({ ok: false, error: check.error });
        return;
      }
      const nowIso = new Date().toISOString();
      syncStore.cinema_config[DRIVE_CONFIG_KEY] = {
        id: DRIVE_CONFIG_KEY,
        webhookUrl: check.cleanUrl,
        rootFolder: rawFolder || DEFAULT_DRIVE_ROOT_FOLDER,
        updatedAt: nowIso,
        updatedBy,
      };
      scheduleSaveStoreToDisk();
      res.json({
        ok: true,
        configured: true,
        rootFolder: rawFolder || DEFAULT_DRIVE_ROOT_FOLDER,
        webhookUrlMasked: maskWebhookUrl(check.cleanUrl),
        updatedAt: nowIso,
      });
      return;
    }

    delete syncStore.cinema_config[DRIVE_CONFIG_KEY];
    scheduleSaveStoreToDisk();
    const fallback = getActiveDriveConfig();
    res.json({
      ok: true,
      configured: Boolean(fallback.webhookUrl),
      rootFolder: fallback.rootFolder,
      webhookUrlMasked: fallback.webhookUrl ? maskWebhookUrl(fallback.webhookUrl) : '',
    });
  });

  app.post('/api/drive/test', async (req, res) => {
    const isAdminReq = String(req.headers['x-user-role'] || '').toLowerCase() === 'admin';
    if (!isAdminReq) {
      res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengetes koneksi Google Drive.' });
      return;
    }
    const cfg = getActiveDriveConfig();
    const candidateUrl = String(req.body?.webhookUrl || cfg.webhookUrl || '').trim();
    const check = validateGoogleAppsScriptUrl(candidateUrl);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const rootFolder =
      String(req.body?.rootFolder || cfg.rootFolder || DEFAULT_DRIVE_ROOT_FOLDER)
        .replace(/[\\/:*?"<>|]/g, ' ')
        .trim() || DEFAULT_DRIVE_ROOT_FOLDER;

    try {
      const upstream = await fetch(check.cleanUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'test',
          rootFolder,
        }),
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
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
          const finalUrl = String(upstream.url || '');
          const lowerText = text.toLowerCase();
          if (
            upstream.status === 401 ||
            upstream.status === 403 ||
            finalUrl.includes('accounts.google.com') ||
            lowerText.includes('servicelogin') ||
            lowerText.includes('accounts.google.com')
          ) {
            diagError =
              `Akses Apps Script ditolak (HTTP ${upstream.status}) karena masih meminta login Google! Di script.google.com, klik Deploy -> Manage deployments -> ubah "Who has access" menjadi "Anyone" (Siapa saja), lalu pilih "New version" & Deploy ulang.`;
          } else if (lowerText.includes('script function not found: dopost')) {
            diagError =
              'Kode doPost belum ditemukan di Google Apps Script Anda. Pastikan Code.gs sudah di-paste, di-Save (Ctrl+S), lalu Deploy -> New deployment.';
          } else if (lowerText.includes('<!doctype') || lowerText.includes('<html')) {
            diagError = `Google Apps Script mengembalikan halaman HTML (HTTP ${upstream.status}), bukan JSON. Pastikan URL diakhiri /exec, kode Code.gs sudah di-save, dan Deployment diset "Who has access: Anyone".`;
          } else {
            diagError = `Apps Script merespons HTTP ${upstream.status}, namun belum mengembalikan status OK. Pastikan deployment Web App diset "Who has access: Anyone" dan sudah di-Authorize.`;
          }
        }
        res.status(502).json({
          ok: false,
          error: diagError,
        });
        return;
      }
      res.json({
        ok: true,
        message: parsed.message || `Koneksi berhasil! Folder "${rootFolder}" siap di Google Drive.`,
        folderUrl: parsed.folderUrl || undefined,
      });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: `Gagal menghubungi Google Apps Script: ${err?.message || 'Timeout / Network error'}`,
      });
    }
  });

  app.post('/api/drive/upload-inspection-photos', async (req, res) => {
    try {
      const cfg = getActiveDriveConfig();
      if (!cfg.webhookUrl) {
        res.status(503).json({
          ok: false,
          code: 'DRIVE_NOT_CONFIGURED',
          error: 'Google Drive belum disambungkan oleh Admin. Silakan buka tombol "Setup Google Drive" terlebih dahulu.',
        });
        return;
      }

      const check = validateGoogleAppsScriptUrl(cfg.webhookUrl);
      if (!check.valid) {
        res.status(500).json({ ok: false, error: 'Konfigurasi URL Google Drive tidak valid.' });
        return;
      }

      const body = req.body || {};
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

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        res.status(400).json({ ok: false, error: 'Format tanggal tidak valid (wajib YYYY-MM-DD).' });
        return;
      }
      if (photos.length === 0 || photos.length > 16) {
        res.status(400).json({ ok: false, error: 'Jumlah foto per batch harus antara 1 sampai 16 foto.' });
        return;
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
          res.status(400).json({
            ok: false,
            error: `Data foto tidak valid atau ukuran terlalu besar untuk titik "${itemLabel}".`,
          });
          return;
        }
        cleanFiles.push({
          itemKey,
          itemLabel,
          fileName,
          mimeType,
          base64,
        });
      }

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
        signal: AbortSignal.timeout(55000),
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
            diagError = `Gagal menyimpan foto ke Google Drive (HTTP ${upstream.status}). Pastikan izin Web App Google Apps Script sudah aktif.`;
          }
        }
        res.status(502).json({
          ok: false,
          error: diagError,
        });
        return;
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

      res.json({ ok: true, results: uploaded });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: `Upload Google Drive gagal: ${err?.message || 'Timeout / koneksi bermasalah'}`,
      });
    }
  });

  app.get('/api/drive/image', async (req, res) => {
    const fileId = String(req.query.id || '').trim();
    const rawSz = String(req.query.sz || 'w1000').trim();
    const sz = rawSz === 'w400' ? 'w400' : rawSz === 'w1200' ? 'w1200' : 'w1000';
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).end();
      return;
    }

    const candidates = [
      `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${sz}`,
      `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=${sz}`,
    ];

    for (const targetUrl of candidates) {
      try {
        const upstream = await fetch(targetUrl, {
          redirect: 'follow',
          signal: AbortSignal.timeout(10000),
        });
        const contentType = upstream.headers.get('content-type') || '';
        if (upstream.ok && contentType.startsWith('image/')) {
          const buf = Buffer.from(await upstream.arrayBuffer());
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.send(buf);
          return;
        }
      } catch {
        // try next fallback host
      }
    }

    res.status(404).end();
  });

  const isQcHtmlRequest = (req: express.Request): boolean => {
    if (req.method !== 'GET') return false;
    const normPath = String(req.path || '/').toLowerCase().replace(/\/+$/, '') || '/';
    if (normPath === '/qc' || normPath.startsWith('/qc/')) return true;
    if (normPath !== '/') return false;
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || req.hostname || '')
      .trim()
      .toLowerCase()
      .split(':')[0];
    if (
      reqHost.includes('quality-inspection') ||
      reqHost.includes('qualityinspection') ||
      reqHost.includes('cinema-quality') ||
      reqHost.includes('cinemaquality') ||
      reqHost.startsWith('qc.') ||
      reqHost.startsWith('inspection.') ||
      reqHost.startsWith('quality.')
    ) {
      return true;
    }
    const q = req.query || {};
    const mode = String(q.mode || q.portal || q.view || q.app || '').trim().toLowerCase();
    return mode === 'qc' || mode === 'quality-control' || mode === 'inspection';
  };

  const rewriteQcHtmlMeta = (html: string): string => {
    const qcTitle = 'Cinema Quality Inspection';
    const qcDesc =
      'Cinema Quality Inspection — Sistem inspeksi higienitas toilet, aset studio, dan pemeliharaan outlet Cinema XXI.';
    return html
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
  };

  // Mount Vite in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vitePromise = createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    vitePromise.catch((err) => {
      console.error('[Vite Init Warning]:', err?.message || err);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        if (isQcHtmlRequest(req) && String(req.headers.accept || '').includes('text/html')) {
          const templatePath = path.join(process.cwd(), 'index.html');
          const rawTemplate = fs.readFileSync(templatePath, 'utf-8');
          const qcHtml = rewriteQcHtmlMeta(rawTemplate);
          const transformed = await vite.transformIndexHtml(req.originalUrl, qcHtml);
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(transformed);
          return;
        }
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use((req, res, next) => {
      if (isQcHtmlRequest(req)) {
        try {
          const indexFile = path.join(distPath, 'index.html');
          const rawHtml = fs.readFileSync(indexFile, 'utf-8');
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(rewriteQcHtmlMeta(rawHtml));
          return;
        } catch {
          // fallback
        }
      }
      next();
    });
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cinema XXI Internal Sync Server running on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err: any) => {
    console.error('[HTTP Server Warning]:', err?.message || err);
  });
}

startServer().catch((err) => {
  console.error('[Server Startup Warning]:', err?.message || err);
});
