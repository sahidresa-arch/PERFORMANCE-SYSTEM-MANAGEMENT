import { User } from '../types';

export const DEFAULT_APP_TITLE = 'Cinema XXI Sales & Performance Management System';
export const DEFAULT_APP_DESCRIPTION =
  'Sistem monitoring penjualan pershow bioskop Cinema XXI Area Bogor 1 & Depok dan Area Bogor 2 dengan fitur analitik sales, rekap okupansi, monitoring baking, kartu inspeksi toilet, dan perbandingan KPI.';
export const DEFAULT_LOGIN_SUBTITLE = 'PERFORMANCE SYSTEM MANAGEMENT';
export const DEFAULT_FOOTER_TEXT = '© 2026 Cinema XXI Performance Management System. All rights reserved.';

export const QC_APP_TITLE = 'Cinema Quality Inspection';
export const QC_APP_DESCRIPTION =
  'Cinema Quality Inspection — Sistem inspeksi higienitas toilet, aset studio, dan pemeliharaan outlet Cinema XXI.';
export const QC_LOGIN_SUBTITLE = 'CINEMA QUALITY INSPECTION';
export const QC_FOOTER_TEXT = '© 2026 Cinema Quality Inspection. All rights reserved.';

export function isQcHostname(hostname?: string): boolean {
  const host = String(
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase()
    .split(':')[0];

  if (!host) return false;

  // Optional explicit custom domains via env (comma-separated)
  try {
    const envHosts = String((import.meta as any)?.env?.VITE_QC_HOSTNAMES || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (envHosts.includes(host)) return true;
  } catch {
    // ignore
  }

  return (
    host.includes('quality-inspection') ||
    host.includes('qualityinspection') ||
    host.includes('cinema-quality') ||
    host.includes('cinemaquality') ||
    host.startsWith('qc.') ||
    host.startsWith('inspection.') ||
    host.startsWith('quality.')
  );
}

export function isQcPortalUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isQcHostname(window.location.hostname)) {
      return true;
    }
    const pathname = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    if (pathname === '/qc' || pathname.startsWith('/qc/')) {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    const mode = (
      params.get('mode') ||
      params.get('portal') ||
      params.get('view') ||
      params.get('app') ||
      ''
    )
      .trim()
      .toLowerCase();
    return mode === 'qc' || mode === 'quality-control' || mode === 'inspection';
  } catch {
    return false;
  }
}

export function shouldUseQcBranding(user?: User | null): boolean {
  if (user) {
    return user.role === 'quality_control' || isQcHostname();
  }
  return isQcPortalUrl();
}

export function getQcPortalShareUrl(): string {
  if (typeof window === 'undefined') return '/qc';
  if (isQcHostname(window.location.hostname)) {
    return window.location.origin;
  }
  return `${window.location.origin}/qc`;
}

export function syncDocumentBranding(user?: User | null): void {
  if (typeof document === 'undefined') return;
  const isQc = shouldUseQcBranding(user);
  const title = isQc ? QC_APP_TITLE : DEFAULT_APP_TITLE;
  const description = isQc ? QC_APP_DESCRIPTION : DEFAULT_APP_DESCRIPTION;

  if (document.title !== title) {
    document.title = title;
  }

  const updateMeta = (selector: string, content: string) => {
    const el = document.querySelector(selector);
    if (el && el.getAttribute('content') !== content) {
      el.setAttribute('content', content);
    }
  };

  updateMeta('meta[name="description"]', description);
  updateMeta('meta[property="og:title"]', title);
  updateMeta('meta[property="og:description"]', description);
}
