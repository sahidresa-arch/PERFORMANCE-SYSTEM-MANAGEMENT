import {
  User,
  Area,
  Outlet,
  ToiletInspectionRecord,
  SystemConfig,
  LostAndFoundRecord,
  MaintenanceCategory,
  MaintenanceMonthEntry,
  MaintenanceScheduleRecord,
  DailyQuoteRecord,
  IotRoomType,
  IotSensorDevice,
  IotTelemetryReading,
  ToiletAssetCategoryData,
  ToiletAssetSideData,
  ToiletAssetRecord,
  ToiletChecklist,
  ToiletDamageHistoryRecord,
} from '../types';
import {
  INITIAL_AREAS,
  INITIAL_OUTLETS,
  INITIAL_USERS,
  CHECKLIST_ITEMS,
} from './constants';
import {
  APAR_EXTRA_OUTLETS,
  formatCardInspectionOutletName,
  resolveMigratedOutletId,
} from './data/aparExtraOutlets';
import { scheduleLocalVaultBackup } from './localVault';

const KEYS = {
  USER: 'cinema_xxi_current_user',
  USERS_LIST: 'cinema_xxi_users_list',
  AREAS: 'cinema_xxi_areas',
  OUTLETS: 'cinema_xxi_outlets',
  INSPECTION: 'cinema_xxi_toilet_inspections',
  CONFIG: 'cinema_xxi_config',
  LOST_FOUND: 'cinema_xxi_lost_and_found',
  MAINTENANCE: 'cinema_xxi_maintenance_records',
  DAILY_QUOTES: 'cinema_xxi_daily_quotes',
  IOT_DEVICES: 'cinema_xxi_iot_devices',
  IOT_READINGS: 'cinema_xxi_iot_readings',
  TOILET_ASSETS: 'cinema_xxi_toilet_assets',
  TOILET_DAMAGE_HISTORY: 'cinema_xxi_toilet_damage_history',
};

const RECENT_INSPECTIONS_KEY = 'cinema_xxi_recent_inspections_v2';
const PENDING_INSPECTION_SYNC_KEY = 'cinema_xxi_pending_inspection_sync_v1';
let cachedInspectionsList: ToiletInspectionRecord[] | null = null;
const sessionSavedInspectionsMap = new Map<string, ToiletInspectionRecord>();
const pendingBroadcastTimers = new Map<string, ReturnType<typeof setTimeout>>();
const crossTabBroadcastChannel: BroadcastChannel | null = (() => {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel('cinema_xxi_realtime_sync');
  } catch {
    return null;
  }
})();

if (typeof window !== 'undefined') {
  if (crossTabBroadcastChannel) {
    crossTabBroadcastChannel.onmessage = (ev) => {
      const type = ev?.data?.type;
      if (!type) return;
      if (type === 'inspection' || type === 'all-reset') {
        cachedInspectionsList = null;
      }
      if (type === 'outlets' || type === 'all-reset' || type === 'vault-restored') {
        inMemoryOutletsCache = null;
      }
      if (type === 'areas' || type === 'all-reset' || type === 'vault-restored') {
        inMemoryAreasCache = null;
      }
      window.dispatchEvent(
        new CustomEvent('cinema-xxi-storage-update', { detail: { type, key: type, crossTab: true } })
      );
    };
  }

  window.addEventListener('storage', (e) => {
    if (
      !e.key ||
      e.key === KEYS.INSPECTION ||
      e.key === RECENT_INSPECTIONS_KEY ||
      e.key === 'cinema_xxi_user_inspections_overrides'
    ) {
      cachedInspectionsList = null;
    }
    if (!e.key || e.key === KEYS.OUTLETS) {
      inMemoryOutletsCache = null;
    }
    if (!e.key || e.key === KEYS.AREAS) {
      inMemoryAreasCache = null;
    }
  });
}

export function normalizeToiletBrandName(raw: unknown): string {
  const cleaned =
    typeof raw === 'string'
      ? raw.trim()
      : typeof raw === 'number' || typeof raw === 'boolean'
      ? String(raw).trim()
      : '';
  if (!cleaned) return '';
  const upper = cleaned.toUpperCase();
  if (upper === 'INA' || upper === 'INAX') return 'INAX';
  if (upper === 'TOTO') return 'TOTO';
  if (upper === 'AMSTAD' || upper === 'AMERICAN STANDARD' || upper === 'AMERIKAN STANDARD') {
    return 'American Standard';
  }
  if (upper === 'SAN-EI' || upper === 'SANEI') return 'San-Ei';
  if (upper === 'GERMANY BRILLIANT') return 'Germany Brilliant';
  return cleaned;
}

function normalizeToiletAssetSideBrands(
  side?: ToiletAssetSideData,
  type?: 'Pria' | 'Wanita'
): ToiletAssetSideData | undefined {
  if (!side) return side;
  const normCat = (cat?: ToiletAssetCategoryData): ToiletAssetCategoryData | undefined => {
    if (!cat || !Array.isArray(cat.items)) return cat;
    return {
      ...cat,
      items: cat.items.map((it) => ({
        ...it,
        brand: normalizeToiletBrandName(it?.brand),
      })),
    };
  };
  const { urinoir: rawUrinoir, ...restSide } = side;
  const base: ToiletAssetSideData = {
    ...restSide,
    closet: normCat(side.closet) || side.closet,
    wastafel: normCat(side.wastafel) || side.wastafel,
    kran: normCat(side.kran),
    bidet: normCat(side.bidet),
  };
  if (type !== 'Wanita' && rawUrinoir !== undefined) {
    base.urinoir = normCat(rawUrinoir) || rawUrinoir;
  }
  return base;
}

// Initialize clean data structures
// Semua fitur (sales, baking, okupansi, card inspection) murni orisinal tanpa data dummy palsu.

let inMemoryCurrentUser: User | null = null;
let inMemoryUsersList: User[] | null = null;
let inMemoryAreasCache: Area[] | null = null;
let inMemoryOutletsCache: Outlet[] | null = null;
const initialOutletsByIdMap = new Map<string, Outlet>(INITIAL_OUTLETS.map((io) => [io.id, io]));
const inMemoryStorageFallback = new Map<string, string>();

function reclaimRedundantLocalStorageSpace(): void {
  try {
    localStorage.removeItem('cinema_xxi_daily_sales');
    localStorage.removeItem('cinema_xxi_user_sales_overrides');
    localStorage.removeItem('cinema_xxi_recent_sales_v1');
    localStorage.removeItem('cinema_xxi_baking_sales');
    localStorage.removeItem('cinema_xxi_employees');
    localStorage.removeItem('cinema_xxi_employee_kpis');
    localStorage.removeItem('cinema_xxi_bopo_records');
    localStorage.removeItem('cinema_xxi_outlet_administration');
    localStorage.removeItem('cinema_xxi_cashier_performance_daily');
    localStorage.removeItem('cinema_xxi_cashier_monthly_products');
    localStorage.removeItem('cinema_xxi_daily_section_sales');
    localStorage.removeItem('cinema_xxi_movies_history');
    localStorage.removeItem('cinema_xxi_movie_genres');
    localStorage.removeItem('cinema_xxi_user_inspections_overrides');
  } catch {
    // ignore
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('cinema_xxi_occupancy_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function safeGetLocalStorageItem(key: string): string | null {
  if (inMemoryStorageFallback.has(key)) {
    return inMemoryStorageFallback.get(key) ?? null;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeRemoveLocalStorageItem(key: string): void {
  if (key === KEYS.OUTLETS) inMemoryOutletsCache = null;
  if (key === KEYS.AREAS) inMemoryAreasCache = null;
  inMemoryStorageFallback.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function safeSetLocalStorageItem(key: string, value: string): boolean {
  if (key === KEYS.OUTLETS) inMemoryOutletsCache = null;
  if (key === KEYS.AREAS) inMemoryAreasCache = null;
  try {
    localStorage.setItem(key, value);
    inMemoryStorageFallback.delete(key);
    return true;
  } catch {
    reclaimRedundantLocalStorageSpace();
    try {
      localStorage.setItem(key, value);
      inMemoryStorageFallback.delete(key);
      return true;
    } catch {
      try {
        localStorage.removeItem(RECENT_INSPECTIONS_KEY);
        if (key !== KEYS.USERS_LIST) {
          localStorage.removeItem(KEYS.USERS_LIST);
        }
      } catch {
        // ignore
      }
      try {
        localStorage.setItem(key, value);
        inMemoryStorageFallback.delete(key);
        return true;
      } catch {
        inMemoryStorageFallback.set(key, value);
        return false;
      }
    }
  }
}

export const StorageService = {
  // Config
  getConfig(): SystemConfig {
    const DEFAULT_SUPABASE_URL = 'https://mggjtgoucufzftkszqqo.supabase.co';
    const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_8hN55FEmasxtjZRfMM4M4Q_gsvSmk6q';

    const sanitizeSupabaseUrl = (u: string) =>
      (u || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');

    const rawEnvUrl = sanitizeSupabaseUrl((import.meta as any).env?.VITE_SUPABASE_URL || '');
    const envSupabaseUrl =
      !rawEnvUrl || rawEnvUrl.includes('ctwzvxjjorrczwtcbote')
        ? DEFAULT_SUPABASE_URL
        : rawEnvUrl;

    const rawEnvKey = ((import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '').trim();
    const envSupabaseAnonKey =
      !rawEnvKey ||
      rawEnvKey.includes('2UV0MOXUy0C5NqWsXaxhtg') ||
      rawEnvKey.includes('VITE_SUPABASE_URL') ||
      rawEnvUrl.includes('ctwzvxjjorrczwtcbote')
        ? DEFAULT_SUPABASE_ANON_KEY
        : rawEnvKey;

    const raw = safeGetLocalStorageItem(KEYS.CONFIG);
    let config: SystemConfig = {
      supabaseUrl: envSupabaseUrl,
      supabaseAnonKey: envSupabaseAnonKey,
      supabaseConnected: Boolean(envSupabaseUrl && envSupabaseAnonKey),
      egressFreeMode: true,
      activeTheme: 'gold_dark',
    };

    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const cleanedStoredUrl = sanitizeSupabaseUrl(parsed.supabaseUrl || '');
          const isOldUrl =
            !cleanedStoredUrl || cleanedStoredUrl.includes('ctwzvxjjorrczwtcbote');
          const resolvedUrl = isOldUrl ? envSupabaseUrl : cleanedStoredUrl;

          const storedKey = (parsed.supabaseAnonKey || '').trim();
          const isOldKey =
            !storedKey ||
            storedKey.includes('2UV0MOXUy0C5NqWsXaxhtg') ||
            storedKey.includes('VITE_SUPABASE_URL') ||
            isOldUrl;
          const resolvedAnonKey = isOldKey ? envSupabaseAnonKey : storedKey;

          config = {
            ...config,
            ...parsed,
            supabaseUrl: resolvedUrl,
            supabaseAnonKey: resolvedAnonKey,
            supabaseConnected: Boolean(resolvedUrl && resolvedAnonKey),
          };

          if (isOldUrl || isOldKey || parsed.supabaseUrl !== resolvedUrl || parsed.supabaseAnonKey !== resolvedAnonKey) {
            safeSetLocalStorageItem(KEYS.CONFIG, JSON.stringify(config));
          }
        }
      } catch {
        // use default
      }
    }

    return config;
  },

  saveConfig(conf: Partial<SystemConfig>): SystemConfig {
    const current = this.getConfig();
    const updated = { ...current, ...conf };
    safeSetLocalStorageItem(KEYS.CONFIG, JSON.stringify(updated));
    this.broadcastChange('config');

    // Sync global config to Supabase if connected
    import('./supabase')
      .then((m) => m.syncConfigToSupabase(updated))
      .catch(() => {});

    return updated;
  },

  // Auth User Session
  getCurrentUser(): User | null {
    let raw: string | null = safeGetLocalStorageItem(KEYS.USER);
    if (!raw || raw === 'null') {
      try {
        raw = sessionStorage.getItem(KEYS.USER);
      } catch {
        raw = null;
      }
    }
    if (!raw || raw === 'null') {
      return inMemoryCurrentUser;
    }
    try {
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        !parsed.username ||
        !parsed.role
      ) {
        return inMemoryCurrentUser;
      }
      inMemoryCurrentUser = parsed;
      return parsed;
    } catch {
      return inMemoryCurrentUser;
    }
  },

  setCurrentUser(user: User | null) {
    inMemoryCurrentUser = user;
    if (user) {
      const serialized = JSON.stringify(user);
      const saved = safeSetLocalStorageItem(KEYS.USER, serialized);
      if (!saved) {
        try {
          sessionStorage.setItem(KEYS.USER, serialized);
        } catch {
          // In-memory session keeps login working even when browser storage is full
        }
      }
    } else {
      safeRemoveLocalStorageItem(KEYS.USER);
      try {
        sessionStorage.removeItem(KEYS.USER);
      } catch {
        // ignore
      }
    }
    this.broadcastChange('auth');
  },

  resetSession() {
    inMemoryCurrentUser = null;
    try {
      localStorage.removeItem(KEYS.USER);
    } catch {
      // ignore
    }
    try {
      sessionStorage.removeItem(KEYS.USER);
    } catch {
      // ignore
    }
    this.broadcastChange('auth');
  },

  getUsersList(): User[] {
    const SYNC_VERSION_KEY = 'cinema_xxi_users_synced_v5_admin123';
    const CLASS_V3_USER_KEY = 'cinema_xxi_users_class_v3_migrated';
    let isSynced: string | null = null;
    try {
      isSynced = localStorage.getItem(SYNC_VERSION_KEY);
    } catch {
      isSynced = null;
    }
    if (!isSynced) {
      safeSetLocalStorageItem(SYNC_VERSION_KEY, 'true');
      safeSetLocalStorageItem(CLASS_V3_USER_KEY, 'true');
      return this.resetUsersToDefault();
    }

    let isClassV3Migrated = false;
    let raw: string | null = null;
    let deletedRaw: string | null = null;
    try {
      isClassV3Migrated = localStorage.getItem(CLASS_V3_USER_KEY) === 'true';
      raw = localStorage.getItem(KEYS.USERS_LIST);
      deletedRaw = localStorage.getItem('cinema_xxi_deleted_user_ids');
    } catch {
      // ignore storage read error
    }
    let deletedIds: string[] = [];
    try {
      deletedIds = deletedRaw ? JSON.parse(deletedRaw) : [];
    } catch {
      deletedIds = [];
    }

    const buildDedupedInitial = () => {
      const seenIds = new Set<string>();
      const seenUsernames = new Set<string>();
      const deduped: User[] = [];
      INITIAL_USERS.forEach((u) => {
        if (!seenIds.has(u.id) && !seenUsernames.has(u.username)) {
          seenIds.add(u.id);
          seenUsernames.add(u.username);
          deduped.push({ ...u, classMigratedV3: true });
        }
      });
      return deduped;
    };

    if (!raw) {
      const baseList = inMemoryUsersList && inMemoryUsersList.length > 0 ? inMemoryUsersList : buildDedupedInitial();
      inMemoryUsersList = baseList;
      safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(baseList));
      safeSetLocalStorageItem(CLASS_V3_USER_KEY, 'true');
      return baseList;
    }

    try {
      const parsed: User[] = JSON.parse(raw);
      const seenIds = new Set<string>();
      const seenUsernames = new Set<string>();
      const cleanedList: User[] = [];
      let changed = false;

      // 1. Process stored users and deduplicate + purge deleted + sync default passwords & class v3
      parsed.forEach((u) => {
        if (!u.id || !u.username) {
          changed = true;
          return;
        }
        if (deletedIds.includes(u.id) || deletedIds.includes(u.username)) {
          changed = true;
          return;
        }
        if (!seenIds.has(u.id) && !seenUsernames.has(u.username)) {
          seenIds.add(u.id);
          seenUsernames.add(u.username);

          // Force admin password to cinema2121 if it's admin123 or empty
          if (u.id === 'user-admin' && (u.password === 'admin123' || !u.password)) {
            u.password = 'cinema2121';
            changed = true;
          }

          const matchingInit = INITIAL_USERS.find(
            (iu) => iu.id === u.id || iu.username === u.username
          );
          if (matchingInit && matchingInit.password && (!u.password || u.password === 'password123')) {
            u.password = matchingInit.password;
            changed = true;
          }
          if (matchingInit?.allowedMenuGroups && u.allowedMenuGroups === undefined) {
            u.allowedMenuGroups = matchingInit.allowedMenuGroups;
            changed = true;
          } else if (
            matchingInit?.allowedMenuGroups &&
            matchingInit.allowedMenuGroups.length === 2 &&
            matchingInit.allowedMenuGroups.includes('inspection') &&
            matchingInit.allowedMenuGroups.includes('maintenance') &&
            Array.isArray(u.allowedMenuGroups) &&
            u.allowedMenuGroups.length === 1 &&
            u.allowedMenuGroups[0] === 'inspection'
          ) {
            u.allowedMenuGroups = [...matchingInit.allowedMenuGroups];
            changed = true;
          }

          const matchingOutletInit = u.outletId
            ? INITIAL_OUTLETS.find((io) => io.id === u.outletId)
            : undefined;
          const defaultClass = matchingInit?.class || matchingOutletInit?.class;

          if (!isClassV3Migrated || !u.classMigratedV3) {
            if (defaultClass && u.class !== defaultClass) {
              u.class = defaultClass;
            }
            u.classMigratedV3 = true;
            changed = true;
          } else if (!u.class && defaultClass) {
            u.class = defaultClass;
            changed = true;
          }

          cleanedList.push(u);
        } else {
          changed = true; // found duplicate
        }
      });

      // 2. Auto-seed missing INITIAL_USERS
      INITIAL_USERS.forEach((initUser) => {
        if (
          !deletedIds.includes(initUser.id) &&
          !deletedIds.includes(initUser.username) &&
          !seenIds.has(initUser.id) &&
          !seenUsernames.has(initUser.username)
        ) {
          seenIds.add(initUser.id);
          seenUsernames.add(initUser.username);
          cleanedList.push({ ...initUser, classMigratedV3: true });
          changed = true;
        }
      });

      inMemoryUsersList = cleanedList;
      if (changed || !isClassV3Migrated) {
        safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(cleanedList));
        safeSetLocalStorageItem(CLASS_V3_USER_KEY, 'true');
      }

      return cleanedList;
    } catch {
      const initList = inMemoryUsersList && inMemoryUsersList.length > 0 ? inMemoryUsersList : buildDedupedInitial();
      inMemoryUsersList = initList;
      safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(initList));
      safeSetLocalStorageItem(CLASS_V3_USER_KEY, 'true');
      return initList;
    }
  },

  saveUser(user: User): User[] {
    // If a user is re-saved, remove them from deletedIds list if present
    let deletedIds: string[] = [];
    try {
      const deletedRaw = localStorage.getItem('cinema_xxi_deleted_user_ids');
      deletedIds = deletedRaw ? JSON.parse(deletedRaw) : [];
    } catch {
      deletedIds = [];
    }
    if (deletedIds.length > 0) {
      deletedIds = deletedIds.filter((id) => id !== user.id && id !== user.username);
      safeSetLocalStorageItem('cinema_xxi_deleted_user_ids', JSON.stringify(deletedIds));
    }

    const nowIso = new Date().toISOString();
    const list = this.getUsersList();
    const updatedUser: User = {
      ...user,
      classMigratedV3: true,
      ...({ updatedAt: nowIso } as any),
    };
    const idx = list.findIndex((u) => u.id === user.id || u.username === user.username);
    if (idx >= 0) {
      list[idx] = updatedUser;
    } else {
      list.push(updatedUser);
    }

    // If user has an outletId and a class value, sync class across sibling users of that outlet and the outlet itself
    if (updatedUser.outletId && updatedUser.class !== undefined) {
      const cleanCls = updatedUser.class.trim();
      list.forEach((u, i) => {
        if (u.outletId === updatedUser.outletId && u.id !== updatedUser.id) {
          list[i] = {
            ...u,
            class: cleanCls,
            classMigratedV3: true,
            ...({ updatedAt: nowIso } as any),
          };
        }
      });

      const outletsList = this.getOutlets();
      const oIdx = outletsList.findIndex((o) => o.id === updatedUser.outletId);
      if (oIdx >= 0 && outletsList[oIdx].class !== cleanCls) {
        outletsList[oIdx] = {
          ...outletsList[oIdx],
          class: cleanCls,
          classMigratedV3: true,
          ...({ updatedAt: nowIso } as any),
        };
        safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(outletsList));
        this.broadcastChange('outlets');
        import('./supabase')
          .then((m) => {
            if (typeof (m as any).syncOutletsAndAreasToSupabase === 'function') {
              (m as any).syncOutletsAndAreasToSupabase(outletsList, this.getAreas());
            }
          })
          .catch(() => {});
      }
    }

    inMemoryUsersList = list;
    safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(list));
    this.broadcastChange('users');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['users']);
        }
      })
      .catch(() => {});

    return list;
  },

  deleteUser(userId: string): User[] {
    const currentList = this.getUsersList();
    const targetUser = currentList.find((u) => u.id === userId || u.username === userId);

    // Track deleted IDs in localStorage so getUsersList will not restore them from INITIAL_USERS
    let deletedIds: string[] = [];
    try {
      const deletedRaw = localStorage.getItem('cinema_xxi_deleted_user_ids');
      deletedIds = deletedRaw ? JSON.parse(deletedRaw) : [];
    } catch {
      deletedIds = [];
    }
    if (targetUser) {
      if (!deletedIds.includes(targetUser.id)) deletedIds.push(targetUser.id);
      if (!deletedIds.includes(targetUser.username)) deletedIds.push(targetUser.username);
    } else {
      if (!deletedIds.includes(userId)) deletedIds.push(userId);
    }
    safeSetLocalStorageItem('cinema_xxi_deleted_user_ids', JSON.stringify(deletedIds));

    const list = currentList.filter((u) => u.id !== userId && u.username !== userId);
    inMemoryUsersList = list;
    safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(list));
    this.broadcastChange('users');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['users']);
        }
      })
      .catch(() => {});

    return list;
  },

  resetUsersToDefault(): User[] {
    try {
      localStorage.removeItem('cinema_xxi_deleted_user_ids');
    } catch {
      // ignore
    }
    safeSetLocalStorageItem('cinema_xxi_users_synced_v5_admin123', 'true');
    safeSetLocalStorageItem('cinema_xxi_users_class_v3_migrated', 'true');
    const seenIds = new Set<string>();
    const seenUsernames = new Set<string>();
    const deduped: User[] = [];

    INITIAL_USERS.forEach((u) => {
      if (!seenIds.has(u.id) && !seenUsernames.has(u.username)) {
        seenIds.add(u.id);
        seenUsernames.add(u.username);
        deduped.push({
          ...u,
          password: u.id === 'user-admin' ? 'cinema2121' : 'admin123',
          classMigratedV3: true,
        });
      }
    });

    inMemoryUsersList = deduped;
    safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(deduped));
    this.broadcastChange('users');
    return deduped;
  },

  // Areas
  getAreas(): Area[] {
    if (inMemoryAreasCache) return inMemoryAreasCache;
    const syncedV2 = safeGetLocalStorageItem('cinema_xxi_areas_synced_v2_db');
    const raw = safeGetLocalStorageItem(KEYS.AREAS);
    if (!raw || !syncedV2) {
      safeSetLocalStorageItem(KEYS.AREAS, JSON.stringify(INITIAL_AREAS));
      safeSetLocalStorageItem('cinema_xxi_areas_synced_v2_db', 'true');
      inMemoryAreasCache = INITIAL_AREAS;
      return INITIAL_AREAS;
    }
    try {
      const stored: Area[] = JSON.parse(raw);
      if (!Array.isArray(stored)) return INITIAL_AREAS;
      const updated = stored.map((sa) => {
        const init = INITIAL_AREAS.find((ia) => ia.id === sa.id);
        if (init) {
          return {
            ...sa,
            name: sa.name || init.name,
            targetArea: sa.targetArea !== undefined && sa.targetArea > 0 ? sa.targetArea : init.targetArea,
          };
        }
        return sa;
      });
      INITIAL_AREAS.forEach((ia) => {
        if (!updated.some((a) => a.id === ia.id)) {
          updated.push(ia);
        }
      });
      inMemoryAreasCache = updated;
      return updated;
    } catch {
      return INITIAL_AREAS;
    }
  },

  saveArea(area: Area): Area[] {
    const list = [...this.getAreas()];
    const updatedArea = {
      ...area,
      ...({ updatedAt: new Date().toISOString() } as any),
    };
    const idx = list.findIndex((a) => a.id === area.id);
    if (idx >= 0) {
      list[idx] = updatedArea;
    } else {
      list.push(updatedArea);
    }
    safeSetLocalStorageItem(KEYS.AREAS, JSON.stringify(list));
    inMemoryAreasCache = list;
    safeSetLocalStorageItem('cinema_xxi_areas_synced_v2_db', 'true');
    this.broadcastChange('areas');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncOutletsAndAreasToSupabase === 'function') {
          (m as any).syncOutletsAndAreasToSupabase(this.getOutlets(), list);
        }
      })
      .catch(() => {});

    return list;
  },

  // Outlets
  getOutlets(): Outlet[] {
    if (inMemoryOutletsCache) return inMemoryOutletsCache;
    const syncedOutletsV2 = safeGetLocalStorageItem('cinema_xxi_outlets_target_synced_v2_db');
    const classMigratedV3 = safeGetLocalStorageItem('cinema_xxi_outlets_class_v3_migrated') === 'true';
    const raw = safeGetLocalStorageItem(KEYS.OUTLETS);
    if (!raw) {
      const seeded = INITIAL_OUTLETS.map((io) => ({ ...io, classMigratedV3: true }));
      safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(seeded));
      safeSetLocalStorageItem('cinema_xxi_outlets_target_synced_v2_db', 'true');
      safeSetLocalStorageItem('cinema_xxi_outlets_class_v3_migrated', 'true');
      inMemoryOutletsCache = seeded;
      return seeded;
    }
    try {
      const stored: Outlet[] = JSON.parse(raw);
      if (!Array.isArray(stored)) {
        throw new Error('Invalid outlets payload');
      }
      let didMigrateClass = false;
      let didBackfillAddress = false;
      const seenOutletIds = new Set<string>();
      // Synchronize studios, targetHead, umr, address, and class v3 from INITIAL_OUTLETS while preserving user edits
      const updatedList = stored.map((so) => {
        seenOutletIds.add(so.id);
        const init = initialOutletsByIdMap.get(so.id);
        if (init) {
          const shouldResetClass = !classMigratedV3 || !so.classMigratedV3;
          if (shouldResetClass) {
            didMigrateClass = true;
          }
          const resolvedAddress =
            so.address && so.address.trim() ? so.address : init.address;
          if (!so.address?.trim() && init.address) {
            didBackfillAddress = true;
          }
          return {
            ...so,
            address: resolvedAddress,
            targetHead: !syncedOutletsV2
              ? init.targetHead
              : (so.targetHead !== undefined ? so.targetHead : init.targetHead),
            studios: init.studios || so.studios,
            umr: so.umr !== undefined && so.umr > 0 ? so.umr : init.umr,
            class: shouldResetClass ? init.class : (so.class || init.class),
            classMigratedV3: true,
          };
        }
        return { ...so, classMigratedV3: true };
      });
      // Also ensure all standard outlets are included
      INITIAL_OUTLETS.forEach((io) => {
        if (!seenOutletIds.has(io.id)) {
          seenOutletIds.add(io.id);
          updatedList.push({ ...io, classMigratedV3: true });
          didMigrateClass = true;
        }
      });
      const finalOutlets = updatedList.filter(
        (o) =>
          !['premiere-cibinong-xxi', 'premiere-living-world-kota-wisata-xxi', 'premiere-aeon-sentul-xxi'].includes(o.id)
      );
      if (!syncedOutletsV2 || !classMigratedV3 || didMigrateClass || didBackfillAddress || finalOutlets.length !== stored.length) {
        safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(finalOutlets));
        safeSetLocalStorageItem('cinema_xxi_outlets_target_synced_v2_db', 'true');
        safeSetLocalStorageItem('cinema_xxi_outlets_class_v3_migrated', 'true');
        if (didMigrateClass) {
          import('./supabase')
            .then((m) => {
              if (typeof (m as any).syncOutletsAndAreasToSupabase === 'function') {
                (m as any).syncOutletsAndAreasToSupabase(finalOutlets, this.getAreas());
              }
            })
            .catch(() => {});
        }
      }
      inMemoryOutletsCache = finalOutlets;
      return finalOutlets;
    } catch {
      const cleanInit = INITIAL_OUTLETS.filter(
        (o) =>
          !['premiere-cibinong-xxi', 'premiere-living-world-kota-wisata-xxi', 'premiere-aeon-sentul-xxi'].includes(o.id)
      ).map((io) => ({ ...io, classMigratedV3: true }));
      safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(cleanInit));
      safeSetLocalStorageItem('cinema_xxi_outlets_target_synced_v2_db', 'true');
      safeSetLocalStorageItem('cinema_xxi_outlets_class_v3_migrated', 'true');
      inMemoryOutletsCache = cleanInit;
      return cleanInit;
    }
  },

  saveOutlet(outlet: Outlet): Outlet[] {
    const nowIso = new Date().toISOString();
    const list = this.getOutlets();
    const updatedOutlet: Outlet = {
      ...outlet,
      classMigratedV3: true,
      ...({ updatedAt: nowIso } as any),
    };
    const idx = list.findIndex((o) => o.id === outlet.id);
    if (idx >= 0) {
      list[idx] = updatedOutlet;
    } else {
      list.push(updatedOutlet);
    }
    safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(list));
    this.broadcastChange('outlets');

    // Sync class to any users assigned to this outlet
    if (updatedOutlet.class !== undefined) {
      const usersList = this.getUsersList();
      let usersUpdated = false;
      usersList.forEach((u, i) => {
        if (u.outletId === updatedOutlet.id && u.class !== updatedOutlet.class) {
          usersList[i] = {
            ...u,
            class: updatedOutlet.class,
            classMigratedV3: true,
            ...({ updatedAt: nowIso } as any),
          };
          usersUpdated = true;
        }
      });
      if (usersUpdated) {
        inMemoryUsersList = usersList;
        safeSetLocalStorageItem(KEYS.USERS_LIST, JSON.stringify(usersList));
        this.broadcastChange('users');
        import('./supabase')
          .then((m) => {
            if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
              (m as any).syncAdditionalModulesToSupabase(['users']);
            }
          })
          .catch(() => {});
      }
    }

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncOutletsAndAreasToSupabase === 'function') {
          (m as any).syncOutletsAndAreasToSupabase(list, this.getAreas());
        }
      })
      .catch(() => {});

    return list;
  },

  deleteOutlet(outletId: string): Outlet[] {
    const list = this.getOutlets().filter((o) => o.id !== outletId);
    safeSetLocalStorageItem(KEYS.OUTLETS, JSON.stringify(list));
    this.broadcastChange('outlets');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncOutletsAndAreasToSupabase === 'function') {
          (m as any).syncOutletsAndAreasToSupabase(list, this.getAreas());
        }
      })
      .catch(() => {});

    return list;
  },



  // Toilet Inspections (Multi-Layer Additive Persistence per Outlet + Date + Show + Type + In-Memory Session Guard)
  getPendingInspectionSyncIds(): string[] {
    try {
      const raw = localStorage.getItem(PENDING_INSPECTION_SYNC_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string' && id.length > 0) : [];
    } catch {
      return [];
    }
  },

  markInspectionPendingSync(canonicalId: string) {
    if (!canonicalId) return;
    try {
      const cur = this.getPendingInspectionSyncIds();
      if (!cur.includes(canonicalId)) {
        localStorage.setItem(PENDING_INSPECTION_SYNC_KEY, JSON.stringify([...cur, canonicalId]));
        this.broadcastChange('inspection-sync-status');
      }
    } catch {
      // ignore
    }
  },

  clearInspectionPendingSync(canonicalIds: string | string[]) {
    const idList = Array.isArray(canonicalIds) ? canonicalIds : [canonicalIds];
    if (idList.length === 0) return;
    try {
      const removeSet = new Set(idList);
      const cur = this.getPendingInspectionSyncIds();
      const next = cur.filter((id) => !removeSet.has(id));
      if (next.length !== cur.length) {
        if (next.length === 0) {
          localStorage.removeItem(PENDING_INSPECTION_SYNC_KEY);
        } else {
          localStorage.setItem(PENDING_INSPECTION_SYNC_KEY, JSON.stringify(next));
        }
        this.broadcastChange('inspection-sync-status');
      }
    } catch {
      // ignore
    }
  },

  invalidateInspectionsCache() {
    cachedInspectionsList = null;
  },

  persistInspectionsSafe(list: ToiletInspectionRecord[]) {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const recentList = list.filter((i) => i && (!i.date || i.date >= threeDaysAgo));

    // 1. Always write lightweight recent 3-day buffer (~15-25 KB) FIRST so active days never fail quota
    try {
      const recentSerialized = JSON.stringify(recentList);
      localStorage.setItem(RECENT_INSPECTIONS_KEY, recentSerialized);
      sessionStorage.setItem('cinema_xxi_toilet_inspections_session', recentSerialized);
    } catch {
      // ignore if even tiny write fails
    }

    // 2. Remove redundant 1.25MB duplicate key to free localStorage quota
    try {
      if (localStorage.getItem('cinema_xxi_user_inspections_overrides') !== null) {
        localStorage.removeItem('cinema_xxi_user_inspections_overrides');
      }
    } catch {
      // ignore
    }

    // 3. Write full list to primary key; if QuotaExceededError, fall back to last 14 days
    try {
      localStorage.setItem(KEYS.INSPECTION, JSON.stringify(list));
    } catch {
      try {
        const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const prunedList = list.filter((i) => i && (!i.date || i.date >= fourteenDaysAgo));
        localStorage.setItem(KEYS.INSPECTION, JSON.stringify(prunedList));
      } catch {
        try {
          localStorage.setItem(KEYS.INSPECTION, JSON.stringify(recentList));
        } catch {
          // in-memory cachedInspectionsList & sessionSavedInspectionsMap still hold all records
        }
      }
    }
  },

  saveMergedInspectionsList(list: ToiletInspectionRecord[]) {
    const mergedMap = new Map<string, ToiletInspectionRecord>();
    const absorb = (items: Iterable<ToiletInspectionRecord>) => {
      for (const item of items) {
        if (!item || !item.outletId || !item.date || item.showNumber === undefined || !item.type) {
          continue;
        }
        const showNum = Number(item.showNumber) || 1;
        const canonicalId = `${item.outletId}-${item.date}-show${showNum}-${item.type}`;
        const normalized: ToiletInspectionRecord = {
          ...item,
          id: canonicalId,
          showNumber: showNum,
        };
        const existing = mergedMap.get(canonicalId);
        if (!existing) {
          mergedMap.set(canonicalId, normalized);
        } else {
          const exIso = String((existing as any).updatedAt || '');
          const newIso = String((normalized as any).updatedAt || '');
          if (newIso >= exIso) {
            mergedMap.set(canonicalId, normalized);
          }
        }
      }
    };

    absorb(list);
    // Always preserve records saved in the current browser session so background sync never drops them
    absorb(sessionSavedInspectionsMap.values());

    const finalList = Array.from(mergedMap.values());
    cachedInspectionsList = finalList;
    this.persistInspectionsSafe(finalList);
  },

  getInspections(forceReload = false): ToiletInspectionRecord[] {
    if (!forceReload && cachedInspectionsList !== null) {
      if (sessionSavedInspectionsMap.size > 0) {
        let needsMerge = false;
        for (const [id, rec] of sessionSavedInspectionsMap.entries()) {
          const found = cachedInspectionsList.find((c) => c.id === id);
          if (!found || String((rec as any).updatedAt || '') > String((found as any).updatedAt || '')) {
            needsMerge = true;
            break;
          }
        }
        if (!needsMerge) {
          return cachedInspectionsList;
        }
      } else {
        return cachedInspectionsList;
      }
    }

    const parseSafe = (raw: string | null): ToiletInspectionRecord[] => {
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const primaryList = parseSafe(safeGetLocalStorageItem(KEYS.INSPECTION));
    const recentProtectedList = parseSafe(safeGetLocalStorageItem(RECENT_INSPECTIONS_KEY));
    const overrideList = parseSafe(safeGetLocalStorageItem('cinema_xxi_user_inspections_overrides'));
    let sessionList: ToiletInspectionRecord[] = [];
    try {
      sessionList = parseSafe(sessionStorage.getItem('cinema_xxi_toilet_inspections_session'));
    } catch {
      sessionList = [];
    }

    if (
      primaryList.length === 0 &&
      recentProtectedList.length === 0 &&
      overrideList.length === 0 &&
      sessionList.length === 0 &&
      sessionSavedInspectionsMap.size === 0
    ) {
      cachedInspectionsList = [];
      return cachedInspectionsList;
    }

    const mergedMap = new Map<string, ToiletInspectionRecord>();
    const absorb = (items: Iterable<ToiletInspectionRecord>) => {
      for (const item of items) {
        if (!item || !item.outletId || !item.date || item.showNumber === undefined || !item.type) {
          continue;
        }
        const showNum = Number(item.showNumber) || 1;
        const canonicalId = `${item.outletId}-${item.date}-show${showNum}-${item.type}`;
        const normalized: ToiletInspectionRecord = {
          ...item,
          id: canonicalId,
          showNumber: showNum,
        };
        const existing = mergedMap.get(canonicalId);
        if (!existing) {
          mergedMap.set(canonicalId, normalized);
        } else {
          const exIso = String((existing as any).updatedAt || '');
          const newIso = String((normalized as any).updatedAt || '');
          if (newIso >= exIso) {
            mergedMap.set(canonicalId, normalized);
          }
        }
      }
    };

    // Absorb primary, overrides, recent protected buffer, session storage, and in-memory session saves additively
    absorb(primaryList);
    absorb(overrideList);
    absorb(recentProtectedList);
    absorb(sessionList);
    absorb(sessionSavedInspectionsMap.values());

    const finalList = Array.from(mergedMap.values());
    if (overrideList.length > 0 || finalList.length !== primaryList.length) {
      this.persistInspectionsSafe(finalList);
    }

    cachedInspectionsList = finalList;
    return finalList;
  },

  saveInspection(record: ToiletInspectionRecord, skipBackgroundSync = false): ToiletInspectionRecord {
    const nowIso = new Date().toISOString();
    const showNum = Number(record.showNumber) || 1;
    const canonicalId = `${record.outletId}-${record.date}-show${showNum}-${record.type}`;
    const normalizedRecord: ToiletInspectionRecord = {
      ...record,
      id: canonicalId,
      showNumber: showNum,
      ...({ updatedAt: nowIso } as any),
    };

    // Pin in session memory so background sync or localStorage quota can NEVER lose this record
    sessionSavedInspectionsMap.set(canonicalId, normalizedRecord);
    // Tandai antrean wajib terkirim ke Cloud Server hingga terbukti cloudSynced
    this.markInspectionPendingSync(canonicalId);

    const list = [...this.getInspections()];
    const idx = list.findIndex(
      (i) =>
        i.id === canonicalId ||
        (i.outletId === normalizedRecord.outletId &&
          i.date === normalizedRecord.date &&
          Number(i.showNumber) === showNum &&
          i.type === normalizedRecord.type)
    );
    if (idx >= 0) {
      list[idx] = normalizedRecord;
    } else {
      list.unshift(normalizedRecord);
    }

    cachedInspectionsList = list;
    this.persistInspectionsSafe(list);

    this.broadcastChange('inspection');

    if (!skipBackgroundSync) {
      // Asynchronous background sync ke Supabase & Internal Server jika terhubung
      import('./supabase')
        .then((m) => m.syncInspectionToSupabase(normalizedRecord))
        .catch(() => {});
    }

    return normalizedRecord;
  },

  // Broadcast & Sync (Coalesced per event type to prevent event storms & UI lag)
  broadcastChange(type: string) {
    if (type === 'inspection' || type === 'all-reset' || type === 'vault-restored') {
      if (type === 'all-reset' || type === 'vault-restored') {
        cachedInspectionsList = null;
      }
    }
    if (type === 'all-reset' || type === 'vault-restored') {
      inMemoryOutletsCache = null;
      inMemoryAreasCache = null;
    }

    if (type !== 'auth' && type !== 'vault-restored' && type !== 'all-reset') {
      scheduleLocalVaultBackup();
    }

    const existingTimer = pendingBroadcastTimers.get(type);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const timer = setTimeout(() => {
      pendingBroadcastTimers.delete(type);
      window.dispatchEvent(
        new CustomEvent('cinema-xxi-storage-update', { detail: { type, key: type } })
      );
      if (crossTabBroadcastChannel) {
        try {
          crossTabBroadcastChannel.postMessage({ type, ts: Date.now() });
        } catch {
          // ignore
        }
      }
    }, 16);
    pendingBroadcastTimers.set(type, timer);
  },

  // Reset all to fresh initial state
  resetAllData() {
    cachedInspectionsList = null;
    inMemoryOutletsCache = null;
    inMemoryAreasCache = null;
    sessionSavedInspectionsMap.clear();
    localStorage.removeItem(KEYS.INSPECTION);
    localStorage.removeItem(RECENT_INSPECTIONS_KEY);
    localStorage.removeItem('cinema_xxi_user_inspections_overrides');
    localStorage.removeItem(KEYS.AREAS);
    localStorage.removeItem(KEYS.OUTLETS);

    this.broadcastChange('all-reset');
  },

  // Lost & Found
  getLostAndFoundRecords(): LostAndFoundRecord[] {
    const raw = safeGetLocalStorageItem(KEYS.LOST_FOUND);
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.some((item: any) => item.id === 'laf_1')) {
        const cleaned = parsed.filter((item: any) => !['laf_1', 'laf_2', 'laf_3'].includes(item.id));
        safeSetLocalStorageItem(KEYS.LOST_FOUND, JSON.stringify(cleaned));
        return cleaned;
      }
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveLostAndFoundRecord(rec: LostAndFoundRecord): LostAndFoundRecord[] {
    const list = this.getLostAndFoundRecords();
    const idx = list.findIndex((item) => item.id === rec.id);
    if (idx >= 0) {
      list[idx] = rec;
    } else {
      list.unshift(rec);
    }
    safeSetLocalStorageItem(KEYS.LOST_FOUND, JSON.stringify(list));
    this.broadcastChange('lost-found');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['lost_found']);
        }
      })
      .catch(() => {});

    return list;
  },

  deleteLostAndFoundRecord(id: string): LostAndFoundRecord[] {
    const list = this.getLostAndFoundRecords().filter((item) => item.id !== id);
    safeSetLocalStorageItem(KEYS.LOST_FOUND, JSON.stringify(list));
    this.broadcastChange('lost-found');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['lost_found']);
        }
      })
      .catch(() => {});

    return list;
  },

  // =========================================================
  // MAINTENANCE SCHEDULE & SOP ALARM (KURSI, KARPET, FILTER AIR, LAMPU UV)
  // =========================================================
  getMaintenanceRecords(): MaintenanceScheduleRecord[] {
    const raw = safeGetLocalStorageItem(KEYS.MAINTENANCE);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  getMaintenanceRecordByOutletCategoryYear(
    outletId: string,
    category: MaintenanceCategory,
    year: number
  ): MaintenanceScheduleRecord {
    const all = this.getMaintenanceRecords();
    const recordId = `${outletId}_${category}_${year}`;
    const existing = all.find(
      (r) =>
        r.id === recordId ||
        (r.outletId === outletId && r.category === category && r.year === year)
    );
    if (existing) {
      return {
        ...existing,
        months: existing.months || {},
      };
    }
    return {
      id: recordId,
      outletId,
      category,
      year,
      months: {},
      keterangan: '',
    };
  },

  saveMaintenanceRecord(
    record: MaintenanceScheduleRecord
  ): MaintenanceScheduleRecord[] {
    const all = this.getMaintenanceRecords();
    const recordId =
      record.id || `${record.outletId}_${record.category}_${record.year}`;
    const updated: MaintenanceScheduleRecord = {
      ...record,
      id: recordId,
      months: record.months || {},
      updatedAt: new Date().toISOString(),
    };

    const idx = all.findIndex(
      (r) =>
        r.id === recordId ||
        (r.outletId === record.outletId &&
          r.category === record.category &&
          r.year === record.year)
    );
    if (idx >= 0) {
      all[idx] = updated;
    } else {
      all.unshift(updated);
    }

    safeSetLocalStorageItem(KEYS.MAINTENANCE, JSON.stringify(all));
    this.broadcastChange('maintenance');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['maintenance']);
        }
      })
      .catch(() => {});

    return all;
  },

  saveMaintenanceMonthEntry(
    outletId: string,
    category: MaintenanceCategory,
    year: number,
    month: number,
    entry: MaintenanceMonthEntry | null
  ): MaintenanceScheduleRecord[] {
    const record = this.getMaintenanceRecordByOutletCategoryYear(
      outletId,
      category,
      year
    );
    const nextMonths = { ...(record.months || {}) };
    if (entry === null) {
      delete nextMonths[month];
    } else {
      nextMonths[month] = {
        ...entry,
        updatedAt: new Date().toISOString(),
      };
    }
    return this.saveMaintenanceRecord({
      ...record,
      months: nextMonths,
    });
  },

  replaceAparOutletEntry(
    outletId: string,
    targetYear: number | null,
    targetMonth: number | null,
    entry: MaintenanceMonthEntry | null
  ): MaintenanceScheduleRecord[] {
    const canonicalOutletId = resolveMigratedOutletId(outletId);
    const nowIso = new Date().toISOString();
    const all = this.getMaintenanceRecords();

    const dedupMap = new Map<string, MaintenanceScheduleRecord>();
    let targetCanonicalFound = false;

    for (const rec of all) {
      if (!rec) continue;
      const recKey =
        rec.id || `${rec.outletId}_${rec.category}_${rec.year}`;
      const isMatchingApar =
        rec.category === 'apar' &&
        resolveMigratedOutletId(rec.outletId) === canonicalOutletId;

      if (!isMatchingApar) {
        if (!dedupMap.has(recKey)) {
          dedupMap.set(recKey, rec);
        }
        continue;
      }

      const isCanonicalRecord = rec.outletId === canonicalOutletId;
      if (
        isCanonicalRecord &&
        entry !== null &&
        targetYear !== null &&
        targetMonth !== null &&
        rec.year === targetYear
      ) {
        const canonicalId = `${canonicalOutletId}_apar_${targetYear}`;
        if (!targetCanonicalFound) {
          targetCanonicalFound = true;
          dedupMap.set(canonicalId, {
            ...rec,
            id: canonicalId,
            outletId: canonicalOutletId,
            months: {
              [targetMonth]: {
                ...entry,
                updatedAt: nowIso,
              },
            },
            updatedAt: nowIso,
          });
        }
      } else {
        // Kosongkan slot pada record lama/legacy/tahun lain atau saat penghapusan total
        const clearedId =
          rec.id || `${rec.outletId}_${rec.category}_${rec.year}`;
        dedupMap.set(clearedId, {
          ...rec,
          id: clearedId,
          months: {},
          updatedAt: nowIso,
        });
      }
    }

    const result = Array.from(dedupMap.values());
    if (
      !targetCanonicalFound &&
      entry !== null &&
      targetYear !== null &&
      targetMonth !== null
    ) {
      result.unshift({
        id: `${canonicalOutletId}_apar_${targetYear}`,
        outletId: canonicalOutletId,
        category: 'apar',
        year: targetYear,
        months: {
          [targetMonth]: {
            ...entry,
            updatedAt: nowIso,
          },
        },
        keterangan: '',
        updatedAt: nowIso,
      });
    }

    safeSetLocalStorageItem(KEYS.MAINTENANCE, JSON.stringify(result));
    this.broadcastChange('maintenance');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          (m as any).syncAdditionalModulesToSupabase(['maintenance']);
        }
      })
      .catch(() => {});

    return result;
  },

  saveMaintenanceKeterangan(
    outletId: string,
    category: MaintenanceCategory,
    year: number,
    keterangan: string
  ): MaintenanceScheduleRecord[] {
    const record = this.getMaintenanceRecordByOutletCategoryYear(
      outletId,
      category,
      year
    );
    return this.saveMaintenanceRecord({
      ...record,
      keterangan: keterangan.trim(),
    });
  },

  // Kata-kata Hari Ini (Daily Quotes per Outlet per Hari)
  getDailyQuotes(includeDeleted = false): DailyQuoteRecord[] {
    try {
      const raw = safeGetLocalStorageItem(KEYS.DAILY_QUOTES);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const list = includeDeleted
        ? parsed
        : parsed.filter((q: DailyQuoteRecord) => q && !q.deleted);
      return list.sort((a: DailyQuoteRecord, b: DailyQuoteRecord) =>
        (b.updatedAt || b.createdAt || b.date || '').localeCompare(
          a.updatedAt || a.createdAt || a.date || ''
        )
      );
    } catch {
      return [];
    }
  },

  getDailyQuoteResponse(outletId: string, date: string): DailyQuoteRecord | undefined {
    if (!outletId || !date) return undefined;
    const targetId = `${outletId}_${date}`;
    return this.getDailyQuotes(false).find(
      (q) => q.id === targetId || (q.outletId === outletId && q.date === date)
    );
  },

  saveDailyQuoteResponse(
    input: Omit<DailyQuoteRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): DailyQuoteRecord[] {
    const all = this.getDailyQuotes(true);
    const recordId = input.id || `${input.outletId}_${input.date}`;
    const nowIso = new Date().toISOString();
    const existing = all.find((q) => q.id === recordId);

    const { id: _ignoredId, ...rest } = input;
    const nextRecord: DailyQuoteRecord = {
      ...rest,
      id: recordId,
      quoteText: (input.quoteText || '').trim(),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      deleted: false,
      deletedAt: undefined,
      deletedBy: undefined,
    };

    const filtered = all.filter((q) => q.id !== recordId);
    const nextList = [nextRecord, ...filtered];
    safeSetLocalStorageItem(KEYS.DAILY_QUOTES, JSON.stringify(nextList));
    this.broadcastChange('daily-quotes');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncDailyQuotesNow === 'function') {
          void (m as any).syncDailyQuotesNow();
        } else if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          void (m as any).syncAdditionalModulesToSupabase(['daily_quotes']);
        }
      })
      .catch(() => {});

    return nextList.filter((q) => !q.deleted);
  },

  deleteDailyQuotes(ids: string[], actor: User | null): DailyQuoteRecord[] {
    if (!actor || actor.role !== 'admin') {
      return this.getDailyQuotes(false);
    }
    const idSet = new Set((ids || []).filter(Boolean));
    if (idSet.size === 0) {
      return this.getDailyQuotes(false);
    }

    const all = this.getDailyQuotes(true);
    const nowIso = new Date().toISOString();
    const nextList = all.map((q) => {
      if (!q || !idSet.has(q.id)) return q;
      return {
        ...q,
        quoteText: '',
        status: 'skipped' as const,
        deleted: true,
        deletedAt: nowIso,
        deletedBy: actor.name || actor.username || 'Admin',
        updatedAt: nowIso,
      };
    });

    safeSetLocalStorageItem(KEYS.DAILY_QUOTES, JSON.stringify(nextList));
    this.broadcastChange('daily-quotes');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncDailyQuotesNow === 'function') {
          void (m as any).syncDailyQuotesNow();
        } else if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          void (m as any).syncAdditionalModulesToSupabase(['daily_quotes']);
        }
      })
      .catch(() => {});

    return nextList.filter((q) => !q.deleted);
  },

  // =========================================================
  // IOT MONITORING SUHU & KELEMBABAN RUANGAN
  // =========================================================

  getDefaultPilotIotDevices(): IotSensorDevice[] {
    const baseTs = '2026-01-01T00:00:00.000Z';
    const pilotOutletId = 'the-park-sawangan-xxi';
    const sawangan = INITIAL_OUTLETS.find((o) => o.id === pilotOutletId);
    const studios = sawangan?.studios || [
      { name: 'Studio 1', capacity: 278 },
      { name: 'Studio 2', capacity: 220 },
      { name: 'Studio 3', capacity: 180 },
      { name: 'Studio 4', capacity: 158 },
      { name: 'Studio 5', capacity: 148 },
    ];

    const devices: IotSensorDevice[] = [
      {
        id: 'dev-tps-server-01',
        outletId: pilotOutletId,
        deviceId: 'ESP32-TPS-SERVER-01',
        roomName: 'Ruang Server',
        roomType: 'server',
        connectionType: 'ethernet',
        sensorModel: 'ESP32 + SHT31 (Switch Hub)',
        occupancyOverridePct: null,
        notes: 'Unit uji coba pertama (Switch Hub Internet)',
        lastTemperature: null,
        lastHumidity: null,
        lastSeenAt: null,
        lastSource: null,
        signalRssi: null,
        updatedAt: baseTs,
      },
      {
        id: 'dev-tps-proj-01',
        outletId: pilotOutletId,
        deviceId: 'ESP32-TPS-PROJ-01',
        roomName: 'Ruang Projector',
        roomType: 'projector',
        connectionType: 'wifi',
        sensorModel: 'ESP32 + SHT31',
        occupancyOverridePct: null,
        notes: 'Pantau suhu & kelembaban (RH%) khusus ruang proyektor',
        lastTemperature: null,
        lastHumidity: null,
        lastSeenAt: null,
        lastSource: null,
        signalRssi: null,
        updatedAt: baseTs,
      },
      {
        id: 'dev-tps-lobby-01',
        outletId: pilotOutletId,
        deviceId: 'ESP32-TPS-LOBBY-01',
        roomName: 'Lobi Utama',
        roomType: 'lobby',
        connectionType: 'wifi',
        sensorModel: 'ESP32 + SHT31',
        occupancyOverridePct: null,
        notes: 'Area lobi & box office',
        lastTemperature: null,
        lastHumidity: null,
        lastSeenAt: null,
        lastSource: null,
        signalRssi: null,
        updatedAt: baseTs,
      },
      ...studios.map((st, idx) => ({
        id: `dev-tps-std-${idx + 1}`,
        outletId: pilotOutletId,
        deviceId: `ESP32-TPS-STD${idx + 1}-01`,
        roomName: st.name,
        roomType: 'studio' as IotRoomType,
        connectionType: 'wifi' as const,
        sensorModel: 'ESP32 + SHT31',
        occupancyOverridePct: null,
        notes: `Kapasitas ${st.capacity} kursi (SOP otomatis 22–23.5°C jika okupansi > 50%)`,
        lastTemperature: null,
        lastHumidity: null,
        lastSeenAt: null,
        lastSource: null,
        signalRssi: null,
        updatedAt: baseTs,
      })),
    ];

    return devices;
  },

  evaluateIotSop(roomType: IotRoomType, occupancyPct: number | null) {
    const isHighOccStudio =
      roomType === 'studio' && occupancyPct !== null && Number.isFinite(occupancyPct) && occupancyPct > 50;
    const sopMinTemp = isHighOccStudio ? 22.0 : 23.0;
    const sopMaxTemp = isHighOccStudio ? 23.5 : 24.0;
    const monitorHumidity = roomType === 'projector';
    const sopMinHumidity = 40;
    const sopMaxHumidity = 60;
    return {
      isHighOccStudio,
      sopMinTemp,
      sopMaxTemp,
      monitorHumidity,
      sopMinHumidity,
      sopMaxHumidity,
    };
  },

  getStudioOccupancyPct(
    outletId: string,
    roomName: string,
    _date: string
  ): { pct: number | null; capacity: number; peakAudience: number; showLabel: string } {
    if (!outletId || !roomName) {
      return { pct: null, capacity: 0, peakAudience: 0, showLabel: '' };
    }
    const outlets = this.getOutlets();
    const outlet = outlets.find((o) => o.id === outletId);
    const normRoom = roomName.trim().toLowerCase().replace(/\s+/g, ' ');
    const studioMeta = outlet?.studios?.find(
      (s) => s.name.trim().toLowerCase().replace(/\s+/g, ' ') === normRoom
    );
    return { pct: null, capacity: studioMeta?.capacity || 0, peakAudience: 0, showLabel: '' };
  },

  getIotDevices(includeDeleted = false): IotSensorDevice[] {
    const raw = safeGetLocalStorageItem(KEYS.IOT_DEVICES);
    if (!raw) {
      const defaults = this.getDefaultPilotIotDevices();
      safeSetLocalStorageItem(KEYS.IOT_DEVICES, JSON.stringify(defaults));
      return defaults;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return includeDeleted ? parsed : parsed.filter((d) => d && !d.deleted);
    } catch {
      return [];
    }
  },

  saveIotDevice(
    input: Omit<IotSensorDevice, 'updatedAt'> & { updatedAt?: string },
    syncToRemote = true
  ): IotSensorDevice[] {
    const all = this.getIotDevices(true);
    const nowIso = new Date().toISOString();
    const normDeviceId = (input.deviceId || '').trim().toUpperCase();
    const nextItem: IotSensorDevice = {
      ...input,
      deviceId: normDeviceId || input.id.toUpperCase(),
      updatedAt: input.updatedAt || nowIso,
      deleted: false,
    };

    const idx = all.findIndex((d) => d.id === nextItem.id || d.deviceId === nextItem.deviceId);
    if (idx >= 0) {
      all[idx] = { ...all[idx], ...nextItem, id: all[idx].id };
    } else {
      all.push(nextItem);
    }

    safeSetLocalStorageItem(KEYS.IOT_DEVICES, JSON.stringify(all));
    this.broadcastChange('iot-monitoring');

    if (syncToRemote) {
      import('./supabase')
        .then((m) => {
          if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
            void (m as any).syncAdditionalModulesToSupabase(['iot_monitoring']);
          }
        })
        .catch(() => {});
    }

    return all.filter((d) => !d.deleted);
  },

  deleteIotDevice(id: string): IotSensorDevice[] {
    const all = this.getIotDevices(true);
    const nowIso = new Date().toISOString();
    const next = all.map((d) => (d.id === id ? { ...d, deleted: true, updatedAt: nowIso } : d));
    safeSetLocalStorageItem(KEYS.IOT_DEVICES, JSON.stringify(next));
    this.broadcastChange('iot-monitoring');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          void (m as any).syncAdditionalModulesToSupabase(['iot_monitoring']);
        }
      })
      .catch(() => {});

    return next.filter((d) => !d.deleted);
  },

  getIotReadings(deviceId?: string): IotTelemetryReading[] {
    const raw = safeGetLocalStorageItem(KEYS.IOT_READINGS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const list = deviceId
        ? parsed.filter((r: IotTelemetryReading) => r && r.deviceId === deviceId)
        : parsed;
      return list.sort((a: IotTelemetryReading, b: IotTelemetryReading) =>
        String(b.recordedAt || '').localeCompare(String(a.recordedAt || ''))
      );
    } catch {
      return [];
    }
  },

  recordIotTelemetry(payload: {
    outletId?: string;
    deviceId: string;
    roomName?: string;
    roomType?: IotRoomType;
    temperature: number;
    humidity?: number | null;
    source?: 'hardware' | 'simulation' | 'manual';
    signalRssi?: number | null;
    occupancyPct?: number | null;
    recordedAt?: string;
    dateForOccupancy?: string;
    syncToRemote?: boolean;
  }): { device: IotSensorDevice; reading: IotTelemetryReading } {
    const allDevices = this.getIotDevices(true);
    const normDevId = String(payload.deviceId || '').trim().toUpperCase();
    const existingIdx = allDevices.findIndex(
      (d) => d.deviceId.toUpperCase() === normDevId || d.id === payload.deviceId
    );
    const nowIso = payload.recordedAt || new Date().toISOString();
    const tempRounded = Math.round(Number(payload.temperature) * 10) / 10;
    const humRounded =
      payload.humidity !== undefined && payload.humidity !== null && !Number.isNaN(Number(payload.humidity))
        ? Math.round(Number(payload.humidity) * 10) / 10
        : null;

    let device: IotSensorDevice;
    if (existingIdx >= 0) {
      device = {
        ...allDevices[existingIdx],
        deleted: false,
        lastTemperature: tempRounded,
        lastHumidity: allDevices[existingIdx].roomType === 'projector' ? humRounded : null,
        lastSeenAt: nowIso,
        lastSource: payload.source || 'simulation',
        signalRssi: payload.signalRssi ?? allDevices[existingIdx].signalRssi ?? null,
        updatedAt: nowIso,
      };
      allDevices[existingIdx] = device;
    } else {
      const rType: IotRoomType = payload.roomType || 'server';
      device = {
        id: `dev-${normDevId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        outletId: payload.outletId || 'the-park-sawangan-xxi',
        deviceId: normDevId,
        roomName: payload.roomName || normDevId,
        roomType: rType,
        connectionType: 'wifi',
        sensorModel: 'ESP32 + SHT31',
        occupancyOverridePct: null,
        lastTemperature: tempRounded,
        lastHumidity: rType === 'projector' ? humRounded : null,
        lastSeenAt: nowIso,
        lastSource: payload.source || 'simulation',
        signalRssi: payload.signalRssi ?? null,
        updatedAt: nowIso,
      };
      allDevices.push(device);
    }

    safeSetLocalStorageItem(KEYS.IOT_DEVICES, JSON.stringify(allDevices));

    // Resolve occupancy for SOP evaluation
    const checkDate = payload.dateForOccupancy || nowIso.slice(0, 10);
    let resolvedOccPct: number | null = payload.occupancyPct ?? device.occupancyOverridePct ?? null;
    if (resolvedOccPct === null && device.roomType === 'studio') {
      resolvedOccPct = this.getStudioOccupancyPct(device.outletId, device.roomName, checkDate).pct;
    }
    const sop = this.evaluateIotSop(device.roomType, resolvedOccPct);
    const isTempWithinSop = tempRounded >= sop.sopMinTemp && tempRounded <= sop.sopMaxTemp;
    const isHumidityWithinSop =
      sop.monitorHumidity && humRounded !== null
        ? humRounded >= sop.sopMinHumidity && humRounded <= sop.sopMaxHumidity
        : null;

    const reading: IotTelemetryReading = {
      id: `iot_${device.deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      outletId: device.outletId,
      deviceId: device.deviceId,
      roomName: device.roomName,
      roomType: device.roomType,
      temperature: tempRounded,
      humidity: sop.monitorHumidity ? humRounded : null,
      source: payload.source || 'simulation',
      occupancyPct: device.roomType === 'studio' ? resolvedOccPct : null,
      sopMinTemp: sop.sopMinTemp,
      sopMaxTemp: sop.sopMaxTemp,
      isTempWithinSop,
      isHumidityWithinSop,
      recordedAt: nowIso,
    };

    const existingReadings = this.getIotReadings();
    const perDeviceCount = new Map<string, number>();
    const bounded = [reading, ...existingReadings]
      .filter((r) => {
        const cur = perDeviceCount.get(r.deviceId) || 0;
        if (cur >= 30) return false;
        perDeviceCount.set(r.deviceId, cur + 1);
        return true;
      })
      .slice(0, 240);

    safeSetLocalStorageItem(KEYS.IOT_READINGS, JSON.stringify(bounded));
    this.broadcastChange('iot-monitoring');

    if (payload.syncToRemote !== false) {
      import('./supabase')
        .then((m) => {
          if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
            void (m as any).syncAdditionalModulesToSupabase(['iot_monitoring']);
          }
        })
        .catch(() => {});
    }

    return { device, reading };
  },

  resetIotTelemetryForOutlet(outletId?: string): void {
    const allDevices = this.getIotDevices(true);
    const nowIso = new Date().toISOString();
    const updatedDevices = allDevices.map((d) => {
      if (outletId && d.outletId !== outletId) return d;
      return {
        ...d,
        lastTemperature: null,
        lastHumidity: null,
        lastSeenAt: null,
        lastSource: null,
        signalRssi: null,
        updatedAt: nowIso,
      };
    });
    safeSetLocalStorageItem(KEYS.IOT_DEVICES, JSON.stringify(updatedDevices));

    const existingReadings = this.getIotReadings();
    const filteredReadings = outletId
      ? existingReadings.filter((r) => r.outletId !== outletId)
      : [];
    safeSetLocalStorageItem(KEYS.IOT_READINGS, JSON.stringify(filteredReadings));
    this.broadcastChange('iot-monitoring');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          void (m as any).syncAdditionalModulesToSupabase(['iot_monitoring']);
        }
      })
      .catch(() => {});
  },

  // =========================================================
  // DATA ASET TOILET (CLOSET, URINOIR, WASTAFEL, KRAN, BIDET PER OUTLET - PRIA & WANITA)
  // =========================================================
  isToiletAssetSideComplete(
    side?: ToiletAssetSideData,
    type: 'Pria' | 'Wanita' = 'Pria'
  ): boolean {
    if (!side) return false;
    const isCategoryValid = (cat?: ToiletAssetCategoryData): boolean => {
      if (!cat) return false;
      if (cat.none) return true;
      if (!Array.isArray(cat.items) || cat.items.length === 0) return false;
      return cat.items.every(
        (item) => Boolean(item && String(item.brand || '').trim() && Number(item.count) > 0)
      );
    };
    const isBidetValid = (cat?: ToiletAssetCategoryData): boolean => {
      if (!cat) return false;
      if (cat.none) return true;
      if (!Array.isArray(cat.items) || cat.items.length === 0) return false;
      return cat.items.every((item) => Boolean(item && String(item.variant || '').trim()));
    };
    return (
      isCategoryValid(side.closet) &&
      (type === 'Wanita' || isCategoryValid(side.urinoir)) &&
      isCategoryValid(side.wastafel) &&
      isCategoryValid(side.kran) &&
      isBidetValid(side.bidet)
    );
  },

  getToiletAssets(): ToiletAssetRecord[] {
    const raw = safeGetLocalStorageItem(KEYS.TOILET_ASSETS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const map = new Map<string, ToiletAssetRecord>();
      let cleanedLegacyWanitaUrinoir = false;
      const cleanupIso = new Date().toISOString();

      const stripLegacyWanitaUrinoir = (side: any): ToiletAssetSideData | undefined => {
        if (!side) return side;
        if (Object.prototype.hasOwnProperty.call(side, 'urinoir')) {
          cleanedLegacyWanitaUrinoir = true;
          const normalized = normalizeToiletAssetSideBrands(side, 'Wanita');
          return normalized ? { ...normalized, updatedAt: cleanupIso } : normalized;
        }
        return normalizeToiletAssetSideBrands(side, 'Wanita');
      };

      parsed.forEach((rec: any) => {
        if (!rec || !rec.outletId) return;
        const normId = resolveMigratedOutletId(String(rec.outletId));
        const existing = map.get(normId);
        const hadLegacyWanitaUrinoir = Boolean(
          rec.wanita && Object.prototype.hasOwnProperty.call(rec.wanita, 'urinoir')
        );
        if (!existing) {
          map.set(normId, {
            ...rec,
            id: normId,
            outletId: normId,
            pria: normalizeToiletAssetSideBrands(rec.pria, 'Pria'),
            wanita: stripLegacyWanitaUrinoir(rec.wanita),
            ...(hadLegacyWanitaUrinoir ? { updatedAt: cleanupIso } : {}),
          });
        } else {
          const nextPria = normalizeToiletAssetSideBrands(
            rec.pria && (!existing.pria || (rec.pria.updatedAt || '') >= (existing.pria.updatedAt || ''))
              ? rec.pria
              : existing.pria,
            'Pria'
          );
          const chosenWanitaRaw =
            rec.wanita && (!existing.wanita || (rec.wanita.updatedAt || '') >= (existing.wanita.updatedAt || ''))
              ? rec.wanita
              : existing.wanita;
          const nextWanita = stripLegacyWanitaUrinoir(chosenWanitaRaw);
          const latestTs =
            hadLegacyWanitaUrinoir
              ? cleanupIso
              : (rec.updatedAt || '') >= (existing.updatedAt || '')
              ? rec.updatedAt
              : existing.updatedAt;
          map.set(normId, {
            id: normId,
            outletId: normId,
            pria: nextPria,
            wanita: nextWanita,
            updatedAt: latestTs,
            updatedBy:
              (rec.updatedAt || '') >= (existing.updatedAt || '')
                ? rec.updatedBy || existing.updatedBy
                : existing.updatedBy || rec.updatedBy,
          });
        }
      });

      const result = Array.from(map.values());
      if (cleanedLegacyWanitaUrinoir) {
        safeSetLocalStorageItem(KEYS.TOILET_ASSETS, JSON.stringify(result));
        import('./supabase')
          .then((m) => {
            if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
              void (m as any).syncAdditionalModulesToSupabase(['toilet_assets']);
            }
          })
          .catch(() => {});
      }
      return result;
    } catch {
      return [];
    }
  },

  getToiletAssetByOutlet(outletId: string): ToiletAssetRecord | undefined {
    const normId = resolveMigratedOutletId(outletId);
    return this.getToiletAssets().find((r) => r.outletId === normId);
  },

  isToiletAssetFilled(outletId: string, type: 'Pria' | 'Wanita'): boolean {
    const rec = this.getToiletAssetByOutlet(outletId);
    if (!rec) return false;
    return type === 'Pria'
      ? this.isToiletAssetSideComplete(rec.pria, 'Pria')
      : this.isToiletAssetSideComplete(rec.wanita, 'Wanita');
  },

  saveToiletAssetSide(
    outletId: string,
    type: 'Pria' | 'Wanita',
    sideData: ToiletAssetSideData,
    updatedBy?: string
  ): ToiletAssetRecord[] {
    const normId = resolveMigratedOutletId(outletId);
    const all = this.getToiletAssets();
    const nowIso = new Date().toISOString();
    const actor = updatedBy || sideData.updatedBy || 'Cinema Staff';

    const sanitizeCategory = (cat?: ToiletAssetCategoryData): ToiletAssetCategoryData => {
      if (!cat || cat.none) {
        return { hasMultipleBrands: false, none: true, items: [] };
      }
      const items = (Array.isArray(cat.items) ? cat.items : [])
        .map((item, idx) => ({
          id: item.id || `item_${idx}_${Date.now()}`,
          brand: normalizeToiletBrandName(item.brand),
          count: Math.max(0, Math.round(Number(item.count) || 0)),
          ...(item.variant ? { variant: String(item.variant).trim().toUpperCase() } : {}),
        }))
        .filter((item) => item.brand && item.count > 0);
      return {
        hasMultipleBrands: Boolean(cat.hasMultipleBrands || items.length > 1),
        none: items.length === 0,
        items,
      };
    };

    const sanitizeBidetCategory = (cat: ToiletAssetCategoryData): ToiletAssetCategoryData => {
      if (cat.none) {
        return { hasMultipleBrands: false, none: true, items: [] };
      }
      const seenVariants = new Set<string>();
      const items = (Array.isArray(cat.items) ? cat.items : [])
        .map((item, idx) => ({
          id: item.id || `bidet_${idx}_${Date.now()}`,
          brand: String(item.brand || '').trim(),
          count: Math.max(0, Math.round(Number(item.count) || 0)),
          variant: String(item.variant || '').trim().toUpperCase(),
        }))
        .filter((item) => {
          if (!item.variant || seenVariants.has(item.variant)) return false;
          seenVariants.add(item.variant);
          return true;
        });
      return {
        hasMultipleBrands: Boolean(cat.hasMultipleBrands || items.length > 1),
        none: items.length === 0,
        items,
      };
    };

    const cleanSide: ToiletAssetSideData = {
      closet: sanitizeCategory(sideData.closet),
      ...(type === 'Pria' ? { urinoir: sanitizeCategory(sideData.urinoir) } : {}),
      wastafel: sanitizeCategory(sideData.wastafel),
      kran: sideData.kran ? sanitizeCategory(sideData.kran) : undefined,
      bidet: sideData.bidet ? sanitizeBidetCategory(sideData.bidet) : undefined,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    const idx = all.findIndex((r) => r.outletId === normId);
    const existing = idx >= 0 ? all[idx] : undefined;
    const nextRecord: ToiletAssetRecord = {
      id: normId,
      outletId: normId,
      pria: type === 'Pria' ? cleanSide : existing?.pria,
      wanita: type === 'Wanita' ? cleanSide : existing?.wanita,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    if (idx >= 0) {
      all[idx] = nextRecord;
    } else {
      all.push(nextRecord);
    }

    safeSetLocalStorageItem(KEYS.TOILET_ASSETS, JSON.stringify(all));
    this.broadcastChange('toilet-assets');

    import('./supabase')
      .then((m) => {
        if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
          void (m as any).syncAdditionalModulesToSupabase(['toilet_assets']);
        }
      })
      .catch(() => {});

    return all;
  },

  calcDateDiffDays(startDate: string, endDate: string): number {
    const parseUtc = (s: string): number | null => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
      if (!m) return null;
      return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    };
    const startMs = parseUtc(startDate);
    const endMs = parseUtc(endDate);
    if (startMs === null || endMs === null) return 0;
    return Math.max(0, Math.round((endMs - startMs) / 86400000));
  },

  getDeletedDamageSignatures(): Set<string> {
    try {
      const raw = safeGetLocalStorageItem('cinema_xxi_deleted_damage_ids');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map((x) => String(x))) : new Set();
    } catch {
      return new Set();
    }
  },

  addDeletedDamageSignature(rec: ToiletDamageHistoryRecord): void {
    try {
      const set = this.getDeletedDamageSignatures();
      const normOutletId = resolveMigratedOutletId(rec.outletId);
      set.add(rec.id);
      set.add(`${normOutletId}_${rec.toiletType}_${String(rec.itemKey)}_${rec.startDate}`);
      safeSetLocalStorageItem('cinema_xxi_deleted_damage_ids', JSON.stringify(Array.from(set)));
    } catch {
      // ignore
    }
  },

  getToiletDamageHistory(): ToiletDamageHistoryRecord[] {
    const raw = safeGetLocalStorageItem(KEYS.TOILET_DAMAGE_HISTORY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const toSafeStr = (v: unknown, fallback = ''): string =>
        typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : fallback;
      const map = new Map<string, ToiletDamageHistoryRecord>();
      parsed.forEach((rec: any) => {
        if (!rec || !rec.id || !rec.outletId || !rec.itemKey) return;
        const normOutletId = resolveMigratedOutletId(toSafeStr(rec.outletId));
        if (!normOutletId) return;
        const itemKeyStr = toSafeStr(rec.itemKey);
        const startDateStr = toSafeStr(rec.startDate) || toSafeStr(rec.lastDamagedDate);
        const lastDamagedDateStr = toSafeStr(rec.lastDamagedDate) || startDateStr;
        const fixedDateStr = toSafeStr(rec.fixedDate) || undefined;
        const rawBrand = normalizeToiletBrandName(rec.brand);
        const rawOutletName = toSafeStr(rec.outletName).trim();
        const rawItemLabel = toSafeStr(rec.itemLabel).trim();
        const fallbackLabel =
          CHECKLIST_ITEMS.find((ci) => ci.key === itemKeyStr)?.label || itemKeyStr;
        const normalized: ToiletDamageHistoryRecord = {
          ...rec,
          id: toSafeStr(rec.id),
          outletId: normOutletId,
          outletName: rawOutletName || undefined,
          itemKey: itemKeyStr as keyof ToiletChecklist,
          itemLabel: rawItemLabel || fallbackLabel,
          brand: rawBrand || undefined,
          status: rec.status === 'FIXED' ? 'FIXED' : 'OPEN',
          toiletType: rec.toiletType === 'Wanita' ? 'Wanita' : 'Pria',
          startDate: startDateStr,
          startShow: Number(rec.startShow) || 1,
          reportedBy: toSafeStr(rec.reportedBy, 'Cinema Staff') || 'Cinema Staff',
          lastDamagedDate: lastDamagedDateStr,
          lastDamagedShow: Number(rec.lastDamagedShow) || Number(rec.startShow) || 1,
          fixedDate: fixedDateStr,
          fixedShow: rec.fixedShow ? Number(rec.fixedShow) || undefined : undefined,
          fixedBy: toSafeStr(rec.fixedBy).trim() || undefined,
          durationDays:
            typeof rec.durationDays === 'number' && Number.isFinite(rec.durationDays)
              ? rec.durationDays
              : undefined,
          notes: toSafeStr(rec.notes).trim() || undefined,
          repairNote: toSafeStr(rec.repairNote).trim() || undefined,
          updatedAt:
            toSafeStr(rec.updatedAt) ||
            fixedDateStr ||
            lastDamagedDateStr ||
            startDateStr ||
            '',
        };
        const existing = map.get(normalized.id);
        if (!existing || normalized.updatedAt >= existing.updatedAt) {
          map.set(normalized.id, normalized);
        }
      });
      return Array.from(map.values()).sort((a, b) => {
        if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
        const cmpDate = (b.startDate || '').localeCompare(a.startDate || '');
        if (cmpDate !== 0) return cmpDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    } catch {
      return [];
    }
  },

  saveToiletDamageHistoryList(
    records: ToiletDamageHistoryRecord[],
    skipSync = false
  ): ToiletDamageHistoryRecord[] {
    const map = new Map<string, ToiletDamageHistoryRecord>();
    const openByKey = new Map<string, string>();

    records.forEach((rec) => {
      if (!rec || !rec.id || !rec.outletId || !rec.itemKey) return;
      const normOutletId = resolveMigratedOutletId(rec.outletId);
      const normalizedBrand = normalizeToiletBrandName(rec.brand);
      const normalized: ToiletDamageHistoryRecord = {
        ...rec,
        outletId: normOutletId,
        brand: normalizedBrand || undefined,
        status: rec.status === 'FIXED' ? 'FIXED' : 'OPEN',
        toiletType: rec.toiletType === 'Wanita' ? 'Wanita' : 'Pria',
        startShow: Number(rec.startShow) || 1,
        lastDamagedShow: Number(rec.lastDamagedShow) || Number(rec.startShow) || 1,
      };

      const existingById = map.get(normalized.id);
      if (existingById) {
        if ((normalized.updatedAt || '') >= (existingById.updatedAt || '')) {
          map.set(normalized.id, normalized);
        }
        return;
      }

      if (normalized.status === 'OPEN') {
        const openKey = `${normOutletId}_${normalized.toiletType}_${String(normalized.itemKey)}`;
        const existingOpenId = openByKey.get(openKey);
        if (existingOpenId) {
          const cur = map.get(existingOpenId);
          if (cur && cur.status === 'OPEN') {
            const isOlderStart =
              normalized.startDate < cur.startDate ||
              (normalized.startDate === cur.startDate && normalized.startShow < cur.startShow);
            const isNewerDmg =
              normalized.lastDamagedDate > cur.lastDamagedDate ||
              (normalized.lastDamagedDate === cur.lastDamagedDate &&
                normalized.lastDamagedShow >= cur.lastDamagedShow);
            map.set(existingOpenId, {
              ...cur,
              outletName: cur.outletName || normalized.outletName,
              brand: cur.brand || normalized.brand,
              startDate: isOlderStart ? normalized.startDate : cur.startDate,
              startShow: isOlderStart ? normalized.startShow : cur.startShow,
              reportedBy: isOlderStart ? normalized.reportedBy : cur.reportedBy,
              lastDamagedDate: isNewerDmg ? normalized.lastDamagedDate : cur.lastDamagedDate,
              lastDamagedShow: isNewerDmg ? normalized.lastDamagedShow : cur.lastDamagedShow,
              notes: cur.notes || normalized.notes,
              updatedAt:
                (normalized.updatedAt || '') >= (cur.updatedAt || '')
                  ? normalized.updatedAt
                  : cur.updatedAt,
            });
            return;
          }
        }
        openByKey.set(openKey, normalized.id);
      }

      map.set(normalized.id, normalized);
    });

    const list = Array.from(map.values()).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
      const cmpDate = (b.startDate || '').localeCompare(a.startDate || '');
      if (cmpDate !== 0) return cmpDate;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
    safeSetLocalStorageItem(KEYS.TOILET_DAMAGE_HISTORY, JSON.stringify(list));
    this.broadcastChange('toilet-damage-history');

    if (!skipSync) {
      import('./supabase')
        .then((m) => {
          if (typeof (m as any).syncAdditionalModulesToSupabase === 'function') {
            void (m as any).syncAdditionalModulesToSupabase(['toilet_damage_history']);
          }
        })
        .catch(() => {});
    }
    return list;
  },

  getOpenDamageMap(
    outletId: string,
    toiletType: 'Pria' | 'Wanita'
  ): Map<keyof ToiletChecklist, ToiletDamageHistoryRecord> {
    const normOutletId = resolveMigratedOutletId(outletId);
    const map = new Map<keyof ToiletChecklist, ToiletDamageHistoryRecord>();
    this.getToiletDamageHistory().forEach((rec) => {
      if (
        rec.status === 'OPEN' &&
        resolveMigratedOutletId(rec.outletId) === normOutletId &&
        rec.toiletType === toiletType
      ) {
        const existing = map.get(rec.itemKey);
        if (!existing || (rec.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(rec.itemKey, rec);
        }
      }
    });
    return map;
  },

  getAssetCategoryForChecklistItem(
    itemKey: keyof ToiletChecklist,
    toiletType: 'Pria' | 'Wanita'
  ): 'closet' | 'urinoir' | 'wastafel' | undefined {
    if (itemKey === 'closet') return 'closet';
    if (itemKey === 'urinoir' && toiletType === 'Pria') return 'urinoir';
    if (itemKey === 'wastafel') return 'wastafel';
    return undefined;
  },

  getAssetBrandsForChecklistItem(
    outletId: string,
    toiletType: 'Pria' | 'Wanita',
    itemKey: keyof ToiletChecklist
  ): Array<{ brand: string; count: number }> {
    const category = this.getAssetCategoryForChecklistItem(itemKey, toiletType);
    if (!category) return [];
    const assetRec = this.getToiletAssetByOutlet(outletId);
    const side = toiletType === 'Pria' ? assetRec?.pria : assetRec?.wanita;
    const catData = side?.[category];
    if (!catData || catData.none || !Array.isArray(catData.items)) return [];

    const byBrand = new Map<string, number>();
    catData.items.forEach((it) => {
      const cleanBrand = String(it?.brand || '').trim();
      const qty = Number(it?.count) || 0;
      if (!cleanBrand || qty <= 0) return;
      byBrand.set(cleanBrand, (byBrand.get(cleanBrand) || 0) + qty);
    });
    return Array.from(byBrand.entries()).map(([brand, count]) => ({ brand, count }));
  },

  reconcileDamageHistoryFromInspection(
    record: ToiletInspectionRecord,
    options?: {
      outletName?: string;
      damagedBrands?: Partial<Record<keyof ToiletChecklist, string>>;
      repairNotes?: Partial<Record<keyof ToiletChecklist, string>>;
      confirmedFixedKeys?: Array<keyof ToiletChecklist>;
    }
  ): ToiletDamageHistoryRecord[] {
    const normOutletId = resolveMigratedOutletId(record.outletId);
    const list = this.getToiletDamageHistory();
    const nowIso = new Date().toISOString();
    const confirmedSet = new Set<keyof ToiletChecklist>(options?.confirmedFixedKeys || []);
    const deletedSet = this.getDeletedDamageSignatures();
    let changed = false;

    const findOpenIdx = (itemKey: keyof ToiletChecklist) =>
      list.findIndex(
        (r) =>
          r.status === 'OPEN' &&
          resolveMigratedOutletId(r.outletId) === normOutletId &&
          r.toiletType === record.type &&
          r.itemKey === itemKey
      );

    for (const ci of CHECKLIST_ITEMS) {
      const itemKey = ci.key as keyof ToiletChecklist;
      const val = record.checklist?.[itemKey];
      const itemLabel =
        itemKey === 'urinoir' && record.type === 'Wanita' ? 'Dispenser FHU' : ci.label;
      const assetCategory = this.getAssetCategoryForChecklistItem(itemKey, record.type);
      const openIdx = findOpenIdx(itemKey);

      if (val === 'R') {
        const brandOptions = this.getAssetBrandsForChecklistItem(
          normOutletId,
          record.type,
          itemKey
        );
        const autoSingleBrand = brandOptions.length === 1 ? brandOptions[0].brand : undefined;
        const pickedBrand = options?.damagedBrands?.[itemKey]?.trim();

        if (openIdx >= 0) {
          const cur = list[openIdx];
          const nextBrand = pickedBrand || cur.brand || autoSingleBrand;
          const isOlderStart =
            record.date < cur.startDate ||
            (record.date === cur.startDate && Number(record.showNumber) < cur.startShow);
          const isNewerDamaged =
            record.date > cur.lastDamagedDate ||
            (record.date === cur.lastDamagedDate && Number(record.showNumber) >= cur.lastDamagedShow);

          list[openIdx] = {
            ...cur,
            outletName: options?.outletName || cur.outletName,
            itemLabel,
            assetCategory: assetCategory || cur.assetCategory,
            brand: nextBrand,
            startDate: isOlderStart ? record.date : cur.startDate,
            startShow: isOlderStart ? Number(record.showNumber) : cur.startShow,
            reportedBy: isOlderStart ? record.inspectorName || cur.reportedBy : cur.reportedBy,
            lastDamagedDate: isNewerDamaged ? record.date : cur.lastDamagedDate,
            lastDamagedShow: isNewerDamaged ? Number(record.showNumber) : cur.lastDamagedShow,
            notes: cur.notes || record.notes || undefined,
            updatedAt: nowIso,
          };
          changed = true;
        } else {
          const insideResolvedWindow = list.some(
            (r) =>
              r.status === 'FIXED' &&
              resolveMigratedOutletId(r.outletId) === normOutletId &&
              r.toiletType === record.type &&
              r.itemKey === itemKey &&
              record.date >= r.startDate &&
              r.fixedDate !== undefined &&
              record.date <= r.fixedDate
          );
          const detId = `dmg_${normOutletId}_${record.type}_${String(itemKey)}_${record.date}_s${Number(record.showNumber) || 1}`;
          const detSig = `${normOutletId}_${record.type}_${String(itemKey)}_${record.date}`;
          if (!insideResolvedWindow && !deletedSet.has(detId) && !deletedSet.has(detSig)) {
            const newTicket: ToiletDamageHistoryRecord = {
              id: detId,
              outletId: normOutletId,
              outletName: options?.outletName,
              toiletType: record.type,
              itemKey,
              itemLabel,
              assetCategory,
              brand: pickedBrand || autoSingleBrand,
              status: 'OPEN',
              startDate: record.date,
              startShow: Number(record.showNumber) || 1,
              reportedBy: record.inspectorName || 'Cinema Staff',
              lastDamagedDate: record.date,
              lastDamagedShow: Number(record.showNumber) || 1,
              notes: record.notes || undefined,
              updatedAt: nowIso,
            };
            list.push(newTicket);
            changed = true;
          }
        }
      } else if (val === 'K') {
        if (openIdx >= 0) {
          const cur = list[openIdx];
          const isNewerDamaged =
            record.date > cur.lastDamagedDate ||
            (record.date === cur.lastDamagedDate && Number(record.showNumber) >= cur.lastDamagedShow);
          if (isNewerDamaged) {
            list[openIdx] = {
              ...cur,
              lastDamagedDate: record.date,
              lastDamagedShow: Number(record.showNumber) || cur.lastDamagedShow,
              updatedAt: nowIso,
            };
            changed = true;
          }
        }
      } else if (val === 'B') {
        if (openIdx >= 0) {
          const cur = list[openIdx];
          const isSameOrLater =
            record.date > cur.startDate ||
            (record.date === cur.startDate && Number(record.showNumber) >= cur.startShow);
          if (isSameOrLater && (confirmedSet.size === 0 || confirmedSet.has(itemKey))) {
            list[openIdx] = {
              ...cur,
              outletName: options?.outletName || cur.outletName,
              status: 'FIXED',
              fixedDate: record.date,
              fixedShow: Number(record.showNumber) || 1,
              fixedBy: record.inspectorName || 'Cinema Staff',
              durationDays: this.calcDateDiffDays(cur.startDate, record.date),
              repairNote: options?.repairNotes?.[itemKey]?.trim() || cur.repairNote,
              updatedAt: nowIso,
            };
            changed = true;
          }
        }
      }
    }

    if (!changed) return list;
    return this.saveToiletDamageHistoryList(list);
  },

  backfillDamageHistoryFromInspections(options?: {
    skipSync?: boolean;
    inspections?: ToiletInspectionRecord[];
  }): ToiletDamageHistoryRecord[] {
    try {
      const EXCLUDED = new Set([
        'hs-aeon-sentul-xxi',
        'hs-margo-city-xxi',
        'premiere-pesona-square-xxi',
      ]);
      const rawInspections = options?.inspections ?? this.getInspections();
      const inspections = (Array.isArray(rawInspections) ? rawInspections : []).filter(
        (ins) =>
          ins &&
          typeof ins.outletId === 'string' &&
          typeof ins.date === 'string' &&
          ins.date.trim() !== '' &&
          !EXCLUDED.has(resolveMigratedOutletId(ins.outletId))
      );
      if (inspections.length === 0) {
        return this.getToiletDamageHistory();
      }

      const outletNameMap = new Map<string, string>();
      [...this.getOutlets(), ...APAR_EXTRA_OUTLETS].forEach((o) => {
        if (o?.id && o?.name) {
          const nid = resolveMigratedOutletId(String(o.id));
          if (!outletNameMap.has(nid)) {
            outletNameMap.set(nid, formatCardInspectionOutletName(String(o.name)));
          }
        }
      });

      const sortedInspections = [...inspections].sort((a, b) => {
        const cmpDate = String(a.date || '').localeCompare(String(b.date || ''));
        if (cmpDate !== 0) return cmpDate;
        const cmpShow = (Number(a.showNumber) || 1) - (Number(b.showNumber) || 1);
        if (cmpShow !== 0) return cmpShow;
        return String((a as any).updatedAt || '').localeCompare(String((b as any).updatedAt || ''));
      });

    const list = [...this.getToiletDamageHistory()];
    const deletedSet = this.getDeletedDamageSignatures();
    const nowIso = new Date().toISOString();
    let changed = false;

    const openIdxMap = new Map<string, number>();
    const resolvedWindows = new Map<string, Array<{ startDate: string; fixedDate: string }>>();

    list.forEach((rec, idx) => {
      const normId = resolveMigratedOutletId(rec.outletId);
      const k = `${normId}_${rec.toiletType}_${String(rec.itemKey)}`;
      if (rec.status === 'OPEN') {
        if (!openIdxMap.has(k)) {
          openIdxMap.set(k, idx);
        }
      } else if (rec.status === 'FIXED' && rec.fixedDate) {
        const arr = resolvedWindows.get(k) || [];
        arr.push({ startDate: rec.startDate, fixedDate: rec.fixedDate });
        resolvedWindows.set(k, arr);
      }
    });

    const assetSingleBrandCache = new Map<string, string | undefined>();
    const getSingleBrandCached = (
      normOutletId: string,
      toiletType: 'Pria' | 'Wanita',
      itemKey: keyof ToiletChecklist
    ): string | undefined => {
      const ck = `${normOutletId}_${toiletType}_${String(itemKey)}`;
      if (assetSingleBrandCache.has(ck)) return assetSingleBrandCache.get(ck);
      const opts = this.getAssetBrandsForChecklistItem(normOutletId, toiletType, itemKey);
      const b = opts.length === 1 ? opts[0].brand : undefined;
      assetSingleBrandCache.set(ck, b);
      return b;
    };

    for (const record of sortedInspections) {
      const normOutletId = resolveMigratedOutletId(record.outletId);
      const resolvedOutletName = outletNameMap.get(normOutletId);
      const toiletType: 'Pria' | 'Wanita' = record.type === 'Wanita' ? 'Wanita' : 'Pria';
      const showNum = Number(record.showNumber) || 1;

      for (const ci of CHECKLIST_ITEMS) {
        const itemKey = ci.key as keyof ToiletChecklist;
        const val = record.checklist?.[itemKey];
        if (val !== 'R' && val !== 'K' && val !== 'B') continue;

        const mapKey = `${normOutletId}_${toiletType}_${String(itemKey)}`;
        const itemLabel =
          itemKey === 'urinoir' && toiletType === 'Wanita' ? 'Dispenser FHU' : ci.label;
        const assetCategory = this.getAssetCategoryForChecklistItem(itemKey, toiletType);
        const openIdx = openIdxMap.get(mapKey);

        if (val === 'R') {
          const autoSingleBrand = getSingleBrandCached(normOutletId, toiletType, itemKey);
          if (openIdx !== undefined) {
            const cur = list[openIdx];
            const isOlderStart =
              record.date < cur.startDate ||
              (record.date === cur.startDate && showNum < cur.startShow);
            const isNewerDamaged =
              record.date > cur.lastDamagedDate ||
              (record.date === cur.lastDamagedDate && showNum > cur.lastDamagedShow);
            const nextBrand = cur.brand || autoSingleBrand;
            const nextOutletName = resolvedOutletName || cur.outletName;

            if (
              isOlderStart ||
              isNewerDamaged ||
              (!cur.brand && nextBrand) ||
              (!cur.outletName && nextOutletName)
            ) {
              list[openIdx] = {
                ...cur,
                outletName: nextOutletName,
                itemLabel,
                assetCategory: assetCategory || cur.assetCategory,
                brand: nextBrand,
                startDate: isOlderStart ? record.date : cur.startDate,
                startShow: isOlderStart ? showNum : cur.startShow,
                reportedBy: isOlderStart ? record.inspectorName || cur.reportedBy : cur.reportedBy,
                lastDamagedDate: isNewerDamaged ? record.date : cur.lastDamagedDate,
                lastDamagedShow: isNewerDamaged ? showNum : cur.lastDamagedShow,
                notes: cur.notes || record.notes || undefined,
                updatedAt: nowIso,
              };
              changed = true;
            }
          } else {
            const windows = resolvedWindows.get(mapKey) || [];
            const insideResolved = windows.some(
              (w) => record.date >= w.startDate && record.date <= w.fixedDate
            );
            const detId = `dmg_${normOutletId}_${toiletType}_${String(itemKey)}_${record.date}_s${showNum}`;
            const detSig = `${normOutletId}_${toiletType}_${String(itemKey)}_${record.date}`;
            if (!insideResolved && !deletedSet.has(detId) && !deletedSet.has(detSig)) {
              const newTicket: ToiletDamageHistoryRecord = {
                id: detId,
                outletId: normOutletId,
                outletName: resolvedOutletName,
                toiletType,
                itemKey,
                itemLabel,
                assetCategory,
                brand: autoSingleBrand,
                status: 'OPEN',
                startDate: record.date,
                startShow: showNum,
                reportedBy: record.inspectorName || 'Cinema Staff',
                lastDamagedDate: record.date,
                lastDamagedShow: showNum,
                notes: record.notes || undefined,
                updatedAt: nowIso,
              };
              const newIdx = list.push(newTicket) - 1;
              openIdxMap.set(mapKey, newIdx);
              changed = true;
            }
          }
        } else if (val === 'K') {
          if (openIdx !== undefined) {
            const cur = list[openIdx];
            const isNewerDamaged =
              record.date > cur.lastDamagedDate ||
              (record.date === cur.lastDamagedDate && showNum > cur.lastDamagedShow);
            if (isNewerDamaged) {
              list[openIdx] = {
                ...cur,
                lastDamagedDate: record.date,
                lastDamagedShow: showNum,
                updatedAt: nowIso,
              };
              changed = true;
            }
          }
        } else if (val === 'B') {
          if (openIdx !== undefined) {
            const cur = list[openIdx];
            const isStrictlyLater =
              record.date > cur.startDate ||
              (record.date === cur.startDate && showNum > cur.startShow);
            if (isStrictlyLater) {
              list[openIdx] = {
                ...cur,
                outletName: resolvedOutletName || cur.outletName,
                status: 'FIXED',
                fixedDate: record.date,
                fixedShow: showNum,
                fixedBy: record.inspectorName || 'Cinema Staff',
                durationDays: this.calcDateDiffDays(cur.startDate, record.date),
                updatedAt: nowIso,
              };
              openIdxMap.delete(mapKey);
              const arr = resolvedWindows.get(mapKey) || [];
              arr.push({ startDate: cur.startDate, fixedDate: record.date });
              resolvedWindows.set(mapKey, arr);
              changed = true;
            }
          }
        }
      }
    }

      if (!changed) return list;
      return this.saveToiletDamageHistoryList(list, Boolean(options?.skipSync));
    } catch {
      return this.getToiletDamageHistory();
    }
  },

  markDamageHistoryFixed(
    id: string,
    fixedBy: string,
    fixedDate?: string,
    repairNote?: string
  ): ToiletDamageHistoryRecord[] {
    const list = this.getToiletDamageHistory();
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) return list;
    const target = list[idx];
    const resolvedFixedDate =
      fixedDate ||
      (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
      })();
    list[idx] = {
      ...target,
      status: 'FIXED',
      fixedDate: resolvedFixedDate,
      fixedBy: fixedBy || 'Management',
      durationDays: this.calcDateDiffDays(target.startDate, resolvedFixedDate),
      repairNote: repairNote?.trim() || target.repairNote,
      updatedAt: new Date().toISOString(),
    };
    return this.saveToiletDamageHistoryList(list);
  },

  deleteDamageHistoryRecord(id: string): ToiletDamageHistoryRecord[] {
    const curList = this.getToiletDamageHistory();
    const target = curList.find((r) => r.id === id);
    if (target) {
      this.addDeletedDamageSignature(target);
    }
    const list = curList.filter((r) => r.id !== id);
    return this.saveToiletDamageHistoryList(list);
  },

  getInspectionHiddenOutletsState(): {
    ids: string[];
    updatedAt: string;
    deletedAt: Record<string, string>;
    restoredAt: Record<string, string>;
  } {
    try {
      const raw = safeGetLocalStorageItem('cinema_xxi_inspection_hidden_outlets');
      if (!raw) return { ids: [], updatedAt: '', deletedAt: {}, restoredAt: {} };
      const parsed = JSON.parse(raw);
      const normMap = (obj: any): Record<string, string> => {
        const out: Record<string, string> = {};
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          for (const [k, v] of Object.entries(obj)) {
            const normK = resolveMigratedOutletId(String(k || '').trim());
            const ts = String(v || '').trim();
            if (normK && ts && (!out[normK] || ts > out[normK])) {
              out[normK] = ts;
            }
          }
        }
        return out;
      };

      if (Array.isArray(parsed)) {
        const clean = Array.from(
          new Set(
            parsed.map((v) => resolveMigratedOutletId(String(v || '').trim())).filter(Boolean)
          )
        );
        const deletedAt: Record<string, string> = {};
        clean.forEach((id) => {
          deletedAt[id] = '2026-01-01T00:00:00.000Z';
        });
        return { ids: clean, updatedAt: clean.length > 0 ? '2026-01-01T00:00:00.000Z' : '', deletedAt, restoredAt: {} };
      }

      if (parsed && typeof parsed === 'object') {
        const updatedAt = String(parsed.updatedAt || '');
        const deletedAt = normMap(parsed.deletedAt);
        const restoredAt = normMap(parsed.restoredAt);
        const rawIds: string[] = Array.isArray(parsed.ids)
          ? Array.from(
              new Set<string>(
                parsed.ids
                  .map((v: any) => resolveMigratedOutletId(String(v || '').trim()))
                  .filter(Boolean)
              )
            )
          : [];
        const fallbackDelTs = updatedAt || '2026-01-01T00:00:00.000Z';
        rawIds.forEach((id) => {
          if (!deletedAt[id] && (!restoredAt[id] || fallbackDelTs > restoredAt[id])) {
            deletedAt[id] = fallbackDelTs;
          }
        });
        const activeHiddenIds = Array.from(
          new Set([
            ...rawIds.filter((id) => (deletedAt[id] || fallbackDelTs) > (restoredAt[id] || '')),
            ...Object.keys(deletedAt).filter((id) => (deletedAt[id] || '') > (restoredAt[id] || '')),
          ])
        );
        return { ids: activeHiddenIds, updatedAt, deletedAt, restoredAt };
      }
      return { ids: [], updatedAt: '', deletedAt: {}, restoredAt: {} };
    } catch {
      return { ids: [], updatedAt: '', deletedAt: {}, restoredAt: {} };
    }
  },

  getInspectionHiddenOutletIds(): string[] {
    return this.getInspectionHiddenOutletsState().ids;
  },

  saveInspectionHiddenOutletIds(
    ids: string[],
    skipSync = false,
    updatedAtOverride?: string
  ): string[] {
    const prevState = this.getInspectionHiddenOutletsState();
    const clean = Array.from(
      new Set(ids.map((v) => resolveMigratedOutletId(String(v || '').trim())).filter(Boolean))
    );
    const nextUpdatedAt = updatedAtOverride || new Date().toISOString();
    const deletedAt: Record<string, string> = { ...prevState.deletedAt };
    const restoredAt: Record<string, string> = { ...prevState.restoredAt };
    const nextSet = new Set(clean);
    const prevSet = new Set(prevState.ids);

    clean.forEach((id) => {
      if (!prevSet.has(id) || !deletedAt[id] || (restoredAt[id] || '') >= (deletedAt[id] || '')) {
        deletedAt[id] = nextUpdatedAt;
      }
    });

    prevState.ids.forEach((id) => {
      if (!nextSet.has(id)) {
        restoredAt[id] = nextUpdatedAt;
      }
    });

    safeSetLocalStorageItem(
      'cinema_xxi_inspection_hidden_outlets',
      JSON.stringify({
        ids: clean,
        updatedAt: nextUpdatedAt,
        deletedAt,
        restoredAt,
      })
    );
    this.broadcastChange('inspection-hidden-outlets');
    if (!skipSync) {
      import('./supabase')
        .then((m) => {
          if (typeof (m as any).syncInspectionHiddenOutletsNow === 'function') {
            return (m as any).syncInspectionHiddenOutletsNow();
          }
          return m.syncAdditionalModulesToSupabase(['inspection_hidden_outlets']);
        })
        .catch(() => {});
    }
    return clean;
  },

  mergeRemoteInspectionHiddenOutlets(
    payload: any,
    remoteUpdatedAtOverride?: string
  ): { changed: boolean; ids: string[] } {
    if (!payload || typeof payload !== 'object') {
      return { changed: false, ids: this.getInspectionHiddenOutletIds() };
    }
    const localState = this.getInspectionHiddenOutletsState();
    const remoteUpdatedAt = String(payload.updatedAt || remoteUpdatedAtOverride || '');
    const remoteRawIds: string[] = Array.isArray(payload.ids)
      ? Array.from(
          new Set<string>(
            payload.ids
              .map((v: any) => resolveMigratedOutletId(String(v || '').trim()))
              .filter(Boolean)
          )
        )
      : [];

    const hasExplicitMaps =
      (payload.deletedAt && typeof payload.deletedAt === 'object') ||
      (payload.restoredAt && typeof payload.restoredAt === 'object');

    // Ignore uninitialized empty legacy payloads so they never overwrite local deletions
    if (!hasExplicitMaps && remoteRawIds.length === 0) {
      return { changed: false, ids: localState.ids };
    }

    const deletedAt: Record<string, string> = { ...localState.deletedAt };
    const restoredAt: Record<string, string> = { ...localState.restoredAt };

    if (payload.deletedAt && typeof payload.deletedAt === 'object') {
      for (const [k, v] of Object.entries(payload.deletedAt)) {
        const normK = resolveMigratedOutletId(String(k || '').trim());
        const ts = String(v || '').trim();
        if (normK && ts && (!deletedAt[normK] || ts > deletedAt[normK])) {
          deletedAt[normK] = ts;
        }
      }
    }
    if (payload.restoredAt && typeof payload.restoredAt === 'object') {
      for (const [k, v] of Object.entries(payload.restoredAt)) {
        const normK = resolveMigratedOutletId(String(k || '').trim());
        const ts = String(v || '').trim();
        if (normK && ts && (!restoredAt[normK] || ts > restoredAt[normK])) {
          restoredAt[normK] = ts;
        }
      }
    }

    const fallbackDelTs = remoteUpdatedAt || '2026-01-01T00:00:00.000Z';
    remoteRawIds.forEach((id) => {
      const hasRemoteDel = payload.deletedAt && typeof payload.deletedAt === 'object' && payload.deletedAt[id];
      if (!hasRemoteDel && (!deletedAt[id] || fallbackDelTs > deletedAt[id])) {
        deletedAt[id] = fallbackDelTs;
      }
    });

    const allCandidateIds = new Set<string>([
      ...localState.ids,
      ...remoteRawIds,
      ...Object.keys(deletedAt),
    ]);
    const nextIds = Array.from(allCandidateIds).filter(
      (id) => (deletedAt[id] || '') > (restoredAt[id] || '')
    );

    const bestUpdatedAt =
      remoteUpdatedAt && (!localState.updatedAt || remoteUpdatedAt > localState.updatedAt)
        ? remoteUpdatedAt
        : localState.updatedAt || remoteUpdatedAt;

    const prevJson = JSON.stringify({
      ids: [...localState.ids].sort(),
      deletedAt: localState.deletedAt,
      restoredAt: localState.restoredAt,
    });
    const nextJson = JSON.stringify({
      ids: [...nextIds].sort(),
      deletedAt,
      restoredAt,
    });

    if (prevJson !== nextJson || bestUpdatedAt !== localState.updatedAt) {
      safeSetLocalStorageItem(
        'cinema_xxi_inspection_hidden_outlets',
        JSON.stringify({
          ids: nextIds,
          updatedAt: bestUpdatedAt,
          deletedAt,
          restoredAt,
        })
      );
      this.broadcastChange('inspection-hidden-outlets');
      return { changed: true, ids: nextIds };
    }

    return { changed: false, ids: localState.ids };
  },
};

