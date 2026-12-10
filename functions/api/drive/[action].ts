/**
 * Cloudflare Pages Functions — Google Drive Proxy Endpoint (/api/drive/:action)
 * Menangani config, test, upload-inspection-photos, dan image secara identik dengan server.ts & worker.ts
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
  };
}

const EDGE_CACHE_URL = 'https://internal-sync.cinemaxxi.local/store-v1';
const DRIVE_CONFIG_KEY = '__GOOGLE_DRIVE_CONFIG__';
const DEFAULT_DRIVE_ROOT_FOLDER = 'Inspeksi Toilet XXI';

async function getHydratedStore(env: any): Promise<SyncStoreData> {
  const store = g.__CINEMA_XXI_EDGE_STORE__;
  const now = Date.now();
  if (store.hydrated && now - (store.lastHydratedAt || 0) < 4000) {
    return store;
  }

  try {
    const cache = (globalThis as any).caches?.default;
    if (cache) {
      const cachedResp = await cache.match(EDGE_CACHE_URL);
      if (cachedResp) {
        const raw = await cachedResp.json();
        if (raw && typeof raw === 'object') {
          if (raw.cinema_sales) Object.assign(store.cinema_sales, raw.cinema_sales);
          if (raw.cinema_occupancy) Object.assign(store.cinema_occupancy, raw.cinema_occupancy);
          if (raw.cinema_config) Object.assign(store.cinema_config, raw.cinema_config);
        }
      }
    }
  } catch {
    // ignore
  }

  if (env && env.SYNC_KV && typeof env.SYNC_KV.get === 'function') {
    try {
      const raw = await env.SYNC_KV.get('CINEMA_XXI_STORE', 'json');
      if (raw && typeof raw === 'object') {
        if (raw.cinema_sales) Object.assign(store.cinema_sales, raw.cinema_sales);
        if (raw.cinema_occupancy) Object.assign(store.cinema_occupancy, raw.cinema_occupancy);
        if (raw.cinema_config) Object.assign(store.cinema_config, raw.cinema_config);
      }
    } catch {
      // ignore
    }
  }

  store.hydrated = true;
  store.lastHydratedAt = now;
  return store;
}

async function persistEdgeStore(store: SyncStoreData, env: any, ctx: any): Promise<void> {
  const saveTask = async () => {
    const payload = JSON.stringify({
      cinema_sales: store.cinema_sales,
      cinema_occupancy: store.cinema_occupancy,
      cinema_config: store.cinema_config,
    });
    try {
      const cache = (globalThis as any).caches?.default;
      if (cache) {
        await cache.put(
          EDGE_CACHE_URL,
          new Response(payload, {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=2592000',
            },
          })
        );
      }
    } catch {
      // ignore
    }
    if (env && env.SYNC_KV && typeof env.SYNC_KV.put === 'function') {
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

function validateGasUrl(rawUrl: string) {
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
}

function maskUrl(u: string) {
  return !u ? '' : u.length <= 42 ? u : `${u.slice(0, 34)}...${u.slice(-10)}`;
}

export const onRequest = async (context: any): Promise<Response> => {
  const { request, env, params } = context;
  const action = String(params?.action || '').toLowerCase();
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
        updatedAt: nowIso,
        updatedBy,
      };
      await persistEdgeStore(store, env, context);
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
    await persistEdgeStore(store, env, context);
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
        const lowerText = text.toLowerCase();
        const diagError =
          parsed?.error ||
          (upstream.status === 401 ||
          upstream.status === 403 ||
          String(upstream.url || '').includes('accounts.google.com') ||
          lowerText.includes('servicelogin')
            ? `Akses Apps Script ditolak (HTTP ${upstream.status}) karena masih meminta login Google! Di script.google.com ubah "Who has access" menjadi "Anyone" (Siapa saja) lalu Deploy ulang.`
            : `Apps Script merespons HTTP ${upstream.status}, namun belum mengembalikan status OK.`);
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
        JSON.stringify({ ok: false, code: 'DRIVE_NOT_CONFIGURED', error: 'Google Drive belum disambungkan.' }),
        { status: 503, headers: jsonHeaders }
      );
    }
    const check = validateGasUrl(cfg.webhookUrl);
    if (!check.valid) {
      return new Response(JSON.stringify({ ok: false, error: 'URL Google Drive tidak valid.' }), {
        status: 500,
        headers: jsonHeaders,
      });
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
      return new Response(JSON.stringify({ ok: false, error: 'Data upload tidak valid.' }), {
        status: 400,
        headers: jsonHeaders,
      });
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
        return new Response(JSON.stringify({ ok: false, error: `Data foto tidak valid: ${itemLabel}` }), {
          status: 400,
          headers: jsonHeaders,
        });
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
          JSON.stringify({ ok: false, error: diagError }),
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
    const reqUrl = new URL(request.url);
    const fileId = String(reqUrl.searchParams.get('id') || '').trim();
    const rawSz = String(reqUrl.searchParams.get('sz') || 'w1000').trim();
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

  return new Response(JSON.stringify({ ok: false, error: 'Unknown drive action' }), {
    status: 404,
    headers: jsonHeaders,
  });
};
