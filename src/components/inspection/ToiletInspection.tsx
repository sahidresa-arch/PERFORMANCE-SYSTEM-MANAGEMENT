import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  User,
  Outlet,
  ToiletInspectionRecord,
  ToiletChecklist,
  ToiletAssetRecord,
  ToiletAssetSideData,
  ToiletInspectionPhoto,
  ToiletPhotoSlotKey,
  ToiletDamageHistoryRecord,
} from '../../types';
import { StorageService } from '../../lib/storage';
import { CHECKLIST_ITEMS } from '../../lib/constants';
import {
  APAR_EXTRA_OUTLETS,
  EXTRA_MAINTENANCE_AREAS,
  compareOutletsPairedOrder,
  formatCardInspectionOutletName,
  resolveMigratedOutletId,
} from '../../lib/data/aparExtraOutlets';
import { ToiletAssetModal } from './ToiletAssetModal';
import { ToiletAssetsView } from './ToiletAssetsView';
import { DriveSetupModal } from './DriveSetupModal';
import { InspectionPhotoGalleryModal } from './InspectionPhotoGalleryModal';
import {
  CapturedInspectionPhotoDraft,
  DriveConfigStatus,
  fetchDriveConfigStatus,
  processInspectionPhoto,
  uploadInspectionPhotoDraftsToDrive,
} from '../../lib/photoUtils';
import {
  ClipboardCheck,
  Save,
  Check,
  Eye,
  Smile,
  AlertTriangle,
  Lock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Building2,
  Calendar,
  UserCheck,
  FileText,
  Clock,
  ArrowRight,
  ShieldAlert,
  Wind,
  Layers,
  Box,
  DoorClosed,
  Trash2,
  Bath,
  Droplet,
  Droplets,
  Wrench,
  Lightbulb,
  Filter,
  Cpu,
  Leaf,
  CheckSquare,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Database,
  Camera,
  HardDrive,
  Loader2,
  ZoomIn,
  Anchor,
  Sticker,
  Archive,
  Fan,
  Settings2,
  CloudDownload,
  RefreshCw,
} from 'lucide-react';
import type { CloudRecoveryScanResult } from '../../lib/supabase';

const ASSET_PROMPT_EFFECTIVE_DATE = '2026-12-04';
const PHOTO_PROMPT_EFFECTIVE_DATE = '2026-12-07';

interface ToiletInspectionProps {
  currentUser: User | null;
  selectedDate: string;
  onDateChange: (date: string) => void;
  initialMode?: 'dashboard' | 'form' | 'assets';
  onNavigateToForm?: () => void;
  onNavigateToDashboard?: () => void;
}

const getChecklistIcon = (key: string) => {
  switch (key) {
    case 'bau': return <Wind className="w-4 h-4 text-amber-600" />;
    case 'lantai': return <Layers className="w-4 h-4 text-blue-600" />;
    case 'dinding': return <Box className="w-4 h-4 text-slate-600" />;
    case 'pintu': return <DoorClosed className="w-4 h-4 text-amber-700" />;
    case 'tSampah': return <Trash2 className="w-4 h-4 text-rose-600" />;
    case 'cermin': return <Sparkles className="w-4 h-4 text-cyan-600" />;
    case 'closet': return <Bath className="w-4 h-4 text-indigo-600" />;
    case 'urinoir': return <Droplet className="w-4 h-4 text-teal-600" />;
    case 'tissu': return <FileText className="w-4 h-4 text-orange-600" />;
    case 'wastafel': return <Bath className="w-4 h-4 text-sky-600" />;
    case 'soap': return <Droplets className="w-4 h-4 text-pink-600" />;
    case 'janitor': return <Wrench className="w-4 h-4 text-slate-700" />;
    case 'lampu': return <Lightbulb className="w-4 h-4 text-yellow-500" />;
    case 'floorDrain': return <Filter className="w-4 h-4 text-purple-600" />;
    case 'calmatic': return <Cpu className="w-4 h-4 text-emerald-600" />;
    case 'calfresh': return <Leaf className="w-4 h-4 text-green-600" />;
    case 'gantungan': return <Anchor className="w-4 h-4 text-violet-600" />;
    case 'sticker': return <Sticker className="w-4 h-4 text-fuchsia-600" />;
    case 'fhu': return <Archive className="w-4 h-4 text-rose-500" />;
    case 'exhaust': return <Fan className="w-4 h-4 text-cyan-700" />;
    default: return <CheckSquare className="w-4 h-4 text-slate-500" />;
  }
};

const DEFAULT_CHECKLIST: ToiletChecklist = {
  bau: '',
  lantai: '',
  dinding: '',
  pintu: '',
  tSampah: '',
  cermin: '',
  closet: '',
  urinoir: '',
  tissu: '',
  wastafel: '',
  soap: '',
  janitor: '',
  lampu: '',
  floorDrain: '',
  calmatic: '',
  calfresh: '',
  gantungan: '',
  sticker: '',
  fhu: '',
  exhaust: '',
};

const normalizeOutletBaseName = (name: string) => {
  const raw = (name || '').trim().toUpperCase();
  if (raw === 'CAFE BTM XXI' || raw === 'DELUXE BTM XXI') return 'BTM XXI BOGOR';
  return raw.replace(/^(?:CAFE|DELUXE)\s+/i, '').trim();
};

const isExcludedFromToiletInspection = (outlet: { id: string; name: string }) => {
  const upperName = (outlet.name || '').toUpperCase();
  return (
    outlet.id === 'hs-aeon-sentul-xxi' ||
    outlet.id === 'hs-margo-city-xxi' ||
    outlet.id === 'premiere-pesona-square-xxi' ||
    upperName.includes('HS AEON SENTUL') ||
    upperName.includes('HS MARGO CITY') ||
    upperName.includes('PREMIERE PESONA SQUARE')
  );
};

const PHOTO_TRIAL_OUTLET_IDS = new Set([
  'apar-extra-alam-sutera-xxi',
  'apar-extra-cafe-alam-sutera-xxi',
  'apar-extra-premiere-alam-sutera-xxi',
  'apar-extra-imax-alam-sutera-xxi',
  'the-park-sawangan-xxi',
  'margo-city-xxi',
  'premiere-margo-city-xxi',
  'pesona-square-xxi',
  'citymall-cimanggis-xxi',
  'plaza-jambu-dua-xxi',
  'q-square-xxi',
  'ciplaz-parung-xxi',
  'deluxe-ciplaz-parung-xxi',
  'apar-extra-ciplaz-parung-xxi',
  'apar-extra-deluxe-ciplaz-parung-xxi',
  'depok-xxi',
  'cibinong-xxi',
  'living-world-kota-wisata-xxi',
  'metmall-cileungsi-xxi',
]);

const isPhotoTrialOutlet = (
  outlet?: { id?: string | null; name?: string | null; areaId?: string | null } | null
): boolean => {
  if (!outlet) return false;
  if ((outlet.areaId || '').trim().toLowerCase() === 'area-bogor-1-depok') {
    return true;
  }
  const rawId = (outlet.id || '').trim().toLowerCase();
  const migratedId = resolveMigratedOutletId(outlet.id).toLowerCase();
  const upperName = (outlet.name || '').trim().toUpperCase();
  return (
    PHOTO_TRIAL_OUTLET_IDS.has(rawId) ||
    PHOTO_TRIAL_OUTLET_IDS.has(migratedId) ||
    upperName.includes('ALAM SUTERA') ||
    upperName.includes('THE PARK SAWANGAN') ||
    upperName.includes('CIPLAZ PARUNG')
  );
};

export const ToiletInspection: React.FC<ToiletInspectionProps> = ({
  currentUser,
  selectedDate,
  onDateChange,
  initialMode = 'form',
  onNavigateToForm,
  onNavigateToDashboard,
}) => {
  const [viewMode, setViewMode] = useState<'dashboard' | 'form' | 'assets'>(initialMode);
  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);
  const [outletCatalogRev, setOutletCatalogRev] = useState(0);
  const areas = useMemo(() => {
    const base = StorageService.getAreas();
    const merged = [...base];
    EXTRA_MAINTENANCE_AREAS.forEach((ea) => {
      if (
        !merged.some(
          (a) =>
            a.id === ea.id ||
            a.name.trim().toUpperCase() === ea.name.trim().toUpperCase()
        )
      ) {
        merged.push(ea);
      }
    });
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outletCatalogRev]);
  const roleStr = String(currentUser?.role || '').toLowerCase();
  const isManagerOrCleaner = Boolean(
    (roleStr === 'manager' || roleStr === 'cleaner' || roleStr === 'outlet' || roleStr === 'outlet_manager') &&
      currentUser?.outletId
  );
  const hasAssignedAreas =
    Array.isArray(currentUser?.assignedAreas) &&
    currentUser.assignedAreas.length > 0;
  const isAreaScoped = Boolean(
    (roleStr === 'area' || roleStr === 'area_manager') &&
      (hasAssignedAreas || currentUser?.areaId)
  );
  const canEditToiletAssets =
    roleStr === 'admin' ||
    roleStr === 'area_manager' ||
    roleStr === 'area' ||
    roleStr === 'manager' ||
    roleStr === 'outlet' ||
    roleStr === 'outlet_manager';
  const canManageInspectionOutlets =
    roleStr === 'admin' || roleStr === 'quality_control';
  const isAdminOnly = roleStr === 'admin';

  const [hiddenOutletIds, setHiddenOutletIds] = useState<string[]>(() =>
    StorageService.getInspectionHiddenOutletIds().map((id) => resolveMigratedOutletId(id))
  );
  const hiddenOutletIdSet = useMemo(
    () => new Set(hiddenOutletIds.map((id) => resolveMigratedOutletId(id))),
    [hiddenOutletIds]
  );

  const [isManageOutletsModalOpen, setIsManageOutletsModalOpen] = useState(false);
  const [manageOutletTab, setManageOutletTab] = useState<'active' | 'hidden'>('active');
  const [manageOutletSearch, setManageOutletSearch] = useState('');

  // Admin-only Selective Cloud Recovery State
  const [isCloudRecoveryModalOpen, setIsCloudRecoveryModalOpen] = useState(false);
  const [isScanningCloudRecovery, setIsScanningCloudRecovery] = useState(false);
  const [isPullingCloudRecovery, setIsPullingCloudRecovery] = useState(false);
  const [pullingCloudOutletId, setPullingCloudOutletId] = useState<string | null>(null);
  const [cloudRecoveryResult, setCloudRecoveryResult] = useState<CloudRecoveryScanResult | null>(null);
  const [cloudRecoveryNotice, setCloudRecoveryNotice] = useState('');
  const [cloudRecoverySearch, setCloudRecoverySearch] = useState('');
  const [cloudRecoveryDate, setCloudRecoveryDate] = useState<string>(selectedDate);

  const reloadHiddenOutlets = useCallback(() => {
    const next = StorageService.getInspectionHiddenOutletIds().map((id) =>
      resolveMigratedOutletId(id)
    );
    setHiddenOutletIds((prev) =>
      prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
    );
  }, []);

  const allInspectionCandidateOutlets = useMemo(() => {
    const baseOutlets = StorageService.getOutlets().filter(
      (o) => !isExcludedFromToiletInspection(o)
    );
    const merged = baseOutlets.map((o) => ({
      ...o,
      name: formatCardInspectionOutletName(o.name),
    }));
    const existingNames = new Set<string>();
    const existingIds = new Set<string>();
    baseOutlets.forEach((o) => {
      existingIds.add(resolveMigratedOutletId(o.id));
      existingNames.add((o.name || '').trim().toUpperCase());
      existingNames.add(normalizeOutletBaseName(o.name));
    });
    APAR_EXTRA_OUTLETS.forEach((extra) => {
      const upper = extra.name.trim().toUpperCase();
      const normExtraId = resolveMigratedOutletId(extra.id);
      if (
        !existingIds.has(normExtraId) &&
        !existingNames.has(upper) &&
        !isExcludedFromToiletInspection(extra)
      ) {
        merged.push({
          ...extra,
          name: formatCardInspectionOutletName(extra.name),
        });
      }
    });
    return merged.sort(compareOutletsPairedOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outletCatalogRev]);

  const rawOutlets = useMemo(
    () =>
      allInspectionCandidateOutlets.filter(
        (o) => !hiddenOutletIdSet.has(resolveMigratedOutletId(o.id))
      ),
    [allInspectionCandidateOutlets, hiddenOutletIdSet]
  );

  const hiddenOutletsList = useMemo(
    () =>
      allInspectionCandidateOutlets.filter((o) =>
        hiddenOutletIdSet.has(resolveMigratedOutletId(o.id))
      ),
    [allInspectionCandidateOutlets, hiddenOutletIdSet]
  );

  const handleHideOutlet = useCallback(
    (outletId: string) => {
      const normId = resolveMigratedOutletId(outletId);
      const next = Array.from(new Set([...hiddenOutletIds, normId]));
      StorageService.saveInspectionHiddenOutletIds(next);
      setHiddenOutletIds(next);
    },
    [hiddenOutletIds]
  );

  const handleRestoreOutlet = useCallback(
    (outletId: string) => {
      const normId = resolveMigratedOutletId(outletId);
      const next = hiddenOutletIds.filter((id) => resolveMigratedOutletId(id) !== normId);
      StorageService.saveInspectionHiddenOutletIds(next);
      setHiddenOutletIds(next);
    },
    [hiddenOutletIds]
  );

  const handleRestoreAllHiddenOutlets = useCallback(() => {
    StorageService.saveInspectionHiddenOutletIds([]);
    setHiddenOutletIds([]);
  }, []);

  const outlets = useMemo(() => {
    if (isManagerOrCleaner) {
      const targetOutletId = resolveMigratedOutletId(currentUser?.outletId);
      return rawOutlets.filter((o) => resolveMigratedOutletId(o.id) === targetOutletId);
    }
    if (isAreaScoped) {
      if (hasAssignedAreas && currentUser?.assignedAreas) {
        return rawOutlets.filter((o) =>
          currentUser.assignedAreas!.includes(o.areaId)
        );
      }
      if (currentUser?.areaId) {
        return rawOutlets.filter((o) => o.areaId === currentUser.areaId);
      }
    }
    return rawOutlets;
  }, [
    isManagerOrCleaner,
    isAreaScoped,
    hasAssignedAreas,
    rawOutlets,
    currentUser?.outletId,
    currentUser?.areaId,
    currentUser?.assignedAreas,
  ]);

  // Counts per Area (sama seperti APAR: Semua Area, Area Bogor 1 & Depok, Area Bogor 2, Belum Masuk Area)
  const areaCounts = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    let unassigned = 0;
    const byAreaId: Record<string, number> = {};
    areas.forEach((a) => {
      byAreaId[a.id] = 0;
    });
    outlets.forEach((o) => {
      if (o.areaId && knownAreaIds.has(o.areaId)) {
        byAreaId[o.areaId] = (byAreaId[o.areaId] || 0) + 1;
      } else {
        unassigned += 1;
      }
    });
    return {
      all: outlets.length,
      byAreaId,
      unassigned,
    };
  }, [outlets, areas]);

  // Filters for dashboard & form
  const [selectedAreaId, setSelectedAreaId] = useState<string>('');
  const [selectedOutletFilter, setSelectedOutletFilter] = useState<string>(
    isManagerOrCleaner ? currentUser!.outletId! : ''
  );
  const [dashboardSearch, setDashboardSearch] = useState<string>('');
  const [dashboardPage, setDashboardPage] = useState<number>(1);
  const [dashboardPageSize, setDashboardPageSize] = useState<number>(20);
  const [formAreaFilter, setFormAreaFilter] = useState<string>('');

  // Tab for Notification Outlet Status (default null / tertutup agar dashboard tetap ringkas)
  const [notifTab, setNotifTab] = useState<'pending' | 'partial' | 'complete' | null>(null);
  const [notifSearch, setNotifSearch] = useState<string>('');

  // Tab & search untuk pengelompokan Temuan Kerusakan Point R (default null / tertutup)
  const [selectedDamageGroup, setSelectedDamageGroup] = useState<string | null>(null);
  const [damageSearch, setDamageSearch] = useState<string>('');

  // Form State
  const defaultOutletId =
    (currentUser?.outletId &&
    rawOutlets.some(
      (o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(currentUser.outletId)
    )
      ? resolveMigratedOutletId(currentUser.outletId)
      : '') || (outlets.length > 0 ? outlets[0].id : '');
  const [formOutletId, setFormOutletId] = useState<string>(defaultOutletId);
  const [formToiletType, setFormToiletType] = useState<'Pria' | 'Wanita'>('Pria');

  const formFilteredOutlets = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    if (!formAreaFilter || isManagerOrCleaner || isAreaScoped) {
      return outlets;
    }
    if (formAreaFilter === 'unassigned') {
      return outlets.filter((o) => !o.areaId || !knownAreaIds.has(o.areaId));
    }
    return outlets.filter((o) => o.areaId === formAreaFilter);
  }, [outlets, areas, formAreaFilter, isManagerOrCleaner, isAreaScoped]);

  // Track if user explicitly clicked an already-completed Show to review/edit it
  const manualShowRef = React.useRef<string | null>(null);

  // All inspections for selected date (initialized immediately from fast in-memory cache)
  const [inspections, setInspections] = useState<ToiletInspectionRecord[]>(() =>
    StorageService.getInspections()
      .filter((ins: ToiletInspectionRecord) => {
        const normId = resolveMigratedOutletId(ins.outletId);
        return (
          ins.date === selectedDate &&
          ins.outletId !== 'hs-aeon-sentul-xxi' &&
          ins.outletId !== 'hs-margo-city-xxi' &&
          ins.outletId !== 'premiere-pesona-square-xxi' &&
          !hiddenOutletIdSet.has(normId)
        );
      })
      .map((ins) => ({
        ...ins,
        outletId: resolveMigratedOutletId(ins.outletId),
      }))
  );

  // Data Aset Toilet state & modal
  const [toiletAssets, setToiletAssets] = useState<ToiletAssetRecord[]>(() =>
    StorageService.getToiletAssets()
  );
  const [damageHistory, setDamageHistory] = useState<ToiletDamageHistoryRecord[]>(() =>
    StorageService.getToiletDamageHistory()
  );
  const [hasSyncedRemoteAssets, setHasSyncedRemoteAssets] = useState(false);
  const promptedAssetKeysRef = React.useRef<Set<string>>(new Set());
  const [assetModalState, setAssetModalState] = useState<{
    isOpen: boolean;
    mode: 'prompt' | 'edit';
    outletId: string;
    outletName: string;
    toiletType: 'Pria' | 'Wanita';
    showNumber?: number;
    initialData?: ToiletAssetSideData;
    pendingRecord?: ToiletInspectionRecord;
  } | null>(null);

  const reloadToiletAssets = useCallback(() => {
    setToiletAssets(StorageService.getToiletAssets());
  }, []);

  const reloadDamageHistory = useCallback(() => {
    setDamageHistory(StorageService.getToiletDamageHistory());
  }, []);

  const hiddenOutletIdSetRef = useRef(hiddenOutletIdSet);
  hiddenOutletIdSetRef.current = hiddenOutletIdSet;

  // Load inspections from storage
  const reloadInspections = useCallback((forceReload = false) => {
    const activeHiddenSet = hiddenOutletIdSetRef.current;
    const list = StorageService.getInspections(forceReload)
      .filter((ins: ToiletInspectionRecord) => {
        const normId = resolveMigratedOutletId(ins.outletId);
        return (
          ins.date === selectedDate &&
          ins.outletId !== 'hs-aeon-sentul-xxi' &&
          ins.outletId !== 'hs-margo-city-xxi' &&
          ins.outletId !== 'premiere-pesona-square-xxi' &&
          !activeHiddenSet.has(normId)
        );
      })
      .map((ins) => ({
        ...ins,
        outletId: resolveMigratedOutletId(ins.outletId),
      }));
    setInspections(list);
  }, [selectedDate]);

  useEffect(() => {
    reloadInspections(false);
  }, [hiddenOutletIdSet, reloadInspections]);

  useEffect(() => {
    if (outlets.length === 0) return;
    if (formOutletId && !outlets.some((o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(formOutletId))) {
      setFormOutletId(outlets[0].id);
    }
    if (
      selectedOutletFilter &&
      !isManagerOrCleaner &&
      !outlets.some((o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(selectedOutletFilter))
    ) {
      setSelectedOutletFilter('');
    }
  }, [outlets, formOutletId, selectedOutletFilter, isManagerOrCleaner]);

  // O(1) Lookup Map for completed shows on selectedDate so clicking B/K/R or typing never scans arrays or localStorage
  const completedShowMap = useMemo(() => {
    const map = new Map<string, ToiletInspectionRecord>();
    for (const ins of inspections) {
      const isComplete =
        ins.status === 'Sudah Lapor' ||
        CHECKLIST_ITEMS.every((ci) => {
          const val = ins.checklist?.[ci.key as keyof ToiletChecklist];
          return val === 'B' || val === 'K' || val === 'R';
        });
      if (isComplete) {
        const key = `${ins.outletId}-${ins.date}-show${Number(ins.showNumber)}-${ins.type}`;
        map.set(key, ins);
      }
    }
    return map;
  }, [inspections]);

  // Sequential Show Helpers: O(1) lookup via completedShowMap
  const getShowRecord = (
    showNum: number,
    outletId: string = formOutletId,
    toiletType: 'Pria' | 'Wanita' = formToiletType
  ): ToiletInspectionRecord | undefined => {
    const normOutletId = resolveMigratedOutletId(outletId);
    const targetShow = Number(showNum);
    const key = `${normOutletId}-${selectedDate}-show${targetShow}-${toiletType}`;
    const fromMap = completedShowMap.get(key);
    if (fromMap) return fromMap;

    // Fallback to in-memory StorageService cache only if state hasn't flushed yet
    return StorageService.getInspections().find(
      (ins: ToiletInspectionRecord) =>
        resolveMigratedOutletId(ins.outletId) === normOutletId &&
        ins.date === selectedDate &&
        ins.type === toiletType &&
        Number(ins.showNumber) === targetShow &&
        (ins.status === 'Sudah Lapor' ||
          CHECKLIST_ITEMS.every((ci) => {
            const val = ins.checklist?.[ci.key as keyof ToiletChecklist];
            return val === 'B' || val === 'K' || val === 'R';
          }))
    );
  };

  const isShowCompleted = (
    showNum: number,
    outletId: string = formOutletId,
    toiletType: 'Pria' | 'Wanita' = formToiletType
  ): boolean => {
    return Boolean(getShowRecord(showNum, outletId, toiletType));
  };

  const getFirstIncompleteShow = (
    outletId: string = formOutletId,
    toiletType: 'Pria' | 'Wanita' = formToiletType
  ): number => {
    for (let s = 1; s <= 5; s++) {
      if (!isShowCompleted(s, outletId, toiletType)) {
        return s;
      }
    }
    return 5;
  };

  const isShowUnlocked = (
    showNum: number,
    outletId: string = formOutletId,
    toiletType: 'Pria' | 'Wanita' = formToiletType
  ): boolean => {
    if (showNum <= 1) return true;
    for (let prev = 1; prev < showNum; prev++) {
      if (!isShowCompleted(prev, outletId, toiletType)) {
        return false;
      }
    }
    return true;
  };

  const [formShowNumber, setFormShowNumber] = useState<number>(() =>
    getFirstIncompleteShow(defaultOutletId, 'Pria')
  );
  const [inspectorName, setInspectorName] = useState('');
  const [notes, setNotes] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Checklist items mapping
  const [checklist, setChecklist] = useState<ToiletChecklist>(DEFAULT_CHECKLIST);

  // Per-session damage brand selections & repair confirmations (for OPEN damage tickets -> B)
  const [selectedDamagedBrands, setSelectedDamagedBrands] = useState<
    Partial<Record<keyof ToiletChecklist, string>>
  >({});
  const selectedDamagedBrandsRef = React.useRef<
    Partial<Record<keyof ToiletChecklist, string>>
  >({});
  const [confirmedRepairMap, setConfirmedRepairMap] = useState<
    Partial<Record<keyof ToiletChecklist, string>>
  >({});
  const confirmedRepairMapRef = React.useRef<
    Partial<Record<keyof ToiletChecklist, string>>
  >({});

  const [brandPickerModal, setBrandPickerModal] = useState<{
    itemKey: keyof ToiletChecklist;
    itemLabel: string;
    previousVal: 'B' | 'K' | 'R' | '-' | '';
    options: Array<{ brand: string; count: number }>;
    selectedBrand: string;
  } | null>(null);

  const [repairConfirmModal, setRepairConfirmModal] = useState<{
    queue: Array<{
      itemKey: keyof ToiletChecklist;
      itemLabel: string;
      ticket: ToiletDamageHistoryRecord;
    }>;
    currentIndex: number;
    repairNote: string;
    submitAfterConfirm?: boolean;
  } | null>(null);

  const selectedOutlet = useMemo(
    () =>
      outlets.find(
        (o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(formOutletId)
      ) ||
      outlets[0] || { id: '', name: 'Cinema XXI', areaId: '' },
    [outlets, formOutletId]
  );

  const activeOpenDamageByItemKey = useMemo(() => {
    const normOutletId = resolveMigratedOutletId(formOutletId);
    const map = new Map<keyof ToiletChecklist, ToiletDamageHistoryRecord>();
    damageHistory.forEach((rec) => {
      if (
        rec.status === 'OPEN' &&
        resolveMigratedOutletId(rec.outletId) === normOutletId &&
        rec.toiletType === formToiletType
      ) {
        const isApplicableForShow =
          selectedDate > rec.startDate ||
          (selectedDate === rec.startDate && formShowNumber > rec.startShow) ||
          (selectedDate === rec.startDate && formShowNumber === rec.startShow);
        if (!isApplicableForShow) return;
        const existing = map.get(rec.itemKey);
        if (!existing || (rec.updatedAt || '') >= (existing.updatedAt || '')) {
          map.set(rec.itemKey, rec);
        }
      }
    });
    return map;
  }, [damageHistory, formOutletId, formToiletType, selectedDate, formShowNumber]);

  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [isSavingInspection, setIsSavingInspection] = useState(false);
  const [pendingSyncIds, setPendingSyncIds] = useState<string[]>(() =>
    StorageService.getPendingInspectionSyncIds()
  );
  const pendingSyncCount = pendingSyncIds.length;
  const pendingSyncIdSet = useMemo(() => new Set(pendingSyncIds), [pendingSyncIds]);
  const [isPendingSyncModalOpen, setIsPendingSyncModalOpen] = useState<boolean>(false);
  const [pendingModalNotice, setPendingModalNotice] = useState<string>('');
  const hasAutoPromptedPendingRef = useRef<boolean>(false);

  const pendingSyncDetails = useMemo(() => {
    if (pendingSyncIds.length === 0) return [];
    const byId = new Map<string, ToiletInspectionRecord>();
    for (const item of inspections) {
      if (item?.id) byId.set(item.id, item);
    }
    return pendingSyncIds.map((id) => {
      const rec = byId.get(id);
      if (rec) {
        const outletLabel =
          outlets.find((o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(rec.outletId))
            ?.name || rec.outletId;
        return {
          id,
          outletName: outletLabel,
          showNumber: Number(rec.showNumber) || 1,
          type: rec.type,
          time: rec.time || '-',
          date: rec.date,
        };
      }
      const match = id.match(/^(.*)-(\d{4}-\d{2}-\d{2})-show(\d+)-(Pria|Wanita)$/);
      if (match) {
        const rawOutlet = match[1];
        const outletLabel =
          outlets.find((o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(rawOutlet))
            ?.name || rawOutlet;
        return {
          id,
          outletName: outletLabel,
          showNumber: Number(match[3]) || 1,
          type: match[4] as 'Pria' | 'Wanita',
          time: 'Tersimpan di HP',
          date: match[2],
        };
      }
      return {
        id,
        outletName: selectedOutlet.name,
        showNumber: 1,
        type: 'Pria' as const,
        time: 'Tersimpan di HP',
        date: selectedDate,
      };
    });
  }, [pendingSyncIds, inspections, outlets, selectedOutlet.name, selectedDate]);

  // Google Drive & Photo Inspection State (Foto General + Temuan Rusak)
  const [driveConfigStatus, setDriveConfigStatus] = useState<DriveConfigStatus>({
    configured: false,
    rootFolder: 'Inspeksi Toilet XXI',
    source: 'none',
  });
  const [isDriveSetupOpen, setIsDriveSetupOpen] = useState(false);
  const [photoDraftsByShowKey, setPhotoDraftsByShowKey] = useState<
    Record<string, Partial<Record<ToiletPhotoSlotKey, CapturedInspectionPhotoDraft>>>
  >({});
  const [processingPhotoKey, setProcessingPhotoKey] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ uploaded: number; total: number } | null>(
    null
  );
  const [previewDraftPhoto, setPreviewDraftPhoto] = useState<{
    label: string;
    url: string;
  } | null>(null);
  const [galleryModalState, setGalleryModalState] = useState<{
    isOpen: boolean;
    outletId: string;
    outletName: string;
    toiletType: 'Pria' | 'Wanita';
    showNumber: number;
    damagedOnly?: boolean;
  } | null>(null);

  useEffect(() => {
    fetchDriveConfigStatus(false).then(setDriveConfigStatus).catch(() => {});
  }, []);

  const refreshPendingSyncCount = useCallback(() => {
    const next = StorageService.getPendingInspectionSyncIds();
    setPendingSyncIds((prev) =>
      prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
    );
  }, []);

  const reloadInspectionsRef = useRef(reloadInspections);
  reloadInspectionsRef.current = reloadInspections;
  const reloadToiletAssetsRef = useRef(reloadToiletAssets);
  reloadToiletAssetsRef.current = reloadToiletAssets;
  const reloadDamageHistoryRef = useRef(reloadDamageHistory);
  reloadDamageHistoryRef.current = reloadDamageHistory;
  const reloadHiddenOutletsRef = useRef(reloadHiddenOutlets);
  reloadHiddenOutletsRef.current = reloadHiddenOutlets;
  const refreshPendingSyncCountRef = useRef(refreshPendingSyncCount);
  refreshPendingSyncCountRef.current = refreshPendingSyncCount;

  const handleOpenManageOutletsModal = useCallback(() => {
    setManageOutletTab(hiddenOutletsList.length > 0 ? 'hidden' : 'active');
    setManageOutletSearch('');
    setIsManageOutletsModalOpen(true);
    import('../../lib/supabase')
      .then(async (m) => {
        if (m.isWorkerRateLimited?.()) return;
        const [hiddenChanged, outletsChanged] = await Promise.all([
          m.pullInspectionHiddenOutletsNow?.(),
          m.pullOutletsAndAreasNow?.(),
        ]);
        if (hiddenChanged) reloadHiddenOutletsRef.current();
        if (outletsChanged) setOutletCatalogRev((r) => r + 1);
      })
      .catch(() => {});
  }, [hiddenOutletsList.length]);

  const handleManualInspectionSync = async () => {
    setIsSyncingLive(true);
    setErrorMessage('');
    setPendingModalNotice('');
    try {
      const m = await import('../../lib/supabase');
      const targetOutlet =
        isManagerOrCleaner && currentUser?.outletId
          ? currentUser.outletId
          : formOutletId || undefined;
      const flushRes = await m.flushPendingInspectionSyncs();
      const pushed = await m.pushLocalInspectionsForOutletDate(targetOutlet, selectedDate);
      await Promise.all([
        m.mergeRemoteInspectionsForDateToLocal(
          selectedDate,
          true,
          isManagerOrCleaner && currentUser?.outletId ? currentUser.outletId : undefined
        ),
        m.mergeRemoteInspectionsToLocal(true),
        m.pullToiletAssetsNow(),
        m.pullToiletDamageHistoryNow(),
        m.pullInspectionHiddenOutletsNow(),
        m.pullOutletsAndAreasNow(),
      ]);
      StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
      setOutletCatalogRev((r) => r + 1);
      reloadHiddenOutlets();
      reloadInspections();
      reloadToiletAssets();
      reloadDamageHistory();
      refreshPendingSyncCount();
      const remCount = StorageService.getPendingInspectionSyncIds().length;
      if (remCount === 0 && (flushRes.cloudSynced || flushRes.workerSynced || pushed)) {
        setIsPendingSyncModalOpen(false);
        setPendingModalNotice('');
        setStatusMessage('Seluruh laporan Show di perangkat ini berhasil disinkronkan ke Server Pusat!');
        setTimeout(() => setStatusMessage(''), 4000);
      } else if (remCount > 0) {
        const msg = `Masih ada ${remCount} laporan Show yang belum masuk ke Server Pusat. Pastikan sinyal internet HP stabil lalu klik Kirim Sekarang lagi.`;
        setPendingModalNotice(msg);
        setIsPendingSyncModalOpen(true);
      }
    } catch {
      const msg = 'Gagal menyinkronkan ke Server Pusat. Periksa koneksi internet Anda lalu coba lagi.';
      setPendingModalNotice(msg);
      setIsPendingSyncModalOpen(true);
    } finally {
      setIsSyncingLive(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    reloadInspectionsRef.current();
    reloadToiletAssetsRef.current();
    reloadDamageHistoryRef.current();
    refreshPendingSyncCountRef.current();
    setIsSyncingLive(true);
    const outletToHeal =
      isManagerOrCleaner && currentUser?.outletId ? currentUser.outletId : undefined;

    import('../../lib/supabase')
      .then(async (m) => {
        try {
          if (StorageService.getPendingInspectionSyncIds().length > 0 && !m.isWorkerRateLimited()) {
            await m.flushPendingInspectionSyncs().catch(() => null);
            if (outletToHeal) {
              await m.pushLocalInspectionsForOutletDate(outletToHeal, selectedDate).catch(() => false);
            }
          }
          if (!m.isWorkerRateLimited()) {
            const [dateChanged, , hiddenChanged, outletsChanged] = await Promise.all([
              m.mergeRemoteInspectionsForDateToLocal(selectedDate, false, outletToHeal),
              m.pullAllRemoteToLocal(false),
              m.pullInspectionHiddenOutletsNow?.(),
              m.pullOutletsAndAreasNow?.(),
            ]);
            if (!isMounted) return;
            if (hiddenChanged) reloadHiddenOutletsRef.current();
            if (outletsChanged) setOutletCatalogRev((r) => r + 1);
            if (dateChanged) reloadInspectionsRef.current();
          }
          if (!isMounted) return;
          StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
          reloadInspectionsRef.current();
          reloadToiletAssetsRef.current();
          reloadDamageHistoryRef.current();
          reloadHiddenOutletsRef.current();
          refreshPendingSyncCountRef.current();
        } finally {
          if (isMounted) {
            setIsSyncingLive(false);
            setHasSyncedRemoteAssets(true);
          }
        }
      })
      .catch(() => {
        if (isMounted) {
          setIsSyncingLive(false);
          setHasSyncedRemoteAssets(true);
        }
      });

    const retryPendingInterval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (StorageService.getPendingInspectionSyncIds().length === 0) return;
      import('../../lib/supabase')
        .then(async (m) => {
          if (m.isWorkerRateLimited()) return;
          await m.flushPendingInspectionSyncs().catch(() => null);
          if (outletToHeal) {
            await m.pushLocalInspectionsForOutletDate(outletToHeal, selectedDate).catch(() => false);
          }
          refreshPendingSyncCountRef.current();
        })
        .catch(() => {});
    }, 60000);

    const handleStorageUpdate = (e: any) => {
      const isNativeStorageEvent = e instanceof StorageEvent;
      if (isNativeStorageEvent) {
        StorageService.invalidateInspectionsCache();
        setOutletCatalogRev((r) => r + 1);
        reloadInspectionsRef.current(true);
        reloadToiletAssetsRef.current();
        reloadDamageHistoryRef.current();
        reloadHiddenOutletsRef.current();
        refreshPendingSyncCountRef.current();
        return;
      }
      const type = e?.detail?.type;
      if (!type || type === 'outlets' || type === 'areas' || type === 'vault-restored' || type === 'all-reset') {
        setOutletCatalogRev((r) => r + 1);
      }
      if (!type || type === 'inspection' || type === 'all-reset') {
        reloadInspectionsRef.current(type === 'all-reset');
      }
      if (!type || type === 'toilet-assets' || type === 'all-reset') {
        reloadToiletAssetsRef.current();
      }
      if (!type || type === 'toilet-damage-history' || type === 'all-reset') {
        reloadDamageHistoryRef.current();
      }
      if (!type || type === 'inspection-hidden-outlets' || type === 'vault-restored' || type === 'all-reset') {
        reloadHiddenOutletsRef.current();
      }
      if (!type || type === 'inspection' || type === 'inspection-sync-status' || type === 'all-reset') {
        refreshPendingSyncCountRef.current();
      }
    };

    window.addEventListener('cinema-xxi-storage-update', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      isMounted = false;
      clearInterval(retryPendingInterval);
      window.removeEventListener('cinema-xxi-storage-update', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, [selectedDate, isManagerOrCleaner, currentUser?.outletId]);

  // Munculkan kembali pertanyaan Data Aset Toilet secara otomatis bagi outlet/sisi toilet (Pria/Wanita)
  // yang BELUM mengisi data asset hingga hari ini (tidak akan muncul bagi yang sudah mengisi).
  useEffect(() => {
    if (
      !hasSyncedRemoteAssets ||
      viewMode !== 'form' ||
      !isManagerOrCleaner ||
      !formOutletId ||
      selectedDate < ASSET_PROMPT_EFFECTIVE_DATE ||
      assetModalState?.isOpen ||
      isSavingInspection
    ) {
      return;
    }

    const normOutlet = resolveMigratedOutletId(formOutletId);
    const activeSideFilled = StorageService.isToiletAssetFilled(normOutlet, formToiletType);
    const oppositeType: 'Pria' | 'Wanita' = formToiletType === 'Pria' ? 'Wanita' : 'Pria';
    const oppositeSideFilled = StorageService.isToiletAssetFilled(normOutlet, oppositeType);

    const targetMissingType: 'Pria' | 'Wanita' | null = !activeSideFilled
      ? formToiletType
      : !oppositeSideFilled
      ? oppositeType
      : null;

    if (!targetMissingType) return;

    const promptKey = `${normOutlet}|${targetMissingType}`;
    if (promptedAssetKeysRef.current.has(promptKey)) return;

    promptedAssetKeysRef.current.add(promptKey);
    const existingAsset = StorageService.getToiletAssetByOutlet(normOutlet);
    setAssetModalState({
      isOpen: true,
      mode: 'prompt',
      outletId: normOutlet,
      outletName: selectedOutlet.name,
      toiletType: targetMissingType,
      showNumber: formShowNumber,
      initialData:
        targetMissingType === 'Pria' ? existingAsset?.pria : existingAsset?.wanita,
    });
  }, [
    hasSyncedRemoteAssets,
    viewMode,
    isManagerOrCleaner,
    formOutletId,
    formToiletType,
    selectedDate,
    toiletAssets,
    assetModalState?.isOpen,
    isSavingInspection,
    selectedOutlet.name,
    formShowNumber,
  ]);

  // Tutup otomatis popup bila seluruh antrean pending berhasil terkirim, atau buka otomatis saat masuk masih ada data tertunda
  useEffect(() => {
    if (pendingSyncCount === 0) {
      setIsPendingSyncModalOpen(false);
      setPendingModalNotice('');
      return;
    }
    if (
      hasSyncedRemoteAssets &&
      !hasAutoPromptedPendingRef.current &&
      !assetModalState?.isOpen &&
      !isSavingInspection
    ) {
      hasAutoPromptedPendingRef.current = true;
      setPendingModalNotice(
        `Terdapat ${pendingSyncCount} laporan Show yang tersimpan di HP namun belum masuk ke Server Live.`
      );
      setIsPendingSyncModalOpen(true);
    }
  }, [
    pendingSyncCount,
    hasSyncedRemoteAssets,
    assetModalState?.isOpen,
    isSavingInspection,
  ]);

  // Guard Check: Check if an inspection already exists for this exact combination
  const existingRecord = getShowRecord(formShowNumber, formOutletId, formToiletType);
  const currentShowUnlocked = isShowUnlocked(formShowNumber, formOutletId, formToiletType);

  const completedCountPria = [1, 2, 3, 4, 5].filter((s) =>
    isShowCompleted(s, formOutletId, 'Pria')
  ).length;
  const completedCountWanita = [1, 2, 3, 4, 5].filter((s) =>
    isShowCompleted(s, formOutletId, 'Wanita')
  ).length;

  // Pastikan setiap buka form, ganti Outlet/Tipe Toilet/Tanggal, atau saat data sinkronisasi masuk:
  // Show otomatis melompat ke Show pertama yang BELUM diceklis (misal Show 1 sudah selesai -> otomatis ke Show 2),
  // KECUALI jika user memang sengaja mengklik tombol Show yang sudah selesai untuk melihat/mengeditnya.
  useEffect(() => {
    const manualKey = `${formOutletId}|${selectedDate}|${formToiletType}|${formShowNumber}`;
    if (!isShowUnlocked(formShowNumber, formOutletId, formToiletType)) {
      const nextValidShow = getFirstIncompleteShow(formOutletId, formToiletType);
      manualShowRef.current = null;
      if (nextValidShow !== formShowNumber) {
        setFormShowNumber(nextValidShow);
      }
      return;
    }

    if (
      isShowCompleted(formShowNumber, formOutletId, formToiletType) &&
      manualShowRef.current !== manualKey
    ) {
      const nextIncomplete = getFirstIncompleteShow(formOutletId, formToiletType);
      if (nextIncomplete !== formShowNumber) {
        setFormShowNumber(nextIncomplete);
      }
    }
  }, [formOutletId, selectedDate, formToiletType, inspections, formShowNumber]);

  // Reset checklist ketika berpindah Outlet, Tanggal, Tipe Toilet, atau Nomor Show
  useEffect(() => {
    setErrorMessage('');
    setSelectedDamagedBrands({});
    selectedDamagedBrandsRef.current = {};
    setConfirmedRepairMap({});
    confirmedRepairMapRef.current = {};
    setBrandPickerModal(null);
    setRepairConfirmModal(null);
    const rec = getShowRecord(formShowNumber, formOutletId, formToiletType);
    if (rec) {
      setChecklist({ ...DEFAULT_CHECKLIST, ...(rec.checklist || {}) });
      setInspectorName(rec.inspectorName || '');
      setNotes(rec.notes || '');
    } else {
      setChecklist(DEFAULT_CHECKLIST);
      setInspectorName('');
      setNotes('');
    }
  }, [formOutletId, selectedDate, formToiletType, formShowNumber]);

  // Jika data sinkronisasi baru tiba untuk Show yang sedang dibuka, muat datanya tanpa menghapus ketikan pada Show yang belum selesai
  useEffect(() => {
    const rec = getShowRecord(formShowNumber, formOutletId, formToiletType);
    if (rec) {
      setChecklist({ ...DEFAULT_CHECKLIST, ...(rec.checklist || {}) });
      setInspectorName(rec.inspectorName || '');
      setNotes(rec.notes || '');
    }
  }, [inspections]);

  const handleSelectShowSequential = (targetShow: number) => {
    if (!isShowUnlocked(targetShow, formOutletId, formToiletType)) {
      const firstMissing = getFirstIncompleteShow(formOutletId, formToiletType);
      manualShowRef.current = null;
      setErrorMessage(
        `Show ${targetShow} masih terkunci! Wajib melakukan ceklis secara berurutan. Silakan selesaikan ceklis Show ${firstMissing} (${formToiletType}) terlebih dahulu.`
      );
      setFormShowNumber(firstMissing);
      setTimeout(() => {
        setErrorMessage('');
      }, 4500);
      return;
    }
    setErrorMessage('');
    if (isShowCompleted(targetShow, formOutletId, formToiletType)) {
      manualShowRef.current = `${formOutletId}|${selectedDate}|${formToiletType}|${targetShow}`;
    } else {
      manualShowRef.current = null;
    }
    setFormShowNumber(targetShow);
  };

  const getChecklistItemDisplayLabel = (key: keyof ToiletChecklist): string => {
    if (key === 'urinoir' && formToiletType === 'Wanita') return 'Dispenser FHU';
    return CHECKLIST_ITEMS.find((ci) => ci.key === key)?.label || String(key);
  };

  const handleStatusChange = (
    key: keyof ToiletChecklist,
    val: 'B' | 'K' | 'R' | ''
  ) => {
    if (!isShowUnlocked(formShowNumber, formOutletId, formToiletType)) {
      const firstMissing = getFirstIncompleteShow(formOutletId, formToiletType);
      setErrorMessage(
        `Tidak dapat mengisi Show ${formShowNumber} karena Show ${firstMissing} belum dilakukan ceklis!`
      );
      setFormShowNumber(firstMissing);
      return;
    }

    const previousVal = checklist[key] ?? '';
    setChecklist((prev) => ({
      ...prev,
      [key]: val,
    }));

    if (val === 'R') {
      if (confirmedRepairMapRef.current[key] !== undefined) {
        const nextConf = { ...confirmedRepairMapRef.current };
        delete nextConf[key];
        confirmedRepairMapRef.current = nextConf;
        setConfirmedRepairMap(nextConf);
      }

      const brandOptions = StorageService.getAssetBrandsForChecklistItem(
        formOutletId,
        formToiletType,
        key
      );
      const openTicket = activeOpenDamageByItemKey.get(key);
      if (brandOptions.length === 1) {
        const nextBrands = {
          ...selectedDamagedBrandsRef.current,
          [key]: brandOptions[0].brand,
        };
        selectedDamagedBrandsRef.current = nextBrands;
        setSelectedDamagedBrands(nextBrands);
      } else if (
        brandOptions.length > 1 &&
        !selectedDamagedBrandsRef.current[key] &&
        !openTicket?.brand
      ) {
        setBrandPickerModal({
          itemKey: key,
          itemLabel: getChecklistItemDisplayLabel(key),
          previousVal,
          options: brandOptions,
          selectedBrand: brandOptions[0].brand,
        });
      }
      return;
    }

    if (val === 'B') {
      const openTicket = activeOpenDamageByItemKey.get(key);
      if (openTicket && confirmedRepairMapRef.current[key] === undefined) {
        setRepairConfirmModal({
          queue: [
            {
              itemKey: key,
              itemLabel: getChecklistItemDisplayLabel(key),
              ticket: openTicket,
            },
          ],
          currentIndex: 0,
          repairNote: '',
          submitAfterConfirm: false,
        });
      }
      return;
    }

    // Jika memilih 'K' (Kurang Bersih) atau reset: tidak perlu ditanya per kesepakatan.
    if (confirmedRepairMapRef.current[key] !== undefined) {
      const nextConf = { ...confirmedRepairMapRef.current };
      delete nextConf[key];
      confirmedRepairMapRef.current = nextConf;
      setConfirmedRepairMap(nextConf);
    }
  };

  const handleFillAllClean = () => {
    if (!isShowUnlocked(formShowNumber, formOutletId, formToiletType)) {
      const firstMissing = getFirstIncompleteShow(formOutletId, formToiletType);
      setErrorMessage(
        `Tidak dapat mengisi Show ${formShowNumber} karena Show ${firstMissing} belum dilakukan ceklis!`
      );
      setFormShowNumber(firstMissing);
      return;
    }
    const allClean: ToiletChecklist = {
      bau: 'B',
      lantai: 'B',
      dinding: 'B',
      pintu: 'B',
      tSampah: 'B',
      cermin: 'B',
      closet: 'B',
      urinoir: 'B',
      tissu: 'B',
      wastafel: 'B',
      soap: 'B',
      janitor: 'B',
      lampu: 'B',
      floorDrain: 'B',
      calmatic: 'B',
      calfresh: 'B',
      gantungan: 'B',
      sticker: 'B',
      fhu: 'B',
      exhaust: 'B',
    };
    setChecklist(allClean);
    setErrorMessage('');

    const pendingQueue = CHECKLIST_ITEMS.map((ci) => {
      const k = ci.key as keyof ToiletChecklist;
      const ticket = activeOpenDamageByItemKey.get(k);
      if (!ticket || confirmedRepairMapRef.current[k] !== undefined) return null;
      return {
        itemKey: k,
        itemLabel: getChecklistItemDisplayLabel(k),
        ticket,
      };
    }).filter(Boolean) as Array<{
      itemKey: keyof ToiletChecklist;
      itemLabel: string;
      ticket: ToiletDamageHistoryRecord;
    }>;

    if (pendingQueue.length > 0) {
      setRepairConfirmModal({
        queue: pendingQueue,
        currentIndex: 0,
        repairNote: '',
        submitAfterConfirm: false,
      });
    }
  };

  const commitInspectionSave = async (
    record: ToiletInspectionRecord,
    extraNote?: string
  ) => {
    const savedRecord = StorageService.saveInspection(record, true);
    StorageService.reconcileDamageHistoryFromInspection(savedRecord, {
      outletName: selectedOutlet.name,
      damagedBrands: selectedDamagedBrandsRef.current,
      repairNotes: confirmedRepairMapRef.current,
      confirmedFixedKeys: Object.keys(confirmedRepairMapRef.current) as Array<
        keyof ToiletChecklist
      >,
    });
    reloadDamageHistory();
    const updatedInspections = StorageService.getInspections();
    reloadInspections();
    refreshPendingSyncCount();

    // Auto switch to next incomplete show after saving (deterministic check on updatedInspections)
    manualShowRef.current = null;
    const currentShow = Number(record.showNumber);
    const targetOutletId = record.outletId;
    const targetDate = record.date;
    const targetToiletType = record.type;

    const checkCompletedWithSaved = (showNum: number): boolean => {
      if (showNum === currentShow) return true;
      const found = updatedInspections.find(
        (i) =>
          resolveMigratedOutletId(i.outletId) === resolveMigratedOutletId(targetOutletId) &&
          i.date === targetDate &&
          Number(i.showNumber) === showNum &&
          i.type === targetToiletType
      );
      return found
        ? found.status === 'Sudah Lapor' ||
            CHECKLIST_ITEMS.every((ci) => {
              const val = found.checklist?.[ci.key as keyof ToiletChecklist];
              return val === 'B' || val === 'K' || val === 'R';
            })
        : false;
    };

    const nextIncomplete =
      [1, 2, 3, 4, 5].find((s) => !checkCompletedWithSaved(s)) ?? 5;
    const allCompletedNow = [1, 2, 3, 4, 5].every((s) => checkCompletedWithSaved(s));
    const noteSuffix = extraNote ? ` (${extraNote})` : '';

    if (!allCompletedNow) {
      setFormShowNumber(nextIncomplete as 1 | 2 | 3 | 4 | 5);
    } else {
      setFormShowNumber(5);
    }

    setIsSavingInspection(true);
    setStatusMessage(
      `Menyimpan & mengirim Show ${currentShow} (${targetToiletType}) ke Server Pusat...`
    );

    let cloudOk = false;
    let workerOk = false;
    try {
      const m = await import('../../lib/supabase');
      const res = await m.syncInspectionToSupabaseDetailed(savedRecord);
      cloudOk = Boolean(res?.cloudSynced);
      workerOk = Boolean(res?.workerSynced);
      if (StorageService.getPendingInspectionSyncIds().length > 0) {
        const flushRes = await m.flushPendingInspectionSyncs();
        if (flushRes.cloudSynced && StorageService.getPendingInspectionSyncIds().length === 0) {
          cloudOk = true;
        }
        if (flushRes.workerSynced) {
          workerOk = true;
        }
      }
    } catch {
      cloudOk = false;
    } finally {
      setIsSavingInspection(false);
      refreshPendingSyncCount();
    }

    if (cloudOk || workerOk) {
      setErrorMessage('');
      setStatusMessage(
        !allCompletedNow
          ? `Laporan Show ${currentShow} (${targetToiletType}) Berhasil Disimpan & Terkirim ke Server Pusat (${savedRecord.time})${noteSuffix}! Otomatis lanjut ke Show ${nextIncomplete}.`
          : `Laporan Show ${currentShow} (${targetToiletType}) Berhasil Disimpan & Terkirim ke Server Pusat (${savedRecord.time})${noteSuffix}! Semua Show (1-5) untuk Toilet ${targetToiletType} telah selesai.`
      );
      setTimeout(() => {
        setStatusMessage('');
      }, 5000);
    } else {
      setStatusMessage('');
      setErrorMessage('');
      setPendingModalNotice(
        `Show ${currentShow} (${targetToiletType}) tersimpan aman di HP (${savedRecord.time}), namun BELUM terkirim ke Server Live karena sinyal terputus atau server sedang sibuk.`
      );
      setIsPendingSyncModalOpen(true);
    }
  };

  const activeShowDraftKey = `${resolveMigratedOutletId(formOutletId)}|${selectedDate}|${formToiletType}|${formShowNumber}`;
  const activePhotoDrafts = photoDraftsByShowKey[activeShowDraftKey] || {};
  const isPhotoTrialActiveOutlet = isPhotoTrialOutlet(selectedOutlet);
  const isPhotoRequiredForDate =
    isPhotoTrialActiveOutlet && selectedDate >= PHOTO_PROMPT_EFFECTIVE_DATE;

  const handleCapturePhoto = async (
    itemKey: ToiletPhotoSlotKey,
    itemIndex: number,
    itemLabel: string,
    file: File | undefined
  ) => {
    if (!file) return;
    if (!isShowUnlocked(formShowNumber, formOutletId, formToiletType)) {
      const firstMissing = getFirstIncompleteShow(formOutletId, formToiletType);
      setErrorMessage(
        `Tidak dapat mengambil foto Show ${formShowNumber} karena Show ${firstMissing} belum selesai!`
      );
      setFormShowNumber(firstMissing);
      return;
    }

    setProcessingPhotoKey(String(itemKey));
    setErrorMessage('');
    try {
      const processed = await processInspectionPhoto(file, {
        outletName: selectedOutlet.name,
        date: selectedDate,
        toiletType: formToiletType,
        showNumber: formShowNumber,
        itemIndex: itemIndex + 1,
        itemKey,
        itemLabel,
      });
      setPhotoDraftsByShowKey((prev) => ({
        ...prev,
        [activeShowDraftKey]: {
          ...(prev[activeShowDraftKey] || {}),
          [itemKey]: processed,
        },
      }));
    } catch (err: any) {
      setErrorMessage(err?.message || 'Gagal memproses foto. Silakan ambil ulang.');
    } finally {
      setProcessingPhotoKey(null);
    }
  };

  const handleRemoveDraftPhoto = (itemKey: ToiletPhotoSlotKey) => {
    setPhotoDraftsByShowKey((prev) => {
      const current = { ...(prev[activeShowDraftKey] || {}) };
      delete current[itemKey];
      return {
        ...prev,
        [activeShowDraftKey]: current,
      };
    });
  };

  const uploadPhotosAndCommitInspection = async (
    baseRecord: ToiletInspectionRecord,
    extraNote?: string
  ) => {
    const showKey = `${resolveMigratedOutletId(baseRecord.outletId)}|${baseRecord.date}|${baseRecord.type}|${baseRecord.showNumber}`;
    const draftsMap = photoDraftsByShowKey[showKey] || {};
    const draftEntries = Object.values(draftsMap).filter(Boolean) as CapturedInspectionPhotoDraft[];
    const existingSavedPhotos = baseRecord.photos || {};

    let mergedPhotos: Partial<Record<ToiletPhotoSlotKey, ToiletInspectionPhoto>> = {
      ...existingSavedPhotos,
    };

    if (draftEntries.length > 0) {
      let latestCfg = driveConfigStatus;
      if (!latestCfg.configured) {
        latestCfg = await fetchDriveConfigStatus(false);
        setDriveConfigStatus(latestCfg);
      }

      if (!latestCfg.configured) {
        setErrorMessage(
          roleStr === 'admin'
            ? 'Google Drive Pusat belum disambungkan! Klik tombol "Setup Google Drive" di bagian atas agar foto inspeksi (General Toilet & temuan Rusak) tersimpan otomatis ke Google Drive Anda.'
            : 'Google Drive Pusat belum disambungkan oleh Admin. Hubungi Admin untuk menyambungkan Google Drive sebelum mengirim laporan foto.'
        );
        if (roleStr === 'admin') {
          setIsDriveSetupOpen(true);
        }
        return;
      }

      setIsSavingInspection(true);
      setErrorMessage('');
      setStatusMessage(
        `Mengupload ${draftEntries.length} foto Show ${baseRecord.showNumber} (${baseRecord.type}) ke Google Drive...`
      );
      try {
        const outletName =
          outlets.find((o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(baseRecord.outletId))
            ?.name || selectedOutlet.name;

        const uploadedMap = await uploadInspectionPhotoDraftsToDrive({
          outletId: baseRecord.outletId,
          outletName,
          date: baseRecord.date,
          toiletType: baseRecord.type,
          showNumber: baseRecord.showNumber,
          inspectorName: baseRecord.inspectorName,
          drafts: draftEntries,
          onProgress: (uploaded, total) => {
            setUploadProgress({ uploaded, total });
          },
        });

        mergedPhotos = {
          ...mergedPhotos,
          ...uploadedMap,
        };

        // Clear local compressed drafts for this show once safely stored in Drive
        setPhotoDraftsByShowKey((prev) => {
          const copy = { ...prev };
          delete copy[showKey];
          return copy;
        });
      } catch (err: any) {
        setIsSavingInspection(false);
        setUploadProgress(null);
        setStatusMessage('');
        setErrorMessage(
          err?.message ||
            'Upload foto ke Google Drive gagal. Pastikan koneksi internet stabil lalu klik Simpan lagi.'
        );
        return;
      } finally {
        setUploadProgress(null);
      }
    }

    const recordWithPhotos: ToiletInspectionRecord =
      Object.keys(mergedPhotos).length > 0
        ? { ...baseRecord, photos: mergedPhotos }
        : baseRecord;

    await commitInspectionSave(recordWithPhotos, extraNote);
  };

  const handleSaveInspection = async (e: React.FormEvent) => {
    e.preventDefault();

    // 1. Validasi Urutan Show (Wajib berurutan Show 1 -> 2 -> 3 -> 4 -> 5)
    if (!isShowUnlocked(formShowNumber, formOutletId, formToiletType)) {
      const firstMissing = getFirstIncompleteShow(formOutletId, formToiletType);
      setErrorMessage(
        `Gagal menyimpan! Show ${firstMissing} (${formToiletType}) belum dilakukan ceklis. Wajib melakukan ceklis Show secara berurutan.`
      );
      setFormShowNumber(firstMissing);
      return;
    }

    // 2. Wajib Pendataan Data Aset Toilet (Closet, Urinoir, Wastafel, Kran, dan Bidet Closet) 1x per Outlet & Tipe Toilet Pria/Wanita
    const normFormOutlet = resolveMigratedOutletId(formOutletId);
    const hasSideAssetComplete =
      selectedDate < ASSET_PROMPT_EFFECTIVE_DATE ||
      StorageService.isToiletAssetFilled(normFormOutlet, formToiletType);

    // 3. Validasi seluruh 16 titik pengecekan wajib dipilih (B / K / R) agar ceklis sah
    const uncheckedItems = CHECKLIST_ITEMS.filter((ci) => {
      const val = checklist[ci.key as keyof ToiletChecklist];
      return val !== 'B' && val !== 'K' && val !== 'R';
    });

    // 4. Validasi wajib 1 Foto General Toilet (watermark waktu) + foto khusus point yang Rusak (R) saja
    const missingGeneralPhoto =
      isPhotoRequiredForDate &&
      !activePhotoDrafts.general &&
      !existingRecord?.photos?.general;

    const missingPhotoItems = isPhotoRequiredForDate
      ? CHECKLIST_ITEMS.filter((ci) => {
          const k = ci.key as keyof ToiletChecklist;
          return (
            checklist[k] === 'R' &&
            !activePhotoDrafts[k] &&
            !existingRecord?.photos?.[k]
          );
        })
      : [];

    if (!hasSideAssetComplete) {
      const existingAsset = StorageService.getToiletAssetByOutlet(normFormOutlet);
      const existingSide =
        formToiletType === 'Pria' ? existingAsset?.pria : existingAsset?.wanita;
      const missingNewOnly = Boolean(existingSide?.closet && (!existingSide?.kran || !existingSide?.bidet));
      const missingFieldsLabel = [
        !existingSide?.kran ? 'Kran' : null,
        !existingSide?.bidet ? 'Bidet Closet (Jet/Eco Washer)' : null,
      ]
        .filter(Boolean)
        .join(' & ');
      setErrorMessage(
        missingNewOnly
          ? `Tidak dapat submit form ceklis! Mohon lengkapi pertanyaan baru Data Aset ${missingFieldsLabel} untuk Toilet ${formToiletType} terlebih dahulu.`
          : `Tidak dapat submit form ceklis! Outlet ${selectedOutlet.name} wajib mengisi Data Aset Toilet ${formToiletType} (${
              formToiletType === 'Pria'
                ? 'Closet, Urinoir, Wastafel, Kran, dan Bidet Closet'
                : 'Closet, Wastafel, Kran, dan Bidet Closet'
            }) terlebih dahulu.`
      );

      let pendingRecord: ToiletInspectionRecord | undefined;
      if (uncheckedItems.length === 0 && !missingGeneralPhoto && missingPhotoItems.length === 0) {
        pendingRecord = {
          id: `${formOutletId}-${selectedDate}-show${formShowNumber}-${formToiletType}`,
          date: selectedDate,
          outletId: formOutletId,
          showNumber: formShowNumber,
          type: formToiletType,
          inspectorName: inspectorName || 'Cinema Staff',
          checklist: checklist,
          photos: existingRecord?.photos,
          notes: notes,
          status: 'Sudah Lapor',
          time: new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };
      }

      setAssetModalState({
        isOpen: true,
        mode: 'prompt',
        outletId: normFormOutlet,
        outletName: selectedOutlet.name,
        toiletType: formToiletType,
        showNumber: formShowNumber,
        initialData: existingSide,
        pendingRecord,
      });
      return;
    }

    if (uncheckedItems.length > 0) {
      const labels = uncheckedItems
        .slice(0, 4)
        .map((ci) => (ci.key === 'urinoir' && formToiletType === 'Wanita' ? 'Dispenser FHU' : ci.label))
        .join(', ');
      setErrorMessage(
        `Mohon lengkapi semua ${CHECKLIST_ITEMS.length} titik ceklis pada Show ${formShowNumber} terlebih dahulu! (${uncheckedItems.length} titik belum dipilih: ${labels}${uncheckedItems.length > 4 ? ', dll' : ''}).`
      );
      return;
    }

    if (missingGeneralPhoto || missingPhotoItems.length > 0) {
      const labels = missingPhotoItems
        .slice(0, 4)
        .map((ci) => (ci.key === 'urinoir' && formToiletType === 'Wanita' ? 'Dispenser FHU' : ci.label))
        .join(', ');
      if (missingGeneralPhoto && missingPhotoItems.length > 0) {
        setErrorMessage(
          `Wajib mengambil Foto General Toilet (ber-watermark waktu) dan foto bukti untuk titik Rusak (R) pada Show ${formShowNumber} (${labels}${missingPhotoItems.length > 4 ? ', dll' : ''}).`
        );
      } else if (missingGeneralPhoto) {
        setErrorMessage(
          `Wajib mengambil 1 Foto General Toilet (ber-watermark waktu) pada Show ${formShowNumber} terlebih dahulu!`
        );
      } else {
        setErrorMessage(
          `Wajib mengambil foto bukti pada titik ceklis yang berstatus Rusak (R) di Show ${formShowNumber}! (${missingPhotoItems.length} titik Rusak belum ada foto: ${labels}${missingPhotoItems.length > 4 ? ', dll' : ''}).`
        );
      }
      return;
    }

    const unconfirmedRepairs = CHECKLIST_ITEMS.map((ci) => {
      const k = ci.key as keyof ToiletChecklist;
      if (checklist[k] !== 'B') return null;
      const ticket = activeOpenDamageByItemKey.get(k);
      if (!ticket || confirmedRepairMapRef.current[k] !== undefined) return null;
      return {
        itemKey: k,
        itemLabel: getChecklistItemDisplayLabel(k),
        ticket,
      };
    }).filter(Boolean) as Array<{
      itemKey: keyof ToiletChecklist;
      itemLabel: string;
      ticket: ToiletDamageHistoryRecord;
    }>;

    if (unconfirmedRepairs.length > 0) {
      setRepairConfirmModal({
        queue: unconfirmedRepairs,
        currentIndex: 0,
        repairNote: '',
        submitAfterConfirm: true,
      });
      return;
    }

    await performInspectionSubmit();
  };

  const performInspectionSubmit = async () => {
    setErrorMessage('');

    const record: ToiletInspectionRecord = {
      id: `${formOutletId}-${selectedDate}-show${formShowNumber}-${formToiletType}`,
      date: selectedDate,
      outletId: formOutletId,
      showNumber: formShowNumber,
      type: formToiletType,
      inspectorName: inspectorName || 'Cinema Staff',
      checklist: checklist,
      photos: existingRecord?.photos,
      notes: notes,
      status: 'Sudah Lapor',
      time: new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    await uploadPhotosAndCommitInspection(record);
  };

  const handleOpenEditAssetSide = (outlet: Outlet, toiletType: 'Pria' | 'Wanita') => {
    if (!canEditToiletAssets) return;
    const existingAsset = StorageService.getToiletAssetByOutlet(outlet.id);
    setAssetModalState({
      isOpen: true,
      mode: 'edit',
      outletId: outlet.id,
      outletName: outlet.name,
      toiletType,
      initialData: toiletType === 'Pria' ? existingAsset?.pria : existingAsset?.wanita,
    });
  };

  const handleSaveToiletAssetFromModal = async (sideData: ToiletAssetSideData) => {
    if (!assetModalState) return;
    const actorName =
      currentUser?.name || inspectorName || currentUser?.username || 'Cinema Staff';
    const updatedAll = StorageService.saveToiletAssetSide(
      assetModalState.outletId,
      assetModalState.toiletType,
      sideData,
      actorName
    );
    setToiletAssets(updatedAll);

    if (assetModalState.mode === 'prompt' && assetModalState.pendingRecord) {
      const pending = assetModalState.pendingRecord;
      setAssetModalState(null);
      await uploadPhotosAndCommitInspection(pending, 'Data Aset Toilet berhasil disimpan');
      return;
    }

    const { outletName, toiletType } = assetModalState;
    setAssetModalState(null);
    setStatusMessage(
      `Data Aset Toilet (${outletName} — ${toiletType}) berhasil diperbarui.`
    );
    setTimeout(() => {
      setStatusMessage('');
    }, 4000);
  };

  const areaScopedOutlets = useMemo(() => {
    const knownAreaIds = new Set(areas.map((a) => a.id));
    if (!selectedAreaId) return outlets;
    if (selectedAreaId === 'unassigned') {
      return outlets.filter((o) => !o.areaId || !knownAreaIds.has(o.areaId));
    }
    return outlets.filter((o) => o.areaId === selectedAreaId);
  }, [outlets, areas, selectedAreaId]);

  const filteredOutlets = useMemo(() => {
    const q = dashboardSearch.trim().toLowerCase();
    return areaScopedOutlets.filter((o) => {
      const matchOutlet = selectedOutletFilter
        ? resolveMigratedOutletId(o.id) === resolveMigratedOutletId(selectedOutletFilter)
        : true;
      if (!matchOutlet) return false;
      if (!q) return true;
      const areaName = (areas.find((a) => a.id === o.areaId)?.name || '').toLowerCase();
      return o.name.toLowerCase().includes(q) || areaName.includes(q);
    });
  }, [areaScopedOutlets, selectedOutletFilter, dashboardSearch, areas]);

  useEffect(() => {
    setDashboardPage(1);
  }, [selectedAreaId, selectedOutletFilter, dashboardSearch, dashboardPageSize]);

  const dashboardTotalPages = Math.max(
    1,
    Math.ceil(filteredOutlets.length / dashboardPageSize)
  );
  const safeDashboardPage = Math.min(dashboardPage, dashboardTotalPages);
  const dashboardStartIndex = (safeDashboardPage - 1) * dashboardPageSize;
  const paginatedDashboardOutlets = useMemo(
    () =>
      filteredOutlets.slice(
        dashboardStartIndex,
        dashboardStartIndex + dashboardPageSize
      ),
    [filteredOutlets, dashboardStartIndex, dashboardPageSize]
  );

  const scopedAreaDisplayLabel = useMemo(() => {
    if (!isAreaScoped) return '';
    const assignedIds =
      hasAssignedAreas && currentUser?.assignedAreas
        ? currentUser.assignedAreas
        : currentUser?.areaId
        ? [currentUser.areaId]
        : [];
    const names = assignedIds
      .map((id) => areas.find((a) => a.id === id)?.name || id)
      .filter(Boolean);
    return names.length > 0 ? names.join(', ') : 'Area Kelolaan';
  }, [
    isAreaScoped,
    hasAssignedAreas,
    currentUser?.assignedAreas,
    currentUser?.areaId,
    areas,
  ]);

  const selectedAreaLabel = useMemo(() => {
    if (isAreaScoped) return scopedAreaDisplayLabel;
    if (!selectedAreaId) return 'Semua Area';
    if (selectedAreaId === 'unassigned') return 'Belum Masuk Area';
    return areas.find((a) => a.id === selectedAreaId)?.name || 'Area Terpilih';
  }, [isAreaScoped, scopedAreaDisplayLabel, selectedAreaId, areas]);

  // Calculate detailed compliance per outlet (mengikuti Filter Area / Outlet yang sedang aktif)
  const outletsCompliance = useMemo(() => {
    const byOutlet = new Map<string, ToiletInspectionRecord[]>();
    for (const ins of inspections) {
      const nid = resolveMigratedOutletId(ins.outletId);
      const bucket = byOutlet.get(nid);
      if (bucket) {
        bucket.push(ins);
      } else {
        byOutlet.set(nid, [ins]);
      }
    }

    return filteredOutlets.map((o) => {
      const normId = resolveMigratedOutletId(o.id);
      const outletInspections = byOutlet.get(normId) || [];
      const priaShows = new Set<number>();
      const wanitaShows = new Set<number>();
      const allShows = new Set<number>();
      let hasAnyR = false;

      for (const ins of outletInspections) {
        const sNum = Number(ins.showNumber);
        if (sNum >= 1 && sNum <= 5) {
          allShows.add(sNum);
          if (ins.type === 'Pria') priaShows.add(sNum);
          else if (ins.type === 'Wanita') wanitaShows.add(sNum);
        }
        if (!hasAnyR && ins.checklist && Object.values(ins.checklist).includes('R')) {
          hasAnyR = true;
        }
      }

      const totalSubmittedInspections = outletInspections.length;
      const uniqueShowsSubmitted = allShows.size;

      return {
        outlet: o,
        totalSubmittedInspections,
        uniqueShowsSubmitted,
        completedShowsPria: priaShows.size,
        completedShowsWanita: wanitaShows.size,
        hasAnyR,
        isUnreported: totalSubmittedInspections === 0,
        isPartial: totalSubmittedInspections > 0 && uniqueShowsSubmitted < 5,
        isComplete: uniqueShowsSubmitted === 5,
      };
    });
  }, [filteredOutlets, inspections]);

  const unreportedList = useMemo(
    () => outletsCompliance.filter((item) => item.isUnreported),
    [outletsCompliance]
  );
  const partialList = useMemo(
    () => outletsCompliance.filter((item) => item.isPartial),
    [outletsCompliance]
  );
  const completeList = useMemo(
    () => outletsCompliance.filter((item) => item.isComplete),
    [outletsCompliance]
  );

  const compliancePercentage = Math.round(
    ((filteredOutlets.length - unreportedList.length) / (filteredOutlets.length || 1)) * 100
  );

  useEffect(() => {
    setCloudRecoveryDate(selectedDate);
    setCloudRecoveryResult(null);
    setCloudRecoveryNotice('');
    setCloudRecoverySearch('');
  }, [selectedDate, selectedAreaId]);

  const handleScanPendingCloudRecovery = async (openModal = true, overrideDate?: string) => {
    if (!isAdminOnly) return;
    const targetDate = overrideDate || (openModal ? selectedDate : cloudRecoveryDate) || selectedDate;
    if (openModal) {
      setCloudRecoveryDate(targetDate);
      setIsCloudRecoveryModalOpen(true);
    }
    setIsScanningCloudRecovery(true);
    setCloudRecoveryNotice('');
    try {
      const localForTargetDate = StorageService.getInspections()
        .filter((ins: ToiletInspectionRecord) => {
          const normId = resolveMigratedOutletId(ins.outletId);
          return (
            ins.date === targetDate &&
            ins.outletId !== 'hs-aeon-sentul-xxi' &&
            ins.outletId !== 'hs-margo-city-xxi' &&
            ins.outletId !== 'premiere-pesona-square-xxi' &&
            !hiddenOutletIdSet.has(normId)
          );
        })
        .map((ins) => ({
          ...ins,
          outletId: resolveMigratedOutletId(ins.outletId),
        }));

      const pendingOutletIds = Array.from(
        new Set(
          filteredOutlets
            .filter((o) => {
              const normOId = resolveMigratedOutletId(o.id);
              const outletIns = localForTargetDate.filter((ins) => ins.outletId === normOId);
              const uniqueShows = new Set(
                outletIns.map((ins) => Number(ins.showNumber)).filter((n) => n >= 1 && n <= 5)
              );
              return uniqueShows.size < 5;
            })
            .map((o) => resolveMigratedOutletId(o.id))
        )
      );

      const m = await import('../../lib/supabase');
      const result = await m.scanPendingOutletsInCloudForDate(
        targetDate,
        pendingOutletIds,
        localForTargetDate
      );
      setCloudRecoveryResult(result);
    } catch {
      setCloudRecoveryNotice(
        'Gagal memindai server cloud. Pastikan koneksi internet aktif lalu coba lagi.'
      );
    } finally {
      setIsScanningCloudRecovery(false);
    }
  };

  const handlePullCloudRecovery = async (targetOutletIds?: string[]) => {
    if (!isAdminOnly || !cloudRecoveryResult || cloudRecoveryResult.candidates.length === 0) {
      return;
    }
    setIsPullingCloudRecovery(true);
    setPullingCloudOutletId(targetOutletIds && targetOutletIds.length === 1 ? targetOutletIds[0] : '__ALL__');
    setCloudRecoveryNotice('');
    try {
      const m = await import('../../lib/supabase');
      const res = await m.pullCloudRecoveryOutletsToDashboard(
        cloudRecoveryResult.candidates,
        targetOutletIds
      );
      if (res.pulledRecords > 0) {
        StorageService.invalidateInspectionsCache();
        reloadInspections(true);
        reloadDamageHistory();
        const pulledSet = new Set(
          (targetOutletIds && targetOutletIds.length > 0
            ? targetOutletIds
            : cloudRecoveryResult.candidates.map((c) => c.outletId)
          ).map((id) => resolveMigratedOutletId(id))
        );
        setCloudRecoveryResult((prev) =>
          prev
            ? {
                ...prev,
                candidates: prev.candidates.filter(
                  (c) => !pulledSet.has(resolveMigratedOutletId(c.outletId))
                ),
              }
            : null
        );
        const msg = `Berhasil menarik ${res.pulledRecords} laporan Show dari ${res.pulledOutlets} outlet ke Dashboard Higienitas!`;
        setCloudRecoveryNotice(msg);
        setStatusMessage(msg);
        setTimeout(() => setStatusMessage(''), 5000);
      } else {
        setCloudRecoveryNotice('Tidak ada data Show baru yang perlu ditarik.');
      }
    } catch {
      setCloudRecoveryNotice('Gagal menarik data dari cloud ke Dashboard.');
    } finally {
      setIsPullingCloudRecovery(false);
      setPullingCloudOutletId(null);
    }
  };

  // Filter laporan sesuai hak akses outlet (khusus Manager/Cleaner hanya menampilkan outlet masing-masing)
  const scopedInspections = useMemo(() => {
    const allowedOutletIds = new Set(
      filteredOutlets.map((o) => resolveMigratedOutletId(o.id))
    );
    return inspections.filter((ins) => {
      const normInsOutlet = resolveMigratedOutletId(ins.outletId);
      if (isManagerOrCleaner && currentUser?.outletId) {
        return normInsOutlet === resolveMigratedOutletId(currentUser.outletId);
      }
      return allowedOutletIds.has(normInsOutlet);
    });
  }, [filteredOutlets, inspections, isManagerOrCleaner, currentUser?.outletId]);

  // Reports with 'R' (Rusak / Temuan) & summary metrics (memoized)
  const { reportsWithR, totalLaporan, countBersih, countKurang, countRusak } = useMemo(() => {
    const rList = scopedInspections.filter((ins) => {
      const values = Object.values(ins.checklist || {});
      return values.includes('R');
    });
    let bersih = 0;
    let kurang = 0;
    let rusak = 0;
    for (const ins of scopedInspections) {
      const values = Object.values(ins.checklist || {});
      const hasR = values.includes('R');
      const hasK = values.includes('K');
      if (hasR) {
        rusak++;
      } else if (hasK) {
        kurang++;
      } else if (values.length > 0 && values.every((v) => v === 'B')) {
        bersih++;
      }
    }
    return {
      reportsWithR: rList,
      totalLaporan: scopedInspections.length,
      countBersih: bersih,
      countKurang: kurang,
      countRusak: rusak,
    };
  }, [scopedInspections]);

  // Pengelompokan Point R (Rusak) berdasarkan jenis/kualifikasi item kerusakan
  const damageQualificationGroups = useMemo(() => {
    const groupMap = new Map<
      string,
      {
        key: string;
        label: string;
        iconKey: string;
        records: ToiletInspectionRecord[];
      }
    >();

    reportsWithR.forEach((rRecord) => {
      CHECKLIST_ITEMS.forEach((ci) => {
        if (rRecord.checklist?.[ci.key as keyof ToiletChecklist] !== 'R') {
          return;
        }
        const isFemaleDispenser =
          ci.key === 'urinoir' && rRecord.type === 'Wanita';
        const groupKey = isFemaleDispenser ? 'dispenser_fhu' : ci.key;
        const groupLabel = isFemaleDispenser ? 'Dispenser FHU' : ci.label;
        const existing = groupMap.get(groupKey);
        if (existing) {
          existing.records.push(rRecord);
        } else {
          groupMap.set(groupKey, {
            key: groupKey,
            label: groupLabel,
            iconKey: ci.key,
            records: [rRecord],
          });
        }
      });
    });

    return Array.from(groupMap.values()).sort(
      (a, b) =>
        b.records.length - a.records.length || a.label.localeCompare(b.label)
    );
  }, [reportsWithR]);

  // Terapkan target outlet/show/toiletType saat masuk dari tombol Lihat / Isi di Dashboard Higienitas
  useEffect(() => {
    if (initialMode !== 'form') return;
    try {
      const raw = sessionStorage.getItem('cinema_xxi_inspection_form_jump');
      if (!raw) return;
      sessionStorage.removeItem('cinema_xxi_inspection_form_jump');
      const parsed = JSON.parse(raw);
      const jumpOutletId = parsed?.outletId ? resolveMigratedOutletId(String(parsed.outletId)) : '';
      const jumpToiletType: 'Pria' | 'Wanita' =
        parsed?.toiletType === 'Wanita' ? 'Wanita' : 'Pria';
      const jumpPreferredShow =
        parsed?.preferredShow !== undefined && parsed?.preferredShow !== null
          ? Number(parsed.preferredShow)
          : undefined;
      if (!jumpOutletId) return;

      if (!formFilteredOutlets.some((o) => resolveMigratedOutletId(o.id) === jumpOutletId)) {
        setFormAreaFilter('');
      }
      setFormOutletId(jumpOutletId);
      setFormToiletType(jumpToiletType);
      const firstIncomplete = getFirstIncompleteShow(jumpOutletId, jumpToiletType);
      const targetShow =
        jumpPreferredShow && isShowUnlocked(jumpPreferredShow, jumpOutletId, jumpToiletType)
          ? jumpPreferredShow
          : firstIncomplete;
      if (jumpPreferredShow && isShowCompleted(targetShow, jumpOutletId, jumpToiletType)) {
        manualShowRef.current = `${jumpOutletId}|${selectedDate}|${jumpToiletType}|${targetShow}`;
      } else {
        manualShowRef.current = null;
      }
      setFormShowNumber(targetShow);
      setErrorMessage('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // ignore invalid jump payload
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode]);

  // Function to navigate directly to form with selected outlet (automatically picks valid sequential show)
  const handleDirectInspect = (
    outletId: string,
    preferredShow?: number,
    toiletType: 'Pria' | 'Wanita' = formToiletType
  ) => {
    const normOutletId = resolveMigratedOutletId(outletId);
    if (onNavigateToForm && viewMode !== 'form') {
      try {
        sessionStorage.setItem(
          'cinema_xxi_inspection_form_jump',
          JSON.stringify({
            outletId: normOutletId,
            preferredShow,
            toiletType,
          })
        );
      } catch {
        // ignore storage error
      }
      onNavigateToForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!formFilteredOutlets.some((o) => resolveMigratedOutletId(o.id) === normOutletId)) {
      setFormAreaFilter('');
    }
    setFormOutletId(normOutletId);
    setFormToiletType(toiletType);
    const firstIncomplete = getFirstIncompleteShow(normOutletId, toiletType);
    const targetShow =
      preferredShow && isShowUnlocked(preferredShow, normOutletId, toiletType)
        ? preferredShow
        : firstIncomplete;
    if (preferredShow && isShowCompleted(targetShow, normOutletId, toiletType)) {
      manualShowRef.current = `${normOutletId}|${selectedDate}|${toiletType}|${targetShow}`;
    } else {
      manualShowRef.current = null;
    }
    setFormShowNumber(targetShow);
    setErrorMessage('');
    setViewMode('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">

      {statusMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center space-x-2 animate-in fade-in shadow-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-900 text-xs font-bold flex items-center space-x-2.5 animate-in fade-in shadow-sm">
          <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* VIEW 1: FORM INSPEKSI TOILET */}
      {viewMode === 'form' && (
        <div className="space-y-6">
          {/* Happy Room Care Hero Header */}
          <div className="p-6 rounded-3xl bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 text-white shadow-md shadow-amber-500/10">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center space-x-3">
                <span className="p-3 rounded-2xl bg-white/20 backdrop-blur-md text-white">
                  <Smile className="w-6 h-6" />
                </span>
                <div>
                  <h2 className="text-xl font-black uppercase tracking-wide">
                    HAPPY ROOM CARE INSPECTION
                  </h2>
                  <p className="text-xs text-amber-100 italic font-medium mt-0.5">
                    &quot;Creating a Clean, Fresh and Comfortable Guest Experience&quot;
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-1.5 rounded-xl bg-white/10 backdrop-blur-md text-xs font-bold flex items-center space-x-1.5 border border-white/20">
                  <Building2 className="w-3.5 h-3.5 text-amber-200" />
                  <span>{selectedOutlet.name}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-white/10 backdrop-blur-md text-xs font-bold flex items-center space-x-1.5 border border-white/20">
                  <Calendar className="w-3.5 h-3.5 text-amber-200" />
                  <span>{selectedDate}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Top Notice Alert for Missing Toilet Asset / Kran */}
          {selectedDate >= ASSET_PROMPT_EFFECTIVE_DATE && (() => {
            const normOutlet = resolveMigratedOutletId(formOutletId);
            const existingAsset = toiletAssets.find(
              (rec) => resolveMigratedOutletId(rec.outletId) === normOutlet
            );
            const priaDone = StorageService.isToiletAssetSideComplete(existingAsset?.pria);
            const wanitaDone = StorageService.isToiletAssetSideComplete(existingAsset?.wanita);
            if (priaDone && wanitaDone) return null;

            const activeDone = formToiletType === 'Pria' ? priaDone : wanitaDone;
            const targetSide: 'Pria' | 'Wanita' = !activeDone
              ? formToiletType
              : !priaDone
              ? 'Pria'
              : 'Wanita';
            const targetSideData =
              targetSide === 'Pria' ? existingAsset?.pria : existingAsset?.wanita;
            const missingKran = Boolean(targetSideData?.closet && !targetSideData?.kran);
            const missingBidet = Boolean(targetSideData?.closet && !targetSideData?.bidet);
            const missingNewOnly = missingKran || missingBidet;
            const missingNewLabel = [
              missingKran ? 'Kran' : null,
              missingBidet ? 'Bidet Closet (Jet/Eco Washer)' : null,
            ]
              .filter(Boolean)
              .join(' & ');
            const missingSidesLabel = [
              !priaDone ? 'Toilet Pria' : null,
              !wanitaDone ? 'Toilet Wanita' : null,
            ]
              .filter(Boolean)
              .join(' & ');

            return (
              <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
                <div className="flex items-start space-x-3">
                  <span className="p-2 rounded-xl bg-amber-500 text-white shrink-0 mt-0.5">
                    <Database className="w-4 h-4" />
                  </span>
                  <div className="text-xs leading-relaxed">
                    <div className="font-black uppercase tracking-tight text-amber-950">
                      {missingNewOnly
                        ? `PERTANYAAN BARU WAJIB: DATA ${missingNewLabel.toUpperCase()} (${missingSidesLabel})`
                        : `WAJIB ISI DATA ASET TOILET, KRAN & BIDET (${missingSidesLabel})`}
                    </div>
                    <p className="font-semibold text-amber-900 mt-0.5">
                      {missingNewOnly
                        ? `Outlet ${selectedOutlet.name} belum mengisi data ${missingNewLabel} pada ${missingSidesLabel}. Wajib dilengkapi sebelum dapat submit form ceklis.`
                        : `Outlet ${selectedOutlet.name} belum melengkapi Data Aset Toilet (Closet, Urinoir, Wastafel, Kran, dan Bidet Closet) pada ${missingSidesLabel}. Jika belum diisi, form ceklis tidak bisa disubmit.`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssetModalState({
                      isOpen: true,
                      mode: 'prompt',
                      outletId: normOutlet,
                      outletName: selectedOutlet.name,
                      toiletType: targetSide,
                      showNumber: formShowNumber,
                      initialData: targetSideData,
                    });
                  }}
                  className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black uppercase tracking-wide whitespace-nowrap shrink-0 shadow-xs transition cursor-pointer"
                >
                  {missingNewOnly ? `Lengkapi Aset (${targetSide})` : `Isi Data Aset (${targetSide})`}
                </button>
              </div>
            );
          })()}

          {/* Double Input Guard Alert Banner if record exists */}
          {existingRecord && (
            <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-900 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in">
              <div className="flex items-start space-x-3">
                <span className="p-2 rounded-xl bg-rose-100 text-rose-700 border border-rose-200 shrink-0">
                  <Lock className="w-5 h-5" />
                </span>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-extrabold text-xs uppercase text-rose-800">
                      PERHATIAN: DATA LAPORAN SUDAH PERNAH DIISI
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-200 text-rose-900">
                      DUPLICATE GUARD
                    </span>
                  </div>
                  <p className="text-xs text-rose-700 mt-1">
                    Laporan Inspeksi Toilet untuk <strong>{selectedOutlet.name}</strong> -{' '}
                    <strong>{formToiletType === 'Pria' ? '🚹 Toilet Pria' : '🚺 Toilet Wanita'}</strong> -{' '}
                    <strong>Show {formShowNumber}</strong> pada tanggal <strong>{selectedDate}</strong> sudah
                    diisi oleh <strong>{existingRecord.inspectorName}</strong> (Jam:{' '}
                    {existingRecord.time || '10:00'}).
                  </p>
                  <p className="text-[11px] text-rose-600 font-semibold mt-0.5">
                    * Menyimpan formulir ini akan <strong>memperbarui (update)</strong> data laporan sebelumnya
                    tanpa membuat data ganda.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setChecklist({ ...DEFAULT_CHECKLIST, ...(existingRecord.checklist || {}) });
                  setNotes(existingRecord.notes || '');
                }}
                className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0 shadow-sm cursor-pointer transition flex items-center space-x-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Muat Data Tersebut</span>
              </button>
            </div>
          )}

          {/* Main Inspection Form Card */}
          <div className="p-6 sm:p-8 rounded-3xl border border-slate-200/90 bg-white text-slate-800 shadow-sm transition">
            <form onSubmit={handleSaveInspection} className="space-y-6">
              {/* Form Metadata Selection Grid */}
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  !isManagerOrCleaner && !isAreaScoped ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
                } gap-4 p-5 rounded-2xl bg-amber-50/50 border border-amber-200/80`}
              >
                {!isManagerOrCleaner && !isAreaScoped && (
                  <div>
                    <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                      <MapPin className="w-3 h-3 text-rose-500" />
                      <span>FILTER AREA</span>
                    </label>
                    <select
                      value={formAreaFilter}
                      onChange={(e) => {
                        const nextArea = e.target.value;
                        setFormAreaFilter(nextArea);
                        const knownAreaIds = new Set(areas.map((a) => a.id));
                        const nextList = !nextArea
                          ? outlets
                          : nextArea === 'unassigned'
                          ? outlets.filter((o) => !o.areaId || !knownAreaIds.has(o.areaId))
                          : outlets.filter((o) => o.areaId === nextArea);
                        if (
                          nextList.length > 0 &&
                          !nextList.some((o) => o.id === formOutletId)
                        ) {
                          const nextOutlet = nextList[0].id;
                          manualShowRef.current = null;
                          setFormOutletId(nextOutlet);
                          setFormShowNumber(
                            getFirstIncompleteShow(nextOutlet, formToiletType)
                          );
                        }
                      }}
                      className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                    >
                      <option value="">Semua Area ({areaCounts.all})</option>
                      {areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({areaCounts.byAreaId[a.id] || 0})
                        </option>
                      ))}
                      <option value="unassigned">
                        Belum Masuk Area ({areaCounts.unassigned})
                      </option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <Building2 className="w-3 h-3 text-amber-600" />
                    <span>OUTLET BIOSKOP</span>
                  </label>
                  <select
                    value={formOutletId}
                    onChange={(e) => {
                      const nextOutlet = e.target.value;
                      manualShowRef.current = null;
                      setFormOutletId(nextOutlet);
                      setFormShowNumber(getFirstIncompleteShow(nextOutlet, formToiletType));
                    }}
                    disabled={Boolean(isManagerOrCleaner)}
                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs disabled:bg-slate-100 disabled:text-slate-600"
                  >
                    {formFilteredOutlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <span>TIPE TOILET (STATUS PER TIPE)</span>
                  </label>
                  <select
                    value={formToiletType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'Pria' | 'Wanita';
                      manualShowRef.current = null;
                      setFormToiletType(nextType);
                      setFormShowNumber(getFirstIncompleteShow(formOutletId, nextType));
                    }}
                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                  >
                    <option value="Pria">
                      🚹 Toilet Pria ({completedCountPria}/5 Show Selesai)
                    </option>
                    <option value="Wanita">
                      🚺 Toilet Wanita ({completedCountWanita}/5 Show Selesai)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <span>PILIHAN SHOW (WAJIB BERURUTAN 1 S/D 5)</span>
                  </label>
                  <select
                    value={formShowNumber}
                    onChange={(e) => handleSelectShowSequential(Number(e.target.value))}
                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                  >
                    {[1, 2, 3, 4, 5].map((sh) => {
                      const completed = isShowCompleted(sh, formOutletId, formToiletType);
                      const unlocked = isShowUnlocked(sh, formOutletId, formToiletType);
                      return (
                        <option key={sh} value={sh} disabled={!unlocked}>
                          {completed
                            ? `✅ Show ${sh} (Sudah Ceklis)`
                            : unlocked
                            ? `👉 Show ${sh} (Giliran Ceklis)`
                            : `🔒 Show ${sh} (Wajib Ceklis Show ${sh - 1} Dulu)`}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <Calendar className="w-3 h-3 text-amber-600" />
                    <span>PERIODE / TANGGAL</span>
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      manualShowRef.current = null;
                      onDateChange(e.target.value);
                    }}
                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-amber-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <UserCheck className="w-3 h-3 text-amber-600" />
                    <span>NAMA INSPECTOR / PENGAWAS</span>
                  </label>
                  <input
                    type="text"
                    value={inspectorName}
                    onChange={(e) => setInspectorName(e.target.value)}
                    placeholder="Masukkan Nama Inspector..."
                    required
                    className="w-full text-xs font-semibold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1.5 flex items-center space-x-1">
                    <span>CATATAN KHUSUS / TEMUAN (OPTIONAL)</span>
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Contoh: Lampu cubicle 2 redup, sabun habis di sink 1..."
                    className="w-full text-xs font-semibold px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 shadow-xs"
                  />
                </div>
              </div>

              {/* Sequential Show Stepper Cards (Show 1 -> Show 2 -> Show 3 -> Show 4 -> Show 5) */}
              <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                      Urutan Wajib Ceklis Show ({formToiletType === 'Pria' ? '🚹 Toilet Pria' : '🚺 Toilet Wanita'})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        manualShowRef.current = null;
                        setFormToiletType('Pria');
                        setFormShowNumber(getFirstIncompleteShow(formOutletId, 'Pria'));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
                        formToiletType === 'Pria'
                          ? 'bg-blue-600 text-white border-blue-700 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      🚹 Pria: {completedCountPria}/5 Show
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        manualShowRef.current = null;
                        setFormToiletType('Wanita');
                        setFormShowNumber(getFirstIncompleteShow(formOutletId, 'Wanita'));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
                        formToiletType === 'Wanita'
                          ? 'bg-rose-600 text-white border-rose-700 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      🚺 Wanita: {completedCountWanita}/5 Show
                    </button>
                  </div>
                </div>

                {pendingSyncCount > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        {pendingSyncCount} laporan Show masih tersimpan di HP &amp; belum terkirim ke Server Live.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleManualInspectionSync}
                      disabled={isSyncingLive}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-amber-400 text-white text-[11px] font-black uppercase tracking-wide shrink-0 cursor-pointer transition flex items-center space-x-1.5 self-start sm:self-auto"
                    >
                      <RotateCcw className={`w-3 h-3 ${isSyncingLive ? 'animate-spin' : ''}`} />
                      <span>{isSyncingLive ? 'Mengirim...' : 'Kirim Sekarang'}</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[1, 2, 3, 4, 5].map((sh) => {
                    const completed = isShowCompleted(sh, formOutletId, formToiletType);
                    const unlocked = isShowUnlocked(sh, formOutletId, formToiletType);
                    const isActive = formShowNumber === sh;
                    const rec = getShowRecord(sh, formOutletId, formToiletType);
                    const canonicalShowId = `${resolveMigratedOutletId(formOutletId)}-${selectedDate}-show${sh}-${formToiletType}`;
                    const isPendingUpload =
                      completed &&
                      (pendingSyncIdSet.has(canonicalShowId) ||
                        (rec?.id ? pendingSyncIdSet.has(rec.id) : false));

                    return (
                      <button
                        key={sh}
                        type="button"
                        onClick={() => handleSelectShowSequential(sh)}
                        className={`p-3 rounded-2xl border text-left transition flex flex-col justify-between relative ${
                          isActive
                            ? 'bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/20 ring-2 ring-amber-300 cursor-pointer'
                            : isPendingUpload
                            ? 'bg-amber-50 text-amber-950 border-amber-400 hover:bg-amber-100/80 cursor-pointer'
                            : completed
                            ? 'bg-emerald-50/80 text-emerald-950 border-emerald-300 hover:bg-emerald-100/70 cursor-pointer'
                            : unlocked
                            ? 'bg-white text-slate-800 border-amber-300 hover:border-amber-500 cursor-pointer'
                            : 'bg-slate-100/80 text-slate-400 border-slate-200 opacity-75 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="text-xs font-black uppercase tracking-tight">
                            SHOW {sh}
                          </span>
                          {isPendingUpload ? (
                            <AlertCircle
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-amber-600'
                              }`}
                            />
                          ) : completed ? (
                            <CheckCircle2
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-emerald-600'
                              }`}
                            />
                          ) : unlocked ? (
                            <Clock
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-amber-500'
                              }`}
                            />
                          ) : (
                            <Lock className="w-4 h-4 shrink-0 text-slate-400" />
                          )}
                        </div>

                        <div className="text-[10px] font-bold leading-tight">
                          {isPendingUpload ? (
                            <span className={isActive ? 'text-amber-100' : 'text-amber-800'}>
                              ⏳ Belum Terkirim ({rec?.time || 'Di HP'})
                            </span>
                          ) : completed ? (
                            <span className={isActive ? 'text-amber-100' : 'text-emerald-700'}>
                              ✓ Sudah Ceklis ({rec?.time || 'Selesai'})
                            </span>
                          ) : unlocked ? (
                            <span className={isActive ? 'text-white' : 'text-amber-700'}>
                              ● Giliran Ceklis
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              🔒 Wajib Ceklis Show {sh - 1}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Status Explanation Legend Bar */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-extrabold text-slate-800 uppercase tracking-wider text-[11px]">
                      Keterangan Status Penilaian:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-extrabold border border-emerald-300 text-[11px]">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <span>B = BERSIH / BAIK</span>
                      </span>
                      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-extrabold border border-amber-300 text-[11px]">
                        <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                        <span>K = KURANG BERSIH</span>
                      </span>
                      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-900 font-extrabold border border-rose-300 text-[11px]">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        <span>R = RUSAK / TEMUAN</span>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleFillAllClean}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] flex items-center space-x-1.5 shadow-2xs transition cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Set Semua Bersih (B)</span>
                  </button>
                </div>
              </div>

              {/* Checkpoints Matrix Cards Layout + General Photo & Rusak-only Photo Capture */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      {isPhotoRequiredForDate
                        ? `${CHECKLIST_ITEMS.length} Titik Pengecekan Sanitasi & Foto General / Rusak`
                        : `${CHECKLIST_ITEMS.length} Titik Pengecekan Sanitasi`}{' '}
                      — SHOW {formShowNumber}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isPhotoRequiredForDate && (
                      <>
                        <span className="px-2.5 py-1 rounded-xl text-[10px] font-black border bg-sky-50 text-sky-900 border-sky-300 uppercase tracking-wide">
                          Pilot Foto: {selectedOutlet.name}
                        </span>
                        {(() => {
                          const hasGeneralPhoto = Boolean(
                            activePhotoDrafts.general || existingRecord?.photos?.general
                          );
                          const rusakItems = CHECKLIST_ITEMS.filter(
                            (ci) => checklist[ci.key as keyof ToiletChecklist] === 'R'
                          );
                          const attachedRusakCount = rusakItems.filter((ci) => {
                            const k = ci.key as keyof ToiletChecklist;
                            return Boolean(activePhotoDrafts[k] || existingRecord?.photos?.[k]);
                          }).length;
                          const requiredTotal = 1 + rusakItems.length;
                          const readyRequiredCount =
                            (hasGeneralPhoto ? 1 : 0) + attachedRusakCount;
                          const isAllPhotosReady = readyRequiredCount === requiredTotal;
                          return (
                            <span
                              className={`px-2.5 py-1 rounded-xl text-[11px] font-black border flex items-center space-x-1.5 ${
                                isAllPhotosReady
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-amber-50 text-amber-900 border-amber-300'
                              }`}
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>
                                Foto Wajib: {readyRequiredCount}/{requiredTotal} (General{' '}
                                {hasGeneralPhoto ? '✓' : 'Belum'}
                                {rusakItems.length > 0
                                  ? ` · Rusak ${attachedRusakCount}/${rusakItems.length}`
                                  : ''}
                                )
                              </span>
                            </span>
                          );
                        })()}
                      </>
                    )}

                    {existingRecord?.photos && Object.keys(existingRecord.photos).length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setGalleryModalState({
                            isOpen: true,
                            outletId: formOutletId,
                            outletName: selectedOutlet.name,
                            toiletType: formToiletType,
                            showNumber: formShowNumber,
                          })
                        }
                        className="px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300 text-[11px] font-extrabold flex items-center space-x-1 cursor-pointer transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Galeri Foto</span>
                      </button>
                    )}
                  </div>
                </div>

                {isPhotoRequiredForDate && !driveConfigStatus.configured && (
                  <div className="p-3 rounded-2xl bg-sky-50 border border-sky-300 text-sky-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start space-x-2">
                      <HardDrive className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-black">Google Drive Pusat Belum Tersambung:</span>{' '}
                        <span className="font-medium">
                          {roleStr === 'admin'
                            ? 'Klik "Setup Google Drive" agar foto inspeksi otomatis tersimpan rapi per tanggal di Google Drive Anda.'
                            : 'Mohon info Admin untuk menghubungkan Google Drive Pusat agar form foto dapat dikirim.'}
                        </span>
                      </div>
                    </div>
                    {roleStr === 'admin' && (
                      <button
                        type="button"
                        onClick={() => setIsDriveSetupOpen(true)}
                        className="px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-black whitespace-nowrap shrink-0 cursor-pointer transition"
                      >
                        Setup Google Drive
                      </button>
                    )}
                  </div>
                )}

                {/* Foto General Toilet (Wajib dengan Watermark Waktu untuk Outlet Pilot Alam Sutera XXI) */}
                {(isPhotoRequiredForDate ||
                  Boolean(activePhotoDrafts.general || existingRecord?.photos?.general)) && (() => {
                  const generalDraft = activePhotoDrafts.general;
                  const generalSaved = existingRecord?.photos?.general;
                  const generalPreviewSrc =
                    generalDraft?.dataUrl || generalSaved?.thumbnailUrl || generalSaved?.url || '';
                  const generalFullSrc =
                    generalDraft?.dataUrl || generalSaved?.url || generalSaved?.thumbnailUrl || '';
                  const isProcessingGeneral = processingPhotoKey === 'general';
                  const capturedTimeLabel = (() => {
                    const ts = generalDraft?.capturedAt || generalSaved?.capturedAt;
                    if (!ts) return '';
                    const d = new Date(ts);
                    if (isNaN(d.getTime())) return '';
                    return d.toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    });
                  })();

                  return (
                    <div
                      className={`p-3.5 rounded-2xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        generalPreviewSrc
                          ? 'bg-emerald-50/50 border-emerald-300'
                          : 'bg-amber-50/60 border-amber-300'
                      }`}
                    >
                      <div className="flex items-start space-x-3 min-w-0">
                        <div className="p-2.5 rounded-xl bg-white border border-amber-200 text-amber-600 shadow-2xs shrink-0">
                          <Camera className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-black text-slate-900">
                              Foto General Toilet ({formToiletType}) — Show {formShowNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                generalPreviewSrc
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-rose-600 text-white'
                              }`}
                            >
                              {generalPreviewSrc ? '✓ Sudah Foto' : 'WAJIB'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                            Ambil 1 foto keseluruhan area toilet. Foto otomatis dilengkapi{' '}
                            <strong>watermark Tanggal &amp; Jam WIB</strong>, Outlet, dan Nomor Show.
                            {capturedTimeLabel && (
                              <span className="ml-1.5 text-emerald-700 font-bold">
                                (Diambil pukul {capturedTimeLabel} WIB)
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Foto per titik di bawah hanya wajib diambil apabila ada point berstatus{' '}
                            <strong className="text-rose-700">R (Rusak)</strong>. Untuk status{' '}
                            <strong className="text-amber-700">K (Kurang)</strong> sifatnya opsional.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isProcessingGeneral ? (
                          <div className="h-16 w-28 rounded-xl bg-amber-100 border border-amber-300 flex flex-col items-center justify-center text-[10px] font-bold text-amber-900">
                            <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                            <span>Watermark...</span>
                          </div>
                        ) : generalPreviewSrc ? (
                          <div className="flex items-center gap-2">
                            <div
                              onClick={() =>
                                setPreviewDraftPhoto({
                                  label: `Foto General Toilet (${formToiletType}) — Show ${formShowNumber}`,
                                  url: generalFullSrc,
                                })
                              }
                              className="relative h-16 w-24 rounded-xl overflow-hidden border-2 border-emerald-400 bg-slate-900 cursor-pointer group shrink-0"
                              title="Klik untuk perbesar foto & lihat watermark waktu"
                            >
                              <img
                                src={generalPreviewSrc}
                                alt="Foto General Toilet"
                                className="w-full h-full object-cover group-hover:scale-105 transition"
                              />
                              <span className="absolute bottom-1 right-1 p-0.5 rounded bg-slate-900/80 text-white">
                                <ZoomIn className="w-3 h-3" />
                              </span>
                            </div>
                            <div className="flex flex-col gap-1">
                              <label
                                className={`px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-slate-300 text-[11px] font-extrabold text-slate-700 flex items-center justify-center space-x-1 transition ${
                                  !currentShowUnlocked
                                    ? 'opacity-50 pointer-events-none'
                                    : 'cursor-pointer'
                                }`}
                              >
                                <Camera className="w-3.5 h-3.5 text-amber-600" />
                                <span>Foto Ulang</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  disabled={!currentShowUnlocked}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    handleCapturePhoto('general', -1, 'Foto General Toilet', f);
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {generalDraft && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDraftPhoto('general')}
                                  className="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[10px] font-bold text-rose-700 cursor-pointer"
                                >
                                  Hapus Draft
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <label
                            className={`px-4 py-3 rounded-xl border-2 border-dashed flex items-center justify-center space-x-2 text-xs font-extrabold transition ${
                              !currentShowUnlocked
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : 'bg-white hover:bg-amber-100/70 border-amber-400 text-amber-900 cursor-pointer shadow-2xs'
                            }`}
                          >
                            <Camera className="w-4 h-4 text-amber-600" />
                            <span>Ambil Foto General</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              disabled={!currentShowUnlocked}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                handleCapturePhoto('general', -1, 'Foto General Toilet', f);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Responsive Grid container for all checklist items */}
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-5 gap-3">
                  {CHECKLIST_ITEMS.map((item, idx) => {
                    const itemKey = item.key as keyof ToiletChecklist;
                    const itemLabel =
                      item.key === 'urinoir' && formToiletType === 'Wanita'
                        ? 'Dispenser FHU'
                        : item.label;
                    const currentVal = checklist[itemKey] ?? '';
                    const draftPhoto = activePhotoDrafts[itemKey];
                    const savedPhoto = existingRecord?.photos?.[itemKey];
                    const previewSrc =
                      draftPhoto?.dataUrl || savedPhoto?.thumbnailUrl || savedPhoto?.url || '';
                    const fullSrc = draftPhoto?.dataUrl || savedPhoto?.url || savedPhoto?.thumbnailUrl || '';
                    const isProcessingThis = processingPhotoKey === String(itemKey);
                    const isRusakPhotoRequired = isPhotoRequiredForDate && currentVal === 'R';
                    const shouldShowPhotoSlot = isPhotoRequiredForDate
                      ? currentVal === 'R' ||
                        currentVal === 'K' ||
                        Boolean(draftPhoto) ||
                        Boolean(savedPhoto)
                      : Boolean(savedPhoto);

                    return (
                      <div
                        key={item.key}
                        className={`p-2.5 rounded-2xl border text-center transition flex flex-col justify-between gap-2 ${
                          !currentShowUnlocked
                            ? 'bg-slate-100 border-slate-200 opacity-60'
                            : currentVal === 'B'
                            ? 'bg-emerald-50/40 border-emerald-200'
                            : currentVal === 'K'
                            ? 'bg-amber-50/50 border-amber-300'
                            : currentVal === 'R'
                            ? 'bg-rose-50/50 border-rose-300'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-center mb-1.5">
                            <span className="p-1.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs shrink-0 flex items-center justify-center">
                              {getChecklistIcon(item.key)}
                            </span>
                          </div>
                          <h4
                            className="text-xs font-black text-slate-900 leading-tight mb-1.5 truncate"
                            title={itemLabel}
                          >
                            {itemLabel}
                          </h4>
                        </div>

                        {/* Dropdown Select for B, K, R */}
                        <div>
                          <select
                            value={currentVal}
                            disabled={!currentShowUnlocked}
                            onChange={(e) =>
                              handleStatusChange(itemKey, e.target.value as 'B' | 'K' | 'R' | '')
                            }
                            className={`w-full text-xs font-black px-2 py-1.5 rounded-xl border transition cursor-pointer shadow-2xs text-center disabled:cursor-not-allowed ${
                              currentVal === 'B'
                                ? 'bg-emerald-600 text-white border-emerald-700 focus:ring-emerald-500'
                                : currentVal === 'K'
                                ? 'bg-amber-500 text-slate-950 border-amber-600 focus:ring-amber-500'
                                : currentVal === 'R'
                                ? 'bg-rose-600 text-white border-rose-700 focus:ring-rose-500'
                                : 'bg-white text-slate-400 border-slate-300 focus:ring-amber-500'
                            }`}
                          >
                            <option value="" className="bg-white text-slate-400 font-bold">
                              - Pilih -
                            </option>
                            <option value="B" className="bg-white text-emerald-800 font-bold">
                              B (Bersih)
                            </option>
                            <option value="K" className="bg-white text-amber-800 font-bold">
                              K (Kurang)
                            </option>
                            <option value="R" className="bg-white text-rose-800 font-bold">
                              R (Rusak)
                            </option>
                          </select>
                        </div>

                        {(() => {
                          const openTicket = activeOpenDamageByItemKey.get(itemKey);
                          const brandOptions = StorageService.getAssetBrandsForChecklistItem(
                            formOutletId,
                            formToiletType,
                            itemKey
                          );
                          const activeBrand =
                            selectedDamagedBrands[itemKey] || openTicket?.brand || '';
                          const isConfirmedFixed =
                            confirmedRepairMap[itemKey] !== undefined && currentVal === 'B';

                          if (!openTicket && !(currentVal === 'R' && brandOptions.length > 0)) {
                            return null;
                          }

                          const openDays = openTicket
                            ? StorageService.calcDateDiffDays(openTicket.startDate, selectedDate)
                            : 0;

                          return (
                            <div className="text-[10px] leading-tight space-y-0.5 pt-0.5">
                              {openTicket && (
                                <div
                                  className={`font-bold ${
                                    isConfirmedFixed ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {isConfirmedFixed
                                    ? `✓ Diperbaiki (${openDays} hr)`
                                    : `⚠ Rusak sejak ${openTicket.startDate.slice(5)} (${openDays} hr)`}
                                </div>
                              )}
                              {currentVal === 'R' && activeBrand && (
                                brandOptions.length > 1 ? (
                                  <button
                                    type="button"
                                    disabled={!currentShowUnlocked}
                                    onClick={() =>
                                      setBrandPickerModal({
                                        itemKey,
                                        itemLabel,
                                        previousVal: currentVal,
                                        options: brandOptions,
                                        selectedBrand: activeBrand,
                                      })
                                    }
                                    className="text-rose-800 hover:underline font-extrabold cursor-pointer"
                                    title="Klik untuk mengganti merk yang rusak"
                                  >
                                    Merk: {activeBrand} (Ubah)
                                  </button>
                                ) : (
                                  <div className="text-slate-600 font-bold">
                                    Merk: {activeBrand}
                                  </div>
                                )
                              )}
                              {currentVal === 'R' && !activeBrand && brandOptions.length > 1 && (
                                <button
                                  type="button"
                                  disabled={!currentShowUnlocked}
                                  onClick={() =>
                                    setBrandPickerModal({
                                      itemKey,
                                      itemLabel,
                                      previousVal: currentVal,
                                      options: brandOptions,
                                      selectedBrand: brandOptions[0].brand,
                                    })
                                  }
                                  className="text-rose-700 underline font-extrabold cursor-pointer"
                                >
                                  Pilih merk rusak
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        {/* Camera / Photo Capture Slot: wajib jika Rusak (R), opsional jika Kurang (K), atau tampil jika sudah ada foto tersimpan */}
                        {shouldShowPhotoSlot && (
                        <div className="pt-1 border-t border-slate-200/70">
                          {isProcessingThis ? (
                            <div className="h-14 rounded-xl bg-amber-50 border border-amber-200 flex flex-col items-center justify-center text-[10px] font-bold text-amber-800">
                              <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                              <span>Kompres...</span>
                            </div>
                          ) : previewSrc ? (
                            <div className="space-y-1">
                              <div
                                onClick={() =>
                                  setPreviewDraftPhoto({
                                    label: `${String(idx + 1).padStart(2, '0')}. ${itemLabel}`,
                                    url: fullSrc,
                                  })
                                }
                                className="relative h-14 w-full rounded-xl overflow-hidden border border-emerald-300 bg-slate-900 cursor-pointer group"
                                title="Klik untuk perbesar foto"
                              >
                                <img
                                  src={previewSrc}
                                  alt={itemLabel}
                                  className="w-full h-full object-cover group-hover:scale-105 transition"
                                />
                                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[9px] font-black">
                                  ✓ Foto
                                </span>
                                <span className="absolute bottom-1 right-1 p-0.5 rounded bg-slate-900/75 text-white opacity-0 group-hover:opacity-100 transition">
                                  <ZoomIn className="w-3 h-3" />
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1">
                                <label
                                  className={`flex-1 py-1 rounded-lg bg-white hover:bg-amber-50 border border-slate-300 text-[10px] font-extrabold text-slate-700 flex items-center justify-center space-x-1 transition ${
                                    !currentShowUnlocked ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                                  }`}
                                >
                                  <Camera className="w-3 h-3 text-amber-600" />
                                  <span>Ulang</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    disabled={!currentShowUnlocked}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      handleCapturePhoto(itemKey, idx, itemLabel, f);
                                      e.target.value = '';
                                    }}
                                    className="hidden"
                                  />
                                </label>
                                {draftPhoto && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveDraftPhoto(itemKey)}
                                    title="Hapus foto draft"
                                    className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <label
                              className={`h-14 w-full rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold transition ${
                                !currentShowUnlocked
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                  : isRusakPhotoRequired
                                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-400 text-rose-800 cursor-pointer'
                                  : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-600 cursor-pointer'
                              }`}
                            >
                              <Camera className="w-4 h-4" />
                              <span>{isRusakPhotoRequired ? 'Foto Wajib (R)' : 'Foto (Opsional)'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                disabled={!currentShowUnlocked}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  handleCapturePhoto(itemKey, idx, itemLabel, f);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Mandatory Toilet Asset Notice Banner across all Shows if unfilled (Effective 2026-12-04) */}
              {selectedDate >= ASSET_PROMPT_EFFECTIVE_DATE && (() => {
                const normOutlet = resolveMigratedOutletId(formOutletId);
                const existingAsset = toiletAssets.find(
                  (rec) => resolveMigratedOutletId(rec.outletId) === normOutlet
                );
                const sideData =
                  formToiletType === 'Pria' ? existingAsset?.pria : existingAsset?.wanita;
                const assetFilled = StorageService.isToiletAssetSideComplete(
                  sideData,
                  formToiletType
                );
                const missingKran = Boolean(sideData?.closet && !sideData?.kran);
                const missingBidet = Boolean(sideData?.closet && !sideData?.bidet);
                const missingNewOnly = missingKran || missingBidet;
                const missingNewLabel = [
                  missingKran ? 'Kran' : null,
                  missingBidet ? 'Bidet Closet (Jet Washer / Eco Washer)' : null,
                ]
                  .filter(Boolean)
                  .join(' & ');
                const categoryListLabel =
                  formToiletType === 'Pria'
                    ? 'Closet, Urinoir, Wastafel, Kran, & Bidet Closet'
                    : 'Closet, Wastafel, Kran, & Bidet Closet';
                return assetFilled ? (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center space-x-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Data Aset <strong>Toilet {formToiletType}</strong> ({categoryListLabel}) untuk
                      outlet ini sudah lengkap. Anda dapat langsung mengirim Show {formShowNumber}.
                    </span>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-950 text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start space-x-2.5">
                      <Database className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>
                          {missingNewOnly
                            ? `Wajib Lengkapi Data ${missingNewLabel} (Toilet ${formToiletType}):`
                            : `Wajib Isi Data Aset, Kran & Bidet (Toilet ${formToiletType}):`}
                        </strong>{' '}
                        {missingNewOnly
                          ? `Mohon lengkapi data ${missingNewLabel} untuk Toilet ${formToiletType}. Form ceklis Show ${formShowNumber} belum bisa disubmit sebelum dilengkapi.`
                          : `Outlet ini belum mengisi jumlah & merk ${
                              formToiletType === 'Pria'
                                ? 'Closet, Urinoir, Wastafel, Kran'
                                : 'Closet, Wastafel, Kran'
                            }, serta jenis Bidet Closet (Jet/Eco Washer) untuk Toilet ${formToiletType}. Form ceklis tidak bisa disubmit sebelum dilengkapi.`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAssetModalState({
                          isOpen: true,
                          mode: 'prompt',
                          outletId: normOutlet,
                          outletName: selectedOutlet.name,
                          toiletType: formToiletType,
                          showNumber: formShowNumber,
                          initialData: sideData,
                        });
                      }}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black uppercase tracking-wide whitespace-nowrap shrink-0 shadow-xs transition cursor-pointer"
                    >
                      {missingNewOnly ? 'Lengkapi Data Aset' : 'Isi Data Aset Sekarang'}
                    </button>
                  </div>
                );
              })()}

              {uploadProgress && (
                <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-black text-sky-900">
                    <span className="flex items-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                      <span>Mengupload Foto ke Google Drive Pusat...</span>
                    </span>
                    <span>
                      {uploadProgress.uploaded} / {uploadProgress.total} Foto
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-sky-200 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (uploadProgress.uploaded / Math.max(1, uploadProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Submit Action Buttons */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    if (onNavigateToDashboard) {
                      onNavigateToDashboard();
                    } else {
                      setViewMode('dashboard');
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition cursor-pointer"
                >
                  Lihat Hasil Laporan
                </button>

                <button
                  type="submit"
                  disabled={!currentShowUnlocked || isSavingInspection}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-400 hover:to-amber-600 disabled:from-slate-300 disabled:to-slate-400 text-white text-xs font-black uppercase tracking-wider flex items-center space-x-2 shadow-md shadow-amber-500/25 active:scale-[0.99] transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <Save className="w-4 h-4 text-white" />
                  <span>
                    {uploadProgress
                      ? `MENGUPLOAD FOTO (${uploadProgress.uploaded}/${uploadProgress.total})...`
                      : isSavingInspection
                      ? `MENGIRIM SHOW ${formShowNumber} KE SERVER...`
                      : existingRecord
                      ? `PERBARUI SHOW ${formShowNumber} & LANJUT`
                      : `SIMPAN SHOW ${formShowNumber} & BUKA SHOW BERIKUTNYA`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW: DATA ASET TOILET */}
      {viewMode === 'assets' && (
        <ToiletAssetsView
          outlets={outlets}
          areas={areas}
          toiletAssets={toiletAssets}
          canEdit={canEditToiletAssets}
          isManagerOrCleaner={isManagerOrCleaner}
          isAreaScoped={isAreaScoped}
          onEditSide={handleOpenEditAssetSide}
          showDriveButton={roleStr === 'admin'}
          driveConfigured={driveConfigStatus.configured}
          onOpenDriveSetup={() => setIsDriveSetupOpen(true)}
          canManageOutlets={canManageInspectionOutlets}
          hiddenOutletsCount={hiddenOutletsList.length}
          onOpenManageOutlets={handleOpenManageOutletsModal}
        />
      )}

      {/* VIEW 2: HASIL LAPORAN TOILET (DASHBOARD REKAP) */}
      {viewMode === 'dashboard' && (
        <div className="space-y-6">
          {/* NOTIFIKASI OUTLET BELUM MENGERJAKAN CEKLIS TOILET HARI INI */}
          {unreportedList.length > 0 || partialList.length > 0 ? (
            <div className="p-5 sm:p-6 rounded-3xl border-2 border-amber-300 bg-gradient-to-br from-amber-50/90 via-white to-amber-100/40 text-slate-800 shadow-xs space-y-4 transition">
              {/* Header Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/80 pb-4">
                <div className="flex items-start sm:items-center space-x-3">
                  <span className="p-3 rounded-2xl bg-amber-500 text-white shadow-md shadow-amber-500/20 shrink-0">
                    <AlertCircle className="w-6 h-6" />
                  </span>
                  <div>
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1.5">
                      <h4 className="font-black text-sm uppercase tracking-tight text-slate-900">
                        NOTIFIKASI OUTLET BELUM MENGERJAKAN CEKLIS TOILET HARI INI
                      </h4>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-900 text-xs font-black border border-amber-300">
                        {unreportedList.length} OUTLET PENDING
                      </span>
                      {isAdminOnly && (
                        <button
                          type="button"
                          onClick={() => handleScanPendingCloudRecovery(true)}
                          disabled={isScanningCloudRecovery}
                          title="Khusus Admin: Cek submission cleaner di Cloud untuk outlet yang belum tercentang di Dashboard, lalu tarik selektif"
                          className="px-3 py-1 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-[11px] font-black uppercase tracking-wide inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
                        >
                          {isScanningCloudRecovery ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CloudDownload className="w-3.5 h-3.5" />
                          )}
                          <span>Cek Cloud Ceklis</span>
                          {cloudRecoveryResult &&
                            cloudRecoveryResult.date === selectedDate &&
                            cloudRecoveryResult.candidates.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-white/25 text-white font-black text-[10px] leading-none">
                                {cloudRecoveryResult.candidates.length}
                              </span>
                            )}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 font-medium mt-0.5">
                      Tanggal Laporan:{' '}
                      <strong className="text-slate-900 font-extrabold">{selectedDate}</strong> &bull; Filter Area:{' '}
                      <strong>{selectedAreaLabel}</strong> &bull; Total:{' '}
                      <strong>{filteredOutlets.length} Outlet</strong>
                    </p>
                  </div>
                </div>

                {/* Compliance Rate Box */}
                <div className="flex items-center space-x-3 bg-white px-4 py-2.5 rounded-2xl border border-amber-200 shadow-2xs self-start sm:self-auto shrink-0">
                  <div className="text-right">
                    <span className="text-[10px] font-black text-slate-400 uppercase block tracking-wider">
                      Tingkat Kepatuhan Area
                    </span>
                    <span className="text-xs font-black text-slate-900">
                      {filteredOutlets.length - unreportedList.length} dari {filteredOutlets.length} Outlet ({compliancePercentage}%)
                    </span>
                  </div>
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center font-black text-xs ${
                      compliancePercentage >= 80
                        ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                        : compliancePercentage >= 50
                        ? 'bg-amber-100 border-amber-300 text-amber-900'
                        : 'bg-rose-100 border-rose-300 text-rose-800'
                    }`}
                  >
                    {compliancePercentage}%
                  </div>
                </div>
              </div>

              {/* Visual Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-bold text-slate-600">
                  <span className="flex items-center space-x-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Progress Pelaporan Ceklis Sanitasi Toilet</span>
                  </span>
                  <span>
                    {completeList.length} Lengkap (5/5) &bull; {partialList.length} Sebagian &bull;{' '}
                    {unreportedList.length} Belum Mengisi
                  </span>
                </div>
                <div className="w-full h-3 bg-amber-200/60 rounded-full overflow-hidden p-0.5 border border-amber-300/80">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 rounded-full transition-all duration-500 shadow-2xs"
                    style={{ width: `${compliancePercentage}%` }}
                  />
                </div>
              </div>

              {/* Filter Subtabs for Notification Section (klik untuk buka/tutup daftar outlet) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifSearch('');
                      setNotifTab((prev) => (prev === 'pending' ? null : 'pending'));
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center space-x-1.5 ${
                      notifTab === 'pending'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Belum Ada Laporan ({unreportedList.length})</span>
                    {notifTab === 'pending' ? (
                      <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNotifSearch('');
                      setNotifTab((prev) => (prev === 'partial' ? null : 'partial'));
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center space-x-1.5 ${
                      notifTab === 'partial'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Laporan Sebagian ({partialList.length})</span>
                    {notifTab === 'partial' ? (
                      <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNotifSearch('');
                      setNotifTab((prev) => (prev === 'complete' ? null : 'complete'));
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center space-x-1.5 ${
                      notifTab === 'complete'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Lengkap 5 Show ({completeList.length})</span>
                    {notifTab === 'complete' ? (
                      <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    )}
                  </button>
                </div>

                {notifTab !== null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setNotifTab(null);
                      setNotifSearch('');
                    }}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center space-x-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tutup Daftar</span>
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-800/80">
                    Klik tombol status di sebelah kiri untuk melihat daftar outlet
                  </span>
                )}
              </div>

              {/* Grid Cards for Selected Filter Tab (hanya tampil ketika salah satu tombol diklik) */}
              {notifTab !== null && (() => {
                const q = notifSearch.trim().toLowerCase();
                const activeList =
                  notifTab === 'pending'
                    ? unreportedList
                    : notifTab === 'partial'
                    ? partialList
                    : completeList;
                const filteredActiveList = q
                  ? activeList.filter((item) =>
                      item.outlet.name.toLowerCase().includes(q)
                    )
                  : activeList;

                return (
                  <div className="pt-2 border-t border-amber-200/70 space-y-3 animate-in fade-in duration-150">
                    {activeList.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="relative w-full sm:w-64">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={notifSearch}
                            onChange={(e) => setNotifSearch(e.target.value)}
                            placeholder="Cari nama outlet di daftar ini..."
                            className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold bg-white border border-amber-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                          />
                          {notifSearch && (
                            <button
                              type="button"
                              onClick={() => setNotifSearch('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <span className="text-[11px] font-bold text-slate-600">
                          Menampilkan {filteredActiveList.length} dari {activeList.length} Outlet
                        </span>
                      </div>
                    )}

                    <div className="max-h-[340px] overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {filteredActiveList.length === 0 ? (
                        <div className="col-span-full p-4 rounded-2xl bg-white/80 border border-amber-200 text-slate-700 text-xs font-bold flex items-center justify-center space-x-2 text-center">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            {q
                              ? `Tidak ada outlet yang cocok dengan "${notifSearch}".`
                              : notifTab === 'pending'
                              ? 'Hebat! Tidak ada outlet yang belum melapor sama sekali hari ini.'
                              : notifTab === 'partial'
                              ? 'Tidak ada outlet dengan status laporan sebagian.'
                              : 'Belum ada outlet yang menyelesaikan seluruh 5 show hari ini.'}
                          </span>
                        </div>
                      ) : (
                        filteredActiveList.map((item) => {
                          const areaName =
                            areas.find((a) => a.id === item.outlet.areaId)?.name ||
                            'Belum Masuk Area';
                          const nextPendingShow =
                            notifTab === 'pending'
                              ? 1
                              : notifTab === 'partial'
                              ? Math.min(item.uniqueShowsSubmitted + 1, 5)
                              : 5;

                          return (
                            <div
                              key={item.outlet.id}
                              onClick={() =>
                                handleDirectInspect(item.outlet.id, nextPendingShow)
                              }
                              className={`p-3.5 rounded-2xl transition cursor-pointer flex items-center justify-between gap-3 group ${
                                notifTab === 'complete'
                                  ? 'bg-emerald-50/60 border border-emerald-200 hover:border-emerald-400 hover:shadow-xs'
                                  : notifTab === 'partial'
                                  ? 'bg-white border border-amber-200 hover:border-amber-500 hover:shadow-xs'
                                  : 'bg-white border border-slate-200 hover:border-amber-500 hover:shadow-xs'
                              }`}
                              title={
                                notifTab === 'complete'
                                  ? 'Klik untuk melihat data laporan outlet ini'
                                  : notifTab === 'partial'
                                  ? `Klik untuk melanjutkan Show ${nextPendingShow}`
                                  : 'Klik untuk langsung mengisi ceklis outlet ini'
                              }
                            >
                              <div className="min-w-0 flex-1">
                                <h5
                                  className={`font-extrabold text-slate-900 text-xs truncate transition ${
                                    notifTab === 'complete'
                                      ? 'group-hover:text-emerald-800'
                                      : 'group-hover:text-amber-700'
                                  }`}
                                >
                                  {item.outlet.name}
                                </h5>
                                <span className="text-[10px] text-slate-500 font-semibold block mt-0.5 truncate">
                                  {areaName}
                                </span>
                              </div>
                              <div className="flex items-center space-x-2 shrink-0">
                                {notifTab === 'pending' && (
                                  <>
                                    <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black">
                                      0 / 5 Show
                                    </span>
                                    <span className="p-1.5 rounded-lg bg-amber-500 text-white group-hover:scale-105 transition">
                                      <ArrowRight className="w-3.5 h-3.5" />
                                    </span>
                                  </>
                                )}
                                {notifTab === 'partial' && (
                                  <>
                                    <span className="px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black">
                                      {item.uniqueShowsSubmitted} / 5 Show
                                    </span>
                                    <span className="p-1.5 rounded-lg bg-slate-800 text-white group-hover:scale-105 transition">
                                      <ArrowRight className="w-3.5 h-3.5" />
                                    </span>
                                  </>
                                )}
                                {notifTab === 'complete' && (
                                  <span className="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black flex items-center space-x-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>5 / 5 Show</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            /* Celebration Banner when 100% of Outlets have Completed Inspection */
            <div className="p-5 sm:p-6 rounded-3xl border-2 border-emerald-300 bg-gradient-to-r from-emerald-50 via-white to-emerald-100/50 text-emerald-950 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in transition">
              <div className="flex items-center space-x-3.5">
                <span className="p-3 rounded-2xl bg-emerald-500 text-white shadow-md shadow-emerald-500/20 shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <div>
                  <div className="flex items-center space-x-2">
                    <h4 className="font-extrabold text-sm uppercase tracking-tight text-emerald-950">
                      🎉 SEMUA OUTLET TELAH MENGERJAKAN LAPORAN INSPEKSI TOILET HARI INI
                    </h4>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-200 text-emerald-900 text-[10px] font-black border border-emerald-300">
                      100% LENGKAP
                    </span>
                  </div>
                  <p className="text-xs text-emerald-800 mt-1 font-medium">
                    Seluruh <strong>{filteredOutlets.length} outlet</strong> ({selectedAreaLabel})
                    telah menyelesaikan laporan inspeksi toilet pada tanggal <strong>{selectedDate}</strong>.
                  </p>
                </div>
              </div>
              <span className="px-3.5 py-2 rounded-xl bg-emerald-200 text-emerald-900 font-extrabold text-xs border border-emerald-300 shrink-0 self-start sm:self-auto">
                Area Sanitasi Prima
              </span>
            </div>
          )}
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                TOTAL LAPORAN MASUK
              </span>
              <div className="flex items-baseline space-x-2 mt-2">
                <span className="text-2xl font-black text-slate-900">{totalLaporan}</span>
                <span className="text-xs font-bold text-slate-500">Laporan</span>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-emerald-200/90 bg-emerald-50/50 shadow-xs">
              <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">
                STATUS BERSIH SEMUANNYA (100% B)
              </span>
              <div className="flex items-baseline space-x-2 mt-2">
                <span className="text-2xl font-black text-emerald-700">{countBersih}</span>
                <span className="text-xs font-bold text-emerald-600">Sesi Show</span>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-amber-200/90 bg-amber-50/50 shadow-xs">
              <span className="text-[10px] font-black text-amber-900 uppercase tracking-wider block">
                ADA CATATAN KURANG (K)
              </span>
              <div className="flex items-baseline space-x-2 mt-2">
                <span className="text-2xl font-black text-amber-700">{countKurang}</span>
                <span className="text-xs font-bold text-amber-800">Sesi Show</span>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-rose-200/90 bg-rose-50/50 shadow-xs">
              <span className="text-[10px] font-black text-rose-900 uppercase tracking-wider block">
                ADA PERBAIKAN / RUSAK (R)
              </span>
              <div className="flex items-baseline space-x-2 mt-2">
                <span className="text-2xl font-black text-rose-700">{countRusak}</span>
                <span className="text-xs font-bold text-rose-800">Sesi Show</span>
              </div>
            </div>
          </div>

          {/* Warning Error Banner if any checklist item has 'R' (Rusak) — Terkelompok & Buka/Tutup */}
          {reportsWithR.length > 0 && (
            <div className="p-5 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-900 shadow-sm animate-in fade-in space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5 text-rose-800 font-extrabold text-xs uppercase tracking-wide">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                  <span>⚠️ LAPORAN TEMUAN KERUSAKAN (POINT R - RUSAK)</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-200 text-rose-900 text-[11px] font-black border border-rose-300">
                    {reportsWithR.length} SESI SHOW
                  </span>
                </div>
                {selectedDamageGroup !== null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDamageGroup(null);
                      setDamageSearch('');
                    }}
                    className="px-2.5 py-1 rounded-xl text-[11px] font-bold text-rose-800 hover:text-rose-950 bg-white hover:bg-rose-100 border border-rose-200 transition cursor-pointer flex items-center space-x-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tutup Daftar</span>
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-rose-700/90">
                    Klik kualifikasi item di bawah untuk melihat daftar outlet yang rusak
                  </span>
                )}
              </div>

              <p className="text-xs text-rose-700 font-medium">
                Admin / Management Alert: Ditemukan peralatan/kondisi toilet bermasalah yang dikelompokkan berdasarkan jenis item agar perbaikan lebih terarah.
              </p>

              {/* Tombol Kualifikasi Kerusakan (klik untuk buka/tutup) */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setDamageSearch('');
                    setSelectedDamageGroup((prev) =>
                      prev === '__all__' ? null : '__all__'
                    );
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center space-x-1.5 ${
                    selectedDamageGroup === '__all__'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-white text-rose-900 hover:bg-rose-100/80 border border-rose-200'
                  }`}
                >
                  <AlertTriangle
                    className={`w-3.5 h-3.5 ${
                      selectedDamageGroup === '__all__' ? 'text-white' : 'text-rose-600'
                    }`}
                  />
                  <span>Semua Temuan ({reportsWithR.length})</span>
                  {selectedDamageGroup === '__all__' ? (
                    <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  )}
                </button>

                {damageQualificationGroups.map((grp) => {
                  const isActive = selectedDamageGroup === grp.key;
                  return (
                    <button
                      key={grp.key}
                      type="button"
                      onClick={() => {
                        setDamageSearch('');
                        setSelectedDamageGroup((prev) =>
                          prev === grp.key ? null : grp.key
                        );
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center space-x-1.5 ${
                        isActive
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-white text-slate-800 hover:bg-rose-100/70 border border-rose-200'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center rounded-md p-0.5 ${
                          isActive ? 'bg-white/95' : ''
                        }`}
                      >
                        {getChecklistIcon(grp.iconKey)}
                      </span>
                      <span>
                        {grp.label} ({grp.records.length})
                      </span>
                      {isActive ? (
                        <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Daftar Kartu Temuan (hanya terbuka saat kualifikasi dipilih) */}
              {selectedDamageGroup !== null && (() => {
                const activeGroupObj =
                  selectedDamageGroup === '__all__'
                    ? null
                    : damageQualificationGroups.find(
                        (g) => g.key === selectedDamageGroup
                      );
                const sourceRecords = activeGroupObj
                  ? activeGroupObj.records
                  : reportsWithR;
                const q = damageSearch.trim().toLowerCase();
                const filteredDamageRecords = q
                  ? sourceRecords.filter((rec) => {
                      const oName = (
                        outlets.find((o) => o.id === rec.outletId)?.name ||
                        rec.outletId
                      ).toLowerCase();
                      return oName.includes(q);
                    })
                  : sourceRecords;

                return (
                  <div className="pt-3 border-t border-rose-200 space-y-3 animate-in fade-in duration-150">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-rose-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={damageSearch}
                          onChange={(e) => setDamageSearch(e.target.value)}
                          placeholder="Cari nama outlet di temuan ini..."
                          className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold bg-white border border-rose-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500"
                        />
                        {damageSearch && (
                          <button
                            type="button"
                            onClick={() => setDamageSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-rose-800">
                        {activeGroupObj ? `Kategori: ${activeGroupObj.label} • ` : ''}
                        Menampilkan {filteredDamageRecords.length} dari {sourceRecords.length}{' '}
                        Sesi Show
                      </span>
                    </div>

                    <div className="max-h-[340px] overflow-y-auto pr-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {filteredDamageRecords.length === 0 ? (
                        <div className="col-span-full p-4 rounded-xl bg-white border border-rose-200 text-rose-800 text-xs font-bold text-center">
                          Tidak ada outlet temuan rusak yang cocok dengan &quot;{damageSearch}&quot;.
                        </div>
                      ) : (
                        filteredDamageRecords.map((rRecord) => {
                          const outletObj = outlets.find((o) => o.id === rRecord.outletId);
                          const outletName = outletObj?.name || rRecord.outletId;
                          const areaName =
                            areas.find((a) => a.id === outletObj?.areaId)?.name ||
                            'Belum Masuk Area';
                          const damagedItems = CHECKLIST_ITEMS.filter(
                            (ci) => rRecord.checklist?.[ci.key as keyof ToiletChecklist] === 'R'
                          ).map((ci) =>
                            ci.key === 'urinoir' && rRecord.type === 'Wanita'
                              ? 'Dispenser FHU'
                              : ci.label
                          );

                          return (
                            <div
                              key={`${selectedDamageGroup}_${rRecord.id}`}
                              onClick={() =>
                                handleDirectInspect(
                                  rRecord.outletId,
                                  rRecord.showNumber,
                                  rRecord.type
                                )
                              }
                              className="p-3.5 rounded-xl bg-white border border-rose-200 hover:border-rose-400 hover:shadow-xs text-xs shadow-2xs space-y-1.5 transition cursor-pointer group"
                              title="Klik untuk membuka/mengedit laporan Show ini"
                            >
                              <div className="flex items-start justify-between gap-2 font-black text-slate-900">
                                <div className="min-w-0">
                                  <div className="truncate group-hover:text-rose-700 transition">
                                    {outletName} ({rRecord.type === 'Pria' ? '🚹 Pria' : '🚺 Wanita'})
                                  </div>
                                  <div className="text-[10px] font-semibold text-slate-500 truncate">
                                    {areaName}
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-black border border-rose-300 shrink-0">
                                  Show {rRecord.showNumber}
                                </span>
                              </div>
                              <div className="text-slate-700">
                                <span className="font-bold text-rose-700">Point Rusak (R): </span>
                                <span className="font-extrabold text-rose-900 underline">
                                  {damagedItems.join(', ') || 'Item Terkait'}
                                </span>
                              </div>
                              {rRecord.notes && (
                                <p className="text-slate-500 text-[11px] italic bg-slate-50 p-1.5 rounded-lg border border-slate-100">
                                  Catatan: &quot;{rRecord.notes}&quot;
                                </p>
                              )}
                              <div className="flex items-center justify-between gap-2 pt-1">
                                {rRecord.photos && Object.keys(rRecord.photos).length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      setGalleryModalState({
                                        isOpen: true,
                                        outletId: rRecord.outletId,
                                        outletName,
                                        toiletType: rRecord.type,
                                        showNumber: rRecord.showNumber,
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 text-[10px] font-black flex items-center space-x-1 cursor-pointer transition"
                                  >
                                    <Camera className="w-3 h-3" />
                                    <span>Lihat Foto ({Object.keys(rRecord.photos).length})</span>
                                  </button>
                                ) : (
                                  <span />
                                )}
                                <p className="text-[10px] text-slate-400 text-right">
                                  Pelapor: {rRecord.inspectorName} ({rRecord.time || '10:00'})
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Filter Bar */}
          <div className="p-4 rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-xs">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
              <div>
                <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1">
                  FILTER AREA
                </label>
                <select
                  value={selectedAreaId}
                  onChange={(e) => {
                    const nextArea = e.target.value;
                    setSelectedAreaId(nextArea);
                    if (selectedOutletFilter) {
                      const outletObj = outlets.find((o) => o.id === selectedOutletFilter);
                      const knownAreaIds = new Set(areas.map((a) => a.id));
                      const stillInArea =
                        !nextArea ||
                        (nextArea === 'unassigned'
                          ? !outletObj?.areaId || !knownAreaIds.has(outletObj.areaId)
                          : outletObj?.areaId === nextArea);
                      if (!stillInArea) {
                        setSelectedOutletFilter('');
                      }
                    }
                  }}
                  disabled={Boolean(isManagerOrCleaner || isAreaScoped)}
                  className="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 focus:border-amber-400 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="">
                    {isAreaScoped
                      ? `${scopedAreaDisplayLabel} (${areaCounts.all})`
                      : `Semua Area (${areaCounts.all})`}
                  </option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({areaCounts.byAreaId[a.id] || 0})
                    </option>
                  ))}
                  {!isAreaScoped && (
                    <option value="unassigned">
                      Belum Masuk Area ({areaCounts.unassigned})
                    </option>
                  )}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1">
                  FILTER OUTLET
                </label>
                <select
                  value={selectedOutletFilter}
                  onChange={(e) => setSelectedOutletFilter(e.target.value)}
                  disabled={Boolean(isManagerOrCleaner)}
                  className="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 focus:border-amber-400 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {!isManagerOrCleaner && (
                    <option value="">Semua Outlet ({areaScopedOutlets.length})</option>
                  )}
                  {areaScopedOutlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-extrabold text-slate-600 uppercase block mb-1">
                  FILTER TANGGAL
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 focus:border-amber-400"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAreaId('');
                    setSelectedOutletFilter(isManagerOrCleaner ? currentUser!.outletId! : '');
                    setDashboardSearch('');
                  }}
                  className="w-full py-2 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition cursor-pointer"
                >
                  Bersihkan Filter
                </button>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="p-6 rounded-3xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center space-x-2">
                <span className="p-1.5 rounded-lg bg-amber-100 text-amber-800 border border-amber-300">
                  <ClipboardCheck className="w-4 h-4" />
                </span>
                <h3 className="font-black text-sm uppercase tracking-wider text-slate-900">
                  HASIL MONITORING LAPORAN INSPEKSI TOILET PER SHOW
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isManagerOrCleaner && (
                  <div className="relative w-56 sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={dashboardSearch}
                      onChange={(e) => setDashboardSearch(e.target.value)}
                      placeholder="Cari cepat outlet (mis: cipanas)..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                    />
                    {dashboardSearch && (
                      <button
                        type="button"
                        onClick={() => setDashboardSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        title="Hapus pencarian"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    TAMPILKAN:
                  </span>
                  <select
                    value={dashboardPageSize}
                    onChange={(e) => setDashboardPageSize(Number(e.target.value))}
                    className="text-xs font-extrabold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value={20}>20 Outlet</option>
                    <option value={50}>50 Outlet</option>
                    <option value={100}>100 Outlet</option>
                    <option value={9999}>Semua ({filteredOutlets.length})</option>
                  </select>
                </div>

                {canManageInspectionOutlets && (
                  <button
                    type="button"
                    onClick={handleOpenManageOutletsModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-amber-50 hover:border-amber-400 text-slate-700 hover:text-amber-900 text-xs font-extrabold transition cursor-pointer shadow-2xs"
                    title="Atur daftar outlet yang tampil di Dashboard Higienitas & Form Inspeksi Toilet"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Kelola Outlet</span>
                    {hiddenOutletsList.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black">
                        {hiddenOutletsList.length}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="uppercase text-[10px] font-black border-b border-amber-200 bg-amber-50/80 text-slate-800">
                  <tr>
                    <th className="py-3 px-3">OUTLET</th>
                    <th className="py-3 px-3">AREA</th>
                    <th className="py-3 px-3">TANGGAL</th>
                    <th className="py-3 px-3">TIPE TOILET</th>
                    <th className="py-3 px-2 text-center">SHOW 1</th>
                    <th className="py-3 px-2 text-center">SHOW 2</th>
                    <th className="py-3 px-2 text-center">SHOW 3</th>
                    <th className="py-3 px-2 text-center">SHOW 4</th>
                    <th className="py-3 px-2 text-center">SHOW 5</th>
                    <th className="py-3 px-3 text-center">STATUS LAPORAN</th>
                    <th className="py-3 px-3 text-center">AKSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {paginatedDashboardOutlets.map((o) => {
                    const normOutletId = resolveMigratedOutletId(o.id);
                    const areaName =
                      areas.find((a) => a.id === o.areaId)?.name || 'Belum Masuk Area';
                    return (['Pria', 'Wanita'] as const).map((toiletType) => {
                      // Calculate completed show count (out of 5)
                      const completedShowsCount = [1, 2, 3, 4, 5].filter((sNum) =>
                        inspections.some(
                          (ins: ToiletInspectionRecord) =>
                            resolveMigratedOutletId(ins.outletId) === normOutletId &&
                            ins.type === toiletType &&
                            Number(ins.showNumber) === sNum
                        )
                      ).length;

                      const hasAnyR = inspections.some(
                        (ins: ToiletInspectionRecord) =>
                          resolveMigratedOutletId(ins.outletId) === normOutletId &&
                          ins.type === toiletType &&
                          Object.values(ins.checklist || {}).includes('R')
                      );

                      return (
                        <tr
                          key={`${o.id}-${toiletType}`}
                          className="hover:bg-amber-50/30 transition text-slate-800"
                        >
                          <td className="py-3 px-3 font-extrabold text-slate-900">
                            <div className="flex items-center space-x-1.5">
                              <span>{o.name}</span>
                              {hasAnyR && (
                                <span
                                  title="Ada Temuan Rusak (R)"
                                  className="p-0.5 rounded-full bg-rose-100 text-rose-600"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-500 truncate max-w-[140px]">
                            {areaName}
                          </td>
                          <td className="py-3 px-3 text-slate-600 font-bold">{selectedDate}</td>
                          <td className="py-3 px-3 font-semibold">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                                toiletType === 'Pria'
                                  ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                  : 'bg-rose-100 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {toiletType === 'Pria' ? '🚹 Pria' : '🚺 Wanita'}
                            </span>
                          </td>

                          {/* Show 1 - Show 5 Columns: Tanda Ceklis (✓) jika sudah diceklis, Tanda Strip (-) jika belum */}
                          {[1, 2, 3, 4, 5].map((sNum) => {
                            const showInsp = getShowRecord(sNum, o.id, toiletType);
                            const hasSubmitted = Boolean(showInsp);
                            const damagedKeys = showInsp
                              ? Object.entries(showInsp.checklist || {})
                                  .filter(([, val]) => val === 'R')
                                  .map(([k]) => k)
                              : [];
                            const hasR = damagedKeys.length > 0;
                            const hasDamagedPhotos = Boolean(
                              hasR &&
                                showInsp?.photos &&
                                damagedKeys.some((k) => Boolean((showInsp.photos as any)?.[k]))
                            );
                            const unlocked = isShowUnlocked(sNum, o.id, toiletType);

                            return (
                              <td key={sNum} className="py-3 px-2 text-center font-black">
                                {hasSubmitted ? (
                                  <div
                                    className={`inline-flex items-center rounded-lg border text-xs font-bold shadow-2xs overflow-hidden ${
                                      hasR
                                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                                        : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleDirectInspect(o.id, sNum, toiletType)}
                                      className="inline-flex items-center justify-center px-2 py-1 space-x-1 cursor-pointer transition hover:bg-black/5"
                                      title={
                                        hasR
                                          ? `Show ${sNum}: Sudah Ceklis (Ada Temuan R) - Klik untuk lihat form`
                                          : `Show ${sNum}: Sudah Ceklis (Bersih) - Klik untuk lihat form`
                                      }
                                    >
                                      <Check className="w-4 h-4 stroke-[3]" />
                                      {hasR && <span className="text-[10px] font-black text-rose-700">R</span>}
                                    </button>
                                    {hasDamagedPhotos && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setGalleryModalState({
                                            isOpen: true,
                                            outletId: o.id,
                                            outletName: o.name,
                                            toiletType,
                                            showNumber: sNum,
                                            damagedOnly: true,
                                          });
                                        }}
                                        className="px-1.5 py-1 border-l border-rose-300/80 bg-rose-200/60 hover:bg-rose-200 text-rose-800 inline-flex items-center justify-center cursor-pointer transition"
                                        title={`Lihat Foto Item Rusak (R) Show ${sNum}`}
                                      >
                                        <Camera className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleDirectInspect(o.id, sNum, toiletType)}
                                    className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-400 hover:text-amber-800 hover:bg-amber-50/80 font-black text-base cursor-pointer transition select-none"
                                    title={unlocked ? `Show ${sNum}: Belum diceklis (Klik untuk isi)` : `Show ${sNum}: Belum diceklis (Wajib isi Show sebelumnya dulu)`}
                                  >
                                    -
                                  </button>
                                )}
                              </td>
                            );
                          })}

                          {/* Status Laporan Column showing 1/5, 2/5, 5/5 format */}
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-3 py-1 rounded-full text-xs font-black border ${
                                completedShowsCount === 5
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : completedShowsCount > 0
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {completedShowsCount}/5 Show
                            </span>
                          </td>

                          <td className="py-3 px-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {(() => {
                                const firstWithPhotos = [1, 2, 3, 4, 5].find((sNum) => {
                                  const rec = getShowRecord(sNum, o.id, toiletType);
                                  return Boolean(rec?.photos && Object.keys(rec.photos).length > 0);
                                });
                                if (!firstWithPhotos) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setGalleryModalState({
                                        isOpen: true,
                                        outletId: o.id,
                                        outletName: o.name,
                                        toiletType,
                                        showNumber: firstWithPhotos,
                                      })
                                    }
                                    className="px-2 py-1 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-extrabold flex items-center space-x-1 transition cursor-pointer shadow-2xs"
                                    title="Lihat Galeri Foto Inspeksi"
                                  >
                                    <Camera className="w-3.5 h-3.5" />
                                    <span>FOTO</span>
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => handleDirectInspect(o.id, undefined, toiletType)}
                                className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold flex items-center space-x-1 transition cursor-pointer shadow-2xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>LIHAT / ISI</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </table>
            </div>

            {/* Table Footer Pagination */}
            <div className="pt-4 mt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500 font-medium">
                Menampilkan{' '}
                <span className="font-bold text-slate-800">
                  {filteredOutlets.length === 0 ? 0 : dashboardStartIndex + 1}
                </span>{' '}
                sampai{' '}
                <span className="font-bold text-slate-800">
                  {Math.min(dashboardStartIndex + dashboardPageSize, filteredOutlets.length)}
                </span>{' '}
                dari{' '}
                <span className="font-bold text-slate-800">{filteredOutlets.length}</span>{' '}
                Outlet
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeDashboardPage <= 1}
                  onClick={() => setDashboardPage((p) => Math.max(1, p - 1))}
                  className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold text-slate-600 px-1.5 tabular-nums">
                  Hal {safeDashboardPage} / {dashboardTotalPages}
                </span>
                <button
                  type="button"
                  disabled={safeDashboardPage >= dashboardTotalPages}
                  onClick={() =>
                    setDashboardPage((p) => Math.min(dashboardTotalPages, p + 1))
                  }
                  className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Input / Edit Data Aset Toilet */}
      {assetModalState && (
        <ToiletAssetModal
          isOpen={assetModalState.isOpen}
          mode={assetModalState.mode}
          outletName={assetModalState.outletName}
          toiletType={assetModalState.toiletType}
          showNumber={assetModalState.showNumber ?? formShowNumber}
          hasPendingInspection={Boolean(assetModalState.pendingRecord)}
          initialData={assetModalState.initialData}
          onClose={() => {
            const wasPending = Boolean(assetModalState.pendingRecord);
            const tType = assetModalState.toiletType;
            setAssetModalState(null);
            if (wasPending) {
              setErrorMessage(
                `Form ceklis belum disubmit! Wajib mengisi Data Aset Toilet ${tType} (${
                  tType === 'Pria'
                    ? 'Closet, Urinoir, Wastafel, Kran, dan Bidet Closet'
                    : 'Closet, Wastafel, Kran, dan Bidet Closet'
                }) terlebih dahulu.`
              );
            }
          }}
          onSave={handleSaveToiletAssetFromModal}
        />
      )}

      {/* Modal Pengaturan Google Drive Pusat (Khusus Admin) */}
      <DriveSetupModal
        isOpen={isDriveSetupOpen}
        onClose={() => setIsDriveSetupOpen(false)}
        updatedBy={currentUser?.name || currentUser?.username || 'Admin'}
        onSaved={(nextStatus) => setDriveConfigStatus(nextStatus)}
      />

      {/* Modal Galeri Foto Inspeksi (16 Titik per Show) */}
      {galleryModalState && (
        <InspectionPhotoGalleryModal
          isOpen={galleryModalState.isOpen}
          onClose={() => setGalleryModalState(null)}
          outletName={galleryModalState.outletName}
          date={selectedDate}
          toiletType={galleryModalState.toiletType}
          initialShowNumber={galleryModalState.showNumber}
          damagedOnly={Boolean(galleryModalState.damagedOnly)}
          recordsByShow={{
            1: getShowRecord(1, galleryModalState.outletId, galleryModalState.toiletType),
            2: getShowRecord(2, galleryModalState.outletId, galleryModalState.toiletType),
            3: getShowRecord(3, galleryModalState.outletId, galleryModalState.toiletType),
            4: getShowRecord(4, galleryModalState.outletId, galleryModalState.toiletType),
            5: getShowRecord(5, galleryModalState.outletId, galleryModalState.toiletType),
          }}
        />
      )}

      {/* Quick Preview Modal untuk Foto Draft di Form */}
      {previewDraftPhoto && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex flex-col items-center justify-center p-4"
          onClick={() => setPreviewDraftPhoto(null)}
        >
          <div
            className="w-full max-w-2xl flex items-center justify-between text-white mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="px-3 py-1 rounded-xl bg-amber-500 text-white text-xs font-black">
              {previewDraftPhoto.label}
            </span>
            <button
              type="button"
              onClick={() => setPreviewDraftPhoto(null)}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <img
            src={previewDraftPhoto.url}
            alt={previewDraftPhoto.label}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80vh] max-w-full rounded-2xl shadow-2xl border border-white/15 object-contain bg-slate-900"
          />
        </div>
      )}

      {/* Modal Pilihan Merk Rusak (Jika Outlet Memiliki > 1 Merk pada Aset Terkait) */}
      {brandPickerModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <span className="p-2 rounded-xl bg-rose-600 text-white">
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Yang Rusak Merk Apa?
                  </h3>
                  <p className="text-[11px] text-rose-800 font-semibold">
                    {brandPickerModal.itemLabel} &middot; Toilet {formToiletType}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Data Aset untuk <strong>{selectedOutlet.name}</strong> mencatat lebih dari 1 merk pada{' '}
                <strong>{brandPickerModal.itemLabel}</strong>. Pilih merk unit yang sedang rusak agar masuk ke laporan riwayat aset:
              </p>

              <div className="space-y-2">
                {brandPickerModal.options.map((opt) => {
                  const isPicked = brandPickerModal.selectedBrand === opt.brand;
                  return (
                    <button
                      key={opt.brand}
                      type="button"
                      onClick={() =>
                        setBrandPickerModal((prev) =>
                          prev ? { ...prev, selectedBrand: opt.brand } : null
                        )
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                        isPicked
                          ? 'bg-rose-50 border-rose-500 text-rose-950 ring-1 ring-rose-500'
                          : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                      }`}
                    >
                      <span className="text-xs font-extrabold">{opt.brand}</span>
                      <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                        {opt.count} unit terpasang
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() =>
                    setBrandPickerModal((prev) =>
                      prev ? { ...prev, selectedBrand: 'Tidak Diketahui' } : null
                    )
                  }
                  className={`w-full px-3.5 py-2 rounded-xl border text-left text-xs font-semibold transition cursor-pointer ${
                    brandPickerModal.selectedBrand === 'Tidak Diketahui'
                      ? 'bg-slate-100 border-slate-500 text-slate-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Merk belum diketahui / Lainnya
                </button>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const { itemKey, previousVal } = brandPickerModal;
                    setChecklist((prev) => ({ ...prev, [itemKey]: previousVal }));
                    setBrandPickerModal(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { itemKey, selectedBrand } = brandPickerModal;
                    const nextBrands = {
                      ...selectedDamagedBrandsRef.current,
                      [itemKey]: selectedBrand,
                    };
                    selectedDamagedBrandsRef.current = nextBrands;
                    setSelectedDamagedBrands(nextBrands);
                    setBrandPickerModal(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shadow-xs"
                >
                  Pilih Merk &amp; Tandai Rusak (R)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Perbaikan Aset (Sebelumnya Rusak -> Sekarang Dipilih Bersih B) */}
      {repairConfirmModal && (() => {
        const activeEntry = repairConfirmModal.queue[repairConfirmModal.currentIndex];
        if (!activeEntry) return null;
        const { itemKey, itemLabel, ticket } = activeEntry;
        const elapsedDays = StorageService.calcDateDiffDays(ticket.startDate, selectedDate);
        const totalInQueue = repairConfirmModal.queue.length;

        const advanceQueue = (confirmed: boolean) => {
          const updatedChecklistVal: 'B' | 'R' = confirmed ? 'B' : 'R';
          if (confirmed) {
            const nextConf = {
              ...confirmedRepairMapRef.current,
              [itemKey]: repairConfirmModal.repairNote.trim(),
            };
            confirmedRepairMapRef.current = nextConf;
            setConfirmedRepairMap(nextConf);
          } else {
            const nextConf = { ...confirmedRepairMapRef.current };
            delete nextConf[itemKey];
            confirmedRepairMapRef.current = nextConf;
            setConfirmedRepairMap(nextConf);
            setChecklist((prev) => ({ ...prev, [itemKey]: updatedChecklistVal }));
          }

          const nextIdx = repairConfirmModal.currentIndex + 1;
          if (nextIdx < repairConfirmModal.queue.length) {
            setRepairConfirmModal({
              ...repairConfirmModal,
              currentIndex: nextIdx,
              repairNote: '',
            });
          } else {
            const shouldSubmit = Boolean(repairConfirmModal.submitAfterConfirm && confirmed);
            setRepairConfirmModal(null);
            if (shouldSubmit) {
              void performInspectionSubmit();
            }
          }
        };

        return (
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
              <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5">
                  <span className="p-2 rounded-xl bg-amber-500 text-white">
                    <Wrench className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Konfirmasi Perbaikan Aset
                    </h3>
                    <p className="text-[11px] font-semibold text-amber-900">
                      {itemLabel} &middot; Toilet {formToiletType}
                      {totalInQueue > 1
                        ? ` (${repairConfirmModal.currentIndex + 1}/${totalInQueue})`
                        : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-slate-700 space-y-1">
                  <div>
                    Item <strong className="text-rose-900">{itemLabel}</strong> sebelumnya tercatat{' '}
                    <strong className="text-rose-700">RUSAK (R)</strong> sejak{' '}
                    <strong className="text-slate-900 tabular-nums">{ticket.startDate}</strong>{' '}
                    <span className="text-rose-800 font-bold tabular-nums">
                      ({elapsedDays === 0 ? 'hari yang sama' : `${elapsedDays} hari berjalan`})
                    </span>
                    .
                  </div>
                  {ticket.brand && (
                    <div className="text-[11px] font-bold text-slate-800">
                      Merk Aset: {ticket.brand}
                    </div>
                  )}
                  {ticket.notes && (
                    <div className="text-[11px] italic text-slate-600">
                      Catatan awal: &quot;{ticket.notes}&quot;
                    </div>
                  )}
                </div>

                <p className="text-sm font-extrabold text-slate-900">
                  Yakin item ini sudah diperbaiki?
                </p>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Catatan perbaikan (opsional)
                  </label>
                  <input
                    type="text"
                    value={repairConfirmModal.repairNote}
                    onChange={(e) =>
                      setRepairConfirmModal((prev) =>
                        prev ? { ...prev, repairNote: e.target.value } : null
                      )
                    }
                    placeholder="Contoh: Sudah diganti kran baru oleh teknisi"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:border-emerald-600 focus:outline-hidden"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => advanceQueue(false)}
                    className="px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-extrabold cursor-pointer transition"
                  >
                    Tidak (Tetap R)
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceQueue(true)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition shadow-xs"
                  >
                    Iya, Sudah Diperbaiki
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Popup Tengah: Peringatan Laporan Belum Terkirim ke Server Live */}
      {isPendingSyncModalOpen && pendingSyncCount > 0 && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/75 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white border border-amber-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <span className="p-2.5 rounded-2xl bg-amber-500 text-white shadow-xs shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-slate-900">
                    Laporan Belum Masuk Server Live
                  </h3>
                  <p className="text-[11px] font-bold text-amber-900">
                    {pendingSyncCount} Laporan Show Masih Tersimpan di HP
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPendingSyncModalOpen(false)}
                className="p-1.5 rounded-xl text-amber-900/70 hover:text-amber-950 hover:bg-amber-200/60 transition cursor-pointer"
                aria-label="Tutup sementara"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-slate-800 leading-relaxed space-y-1.5">
                <p className="font-bold text-amber-950">
                  {pendingModalNotice ||
                    'Pengiriman ke server terhenti karena sinyal terputus atau beban server sempat penuh.'}
                </p>
                <p className="text-[11px] font-semibold text-slate-600">
                  Data sudah aman di HP ini (<strong>jangan hapus cache/data browser</strong>). Pastikan sinyal aktif lalu tekan <strong>Kirim Sekarang</strong> agar tampil di link pusat.
                </p>
              </div>

              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Daftar Show Belum Terkirim:
                </div>
                {pendingSyncDetails.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 truncate">
                        Show {item.showNumber} &middot; Toilet {item.type}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 truncate">
                        {item.outletName} &middot; {item.date}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold shrink-0">
                      ⏳ {item.time}
                    </span>
                  </div>
                ))}
                {pendingSyncDetails.length > 8 && (
                  <div className="text-[11px] font-bold text-slate-500 text-center pt-1">
                    +{pendingSyncDetails.length - 8} laporan lainnya
                  </div>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setIsPendingSyncModalOpen(false)}
                  disabled={isSyncingLive}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-extrabold cursor-pointer transition"
                >
                  Nanti (Tutup)
                </button>
                <button
                  type="button"
                  onClick={handleManualInspectionSync}
                  disabled={isSyncingLive}
                  className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-amber-400 text-white text-xs font-black uppercase tracking-wide cursor-pointer transition flex items-center justify-center space-x-2 shadow-md shadow-amber-500/20"
                >
                  <RotateCcw className={`w-4 h-4 ${isSyncingLive ? 'animate-spin' : ''}`} />
                  <span>{isSyncingLive ? 'Mengirim ke Server...' : 'Kirim Sekarang'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kelola Daftar Outlet Inspeksi (Hapus / Kembalikan) */}
      {isManageOutletsModalOpen && canManageInspectionOutlets && (
        <div
          className="fixed inset-0 z-[9999] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsManageOutletsModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-amber-50 to-orange-50 border-b border-amber-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center space-x-2.5 min-w-0">
                <span className="p-2 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                  <Settings2 className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900">
                    Kelola Daftar Outlet Card Inspection
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-600">
                    Saling terhubung untuk Dashboard Higienitas, Form Inspeksi Toilet &amp; Data Aset Toilet
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsManageOutletsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-amber-200/50 transition cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 space-y-3 shrink-0 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setManageOutletTab('active')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                      manageOutletTab === 'active'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Aktif ({rawOutlets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setManageOutletTab('hidden')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                      manageOutletTab === 'hidden'
                        ? 'bg-white text-rose-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Dihapus / Disembunyikan ({hiddenOutletsList.length})
                  </button>
                </div>

                {manageOutletTab === 'hidden' && hiddenOutletsList.length > 1 && (
                  <button
                    type="button"
                    onClick={handleRestoreAllHiddenOutlets}
                    className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Kembalikan Semua</span>
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manageOutletSearch}
                  onChange={(e) => setManageOutletSearch(e.target.value)}
                  placeholder="Cari nama outlet atau area..."
                  className="w-full pl-9 pr-8 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                />
                {manageOutletSearch && (
                  <button
                    type="button"
                    onClick={() => setManageOutletSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2 bg-slate-50/50">
              {(() => {
                const q = manageOutletSearch.trim().toLowerCase();
                const sourceList = manageOutletTab === 'active' ? rawOutlets : hiddenOutletsList;
                const displayList = q
                  ? sourceList.filter((o) => {
                      const areaName = (
                        areas.find((a) => a.id === o.areaId)?.name || 'Belum Masuk Area'
                      ).toLowerCase();
                      return (o.name || '').toLowerCase().includes(q) || areaName.includes(q);
                    })
                  : sourceList;

                if (displayList.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs font-semibold text-slate-500">
                      {manageOutletTab === 'hidden'
                        ? 'Belum ada outlet yang disembunyikan dari daftar inspeksi.'
                        : 'Outlet tidak ditemukan.'}
                    </div>
                  );
                }

                return displayList.map((o) => {
                  const areaName =
                    areas.find((a) => a.id === o.areaId)?.name || 'Belum Masuk Area';
                  return (
                    <div
                      key={o.id}
                      className="px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          {o.name}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 truncate">
                          {areaName}
                        </div>
                      </div>

                      {manageOutletTab === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleHideOutlet(o.id)}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRestoreOutlet(o.id)}
                          className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Kembalikan</span>
                        </button>
                      )}
                    </div>
                  );
                });
              })()}
            </div>

            <div className="px-5 py-3 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] font-semibold text-slate-500">
                Perubahan otomatis tersinkron ke semua perangkat.
              </span>
              <button
                type="button"
                onClick={() => setIsManageOutletsModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer transition"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KHUSUS ADMIN: CEK & TARIK DATA CEKLIS CLOUD SELEKTIF */}
      {isAdminOnly && isCloudRecoveryModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-gradient-to-r from-sky-50 via-white to-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="p-2.5 rounded-2xl bg-sky-600 text-white shadow-sm shrink-0">
                  <CloudDownload className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-black uppercase tracking-tight text-slate-900 truncate">
                    Cek &amp; Tarik Data Ceklis dari Cloud (Khusus Admin)
                  </h3>
                  <p className="text-xs font-medium text-slate-600">
                    Tanggal{' '}
                    <strong className="text-slate-900">
                      {cloudRecoveryResult?.date || cloudRecoveryDate}
                    </strong>{' '}
                    &bull; Memindai{' '}
                    <strong className="text-slate-900">
                      {cloudRecoveryResult?.scannedPendingOutlets ??
                        unreportedList.length + partialList.length}{' '}
                      outlet pending/sebagian
                    </strong>{' '}
                    (outlet lengkap 5/5 dilewati)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCloudRecoveryModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs">
                  <Calendar className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                  <span className="text-[11px] font-extrabold text-slate-500">Tanggal:</span>
                  <input
                    type="date"
                    value={cloudRecoveryDate}
                    disabled={isScanningCloudRecovery || isPullingCloudRecovery}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      if (!nextDate) return;
                      setCloudRecoveryDate(nextDate);
                      handleScanPendingCloudRecovery(false, nextDate);
                    }}
                    className="text-xs font-black text-slate-900 bg-transparent focus:outline-none cursor-pointer"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500">Sumber:</span>
                  {cloudRecoveryResult && cloudRecoveryResult.checkedSources.length > 0 ? (
                    cloudRecoveryResult.checkedSources.map((src) => (
                      <span
                        key={src}
                        className="px-2 py-0.5 rounded-lg bg-sky-100 border border-sky-200 text-sky-900 text-[10px] font-black"
                      >
                        {src}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-500">
                      {isScanningCloudRecovery ? 'Memeriksa server cloud...' : 'Siap dipindai'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleScanPendingCloudRecovery(false, cloudRecoveryDate)}
                  disabled={isScanningCloudRecovery || isPullingCloudRecovery}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isScanningCloudRecovery ? 'animate-spin' : ''}`}
                  />
                  <span>Pindai Ulang</span>
                </button>

                {cloudRecoveryResult && cloudRecoveryResult.candidates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePullCloudRecovery()}
                    disabled={isPullingCloudRecovery || isScanningCloudRecovery}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                  >
                    {pullingCloudOutletId === '__ALL__' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudDownload className="w-3.5 h-3.5" />
                    )}
                    <span>Tarik Semua ({cloudRecoveryResult.candidates.length} Outlet)</span>
                  </button>
                )}
              </div>
            </div>

            {cloudRecoveryNotice && (
              <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{cloudRecoveryNotice}</span>
              </div>
            )}

            {cloudRecoveryResult && cloudRecoveryResult.candidates.length > 3 && (
              <div className="px-5 pt-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={cloudRecoverySearch}
                    onChange={(e) => setCloudRecoverySearch(e.target.value)}
                    placeholder="Cari nama outlet yang ditemukan di cloud..."
                    className="w-full pl-9 pr-8 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                  />
                </div>
              </div>
            )}

            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {isScanningCloudRecovery ? (
                <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-8 h-8 text-sky-600 animate-spin" />
                  <div>
                    <p className="text-sm font-black text-slate-900">
                      Memindai kiriman cleaner di Cloud...
                    </p>
                    <p className="text-xs font-medium text-slate-500 mt-0.5">
                      Hanya mengecek outlet yang belum tercentang lengkap di Dashboard.
                    </p>
                  </div>
                </div>
              ) : !cloudRecoveryResult || cloudRecoveryResult.candidates.length === 0 ? (
                <div className="py-10 px-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-sm font-black text-slate-900">
                    Tidak Ada Data Tersangkut di Cloud
                  </p>
                  <p className="text-xs font-medium text-slate-600 max-w-md mx-auto">
                    Seluruh outlet yang berstatus Pending atau Sebagian pada tanggal{' '}
                    <strong>{cloudRecoveryResult?.date || cloudRecoveryDate}</strong> memang belum memiliki kiriman Show tambahan di Cloud
                    (kemungkinan cleaner belum mengisi atau perangkat cleaner masih offline).
                  </p>
                </div>
              ) : (
                (() => {
                  const q = cloudRecoverySearch.trim().toLowerCase();
                  const visibleCandidates = cloudRecoveryResult.candidates.filter((cand) => {
                    if (!q) return true;
                    const outletObj = outlets.find(
                      (o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(cand.outletId)
                    );
                    const areaName =
                      areas.find((a) => a.id === outletObj?.areaId)?.name || '';
                    return (
                      (outletObj?.name || cand.outletId).toLowerCase().includes(q) ||
                      areaName.toLowerCase().includes(q)
                    );
                  });

                  if (visibleCandidates.length === 0) {
                    return (
                      <div className="py-8 text-center text-xs font-semibold text-slate-500">
                        Outlet tidak ditemukan dengan kata kunci "{cloudRecoverySearch}".
                      </div>
                    );
                  }

                  return visibleCandidates.map((cand) => {
                    const outletObj = outlets.find(
                      (o) => resolveMigratedOutletId(o.id) === resolveMigratedOutletId(cand.outletId)
                    );
                    const outletName = outletObj?.name || cand.outletId;
                    const areaName =
                      areas.find((a) => a.id === outletObj?.areaId)?.name || 'Belum Masuk Area';
                    const isThisPulling =
                      isPullingCloudRecovery &&
                      (pullingCloudOutletId === cand.outletId ||
                        pullingCloudOutletId === '__ALL__');

                    return (
                      <div
                        key={cand.outletId}
                        className="p-4 rounded-2xl bg-white border border-sky-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs font-black text-slate-900">{outletName}</h4>
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold">
                              {areaName}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-900 text-[10px] font-black border border-sky-200">
                              {cand.missingInDashboardCount} Show Siap Ditarik
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {cand.showsSummary.map((sh) => (
                              <span
                                key={`${sh.showNumber}-${sh.type}`}
                                className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold"
                              >
                                Show {sh.showNumber} ({sh.type}) &bull; {sh.time}
                              </span>
                            ))}
                          </div>

                          <p className="text-[11px] font-medium text-slate-500">
                            Petugas:{' '}
                            <strong className="text-slate-700">
                              {cand.inspectorNames.join(', ') || 'Cinema Staff'}
                            </strong>{' '}
                            &bull; Ditemukan di: {cand.sources.join(', ')}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handlePullCloudRecovery([cand.outletId])}
                          disabled={isPullingCloudRecovery}
                          className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer"
                        >
                          {isThisPulling ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CloudDownload className="w-3.5 h-3.5" />
                          )}
                          <span>Tarik ke Dashboard</span>
                        </button>
                      </div>
                    );
                  });
                })()
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-slate-500">
                Hanya outlet bermasalah/belum tercentang yang ditarik.
              </span>
              <div className="flex items-center gap-2">
                {cloudRecoveryDate !== selectedDate && (
                  <button
                    type="button"
                    onClick={() => {
                      onDateChange(cloudRecoveryDate);
                      setIsCloudRecoveryModalOpen(false);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-extrabold cursor-pointer transition"
                  >
                    Buka {cloudRecoveryDate} di Dashboard
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCloudRecoveryModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
