import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Area, Outlet, ToiletAssetRecord, ToiletDamageHistoryRecord, User } from '../../types';
import { StorageService } from '../../lib/storage';
import {
  APAR_EXTRA_OUTLETS,
  EXTRA_MAINTENANCE_AREAS,
  compareOutletsPairedOrder,
  formatCardInspectionOutletName,
  resolveMigratedOutletId,
} from '../../lib/data/aparExtraOutlets';
import {
  computeToiletAssetAnalytics,
  computeToiletDamageAnalytics,
  ToiletAssetAnalyticsResult,
  ToiletDamageAnalyticsResult,
} from '../../lib/toiletAssetsAnalytics';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Home,
  Link2,
  MapPin,
  Maximize2,
  Minimize2,
  Presentation,
  Sparkles,
  Table2,
  Wrench,
} from 'lucide-react';

interface ToiletAssetSlideViewProps {
  currentUser: User | null;
  onNavigateToAssets: (areaId?: string, outletSearch?: string) => void;
  onNavigateToDamageHistory?: (areaId?: string, status?: 'all' | 'OPEN' | 'FIXED') => void;
  onNavigateToInspectionForm: () => void;
}

type TransitionStyle = 'glide' | 'zoom' | 'fade';

interface SlideDescriptor {
  number: number;
  shortTitle: string;
  title: string;
  subtitle: string;
}

const SLIDES: SlideDescriptor[] = [
  {
    number: 1,
    shortTitle: 'Daftar Isi',
    title: 'Presentasi Data Aset Toilet',
    subtitle: 'Navigasi cepat ke setiap bagian laporan inventaris sanitasi',
  },
  {
    number: 2,
    shortTitle: 'Ringkasan',
    title: 'Ringkasan Eksekutif & Total Aset',
    subtitle: 'Akumulasi Closet, Wastafel, Urinoir, Kran & status kelengkapan outlet',
  },
  {
    number: 3,
    shortTitle: 'Kurva Area',
    title: 'Kurva Distribusi Aset Antar Area',
    subtitle: 'Tren perbandingan kapasitas fasilitas toilet di setiap wilayah',
  },
  {
    number: 4,
    shortTitle: 'Pria vs Wanita',
    title: 'Perbandingan Toilet Pria vs Wanita',
    subtitle: 'Keseimbangan kapasitas perlengkapan antar sisi toilet',
  },
  {
    number: 5,
    shortTitle: 'Wastafel & Kran',
    title: 'Analisis Mendalam Wastafel & Kran',
    subtitle: 'Total unit, kurva distribusi per outlet & peringkat merk teratas',
  },
  {
    number: 6,
    shortTitle: 'Closet & Bidet',
    title: 'Closet, Urinoir & Jenis Bidet',
    subtitle: 'Proporsi Jet Washer vs Eco Washer dan merk utama terpasang',
  },
  {
    number: 7,
    shortTitle: 'Peringkat Outlet',
    title: 'Peringkat Outlet & Rekap Tabel',
    subtitle: 'Urutan outlet dengan fasilitas terlengkap & tautan langsung ke tabel aset',
  },
  {
    number: 8,
    shortTitle: 'Riwayat Rusak',
    title: 'Riwayat Kerusakan & Ketahanan Merk',
    subtitle: 'Aset paling sering rusak, merk terdampak tertinggi & rata-rata waktu perbaikan',
  },
];

const isExcludedOutlet = (outlet: { id: string; name: string }) => {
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

const normalizeOutletBaseName = (name: string) => {
  const raw = (name || '').trim().toUpperCase();
  if (raw === 'CAFE BTM XXI' || raw === 'DELUXE BTM XXI') return 'BTM XXI BOGOR';
  return raw.replace(/^(?:CAFE|DELUXE)\s+/i, '').trim();
};

const fmt = (n: number) => n.toLocaleString('id-ID');

// Build smooth cubic bezier SVG path through data points
function buildSmoothSplinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

interface CurveSeries {
  key: string;
  label: string;
  color: string;
  fillId?: string;
  values: number[];
}

const SmoothAreaCurveChart: React.FC<{
  labels: string[];
  series: CurveSeries[];
  height?: number;
}> = ({ labels, series, height = 250 }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const width = 760;
  const padL = 46;
  const padR = 24;
  const padT = 22;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = useMemo(() => {
    let m = 0;
    series.forEach((s) => {
      s.values.forEach((v) => {
        if (v > m) m = v;
      });
    });
    return Math.max(4, Math.ceil(m * 1.15));
  }, [series]);

  const count = Math.max(1, labels.length);
  const getX = (i: number) =>
    count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
  const getY = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const gridSteps = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible select-none"
        role="img"
        aria-label="Grafik kurva perbandingan aset toilet"
      >
        <defs>
          <linearGradient id="wastafelGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284C7" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0284C7" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="closetGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines & Y Labels */}
        {gridSteps.map((step) => {
          const y = padT + plotH - step * plotH;
          const v = Math.round(step * maxVal);
          return (
            <g key={step}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray={step === 0 ? undefined : '4 4'}
                strokeWidth={1}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-semibold"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {fmt(v)}
              </text>
            </g>
          );
        })}

        {/* Hover vertical hairline */}
        {hoveredIdx !== null && hoveredIdx < labels.length && (
          <line
            x1={getX(hoveredIdx)}
            y1={padT}
            x2={getX(hoveredIdx)}
            y2={padT + plotH}
            stroke="#94A3B8"
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        )}

        {/* Series Area Fills & Smooth Curves */}
        {series.map((s) => {
          const pts = s.values.map((v, i) => ({ x: getX(i), y: getY(v) }));
          const linePath = buildSmoothSplinePath(pts);
          const areaPath =
            pts.length > 0
              ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
              : '';
          return (
            <g key={s.key}>
              {s.fillId && pts.length > 1 && (
                <path d={areaPath} fill={`url(#${s.fillId})`} />
              )}
              {pts.length > 1 && (
                <path
                  d={linePath}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {pts.map((pt, idx) => {
                const isActive = hoveredIdx === idx;
                return (
                  <g key={idx}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 5.5 : 3.8}
                      fill="#FFFFFF"
                      stroke={s.color}
                      strokeWidth={isActive ? 3 : 2.25}
                    />
                    {(isActive || labels.length <= 7) && s.values[idx] > 0 && (
                      <text
                        x={pt.x}
                        y={pt.y - 9}
                        textAnchor="middle"
                        className="text-[9.5px] font-bold"
                        fill={s.color}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {fmt(s.values[idx])}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* X Axis Labels + Interactive Hover Hit Targets */}
        {labels.map((lbl, idx) => {
          const x = getX(idx);
          const shortLbl = lbl.length > 14 ? `${lbl.slice(0, 13)}…` : lbl;
          const colW = count > 1 ? plotW / count : plotW;
          return (
            <g
              key={`${lbl}_${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x - colW / 2}
                y={padT}
                width={colW}
                height={plotH + 30}
                fill="transparent"
              />
              <text
                x={x}
                y={padT + plotH + 18}
                textAnchor="middle"
                className={`text-[10px] font-semibold ${
                  hoveredIdx === idx ? 'fill-slate-900 font-bold' : 'fill-slate-500'
                }`}
              >
                {shortLbl}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Interactive Tooltip Strip on Hover */}
      {hoveredIdx !== null && hoveredIdx < labels.length && (
        <div className="mt-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] flex flex-wrap items-center justify-between gap-3">
          <span className="font-bold text-amber-300">{labels[hoveredIdx]}</span>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-slate-300">{s.label}:</span>
                <strong className="text-white">{fmt(s.values[hoveredIdx] || 0)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

const CrispDonutChart: React.FC<{
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
}> = ({ segments, centerValue, centerLabel }) => {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const r = 60;
  const c = 2 * Math.PI * r;
  let cumulative = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-40 h-40 shrink-0">
        <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
          <circle
            cx="80"
            cy="80"
            r={r}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="22"
          />
          {total > 0 &&
            segments.map((seg) => {
              const val = Math.max(0, seg.value);
              if (val === 0) return null;
              const dashLen = (val / total) * c;
              const dashOffset = -cumulative;
              cumulative += dashLen;
              return (
                <circle
                  key={seg.label}
                  cx="80"
                  cy="80"
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="22"
                  strokeDasharray={`${dashLen} ${c - dashLen}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-2xl font-extrabold text-slate-900 tabular-nums leading-none">
            {centerValue}
          </span>
          <span className="text-[11px] font-semibold text-slate-500 mt-1">{centerLabel}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div
              key={seg.label}
              className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="font-semibold text-slate-700 truncate">{seg.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-slate-900">{fmt(seg.value)}</span>
                <span className="text-[11px] font-semibold text-slate-500 w-9 text-right">
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ToiletAssetSlideView: React.FC<ToiletAssetSlideViewProps> = ({
  currentUser,
  onNavigateToAssets,
  onNavigateToDamageHistory,
  onNavigateToInspectionForm,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [currentSlide, setCurrentSlide] = useState<number>(1);
  const [direction, setDirection] = useState<number>(1);
  const [transitionStyle, setTransitionStyle] = useState<TransitionStyle>('glide');
  const [selectedAreaId, setSelectedAreaId] = useState<string>('');
  const [rankingMetric, setRankingMetric] = useState<'total' | 'wastafel' | 'closet' | 'urinoir' | 'kran'>('wastafel');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isExportingPPTX, setIsExportingPPTX] = useState<boolean>(false);
  const [toiletAssets, setToiletAssets] = useState<ToiletAssetRecord[]>(() =>
    StorageService.getToiletAssets()
  );
  const [damageHistory, setDamageHistory] = useState<ToiletDamageHistoryRecord[]>(() =>
    StorageService.getToiletDamageHistory()
  );

  // Sync toilet assets & damage history + listen to live storage updates
  useEffect(() => {
    StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
    setDamageHistory(StorageService.getToiletDamageHistory());
    const reload = (e?: any) => {
      const evType = e?.detail?.type;
      if (evType === 'inspection') {
        StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
      }
      setToiletAssets(StorageService.getToiletAssets());
      setDamageHistory(StorageService.getToiletDamageHistory());
    };
    window.addEventListener('cinema-xxi-storage-update', reload);
    window.addEventListener('storage', reload);

    import('../../lib/supabase')
      .then((m) => {
        if (m.isWorkerRateLimited?.()) return;
        const pulls: Promise<unknown>[] = [];
        if (StorageService.getToiletAssets().length === 0 && m.pullToiletAssetsNow) {
          pulls.push(m.pullToiletAssetsNow());
        }
        if (StorageService.getToiletDamageHistory().length === 0 && m.pullToiletDamageHistoryNow) {
          pulls.push(m.pullToiletDamageHistoryNow());
        }
        if (pulls.length > 0) {
          return Promise.all(pulls).then(() => {
            StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
            reload();
          });
        }
        return m.pullAllRemoteToLocal?.(false).then(() => {
          StorageService.backfillDamageHistoryFromInspections({ skipSync: true });
          reload();
        });
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('cinema-xxi-storage-update', reload);
      window.removeEventListener('storage', reload);
    };
  }, []);

  const roleStr = String(currentUser?.role || '').toLowerCase();
  const isManagerOrCleaner = Boolean(
    (roleStr === 'manager' || roleStr === 'cleaner' || roleStr === 'outlet' || roleStr === 'outlet_manager') &&
      currentUser?.outletId
  );
  const hasAssignedAreas =
    Array.isArray(currentUser?.assignedAreas) && currentUser.assignedAreas.length > 0;
  const isAreaScoped = Boolean(
    (roleStr === 'area' || roleStr === 'area_manager') && (hasAssignedAreas || currentUser?.areaId)
  );

  const areas: Area[] = useMemo(() => {
    const base = StorageService.getAreas();
    const merged = [...base];
    EXTRA_MAINTENANCE_AREAS.forEach((ea) => {
      if (
        !merged.some(
          (a) => a.id === ea.id || a.name.trim().toUpperCase() === ea.name.trim().toUpperCase()
        )
      ) {
        merged.push(ea);
      }
    });
    return merged;
  }, []);

  const scopedOutlets: Outlet[] = useMemo(() => {
    const baseOutlets = StorageService.getOutlets().filter((o) => !isExcludedOutlet(o));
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
        !isExcludedOutlet(extra)
      ) {
        merged.push({
          ...extra,
          name: formatCardInspectionOutletName(extra.name),
        });
      }
    });
    const combined = merged.sort(compareOutletsPairedOrder);

    if (isManagerOrCleaner) {
      const targetOutletId = resolveMigratedOutletId(currentUser?.outletId);
      return combined.filter((o) => resolveMigratedOutletId(o.id) === targetOutletId);
    }
    if (isAreaScoped) {
      if (hasAssignedAreas && currentUser?.assignedAreas) {
        return combined.filter((o) => currentUser.assignedAreas!.includes(o.areaId));
      }
      if (currentUser?.areaId) {
        return combined.filter((o) => o.areaId === currentUser.areaId);
      }
    }
    return combined;
  }, [isManagerOrCleaner, isAreaScoped, hasAssignedAreas, currentUser?.outletId, currentUser?.areaId, currentUser?.assignedAreas]);

  const filteredOutlets = useMemo(() => {
    if (!selectedAreaId) return scopedOutlets;
    const knownAreaIds = new Set(areas.map((a) => a.id));
    if (selectedAreaId === 'unassigned') {
      return scopedOutlets.filter((o) => !o.areaId || !knownAreaIds.has(o.areaId));
    }
    return scopedOutlets.filter((o) => o.areaId === selectedAreaId);
  }, [scopedOutlets, areas, selectedAreaId]);

  const analytics: ToiletAssetAnalyticsResult = useMemo(
    () => computeToiletAssetAnalytics(filteredOutlets, areas, toiletAssets),
    [filteredOutlets, areas, toiletAssets]
  );

  const damageAnalytics: ToiletDamageAnalyticsResult = useMemo(
    () => computeToiletDamageAnalytics(filteredOutlets, areas, analytics, damageHistory),
    [filteredOutlets, areas, analytics, damageHistory]
  );

  const scopeTitle = useMemo(() => {
    if (isManagerOrCleaner && filteredOutlets.length === 1) {
      return filteredOutlets[0].name;
    }
    if (!selectedAreaId) {
      if (isAreaScoped) {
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
      }
      return 'Semua Area';
    }
    if (selectedAreaId === 'unassigned') return 'Belum Masuk Area';
    return areas.find((a) => a.id === selectedAreaId)?.name || 'Area Terpilih';
  }, [
    selectedAreaId,
    areas,
    filteredOutlets,
    isManagerOrCleaner,
    isAreaScoped,
    hasAssignedAreas,
    currentUser?.assignedAreas,
    currentUser?.areaId,
  ]);

  const generatedDateLabel = useMemo(
    () =>
      new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  const goToSlide = useCallback(
    (target: number) => {
      const clamped = Math.max(1, Math.min(SLIDES.length, target));
      if (clamped === currentSlide) return;
      setDirection(clamped > currentSlide ? 1 : -1);
      setCurrentSlide(clamped);
    },
    [currentSlide]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToSlide(currentSlide + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToSlide(currentSlide - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToSlide(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToSlide(SLIDES.length);
      } else if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentSlide, isFullscreen, goToSlide]);

  const handleExportPPTX = async () => {
    setIsExportingPPTX(true);
    try {
      const { exportToiletAssetsToPPTX } = await import('../../lib/toiletAssetsPptxExport');
      await exportToiletAssetsToPPTX({
        scopeTitle,
        generatedDateLabel,
        analytics,
        damageAnalytics,
      });
    } finally {
      setIsExportingPPTX(false);
    }
  };

  const slideVariants = useMemo(() => {
    if (prefersReducedMotion) {
      return {
        enter: { opacity: 0 },
        center: { opacity: 1 },
        exit: { opacity: 0 },
      };
    }
    if (transitionStyle === 'zoom') {
      return {
        enter: (dir: number) => ({
          opacity: 0,
          scale: dir > 0 ? 0.94 : 1.05,
        }),
        center: { opacity: 1, scale: 1 },
        exit: (dir: number) => ({
          opacity: 0,
          scale: dir > 0 ? 1.04 : 0.94,
        }),
      };
    }
    if (transitionStyle === 'fade') {
      return {
        enter: { opacity: 0 },
        center: { opacity: 1 },
        exit: { opacity: 0 },
      };
    }
    return {
      enter: (dir: number) => ({
        x: dir > 0 ? 56 : -56,
        opacity: 0,
        scale: 0.985,
      }),
      center: { x: 0, opacity: 1, scale: 1 },
      exit: (dir: number) => ({
        x: dir > 0 ? -56 : 56,
        opacity: 0,
        scale: 0.985,
      }),
    };
  }, [transitionStyle, prefersReducedMotion]);

  const rankedOutlets = useMemo(() => {
    const list = [...analytics.outletSummaries];
    list.sort((a, b) => {
      switch (rankingMetric) {
        case 'wastafel':
          return b.wastafelTotal - a.wastafelTotal || b.totalUnits - a.totalUnits;
        case 'closet':
          return b.closetTotal - a.closetTotal || b.totalUnits - a.totalUnits;
        case 'urinoir':
          return b.urinoirTotal - a.urinoirTotal || b.totalUnits - a.totalUnits;
        case 'kran':
          return b.kranTotal - a.kranTotal || b.totalUnits - a.totalUnits;
        default:
          return b.totalUnits - a.totalUnits;
      }
    });
    return list;
  }, [analytics.outletSummaries, rankingMetric]);

  const activeSlideMeta = SLIDES[currentSlide - 1];

  const renderSlideHeader = (slide: SlideDescriptor) => (
    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200/90">
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold text-purple-800">
          <span>Slide {slide.number} / {SLIDES.length}</span>
          <span aria-hidden="true">&middot;</span>
          <span className="text-slate-500">{scopeTitle}</span>
        </div>
        <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          {slide.title}
        </h3>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{slide.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => goToSlide(1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-purple-50 hover:border-purple-300 text-xs font-bold text-purple-900 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Home className="w-3.5 h-3.5" />
          <span>Daftar Isi</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateToAssets(selectedAreaId || undefined)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-xs font-bold text-purple-900 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Table2 className="w-3.5 h-3.5" />
          <span>Buka Tabel Aset</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );

  const renderSlideFooter = (prevLabel?: string, nextLabel?: string) => (
    <div className="mt-auto pt-3 border-t border-slate-200/90 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="text-slate-500 font-medium">
        Cinema XXI &middot; Data Aset Toilet ({scopeTitle}) &middot; {generatedDateLabel}
      </div>
      <div className="flex items-center gap-4">
        {currentSlide > 1 && prevLabel && (
          <button
            type="button"
            onClick={() => goToSlide(currentSlide - 1)}
            className="inline-flex items-center gap-1 font-bold text-slate-600 hover:text-purple-800 underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{prevLabel}</span>
          </button>
        )}
        {currentSlide < SLIDES.length && nextLabel && (
          <button
            type="button"
            onClick={() => goToSlide(currentSlide + 1)}
            className="inline-flex items-center gap-1 font-bold text-purple-800 hover:text-purple-950 underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            <span>{nextLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  const renderSlideBody = () => {
    switch (currentSlide) {
      // =====================================================
      // SLIDE 1: COVER & DAFTAR ISI INTERAKTIF (HYPERLINK HUB)
      // =====================================================
      case 1: {
        const heroTiles = [
          { label: 'Total Wastafel', value: analytics.wastafel.total, target: 5, sub: 'Detail Wastafel & Kran' },
          { label: 'Total Closet', value: analytics.closet.total, target: 6, sub: 'Detail Closet & Bidet' },
          { label: 'Total Urinoir', value: analytics.urinoir.total, target: 6, sub: 'Detail Urinoir & Merk' },
          { label: 'Total Kran', value: analytics.kran.total, target: 5, sub: 'Detail Wastafel & Kran' },
        ];
        const tocEntries = SLIDES.slice(1);
        return (
          <div className="h-full rounded-2xl bg-gradient-to-br from-[#230C38] via-[#3A165B] to-[#1E1B4B] text-white p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch flex-1">
              {/* Left Cover Column */}
              <div className="lg:col-span-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="text-xs font-bold tracking-wider uppercase text-amber-300">
                    Cinema XXI &middot; Facilities &amp; Room Care
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white mt-2 leading-tight">
                    Laporan Presentasi Data Aset Toilet
                  </h2>
                  <p className="text-sm text-purple-100/90 mt-2.5 leading-relaxed max-w-lg">
                    Ringkasan eksekutif inventaris perlengkapan toilet pria &amp; wanita di{' '}
                    <strong className="text-white">{fmt(analytics.totalOutlets)} outlet</strong>{' '}
                    ({scopeTitle}), diperbarui {generatedDateLabel}.
                  </p>
                </div>

                {/* Clickable Metric Hyperlink Tiles */}
                <div className="grid grid-cols-2 gap-3">
                  {heroTiles.map((tile) => (
                    <button
                      key={tile.label}
                      type="button"
                      onClick={() => goToSlide(tile.target)}
                      className="group text-left p-4 rounded-xl bg-white/10 hover:bg-white/16 border border-white/15 hover:border-amber-300/60 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-purple-100">
                        <span>{tile.label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-amber-300 opacity-80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-extrabold text-amber-300 mt-1 tabular-nums">
                        {fmt(tile.value)}
                      </div>
                      <div className="text-[11px] text-purple-200/80 mt-1 underline underline-offset-2 decoration-white/30 group-hover:decoration-amber-300">
                        {tile.sub}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Direct App Deep-Links */}
                <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => onNavigateToAssets(selectedAreaId || undefined)}
                    className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Buka Tabel Data Aset Toilet</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  {onNavigateToDamageHistory && (
                    <button
                      type="button"
                      onClick={() => onNavigateToDamageHistory(selectedAreaId || undefined)}
                      className="inline-flex items-center gap-1.5 text-purple-200 hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Buka Data Riwayat Asset</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onNavigateToInspectionForm}
                    className="inline-flex items-center gap-1.5 text-purple-200 hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    <span>Buka Form Inspeksi Toilet</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Right Interactive Hyperlink Index */}
              <div className="lg:col-span-6 bg-white text-slate-900 rounded-xl p-5 sm:p-6 flex flex-col justify-between shadow-lg">
                <div>
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <h3 className="text-sm font-extrabold uppercase tracking-wide text-purple-900">
                        Daftar Isi &amp; Hyperlink Slide
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Klik bagian mana saja untuk melompat langsung ke slide tersebut
                      </p>
                    </div>
                    <Link2 className="w-4 h-4 text-purple-700 shrink-0" />
                  </div>

                  <div className="divide-y divide-slate-100 mt-2">
                    {tocEntries.map((item) => (
                      <button
                        key={item.number}
                        type="button"
                        onClick={() => goToSlide(item.number)}
                        className="group w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-purple-50/80 transition flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-purple-100 text-purple-900 font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums">
                            0{item.number}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-purple-900 truncate">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {item.subtitle}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-purple-800 group-hover:translate-x-0.5 transition shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-3 mt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                  <span>
                    Kelengkapan Outlet:{' '}
                    <strong className="text-slate-900">
                      {fmt(analytics.completeOutlets)} / {fmt(analytics.totalOutlets)} ({analytics.completionRate}%)
                    </strong>
                  </span>
                  <span>
                    Total Unit: <strong className="text-purple-900">{fmt(analytics.totalAllUnits)}</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // =====================================================
      // SLIDE 2: RINGKASAN EKSEKUTIF & TOTAL ASET
      // =====================================================
      case 2: {
        const summaryCards = [
          { label: 'Total Wastafel', val: analytics.wastafel.total, pria: analytics.wastafel.pria, wanita: analytics.wastafel.wanita, color: '#0284C7', target: 5, linkText: 'Detail Wastafel' },
          { label: 'Total Closet', val: analytics.closet.total, pria: analytics.closet.pria, wanita: analytics.closet.wanita, color: '#4F46E5', target: 6, linkText: 'Detail Closet' },
          { label: 'Total Urinoir', val: analytics.urinoir.total, pria: analytics.urinoir.pria, wanita: analytics.urinoir.wanita, color: '#059669', target: 6, linkText: 'Detail Urinoir' },
          { label: 'Total Kran', val: analytics.kran.total, pria: analytics.kran.pria, wanita: analytics.kran.wanita, color: '#D97706', target: 5, linkText: 'Detail Kran' },
          { label: 'Semua Unit', val: analytics.totalAllUnits, pria: analytics.totalPriaUnits, wanita: analytics.totalWanitaUnits, color: '#581C87', target: 7, linkText: 'Peringkat Outlet' },
        ];
        const categoryBars = [
          { name: 'Closet', pria: analytics.closet.pria, wanita: analytics.closet.wanita, target: 6 },
          { name: 'Wastafel', pria: analytics.wastafel.pria, wanita: analytics.wastafel.wanita, target: 5 },
          { name: 'Kran', pria: analytics.kran.pria, wanita: analytics.kran.wanita, target: 5 },
          { name: 'Urinoir', pria: analytics.urinoir.pria, wanita: analytics.urinoir.wanita, target: 6 },
        ];
        const maxCategoryBar = Math.max(
          1,
          ...categoryBars.map((b) => Math.max(b.pria, b.wanita))
        );

        return (
          <div className="h-full flex flex-col gap-5 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            {/* Top 5 KPI Hyperlink Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {summaryCards.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => goToSlide(c.target)}
                  className="group text-left p-4 rounded-xl bg-white border border-slate-200 hover:border-purple-400 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: c.color }}>
                    <span>{c.label}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                  </div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {fmt(c.val)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Pria {fmt(c.pria)} &middot; Wanita {fmt(c.wanita)}
                  </div>
                  <div className="text-[11px] font-semibold text-purple-800 mt-1.5 underline underline-offset-2">
                    {c.linkText} &rarr;
                  </div>
                </button>
              ))}
            </div>

            {/* Main 2-column visual row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
              <div className="lg:col-span-7 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Komposisi Perlengkapan Pria vs Wanita
                    </h4>
                    <p className="text-xs text-slate-500">
                      Klik kategori untuk melompat ke analisis rincinya
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
                      Toilet Pria
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-600" />
                      Toilet Wanita
                    </span>
                  </div>
                </div>

                <div className="space-y-4 my-auto">
                  {categoryBars.map((b) => {
                    const priaW = Math.round((b.pria / maxCategoryBar) * 100);
                    const wanitaW = Math.round((b.wanita / maxCategoryBar) * 100);
                    return (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => goToSlide(b.target)}
                        className="w-full text-left group cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-slate-800 group-hover:text-purple-800 underline-offset-2 group-hover:underline">
                            {b.name}
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums">
                            Total {fmt(b.pria + b.wanita)}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <span className="w-12 text-[11px] font-semibold text-slate-500">Pria</span>
                            <div className="flex-1 h-3 rounded bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-blue-600 rounded transition-all duration-500"
                                style={{ width: `${Math.max(priaW, b.pria > 0 ? 2 : 0)}%` }}
                              />
                            </div>
                            <span className="w-12 text-right text-[11px] font-bold text-slate-800 tabular-nums">
                              {fmt(b.pria)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="w-12 text-[11px] font-semibold text-slate-500">Wanita</span>
                            <div className="flex-1 h-3 rounded bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-rose-600 rounded transition-all duration-500"
                                style={{ width: `${Math.max(wanitaW, b.wanita > 0 ? 2 : 0)}%` }}
                              />
                            </div>
                            <span className="w-12 text-right text-[11px] font-bold text-slate-800 tabular-nums">
                              {fmt(b.wanita)}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Status Pendataan Outlet</h4>
                  <p className="text-xs text-slate-500 mb-4">
                    Persentase outlet dengan data Toilet Pria &amp; Wanita lengkap
                  </p>
                </div>

                <CrispDonutChart
                  segments={[
                    { label: 'Lengkap (Pria & Wanita)', value: analytics.completeOutlets, color: '#059669' },
                    { label: 'Sebagian Terisi', value: analytics.partialOutlets, color: '#D97706' },
                    { label: 'Belum Terdata', value: analytics.emptyOutlets, color: '#CBD5E1' },
                  ]}
                  centerValue={`${analytics.completionRate}%`}
                  centerLabel="Lengkap"
                />

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                  <span>Pria terdata: <strong className="text-slate-900">{fmt(analytics.priaFilledCount)}</strong></span>
                  <span>Wanita terdata: <strong className="text-slate-900">{fmt(analytics.wanitaFilledCount)}</strong></span>
                </div>
              </div>
            </div>

            {renderSlideFooter('Daftar Isi', 'Kurva Antar Area')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 3: KURVA DISTRIBUSI ANTAR AREA
      // =====================================================
      case 3: {
        const areaRows = analytics.areaSummaries.slice(0, 8);
        const curveLabels =
          areaRows.length > 0 ? areaRows.map((a) => a.areaName) : ['Belum Ada Area'];
        return (
          <div className="h-full flex flex-col gap-4 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            {/* Smooth Spline Curve Chart */}
            <div className="p-5 rounded-xl bg-white border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Kurva Volume Aset per Area
                  </h4>
                  <p className="text-xs text-slate-500">
                    Arahkan kursor pada titik kurva untuk membaca rincian tiap area
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" /> Wastafel
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#4F46E5]" /> Closet
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Kran
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#059669]" /> Urinoir
                  </span>
                </div>
              </div>

              <SmoothAreaCurveChart
                labels={curveLabels}
                height={225}
                series={[
                  {
                    key: 'wastafel',
                    label: 'Wastafel',
                    color: '#0284C7',
                    fillId: 'wastafelGrad',
                    values: areaRows.length > 0 ? areaRows.map((a) => a.wastafel) : [0],
                  },
                  {
                    key: 'closet',
                    label: 'Closet',
                    color: '#4F46E5',
                    fillId: 'closetGrad',
                    values: areaRows.length > 0 ? areaRows.map((a) => a.closet) : [0],
                  },
                  {
                    key: 'kran',
                    label: 'Kran',
                    color: '#D97706',
                    values: areaRows.length > 0 ? areaRows.map((a) => a.kran) : [0],
                  },
                  {
                    key: 'urinoir',
                    label: 'Urinoir',
                    color: '#059669',
                    values: areaRows.length > 0 ? areaRows.map((a) => a.urinoir) : [0],
                  },
                ]}
              />
            </div>

            {/* Area Breakdown Table with Direct App Hyperlinks */}
            <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <th className="px-4 py-2.5 text-left">Wilayah / Area</th>
                      <th className="px-3 py-2.5 text-right">Outlet</th>
                      <th className="px-3 py-2.5 text-right">Lengkap</th>
                      <th className="px-3 py-2.5 text-right text-sky-700">Wastafel</th>
                      <th className="px-3 py-2.5 text-right text-indigo-700">Closet</th>
                      <th className="px-3 py-2.5 text-right text-emerald-700">Urinoir</th>
                      <th className="px-3 py-2.5 text-right text-amber-700">Kran</th>
                      <th className="px-3 py-2.5 text-right">Total Unit</th>
                      <th className="px-4 py-2.5 text-right">Hyperlink</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {areaRows.map((a) => (
                      <tr key={a.areaId} className="hover:bg-purple-50/40 transition-colors">
                        <td className="px-4 py-2.5 font-bold text-slate-900">{a.areaName}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700">{fmt(a.outletCount)}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700">
                          {fmt(a.completeOutlets)} ({a.completionRate}%)
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-sky-700">{fmt(a.wastafel)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-800">{fmt(a.closet)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-800">{fmt(a.urinoir)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-800">{fmt(a.kran)}</td>
                        <td className="px-3 py-2.5 text-right font-extrabold text-purple-900">{fmt(a.totalUnits)}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onNavigateToAssets(a.areaId)}
                            className="inline-flex items-center gap-1 font-bold text-purple-800 hover:text-purple-950 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                          >
                            <span>Buka Tabel</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {renderSlideFooter('Ringkasan Eksekutif', 'Pria vs Wanita')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 4: PERBANDINGAN TOILET PRIA VS TOILET WANITA
      // =====================================================
      case 4: {
        const rows = [
          {
            label: 'Closet',
            pria: analytics.closet.pria,
            wanita: analytics.closet.wanita,
            targetSlide: 6,
          },
          {
            label: 'Wastafel',
            pria: analytics.wastafel.pria,
            wanita: analytics.wastafel.wanita,
            targetSlide: 5,
          },
          {
            label: 'Kran',
            pria: analytics.kran.pria,
            wanita: analytics.kran.wanita,
            targetSlide: 5,
          },
          {
            label: 'Urinoir',
            pria: analytics.urinoir.pria,
            wanita: analytics.urinoir.wanita,
            targetSlide: 6,
          },
        ];
        return (
          <div className="h-full flex flex-col gap-5 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
              {/* Left: Stacked Balance Bars */}
              <div className="lg:col-span-7 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Rasio Fasilitas Toilet Pria vs Wanita per Kategori
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menunjukkan persentase porsi di setiap kategori fasilitas
                  </p>
                </div>

                <div className="space-y-5 my-4">
                  {rows.map((r) => {
                    const tot = r.pria + r.wanita;
                    const pPct = tot > 0 ? Math.round((r.pria / tot) * 100) : 50;
                    const wPct = tot > 0 ? 100 - pPct : 50;
                    return (
                      <div key={r.label} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <button
                            type="button"
                            onClick={() => goToSlide(r.targetSlide)}
                            className="font-bold text-slate-900 hover:text-purple-800 underline underline-offset-4 cursor-pointer"
                          >
                            {r.label} &rarr;
                          </button>
                          <div className="flex items-center gap-3 tabular-nums">
                            <span className="font-semibold text-blue-700">
                              Pria: {fmt(r.pria)} ({pPct}%)
                            </span>
                            <span className="text-slate-300">/</span>
                            <span className="font-semibold text-rose-700">
                              Wanita: {fmt(r.wanita)} ({wPct}%)
                            </span>
                          </div>
                        </div>
                        <div className="h-4 rounded-lg overflow-hidden bg-slate-100 flex">
                          <div
                            className="bg-blue-600 h-full transition-all duration-500"
                            style={{ width: `${tot > 0 ? pPct : 0}%` }}
                          />
                          <div
                            className="bg-rose-600 h-full transition-all duration-500"
                            style={{ width: `${tot > 0 ? wPct : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100">
                    <div className="text-blue-800 font-semibold">Bidet Toilet Pria</div>
                    <div className="font-extrabold text-slate-900 mt-0.5">
                      Jet {fmt(analytics.bidet.priaJetUnits)} &middot; Eco {fmt(analytics.bidet.priaEcoUnits)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50/70 border border-rose-100">
                    <div className="text-rose-800 font-semibold">Bidet Toilet Wanita</div>
                    <div className="font-extrabold text-slate-900 mt-0.5">
                      Jet {fmt(analytics.bidet.wanitaJetUnits)} &middot; Eco {fmt(analytics.bidet.wanitaEcoUnits)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Donut + Highlight CTA */}
              <div className="lg:col-span-5 flex flex-col gap-4 justify-between">
                <div className="p-5 rounded-xl bg-white border border-slate-200 flex-1 flex flex-col justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Porsi Total Unit</h4>
                    <p className="text-xs text-slate-500 mb-3">
                      Gabungan Closet, Wastafel, Kran &amp; Urinoir
                    </p>
                  </div>
                  <CrispDonutChart
                    segments={[
                      { label: 'Toilet Pria', value: analytics.totalPriaUnits, color: '#2563EB' },
                      { label: 'Toilet Wanita', value: analytics.totalWanitaUnits, color: '#E11D48' },
                    ]}
                    centerValue={fmt(analytics.totalAllUnits)}
                    centerLabel="Total Unit"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => goToSlide(5)}
                  className="p-5 rounded-xl bg-[#2E1049] hover:bg-[#3D1A5E] text-white text-left transition cursor-pointer flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-amber-300">
                      Fokus Berikutnya
                    </div>
                    <div className="text-base font-extrabold mt-0.5">
                      Analisis Wastafel ({fmt(analytics.wastafel.total)}) &amp; Kran ({fmt(analytics.kran.total)})
                    </div>
                    <div className="text-xs text-purple-200 mt-0.5">
                      Lihat kurva per outlet dan merk terbanyak
                    </div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-amber-300 shrink-0" />
                </button>
              </div>
            </div>

            {renderSlideFooter('Kurva Antar Area', 'Wastafel & Kran')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 5: DEEP-DIVE WASTAFEL & KRAN
      // =====================================================
      case 5: {
        const topWastafelOutlets = [...analytics.outletSummaries]
          .sort((a, b) => b.wastafelTotal - a.wastafelTotal || b.kranTotal - a.kranTotal)
          .slice(0, 10);
        const topWastafelBrands = analytics.brandsByCategory.wastafel.slice(0, 6);
        const topKranBrands = analytics.brandsByCategory.kran.slice(0, 5);
        const maxBrandCount = Math.max(
          1,
          ...topWastafelBrands.map((b) => b.count),
          ...topKranBrands.map((b) => b.count)
        );
        const kranRatio =
          analytics.wastafel.total > 0
            ? (analytics.kran.total / analytics.wastafel.total).toFixed(2)
            : '0';

        return (
          <div className="h-full flex flex-col gap-4 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            {/* Spotlight Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] font-bold text-sky-700 uppercase">Wastafel Total</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{fmt(analytics.wastafel.total)}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Pria {fmt(analytics.wastafel.pria)} &middot; Wanita {fmt(analytics.wastafel.wanita)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] font-bold text-amber-700 uppercase">Kran Total</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{fmt(analytics.kran.total)}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Pria {fmt(analytics.kran.pria)} &middot; Wanita {fmt(analytics.kran.wanita)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] font-bold text-purple-800 uppercase">Rasio Kran / Wastafel</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{kranRatio}x</div>
                <div className="text-xs text-slate-500 mt-0.5">Rata-rata kran per wastafel</div>
              </div>
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] font-bold text-emerald-700 uppercase">Merk Wastafel Utama</div>
                <div className="text-xl font-extrabold text-slate-900 mt-1 truncate">
                  {topWastafelBrands[0]?.brand || '-'}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {topWastafelBrands[0] ? `${fmt(topWastafelBrands[0].count)} unit terpasang` : 'Belum terdata'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
              {/* Curve: Top 10 Outlets Wastafel & Kran */}
              <div className="lg:col-span-7 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Kurva Top 10 Outlet &mdash; Wastafel vs Kran
                    </h4>
                    <p className="text-xs text-slate-500">
                      Perbandingan jumlah unit wastafel &amp; kran pada outlet terbesar
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" /> Wastafel
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Kran
                    </span>
                  </div>
                </div>

                <SmoothAreaCurveChart
                  labels={
                    topWastafelOutlets.length > 0
                      ? topWastafelOutlets.map((o) => o.outletName.replace(/\s+XXI$/i, ''))
                      : ['Belum Ada Data']
                  }
                  height={235}
                  series={[
                    {
                      key: 'wastafel',
                      label: 'Wastafel',
                      color: '#0284C7',
                      fillId: 'wastafelGrad',
                      values:
                        topWastafelOutlets.length > 0
                          ? topWastafelOutlets.map((o) => o.wastafelTotal)
                          : [0],
                    },
                    {
                      key: 'kran',
                      label: 'Kran',
                      color: '#D97706',
                      values:
                        topWastafelOutlets.length > 0
                          ? topWastafelOutlets.map((o) => o.kranTotal)
                          : [0],
                    },
                  ]}
                />
              </div>

              {/* Brand Breakdown Wastafel & Kran */}
              <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Komposisi Merk Wastafel</h4>
                  {topWastafelBrands.length === 0 ? (
                    <p className="text-xs text-slate-400 mt-2">Belum ada merk wastafel terdata.</p>
                  ) : (
                    <div className="space-y-2.5 mt-3 tabular-nums">
                      {topWastafelBrands.map((b) => (
                        <div key={b.brand} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-slate-800">{b.brand}</span>
                            <span className="font-bold text-sky-700">{fmt(b.count)} unit</span>
                          </div>
                          <div className="h-2 rounded bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-sky-600 rounded"
                              style={{ width: `${Math.round((b.count / maxBrandCount) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      Merk Kran Teratas
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setRankingMetric('wastafel');
                        goToSlide(7);
                      }}
                      className="text-[11px] font-bold text-purple-800 underline underline-offset-2 cursor-pointer"
                    >
                      Lihat Ranking Outlet &rarr;
                    </button>
                  </div>
                  {topKranBrands.length === 0 ? (
                    <p className="text-xs text-slate-400">Belum ada merk kran terdata.</p>
                  ) : (
                    <div className="space-y-1.5 tabular-nums text-xs">
                      {topKranBrands.slice(0, 4).map((b) => (
                        <div key={b.brand} className="flex items-center justify-between">
                          <span className="font-semibold text-slate-700">{b.brand}</span>
                          <span className="font-bold text-amber-700">{fmt(b.count)} unit</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {renderSlideFooter('Pria vs Wanita', 'Closet, Urinoir & Bidet')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 6: CLOSET, URINOIR & JENIS BIDET
      // =====================================================
      case 6: {
        const topClosetBrands = analytics.brandsByCategory.closet.slice(0, 6);
        const topUrinoirBrands = analytics.brandsByCategory.urinoir.slice(0, 4);
        const maxCBrand = Math.max(1, ...topClosetBrands.map((b) => b.count));

        return (
          <div className="h-full flex flex-col gap-5 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
              {/* Left: Bidet Type Donut */}
              <div className="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Proporsi Jenis Bidet (Jet Washer vs Eco Washer)
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sebaran tipe bidet di seluruh outlet yang terdata
                  </p>
                </div>

                <CrispDonutChart
                  segments={[
                    { label: 'Jet Washer Saja', value: analytics.bidet.jetOnlyOutlets, color: '#0284C7' },
                    { label: 'Eco Washer Saja', value: analytics.bidet.ecoOnlyOutlets, color: '#059669' },
                    { label: 'Keduanya (Jet & Eco)', value: analytics.bidet.jetAndEcoOutlets, color: '#6D28D9' },
                    { label: 'Belum Terdata', value: analytics.bidet.noneOrEmptyOutlets, color: '#CBD5E1' },
                  ]}
                  centerValue={fmt(analytics.bidet.bothCount)}
                  centerLabel="Outlet Bidet"
                />

                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs tabular-nums">
                  <div className="p-3 rounded-lg bg-sky-50/70 border border-sky-100">
                    <div className="text-sky-800 font-semibold">Total Outlet Jet Washer</div>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {fmt(analytics.bidet.jetOutlets)} Outlet
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-100">
                    <div className="text-emerald-800 font-semibold">Total Outlet Eco Washer</div>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {fmt(analytics.bidet.ecoOutlets)} Outlet
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Closet & Urinoir Top Brands */}
              <div className="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      Merk Closet Teratas ({fmt(analytics.closet.total)} Unit)
                    </h4>
                    <span className="text-xs font-semibold text-indigo-700 tabular-nums">
                      Pria {fmt(analytics.closet.pria)} &middot; Wanita {fmt(analytics.closet.wanita)}
                    </span>
                  </div>

                  {topClosetBrands.length === 0 ? (
                    <p className="text-xs text-slate-400 mt-3">Belum ada merk closet terdata.</p>
                  ) : (
                    <div className="space-y-2.5 mt-3 tabular-nums">
                      {topClosetBrands.map((b) => (
                        <div key={b.brand} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-slate-800">{b.brand}</span>
                            <span className="font-bold text-indigo-700">{fmt(b.count)} unit</span>
                          </div>
                          <div className="h-2.5 rounded bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-indigo-600 rounded"
                              style={{ width: `${Math.round((b.count / maxCBrand) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      Merk Urinoir ({fmt(analytics.urinoir.total)} Unit)
                    </h4>
                    <button
                      type="button"
                      onClick={() => onNavigateToAssets(selectedAreaId || undefined)}
                      className="text-[11px] font-bold text-purple-800 underline underline-offset-2 cursor-pointer"
                    >
                      Edit Data Merk di Tabel &rarr;
                    </button>
                  </div>
                  {topUrinoirBrands.length === 0 ? (
                    <p className="text-xs text-slate-400">Belum ada merk urinoir terdata.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                      {topUrinoirBrands.map((b) => (
                        <div
                          key={b.brand}
                          className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70"
                        >
                          <span className="font-semibold text-slate-800 truncate">{b.brand}</span>
                          <span className="font-bold text-emerald-700 ml-2">{fmt(b.count)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {renderSlideFooter('Wastafel & Kran', 'Peringkat Outlet')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 7: PERINGKAT OUTLET & HYPERLINK KE TABEL ASET
      // =====================================================
      case 7: {
        const top10 = rankedOutlets.slice(0, 10);
        const metricOptions: Array<{ key: typeof rankingMetric; label: string }> = [
          { key: 'wastafel', label: 'Wastafel' },
          { key: 'closet', label: 'Closet' },
          { key: 'urinoir', label: 'Urinoir' },
          { key: 'kran', label: 'Kran' },
          { key: 'total', label: 'Semua Unit' },
        ];

        return (
          <div className="h-full flex flex-col gap-4 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Urutan Top 10 outlet. Klik <strong className="text-purple-900">Buka Outlet</strong> untuk langsung menuju data outlet di tabel.
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
                {metricOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setRankingMetric(opt.key)}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      rankingMetric === opt.key
                        ? 'bg-white text-purple-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 overflow-hidden flex-1">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <th className="px-3 py-2.5 text-center w-10">#</th>
                      <th className="px-3 py-2.5 text-left">Nama Outlet</th>
                      <th className="px-3 py-2.5 text-left">Area</th>
                      <th className="px-3 py-2.5 text-right text-sky-700">Wastafel</th>
                      <th className="px-3 py-2.5 text-right text-indigo-700">Closet</th>
                      <th className="px-3 py-2.5 text-right text-emerald-700">Urinoir</th>
                      <th className="px-3 py-2.5 text-right text-amber-700">Kran</th>
                      <th className="px-3 py-2.5 text-left">Jenis Bidet</th>
                      <th className="px-3 py-2.5 text-right">Total Unit</th>
                      <th className="px-3 py-2.5 text-right">Hyperlink</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {top10.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                          Belum ada data aset outlet yang dapat ditampilkan.
                        </td>
                      </tr>
                    ) : (
                      top10.map((o, idx) => (
                        <tr key={o.outletId} className="hover:bg-purple-50/40 transition-colors">
                          <td className="px-3 py-2 text-center font-extrabold text-purple-800">{idx + 1}</td>
                          <td className="px-3 py-2 font-bold text-slate-900">{o.outletName}</td>
                          <td className="px-3 py-2 text-slate-600">{o.areaName}</td>
                          <td className="px-3 py-2 text-right font-extrabold text-sky-700">{fmt(o.wastafelTotal)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-800">{fmt(o.closetTotal)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-800">{fmt(o.urinoirTotal)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-800">{fmt(o.kranTotal)}</td>
                          <td className="px-3 py-2 text-slate-700">{o.bidetLabel}</td>
                          <td className="px-3 py-2 text-right font-extrabold text-purple-900">{fmt(o.totalUnits)}</td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => onNavigateToAssets(selectedAreaId || undefined, o.outletName)}
                              className="inline-flex items-center gap-1 font-bold text-purple-800 hover:text-purple-950 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                            >
                              <span>Buka Outlet</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {renderSlideFooter('Closet & Bidet', 'Riwayat Rusak')}
          </div>
        );
      }

      // =====================================================
      // SLIDE 8: RIWAYAT KERUSAKAN & KETAHANAN MERK ASET
      // =====================================================
      case 8:
      default: {
        const topItems = damageAnalytics.topDamagedItems.slice(0, 7);
        const maxItemCases = Math.max(1, ...topItems.map((it) => it.totalCases));
        const topBrands = damageAnalytics.topDamagedBrands.slice(0, 7);
        const oldestOpen = damageAnalytics.longestOpenCases.slice(0, 4);

        const damageKpis: Array<{
          label: string;
          value: string;
          sub: string;
          accent: string;
          targetStatus: 'all' | 'OPEN' | 'FIXED';
          icon: React.ReactNode;
        }> = [
          {
            label: 'Total Kasus Rusak',
            value: fmt(damageAnalytics.totalCases),
            sub: 'Seluruh temuan aset toilet',
            accent: '#4A1D6A',
            targetStatus: 'all',
            icon: <History className="w-4 h-4 text-purple-700" />,
          },
          {
            label: 'Masih Rusak (Open)',
            value: fmt(damageAnalytics.openCases),
            sub:
              damageAnalytics.openCases > 0
                ? `Rata-rata tertunda ${damageAnalytics.avgOpenAgeDays} hari`
                : 'Semua temuan tertangani',
            accent: '#E11D48',
            targetStatus: 'OPEN',
            icon: <AlertTriangle className="w-4 h-4 text-rose-600" />,
          },
          {
            label: 'Sudah Diperbaiki',
            value: fmt(damageAnalytics.fixedCases),
            sub: 'Terkonfirmasi status B (Bersih)',
            accent: '#059669',
            targetStatus: 'FIXED',
            icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />,
          },
          {
            label: 'Rata-rata Perbaikan',
            value:
              damageAnalytics.fixedCases > 0 ? `${damageAnalytics.avgRepairDays} Hari` : '-',
            sub: 'Durasi dari Rusak sampai Bersih',
            accent: '#D97706',
            targetStatus: 'FIXED',
            icon: <Wrench className="w-4 h-4 text-amber-600" />,
          },
        ];

        return (
          <div className="h-full flex flex-col gap-4 p-6 sm:p-7">
            {renderSlideHeader(activeSlideMeta)}

            {/* Top 4 Damage KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {damageKpis.map((k) => (
                <button
                  key={k.label}
                  type="button"
                  onClick={() =>
                    onNavigateToDamageHistory?.(selectedAreaId || undefined, k.targetStatus)
                  }
                  className="group text-left p-4 rounded-xl bg-white border border-slate-200 hover:border-purple-400 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-bold uppercase tracking-wide"
                      style={{ color: k.accent }}
                    >
                      {k.label}
                    </span>
                    {k.icon}
                  </div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {k.value}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">{k.sub}</div>
                </button>
              ))}
            </div>

            {/* Main 2-column analytics: Top Damaged Items & Top Damaged Brands */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-stretch">
              {/* Left: Top Damaged Items + Oldest Open */}
              <div className="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        Item / Aset Paling Sering Rusak
                      </h4>
                      <p className="text-xs text-slate-500">
                        Akumulasi laporan R (Rusak) beserta rata-rata durasi perbaikan
                      </p>
                    </div>
                  </div>

                  {topItems.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                      Belum ada riwayat kerusakan aset toilet pada area ini.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {topItems.map((it) => {
                        const barW = Math.round((it.totalCases / maxItemCases) * 100);
                        return (
                          <div key={it.itemKey} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="font-bold text-slate-800 truncate">
                                {it.itemLabel}
                                {it.topBrand && (
                                  <span className="ml-1.5 font-semibold text-slate-500">
                                    &middot; {it.topBrand}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums text-[11px]">
                                <span className="font-extrabold text-rose-700">
                                  {fmt(it.totalCases)} kasus
                                </span>
                                <span className="text-slate-400">&middot;</span>
                                <span className="text-slate-600">
                                  {it.fixedCount > 0
                                    ? `SLA ${it.avgRepairDays} hr`
                                    : `${fmt(it.openCount)} open`}
                                </span>
                              </div>
                            </div>
                            <div className="h-2.5 rounded bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded bg-rose-600 transition-all duration-500"
                                style={{ width: `${Math.max(barW, 4)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Oldest Open Cases Quick Strip */}
                {oldestOpen.length > 0 && (
                  <div className="pt-3 border-t border-slate-200">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-rose-700">
                        Temuan Open Terlama
                      </span>
                      {onNavigateToDamageHistory && (
                        <button
                          type="button"
                          onClick={() =>
                            onNavigateToDamageHistory(selectedAreaId || undefined, 'OPEN')
                          }
                          className="text-[11px] font-bold text-purple-800 hover:text-purple-950 underline underline-offset-2 cursor-pointer"
                        >
                          Lihat Semua Open &rarr;
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 text-xs">
                      {oldestOpen.map((c) => (
                        <div
                          key={c.id}
                          className="py-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-bold text-slate-800">{c.outletName}</span>
                            <span className="text-slate-400"> &middot; </span>
                            <span className="text-slate-700">
                              {c.itemLabel} ({c.toiletType})
                            </span>
                            {c.brand && (
                              <span className="text-slate-500"> &middot; {c.brand}</span>
                            )}
                          </div>
                          <span className="shrink-0 font-extrabold text-rose-700 tabular-nums">
                            {c.ageDays} hr
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Top Damaged Brands Table */}
              <div className="lg:col-span-6 p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        Merk Aset dengan Kerusakan Tertinggi
                      </h4>
                      <p className="text-xs text-slate-500">
                        Perbandingan jumlah kerusakan terhadap unit terpasang (Closet, Urinoir &amp; Wastafel)
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                          <th className="px-3 py-2 text-left">Merk</th>
                          <th className="px-2.5 py-2 text-right">Kasus</th>
                          <th className="px-2.5 py-2 text-right">Unit</th>
                          <th className="px-2.5 py-2 text-right">Rasio</th>
                          <th className="px-3 py-2 text-right">Rata2 SLA</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {topBrands.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                              Belum ada data kerusakan per merk. Merk otomatis tercatat saat item Closet, Urinoir, atau Wastafel dilaporkan Rusak (R).
                            </td>
                          </tr>
                        ) : (
                          topBrands.map((b) => (
                            <tr key={b.brand} className="hover:bg-purple-50/40">
                              <td className="px-3 py-2">
                                <div className="font-bold text-slate-900">{b.brand}</div>
                                <div className="text-[10px] text-slate-500 truncate max-w-[160px]">
                                  {b.categories.join(', ')}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 text-right font-extrabold text-rose-700">
                                {fmt(b.damageCount)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-semibold text-slate-700">
                                {b.installedUnits > 0 ? fmt(b.installedUnits) : '-'}
                              </td>
                              <td className="px-2.5 py-2 text-right font-semibold text-slate-800">
                                {b.installedUnits > 0 ? `${b.failureRatePct}%` : '-'}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-700">
                                {b.fixedCount > 0 ? `${b.avgRepairDays} hr` : `${fmt(b.openCount)} open`}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Kelola tindak lanjut perbaikan atau ekspor Excel di sub-menu riwayat.
                  </span>
                  {onNavigateToDamageHistory && (
                    <button
                      type="button"
                      onClick={() => onNavigateToDamageHistory(selectedAreaId || undefined)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 border border-purple-200 font-bold text-purple-900 transition cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Buka Data Riwayat Asset</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {renderSlideFooter('Peringkat Outlet', undefined)}
          </div>
        );
      }
    }
  };

  const renderAnimatedSlideStage = (fullscreenMode: boolean) => (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50 shadow-sm ${
        fullscreenMode ? 'max-w-[1360px] mx-auto min-h-[640px] flex-1 flex flex-col' : 'min-h-[580px] flex flex-col'
      }`}
    >
      <AnimatePresence mode="wait" custom={direction}>
        <motion.div
          key={`${currentSlide}-${selectedAreaId || 'all'}`}
          custom={direction}
          variants={slideVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="flex-1 flex flex-col h-full"
        >
          {renderSlideBody()}
        </motion.div>
      </AnimatePresence>
    </div>
  );

  // Empty data guard
  if (filteredOutlets.length === 0) {
    return (
      <div className="p-10 rounded-2xl bg-white border border-slate-200 text-center space-y-3">
        <Presentation className="w-10 h-10 text-purple-700 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Belum Ada Outlet untuk Ditampilkan</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Pilih area lain atau lengkapi data outlet dan inventaris toilet terlebih dahulu di menu Data Aset Toilet.
        </p>
        <button
          type="button"
          onClick={() => onNavigateToAssets()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-900 text-white text-xs font-bold hover:bg-purple-800 transition cursor-pointer"
        >
          <Table2 className="w-4 h-4" />
          <span>Buka Data Aset Toilet</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-[#3D1A5E] to-[#6D28D9] text-amber-300 shrink-0">
            <Presentation className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
              Slide Presentasi Data Aset Toilet
            </h2>
            <p className="text-xs text-slate-500">
              {scopeTitle} &middot; {fmt(analytics.totalAllUnits)} unit sanitasi &middot; {SLIDES.length} slide interaktif dengan hyperlink
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isManagerOrCleaner && !isAreaScoped && (
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-purple-700 shrink-0" />
              <select
                value={selectedAreaId}
                onChange={(e) => setSelectedAreaId(e.target.value)}
                aria-label="Filter Area Slide"
                className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:border-purple-600 focus:outline-hidden"
              >
                <option value="">Semua Area</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                <option value="unassigned">Belum Masuk Area</option>
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <select
              value={transitionStyle}
              onChange={(e) => setTransitionStyle(e.target.value as TransitionStyle)}
              aria-label="Gaya Transisi Slide"
              className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 focus:border-purple-600 focus:outline-hidden"
            >
              <option value="glide">Transisi: Geser Halus</option>
              <option value="zoom">Transisi: Zoom</option>
              <option value="fade">Transisi: Fade</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-purple-800" />
            <span>Presentasi</span>
          </button>

          <button
            type="button"
            onClick={handleExportPPTX}
            disabled={isExportingPPTX}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FACC15] hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExportingPPTX ? 'Menyusun PPTX...' : 'Unduh PPTX'}</span>
          </button>
        </div>
      </div>

      {/* Main Slide Stage */}
      {!isFullscreen && renderAnimatedSlideStage(false)}

      {/* Bottom Slide Thumbnails & Prev/Next Bar */}
      <div className="p-3 rounded-2xl bg-white border border-slate-200/90 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => goToSlide(currentSlide - 1)}
          disabled={currentSlide <= 1}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Sebelumnya</span>
        </button>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {SLIDES.map((s) => {
            const active = s.number === currentSlide;
            return (
              <button
                key={s.number}
                type="button"
                onClick={() => goToSlide(s.number)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#4A1D6A] text-[#FACC15] shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-purple-50 hover:text-purple-900'
                }`}
              >
                {s.number}. {s.shortTitle}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => goToSlide(currentSlide + 1)}
          disabled={currentSlide >= SLIDES.length}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Berikutnya</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Fullscreen Presentation Portal */}
      {isFullscreen &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-slate-950/95 p-4 sm:p-6 flex flex-col justify-between gap-4 overflow-y-auto">
            <div className="max-w-[1360px] w-full mx-auto flex items-center justify-between gap-3 text-white">
              <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-300">
                <Presentation className="w-4 h-4 text-amber-300" />
                <span>Slide {currentSlide} dari {SLIDES.length}</span>
                <span>&middot;</span>
                <span>{scopeTitle}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToSlide(1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Daftar Isi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-extrabold text-slate-950 cursor-pointer whitespace-nowrap"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Keluar (Esc)</span>
                </button>
              </div>
            </div>

            {renderAnimatedSlideStage(true)}

            <div className="max-w-[1360px] w-full mx-auto flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToSlide(currentSlide - 1)}
                disabled={currentSlide <= 1}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-35 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Sebelumnya</span>
              </button>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {SLIDES.map((s) => (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => goToSlide(s.number)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      s.number === currentSlide
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 text-slate-300 hover:bg-white/20'
                    }`}
                  >
                    {s.number}. {s.shortTitle}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => goToSlide(currentSlide + 1)}
                disabled={currentSlide >= SLIDES.length}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-35 cursor-pointer whitespace-nowrap"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
