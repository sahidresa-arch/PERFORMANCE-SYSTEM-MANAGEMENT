import pptxgen from 'pptxgenjs';
import {
  ToiletAssetAnalyticsResult,
  ToiletDamageAnalyticsResult,
} from './toiletAssetsAnalytics';

export interface ToiletAssetPPTXOptions {
  scopeTitle: string;
  generatedDateLabel: string;
  analytics: ToiletAssetAnalyticsResult;
  damageAnalytics?: ToiletDamageAnalyticsResult;
}

export async function exportToiletAssetsToPPTX(options: ToiletAssetPPTXOptions): Promise<void> {
  const { scopeTitle, generatedDateLabel, analytics, damageAnalytics } = options;

  const pptx = new pptxgen();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.author = 'Cinema XXI Operations';
  pptx.company = 'Cinema XXI';
  pptx.title = `Presentasi Data Aset Toilet - ${scopeTitle}`;

  // Palette (No leading #)
  const C_PLUM_DARK = '2E1049';
  const C_PLUM = '4A1D6A';
  const C_VIOLET = '6D28D9';
  const C_GOLD = 'FACC15';
  const C_AMBER = 'D97706';
  const C_BG = 'F8FAFC';
  const C_WHITE = 'FFFFFF';
  const C_SLATE_900 = '0F172A';
  const C_SLATE_700 = '334155';
  const C_SLATE_500 = '64748B';
  const C_BORDER = 'E2E8F0';
  const C_BLUE = '2563EB';
  const C_ROSE = 'E11D48';
  const C_EMERALD = '059669';
  const C_SKY = '0284C7';
  const C_INDIGO = '4F46E5';

  const fmt = (n: number) => n.toLocaleString('id-ID');

  const addHeaderAndNav = (
    slide: pptxgen.Slide,
    slideNumber: number,
    title: string,
    subtitle: string
  ) => {
    slide.background = { color: C_BG };

    // Top thin plum bar
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.08,
      fill: { color: C_PLUM },
      line: { color: C_PLUM },
    });

    // Title & Subtitle
    slide.addText(title, {
      x: 0.55,
      y: 0.25,
      w: 8.8,
      h: 0.42,
      fontFace: 'Calibri',
      fontSize: 22,
      bold: true,
      color: C_SLATE_900,
    });
    slide.addText(subtitle, {
      x: 0.55,
      y: 0.66,
      w: 8.8,
      h: 0.26,
      fontFace: 'Calibri',
      fontSize: 11,
      color: C_SLATE_500,
    });

    // Hyperlink: Kembali ke Daftar Isi (Slide 1)
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 9.75,
      y: 0.3,
      w: 2.15,
      h: 0.38,
      rectRadius: 0.08,
      fill: { color: C_WHITE },
      line: { color: C_BORDER, width: 1 },
      hyperlink: { slide: 1, tooltip: 'Kembali ke Slide 1: Daftar Isi' },
    });
    slide.addText('← Daftar Isi', {
      x: 9.75,
      y: 0.3,
      w: 2.15,
      h: 0.38,
      align: 'center',
      valign: 'middle',
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: C_PLUM,
      hyperlink: { slide: 1, tooltip: 'Kembali ke Slide 1: Daftar Isi' },
    });

    // Slide counter badge
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 12.02,
      y: 0.3,
      w: 0.76,
      h: 0.38,
      rectRadius: 0.08,
      fill: { color: C_PLUM },
      line: { color: C_PLUM },
    });
    slide.addText(`${slideNumber} / 8`, {
      x: 12.02,
      y: 0.3,
      w: 0.76,
      h: 0.38,
      align: 'center',
      valign: 'middle',
      fontFace: 'Calibri',
      fontSize: 10,
      bold: true,
      color: C_GOLD,
    });

    // Bottom hairline footer
    slide.addShape(pptx.ShapeType.line, {
      x: 0.55,
      y: 7.05,
      w: 12.23,
      h: 0,
      line: { color: C_BORDER, width: 0.75 },
    });
    slide.addText(`Cinema XXI · Data Aset Toilet (${scopeTitle}) · ${generatedDateLabel}`, {
      x: 0.55,
      y: 7.12,
      w: 8.5,
      h: 0.25,
      fontFace: 'Calibri',
      fontSize: 9,
      color: C_SLATE_500,
    });
    slide.addText('Slide 1: Daftar Isi →', {
      x: 10.6,
      y: 7.12,
      w: 2.18,
      h: 0.25,
      align: 'right',
      fontFace: 'Calibri',
      fontSize: 9,
      bold: true,
      color: C_PLUM,
      hyperlink: { slide: 1, tooltip: 'Lompat ke Daftar Isi' },
    });
  };

  // =========================================================
  // SLIDE 1: COVER & DAFTAR ISI INTERAKTIF (HYPERLINK HUB)
  // =========================================================
  const s1 = pptx.addSlide();
  s1.background = { color: C_PLUM_DARK };

  // Left subtle gold vertical rule
  s1.addShape(pptx.ShapeType.rect, {
    x: 0.55,
    y: 0.65,
    w: 0.08,
    h: 1.5,
    fill: { color: C_GOLD },
    line: { color: C_GOLD },
  });

  s1.addText('CINEMA XXI  ·  FACILITIES & HYGIENE INVENTORY', {
    x: 0.8,
    y: 0.65,
    w: 6.8,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 11,
    bold: true,
    color: C_GOLD,
  });

  s1.addText('Presentasi Data\nAset Toilet Outlet', {
    x: 0.8,
    y: 1.0,
    w: 6.4,
    h: 1.2,
    fontFace: 'Calibri',
    fontSize: 36,
    bold: true,
    color: C_WHITE,
  });

  s1.addText(
    `Cakupan: ${scopeTitle}   ·   Diperbarui: ${generatedDateLabel}`,
    {
      x: 0.8,
      y: 2.35,
      w: 6.4,
      h: 0.3,
      fontFace: 'Calibri',
      fontSize: 12,
      color: 'CBD5E1',
    }
  );

  // 4 Hero KPI Tiles on left bottom
  const heroMetrics = [
    { label: 'Total Wastafel', val: fmt(analytics.wastafel.total), targetSlide: 5 },
    { label: 'Total Closet', val: fmt(analytics.closet.total), targetSlide: 6 },
    { label: 'Total Urinoir', val: fmt(analytics.urinoir.total), targetSlide: 6 },
    { label: 'Total Kran', val: fmt(analytics.kran.total), targetSlide: 5 },
  ];
  heroMetrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = 0.8 + col * 2.95;
    const ky = 3.05 + row * 1.35;
    s1.addShape(pptx.ShapeType.roundRect, {
      x: kx,
      y: ky,
      w: 2.75,
      h: 1.15,
      rectRadius: 0.1,
      fill: { color: '3D1A5E' },
      line: { color: '6B3FA0', width: 1 },
      hyperlink: { slide: m.targetSlide, tooltip: `Buka Slide ${m.targetSlide}: ${m.label}` },
    });
    s1.addText(m.label, {
      x: kx + 0.18,
      y: ky + 0.16,
      w: 2.4,
      h: 0.25,
      fontFace: 'Calibri',
      fontSize: 10.5,
      color: 'E9D5FF',
      hyperlink: { slide: m.targetSlide },
    });
    s1.addText(m.val, {
      x: kx + 0.18,
      y: ky + 0.45,
      w: 2.0,
      h: 0.5,
      fontFace: 'Calibri',
      fontSize: 26,
      bold: true,
      color: C_GOLD,
      hyperlink: { slide: m.targetSlide },
    });
    s1.addText('Lihat →', {
      x: kx + 1.8,
      y: ky + 0.78,
      w: 0.8,
      h: 0.22,
      align: 'right',
      fontFace: 'Calibri',
      fontSize: 9,
      bold: true,
      color: 'FDE68A',
      hyperlink: { slide: m.targetSlide },
    });
  });

  s1.addText(
    `${fmt(analytics.completeOutlets)} dari ${fmt(analytics.totalOutlets)} Outlet Lengkap (${analytics.completionRate}%)  ·  Total ${fmt(analytics.totalAllUnits)} Unit Sanitasi`,
    {
      x: 0.8,
      y: 6.35,
      w: 6.4,
      h: 0.35,
      fontFace: 'Calibri',
      fontSize: 11,
      bold: true,
      color: 'E2E8F0',
    }
  );

  // Right Panel: Daftar Isi Interaktif (Clickable Hyperlinks)
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 7.35,
    y: 0.65,
    w: 5.4,
    h: 6.15,
    rectRadius: 0.12,
    fill: { color: C_WHITE },
    line: { color: C_WHITE },
  });
  s1.addText('DAFTAR ISI & HYPERLINK CEPAT', {
    x: 7.65,
    y: 0.9,
    w: 4.8,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 12,
    bold: true,
    color: C_PLUM,
  });
  s1.addText('Klik salah satu menu di bawah untuk langsung menuju slide terkait.', {
    x: 7.65,
    y: 1.2,
    w: 4.8,
    h: 0.25,
    fontFace: 'Calibri',
    fontSize: 9.5,
    color: C_SLATE_500,
  });

  const tocItems = [
    { num: '02', title: 'Ringkasan Eksekutif & Total Aset', desc: 'Komposisi total seluruh perlengkapan sanitasi', target: 2 },
    { num: '03', title: 'Kurva Distribusi Antar Area', desc: 'Grafik tren volume aset & kelengkapan per area', target: 3 },
    { num: '04', title: 'Perbandingan Toilet Pria vs Wanita', desc: 'Proporsi unit pria & wanita di tiap kategori', target: 4 },
    { num: '05', title: 'Analisis Mendalam Wastafel & Kran', desc: 'Total wastafel, kran, kurva top outlet & merk', target: 5 },
    { num: '06', title: 'Closet, Urinoir & Jenis Bidet', desc: 'Jet Washer vs Eco Washer & merk teratas', target: 6 },
    { num: '07', title: 'Peringkat Outlet & Rekap Tabel', desc: 'Ranking outlet dengan jumlah fasilitas tertinggi', target: 7 },
    { num: '08', title: 'Riwayat Kerusakan & Ketahanan Merk', desc: 'Aset sering rusak, merk terdampak & rata-rata perbaikan', target: 8 },
  ];

  tocItems.forEach((item, i) => {
    const iy = 1.54 + i * 0.72;
    s1.addShape(pptx.ShapeType.roundRect, {
      x: 7.65,
      y: iy,
      w: 4.8,
      h: 0.63,
      rectRadius: 0.08,
      fill: { color: C_BG },
      line: { color: C_BORDER, width: 1 },
      hyperlink: { slide: item.target, tooltip: `Buka Slide ${item.num}: ${item.title}` },
    });
    s1.addText(item.num, {
      x: 7.8,
      y: iy + 0.12,
      w: 0.4,
      h: 0.38,
      align: 'center',
      valign: 'middle',
      fontFace: 'Calibri',
      fontSize: 11.5,
      bold: true,
      color: C_PLUM,
      fill: { color: 'F3E8FF' },
      hyperlink: { slide: item.target },
    });
    s1.addText(item.title, {
      x: 8.32,
      y: iy + 0.08,
      w: 3.58,
      h: 0.24,
      fontFace: 'Calibri',
      fontSize: 11,
      bold: true,
      color: C_SLATE_900,
      hyperlink: { slide: item.target },
    });
    s1.addText(item.desc, {
      x: 8.32,
      y: iy + 0.33,
      w: 3.58,
      h: 0.2,
      fontFace: 'Calibri',
      fontSize: 9,
      color: C_SLATE_500,
      hyperlink: { slide: item.target },
    });
    s1.addText('→', {
      x: 11.95,
      y: iy + 0.14,
      w: 0.38,
      h: 0.34,
      align: 'center',
      valign: 'middle',
      fontFace: 'Calibri',
      fontSize: 14,
      bold: true,
      color: C_PLUM,
      hyperlink: { slide: item.target },
    });
  });

  // =========================================================
  // SLIDE 2: RINGKASAN EKSEKUTIF & TOTAL ASET
  // =========================================================
  const s2 = pptx.addSlide();
  addHeaderAndNav(
    s2,
    2,
    'Ringkasan Eksekutif & Total Aset Toilet',
    `Akumulasi unit sanitasi aktif di ${fmt(analytics.totalOutlets)} outlet (${analytics.completionRate}% terdata lengkap)`
  );

  const s2Cards = [
    { label: 'TOTAL WASTAFEL', value: analytics.wastafel.total, sub: `Pria ${fmt(analytics.wastafel.pria)} · Wanita ${fmt(analytics.wastafel.wanita)}`, color: C_SKY, slide: 5 },
    { label: 'TOTAL CLOSET', value: analytics.closet.total, sub: `Pria ${fmt(analytics.closet.pria)} · Wanita ${fmt(analytics.closet.wanita)}`, color: C_INDIGO, slide: 6 },
    { label: 'TOTAL URINOIR', value: analytics.urinoir.total, sub: `Pria ${fmt(analytics.urinoir.pria)} · Wanita ${fmt(analytics.urinoir.wanita)}`, color: C_EMERALD, slide: 6 },
    { label: 'TOTAL KRAN', value: analytics.kran.total, sub: `Pria ${fmt(analytics.kran.pria)} · Wanita ${fmt(analytics.kran.wanita)}`, color: C_AMBER, slide: 5 },
    { label: 'TOTAL SEMUA UNIT', value: analytics.totalAllUnits, sub: `${fmt(analytics.completeOutlets)}/${fmt(analytics.totalOutlets)} Outlet Lengkap`, color: C_PLUM, slide: 7 },
  ];

  s2Cards.forEach((c, idx) => {
    const cx = 0.55 + idx * 2.48;
    s2.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: 1.15,
      w: 2.34,
      h: 1.32,
      rectRadius: 0.08,
      fill: { color: C_WHITE },
      line: { color: C_BORDER, width: 1 },
      hyperlink: { slide: c.slide, tooltip: `Klik untuk detail Slide ${c.slide}` },
    });
    s2.addText(c.label, {
      x: cx + 0.14,
      y: 1.26,
      w: 2.06,
      h: 0.22,
      fontFace: 'Calibri',
      fontSize: 9.5,
      bold: true,
      color: c.color,
      hyperlink: { slide: c.slide },
    });
    s2.addText(fmt(c.value), {
      x: cx + 0.14,
      y: 1.52,
      w: 2.06,
      h: 0.48,
      fontFace: 'Calibri',
      fontSize: 24,
      bold: true,
      color: C_SLATE_900,
      hyperlink: { slide: c.slide },
    });
    s2.addText(`${c.sub} →`, {
      x: cx + 0.14,
      y: 2.08,
      w: 2.06,
      h: 0.24,
      fontFace: 'Calibri',
      fontSize: 8.5,
      color: C_SLATE_500,
      hyperlink: { slide: c.slide },
    });
  });

  // Left chart: Bar chart per category
  s2.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 2.68,
    w: 7.55,
    h: 4.18,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s2.addText('Distribusi Jumlah Unit per Kategori & Sisi Toilet', {
    x: 0.78,
    y: 2.84,
    w: 7.0,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: C_SLATE_900,
  });
  s2.addChart(
    pptx.ChartType.bar,
    [
      {
        name: 'Toilet Pria',
        labels: ['Closet', 'Wastafel', 'Kran', 'Urinoir'],
        values: [
          analytics.closet.pria,
          analytics.wastafel.pria,
          analytics.kran.pria,
          analytics.urinoir.pria,
        ],
      },
      {
        name: 'Toilet Wanita',
        labels: ['Closet', 'Wastafel', 'Kran', 'Urinoir'],
        values: [
          analytics.closet.wanita,
          analytics.wastafel.wanita,
          analytics.kran.wanita,
          analytics.urinoir.wanita,
        ],
      },
    ],
    {
      x: 0.72,
      y: 3.22,
      w: 7.2,
      h: 3.45,
      barDir: 'col',
      barGrouping: 'clustered',
      chartColors: [C_BLUE, C_ROSE],
      showLegend: true,
      legendPos: 't',
      showValue: true,
      dataLabelFontSize: 9,
      catAxisLabelFontSize: 10,
      valAxisLabelFontSize: 9,
      valGridLine: { color: 'E2E8F0', style: 'dash' },
    }
  );

  // Right chart: Donut Kelengkapan Pendataan Outlet
  s2.addShape(pptx.ShapeType.roundRect, {
    x: 8.32,
    y: 2.68,
    w: 4.46,
    h: 4.18,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s2.addText('Status Kelengkapan Outlet', {
    x: 8.55,
    y: 2.84,
    w: 4.0,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: C_SLATE_900,
  });
  s2.addChart(
    pptx.ChartType.doughnut,
    [
      {
        name: 'Kelengkapan',
        labels: ['Lengkap (Pria & Wanita)', 'Sebagian Terisi', 'Belum Terdata'],
        values: [
          Math.max(analytics.completeOutlets, 0),
          Math.max(analytics.partialOutlets, 0),
          Math.max(analytics.emptyOutlets, 0),
        ],
      },
    ],
    {
      x: 8.52,
      y: 3.25,
      w: 4.05,
      h: 2.7,
      holeSize: 58,
      chartColors: [C_EMERALD, C_AMBER, 'CBD5E1'],
      showLegend: true,
      legendPos: 'b',
      showPercent: true,
      dataLabelFontSize: 10,
    }
  );
  s2.addText(
    `Toilet Pria Terdata: ${fmt(analytics.priaFilledCount)}  |  Toilet Wanita Terdata: ${fmt(analytics.wanitaFilledCount)}`,
    {
      x: 8.52,
      y: 6.22,
      w: 4.05,
      h: 0.4,
      align: 'center',
      fontFace: 'Calibri',
      fontSize: 10,
      bold: true,
      color: C_SLATE_700,
    }
  );

  // =========================================================
  // SLIDE 3: KURVA DISTRIBUSI ANTAR AREA
  // =========================================================
  const s3 = pptx.addSlide();
  addHeaderAndNav(
    s3,
    3,
    'Kurva & Distribusi Aset Toilet Antar Area',
    'Perbandingan kurva volume Closet, Wastafel, Urinoir, dan Kran di setiap wilayah'
  );

  const areaChartSource =
    analytics.areaSummaries.length > 0
      ? analytics.areaSummaries.slice(0, 8)
      : [
          {
            areaName: 'Belum Ada Area',
            wastafel: 0,
            closet: 0,
            kran: 0,
            urinoir: 0,
            outletCount: 0,
            completeOutlets: 0,
            totalUnits: 0,
            completionRate: 0,
          },
        ];

  s3.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 1.15,
    w: 12.23,
    h: 3.55,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s3.addText('Kurva Volume Aset per Area (Wastafel, Closet, Kran, Urinoir)', {
    x: 0.78,
    y: 1.28,
    w: 8.5,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 12.5,
    bold: true,
    color: C_SLATE_900,
  });

  s3.addChart(
    pptx.ChartType.line,
    [
      {
        name: 'Wastafel',
        labels: areaChartSource.map((a) => a.areaName),
        values: areaChartSource.map((a) => a.wastafel),
      },
      {
        name: 'Closet',
        labels: areaChartSource.map((a) => a.areaName),
        values: areaChartSource.map((a) => a.closet),
      },
      {
        name: 'Kran',
        labels: areaChartSource.map((a) => a.areaName),
        values: areaChartSource.map((a) => a.kran),
      },
      {
        name: 'Urinoir',
        labels: areaChartSource.map((a) => a.areaName),
        values: areaChartSource.map((a) => a.urinoir),
      },
    ],
    {
      x: 0.72,
      y: 1.62,
      w: 11.88,
      h: 2.92,
      lineSmooth: true,
      lineSize: 3,
      lineDataSymbol: 'circle',
      lineDataSymbolSize: 7,
      chartColors: [C_SKY, C_INDIGO, C_AMBER, C_EMERALD],
      showLegend: true,
      legendPos: 't',
      showValue: true,
      dataLabelFontSize: 9,
      catAxisLabelFontSize: 10,
      valAxisLabelFontSize: 9,
      valGridLine: { color: 'E2E8F0', style: 'dash' },
    }
  );

  // Table summary of Areas
  const areaTableRows: pptxgen.TableRow[] = [
    [
      { text: 'WILAYAH / AREA', options: { bold: true, fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'OUTLET', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'LENGKAP', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'WASTAFEL', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'CLOSET', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'URINOIR', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'KRAN', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'TOTAL UNIT', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
    ],
    ...areaChartSource.slice(0, 5).map((a, idx): pptxgen.TableRow => {
      const bg = idx % 2 === 0 ? C_WHITE : 'F8FAFC';
      return [
        { text: a.areaName, options: { bold: true, fill: { color: bg }, color: C_SLATE_900 } },
        { text: fmt(a.outletCount), options: { align: 'center', fill: { color: bg } } },
        { text: `${fmt(a.completeOutlets)} (${a.completionRate}%)`, options: { align: 'center', fill: { color: bg } } },
        { text: fmt(a.wastafel), options: { align: 'center', bold: true, fill: { color: bg }, color: C_SKY } },
        { text: fmt(a.closet), options: { align: 'center', fill: { color: bg } } },
        { text: fmt(a.urinoir), options: { align: 'center', fill: { color: bg } } },
        { text: fmt(a.kran), options: { align: 'center', fill: { color: bg } } },
        { text: fmt(a.totalUnits), options: { align: 'center', bold: true, fill: { color: bg }, color: C_PLUM } },
      ];
    }),
  ];
  s3.addTable(areaTableRows, {
    x: 0.55,
    y: 4.88,
    w: 12.23,
    colW: [3.23, 1.1, 1.45, 1.25, 1.25, 1.25, 1.25, 1.45],
    fontFace: 'Calibri',
    fontSize: 10,
    border: { type: 'solid', pt: 0.75, color: C_BORDER },
    rowH: 0.34,
  });

  // =========================================================
  // SLIDE 4: PERBANDINGAN TOILET PRIA VS TOILET WANITA
  // =========================================================
  const s4 = pptx.addSlide();
  addHeaderAndNav(
    s4,
    4,
    'Perbandingan Fasilitas Toilet Pria vs Wanita',
    'Keseimbangan kapasitas perlengkapan sanitasi antara sisi Toilet Pria dan Toilet Wanita'
  );

  s4.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 1.15,
    w: 7.7,
    h: 5.7,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s4.addText('Grafik Perbandingan Unit Pria vs Wanita per Kategori', {
    x: 0.78,
    y: 1.32,
    w: 7.2,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: C_SLATE_900,
  });
  s4.addChart(
    pptx.ChartType.bar,
    [
      {
        name: 'Toilet Pria',
        labels: ['Closet', 'Wastafel', 'Kran', 'Urinoir'],
        values: [
          analytics.closet.pria,
          analytics.wastafel.pria,
          analytics.kran.pria,
          analytics.urinoir.pria,
        ],
      },
      {
        name: 'Toilet Wanita',
        labels: ['Closet', 'Wastafel', 'Kran', 'Urinoir'],
        values: [
          analytics.closet.wanita,
          analytics.wastafel.wanita,
          analytics.kran.wanita,
          analytics.urinoir.wanita,
        ],
      },
    ],
    {
      x: 0.75,
      y: 1.75,
      w: 7.3,
      h: 4.85,
      barDir: 'bar',
      barGrouping: 'clustered',
      chartColors: [C_BLUE, C_ROSE],
      showLegend: true,
      legendPos: 't',
      showValue: true,
      dataLabelFontSize: 10,
      catAxisLabelFontSize: 11,
      valAxisLabelFontSize: 9,
      valGridLine: { color: 'E2E8F0', style: 'dash' },
    }
  );

  // Right side: Ratio Donut & Highlight Box
  s4.addShape(pptx.ShapeType.roundRect, {
    x: 8.48,
    y: 1.15,
    w: 4.3,
    h: 3.6,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s4.addText('Porsi Total Unit Sanitasi', {
    x: 8.7,
    y: 1.32,
    w: 3.85,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: C_SLATE_900,
  });
  s4.addChart(
    pptx.ChartType.doughnut,
    [
      {
        name: 'Porsi Gender',
        labels: ['Toilet Pria', 'Toilet Wanita'],
        values: [
          Math.max(analytics.totalPriaUnits, 0),
          Math.max(analytics.totalWanitaUnits, 0),
        ],
      },
    ],
    {
      x: 8.7,
      y: 1.7,
      w: 3.85,
      h: 2.85,
      holeSize: 60,
      chartColors: [C_BLUE, C_ROSE],
      showLegend: true,
      legendPos: 'b',
      showPercent: true,
      dataLabelFontSize: 11,
    }
  );

  // Quick Jump card below donut
  s4.addShape(pptx.ShapeType.roundRect, {
    x: 8.48,
    y: 4.95,
    w: 4.3,
    h: 1.9,
    rectRadius: 0.1,
    fill: { color: C_PLUM_DARK },
    line: { color: C_PLUM_DARK },
    hyperlink: { slide: 5, tooltip: 'Lompat ke Slide 5: Analisis Wastafel & Kran' },
  });
  s4.addText('TOTAL UNIT TERPASANG', {
    x: 8.72,
    y: 5.14,
    w: 3.8,
    h: 0.24,
    fontFace: 'Calibri',
    fontSize: 10,
    bold: true,
    color: C_GOLD,
  });
  s4.addText(
    `Pria: ${fmt(analytics.totalPriaUnits)} Unit\nWanita: ${fmt(analytics.totalWanitaUnits)} Unit`,
    {
      x: 8.72,
      y: 5.45,
      w: 3.8,
      h: 0.8,
      fontFace: 'Calibri',
      fontSize: 18,
      bold: true,
      color: C_WHITE,
    }
  );
  s4.addText('Buka Detail Wastafel & Kran (Slide 5) →', {
    x: 8.72,
    y: 6.38,
    w: 3.8,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 10,
    bold: true,
    color: C_GOLD,
    hyperlink: { slide: 5 },
  });

  // =========================================================
  // SLIDE 5: DEEP-DIVE WASTAFEL & KRAN
  // =========================================================
  const s5 = pptx.addSlide();
  addHeaderAndNav(
    s5,
    5,
    'Analisis Mendalam: Total Wastafel & Kran',
    'Kurva distribusi per outlet teratas dan komposisi merk Wastafel & Kran'
  );

  // Top KPI strip for Wastafel & Kran
  const s5Kpis = [
    { label: 'Wastafel Total', val: fmt(analytics.wastafel.total), accent: C_SKY },
    { label: 'Wastafel Pria / Wanita', val: `${fmt(analytics.wastafel.pria)} / ${fmt(analytics.wastafel.wanita)}`, accent: C_BLUE },
    { label: 'Kran Total', val: fmt(analytics.kran.total), accent: C_AMBER },
    { label: 'Kran Pria / Wanita', val: `${fmt(analytics.kran.pria)} / ${fmt(analytics.kran.wanita)}`, accent: C_EMERALD },
  ];
  s5Kpis.forEach((k, idx) => {
    const kx = 0.55 + idx * 3.1;
    s5.addShape(pptx.ShapeType.roundRect, {
      x: kx,
      y: 1.15,
      w: 2.93,
      h: 1.0,
      rectRadius: 0.08,
      fill: { color: C_WHITE },
      line: { color: C_BORDER, width: 1 },
    });
    s5.addText(k.label, {
      x: kx + 0.16,
      y: 1.25,
      w: 2.6,
      h: 0.22,
      fontFace: 'Calibri',
      fontSize: 10,
      bold: true,
      color: k.accent,
    });
    s5.addText(k.val, {
      x: kx + 0.16,
      y: 1.52,
      w: 2.6,
      h: 0.45,
      fontFace: 'Calibri',
      fontSize: 21,
      bold: true,
      color: C_SLATE_900,
    });
  });

  // Left: Smooth curve of Top 10 Outlets Wastafel vs Kran
  const topWastafelOutlets = [...analytics.outletSummaries]
    .sort((a, b) => b.wastafelTotal - a.wastafelTotal || b.kranTotal - a.kranTotal)
    .slice(0, 10);

  s5.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 2.34,
    w: 7.75,
    h: 4.52,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s5.addText('Kurva Top 10 Outlet — Jumlah Wastafel & Kran', {
    x: 0.78,
    y: 2.5,
    w: 7.3,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 12.5,
    bold: true,
    color: C_SLATE_900,
  });

  const safeTopOutlets =
    topWastafelOutlets.length > 0
      ? topWastafelOutlets
      : [{ outletName: 'Belum Ada Data', wastafelTotal: 0, kranTotal: 0 }];
  s5.addChart(
    pptx.ChartType.line,
    [
      {
        name: 'Total Wastafel',
        labels: safeTopOutlets.map((o) => o.outletName.replace(/\s+XXI$/i, '')),
        values: safeTopOutlets.map((o) => o.wastafelTotal),
      },
      {
        name: 'Total Kran',
        labels: safeTopOutlets.map((o) => o.outletName.replace(/\s+XXI$/i, '')),
        values: safeTopOutlets.map((o) => o.kranTotal),
      },
    ],
    {
      x: 0.72,
      y: 2.84,
      w: 7.4,
      h: 3.85,
      lineSmooth: true,
      lineSize: 3,
      lineDataSymbol: 'circle',
      lineDataSymbolSize: 7,
      chartColors: [C_SKY, C_AMBER],
      showLegend: true,
      legendPos: 't',
      showValue: true,
      dataLabelFontSize: 9,
      catAxisLabelFontSize: 8.5,
      catAxisLabelRotate: 25,
      valAxisLabelFontSize: 9,
      valGridLine: { color: 'E2E8F0', style: 'dash' },
    }
  );

  // Right: Top Brands Wastafel & Kran Bar Chart
  const topWastafelBrands =
    analytics.brandsByCategory.wastafel.length > 0
      ? analytics.brandsByCategory.wastafel.slice(0, 6)
      : [{ brand: 'Belum Terdata', count: 0 }];
  s5.addShape(pptx.ShapeType.roundRect, {
    x: 8.52,
    y: 2.34,
    w: 4.26,
    h: 4.52,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s5.addText('Merk Wastafel Terbanyak', {
    x: 8.75,
    y: 2.5,
    w: 3.8,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 12.5,
    bold: true,
    color: C_SLATE_900,
  });
  s5.addChart(
    pptx.ChartType.bar,
    [
      {
        name: 'Unit Wastafel',
        labels: topWastafelBrands.map((b) => b.brand),
        values: topWastafelBrands.map((b) => b.count),
      },
    ],
    {
      x: 8.66,
      y: 2.88,
      w: 3.96,
      h: 3.78,
      barDir: 'bar',
      chartColors: [C_SKY],
      showLegend: false,
      showValue: true,
      dataLabelFontSize: 9.5,
      catAxisLabelFontSize: 9.5,
      valAxisLabelFontSize: 8.5,
    }
  );

  // =========================================================
  // SLIDE 6: CLOSET, URINOIR & JENIS BIDET
  // =========================================================
  const s6 = pptx.addSlide();
  addHeaderAndNav(
    s6,
    6,
    'Closet, Urinoir & Proporsi Jenis Bidet',
    'Sebaran penggunaan Jet Washer vs Eco Washer serta merk Closet & Urinoir utama'
  );

  // Left: Bidet Donut
  s6.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 1.15,
    w: 5.95,
    h: 5.7,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s6.addText('Proporsi Jenis Bidet per Outlet', {
    x: 0.8,
    y: 1.34,
    w: 5.4,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: C_SLATE_900,
  });
  s6.addChart(
    pptx.ChartType.doughnut,
    [
      {
        name: 'Jenis Bidet',
        labels: ['Jet Washer', 'Eco Washer', 'Keduanya (Jet & Eco)', 'Belum Terdata'],
        values: [
          Math.max(analytics.bidet.jetOnlyOutlets, 0),
          Math.max(analytics.bidet.ecoOnlyOutlets, 0),
          Math.max(analytics.bidet.jetAndEcoOutlets, 0),
          Math.max(analytics.bidet.noneOrEmptyOutlets, 0),
        ],
      },
    ],
    {
      x: 0.8,
      y: 1.78,
      w: 5.45,
      h: 4.15,
      holeSize: 55,
      chartColors: [C_SKY, C_EMERALD, C_VIOLET, 'CBD5E1'],
      showLegend: true,
      legendPos: 'b',
      showPercent: true,
      dataLabelFontSize: 10.5,
    }
  );
  s6.addText(
    `Jet Washer Aktif: ${fmt(analytics.bidet.jetOutlets)} Outlet   ·   Eco Washer Aktif: ${fmt(analytics.bidet.ecoOutlets)} Outlet`,
    {
      x: 0.8,
      y: 6.22,
      w: 5.45,
      h: 0.36,
      align: 'center',
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: C_SLATE_700,
    }
  );

  // Right: Merk Closet & Urinoir Top Brands
  const topClosetBrands =
    analytics.brandsByCategory.closet.length > 0
      ? analytics.brandsByCategory.closet.slice(0, 6)
      : [{ brand: 'Belum Terdata', count: 0 }];
  s6.addShape(pptx.ShapeType.roundRect, {
    x: 6.75,
    y: 1.15,
    w: 6.03,
    h: 5.7,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s6.addText(
    `Merk Closet Teratas (${fmt(analytics.closet.total)} Closet · ${fmt(analytics.urinoir.total)} Urinoir)`,
    {
      x: 7.0,
      y: 1.34,
      w: 5.55,
      h: 0.3,
      fontFace: 'Calibri',
      fontSize: 13,
      bold: true,
      color: C_SLATE_900,
    }
  );
  s6.addChart(
    pptx.ChartType.bar,
    [
      {
        name: 'Unit Closet',
        labels: topClosetBrands.map((b) => b.brand),
        values: topClosetBrands.map((b) => b.count),
      },
    ],
    {
      x: 6.95,
      y: 1.8,
      w: 5.65,
      h: 4.75,
      barDir: 'bar',
      chartColors: [C_INDIGO],
      showLegend: false,
      showValue: true,
      dataLabelFontSize: 10,
      catAxisLabelFontSize: 10,
      valAxisLabelFontSize: 9,
    }
  );

  // =========================================================
  // SLIDE 7: PERINGKAT OUTLET & REKAP TABEL
  // =========================================================
  const s7 = pptx.addSlide();
  addHeaderAndNav(
    s7,
    7,
    'Peringkat Outlet Berdasarkan Total Aset Toilet',
    'Top 10 outlet dengan jumlah fasilitas Closet, Wastafel, Urinoir, dan Kran tertinggi'
  );

  const top10Outlets = analytics.outletSummaries.slice(0, 10);
  const s7Rows: pptxgen.TableRow[] = [
    [
      { text: '#', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'NAMA OUTLET', options: { bold: true, fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'AREA', options: { bold: true, fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'WASTAFEL', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'CLOSET', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'URINOIR', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'KRAN', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'JENIS BIDET', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'TOTAL UNIT', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
    ],
    ...top10Outlets.map((o, idx): pptxgen.TableRow => {
      const bg = idx % 2 === 0 ? C_WHITE : 'F8FAFC';
      return [
        { text: String(idx + 1), options: { align: 'center', bold: true, fill: { color: bg }, color: C_PLUM } },
        { text: o.outletName, options: { bold: true, fill: { color: bg }, color: C_SLATE_900 } },
        { text: o.areaName, options: { fill: { color: bg }, color: C_SLATE_700 } },
        { text: fmt(o.wastafelTotal), options: { align: 'center', bold: true, fill: { color: bg }, color: C_SKY } },
        { text: fmt(o.closetTotal), options: { align: 'center', fill: { color: bg } } },
        { text: fmt(o.urinoirTotal), options: { align: 'center', fill: { color: bg } } },
        { text: fmt(o.kranTotal), options: { align: 'center', fill: { color: bg } } },
        { text: o.bidetLabel, options: { align: 'center', fill: { color: bg }, fontSize: 9 } },
        { text: fmt(o.totalUnits), options: { align: 'center', bold: true, fill: { color: bg }, color: C_PLUM } },
      ];
    }),
  ];

  s7.addTable(s7Rows, {
    x: 0.55,
    y: 1.2,
    w: 12.23,
    colW: [0.55, 3.05, 2.0, 1.1, 1.05, 1.05, 1.0, 1.33, 1.1],
    fontFace: 'Calibri',
    fontSize: 10,
    border: { type: 'solid', pt: 0.75, color: C_BORDER },
    rowH: 0.48,
  });

  // =========================================================
  // SLIDE 8: RIWAYAT KERUSAKAN & KETAHANAN MERK ASET
  // =========================================================
  const s8 = pptx.addSlide();
  addHeaderAndNav(
    s8,
    8,
    'Riwayat Kerusakan & Ketahanan Merk Aset',
    'Rekap item paling sering rusak, merk paling terdampak & rata-rata lama perbaikan (SLA)'
  );

  const dStats = damageAnalytics || {
    totalCases: 0,
    openCases: 0,
    fixedCases: 0,
    avgRepairDays: 0,
    avgOpenAgeDays: 0,
    topDamagedItems: [],
    topDamagedBrands: [],
    longestOpenCases: [],
  };

  const s8Kpis = [
    { label: 'TOTAL KASUS RUSAK', val: fmt(dStats.totalCases), accent: C_PLUM },
    { label: 'MASIH RUSAK (OPEN)', val: fmt(dStats.openCases), accent: C_ROSE },
    { label: 'SUDAH DIPERBAIKI', val: fmt(dStats.fixedCases), accent: C_EMERALD },
    {
      label: 'RATA-RATA PERBAIKAN',
      val: dStats.fixedCases > 0 ? `${dStats.avgRepairDays} Hari` : '-',
      accent: C_AMBER,
    },
  ];
  s8Kpis.forEach((k, idx) => {
    const kx = 0.55 + idx * 3.1;
    s8.addShape(pptx.ShapeType.roundRect, {
      x: kx,
      y: 1.15,
      w: 2.93,
      h: 1.0,
      rectRadius: 0.08,
      fill: { color: C_WHITE },
      line: { color: C_BORDER, width: 1 },
    });
    s8.addText(k.label, {
      x: kx + 0.16,
      y: 1.25,
      w: 2.6,
      h: 0.22,
      fontFace: 'Calibri',
      fontSize: 9.5,
      bold: true,
      color: k.accent,
    });
    s8.addText(k.val, {
      x: kx + 0.16,
      y: 1.52,
      w: 2.6,
      h: 0.45,
      fontFace: 'Calibri',
      fontSize: 22,
      bold: true,
      color: C_SLATE_900,
    });
  });

  // Left: Top Damaged Items bar chart
  const topItems =
    dStats.topDamagedItems.length > 0
      ? dStats.topDamagedItems.slice(0, 7)
      : [{ itemLabel: 'Belum Ada Kasus', totalCases: 0 }];
  s8.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 2.34,
    w: 5.85,
    h: 4.52,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s8.addText('Item / Aset Paling Sering Rusak', {
    x: 0.78,
    y: 2.5,
    w: 5.4,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 12.5,
    bold: true,
    color: C_SLATE_900,
  });
  s8.addChart(
    pptx.ChartType.bar,
    [
      {
        name: 'Jumlah Kasus Rusak',
        labels: topItems.map((i) => i.itemLabel),
        values: topItems.map((i) => i.totalCases),
      },
    ],
    {
      x: 0.72,
      y: 2.88,
      w: 5.5,
      h: 3.78,
      barDir: 'bar',
      chartColors: [C_ROSE],
      showLegend: false,
      showValue: true,
      dataLabelFontSize: 10,
      catAxisLabelFontSize: 10,
      valAxisLabelFontSize: 9,
    }
  );

  // Right: Top Damaged Brands Table
  s8.addShape(pptx.ShapeType.roundRect, {
    x: 6.62,
    y: 2.34,
    w: 6.16,
    h: 4.52,
    rectRadius: 0.1,
    fill: { color: C_WHITE },
    line: { color: C_BORDER, width: 1 },
  });
  s8.addText('Merk Aset dengan Kerusakan Tertinggi', {
    x: 6.85,
    y: 2.5,
    w: 5.7,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 12.5,
    bold: true,
    color: C_SLATE_900,
  });

  const brandRowsData = dStats.topDamagedBrands.slice(0, 7);
  const s8BrandRows: pptxgen.TableRow[] = [
    [
      { text: 'MERK ASET', options: { bold: true, fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'KASUS', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'UNIT', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'RASIO', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
      { text: 'RATA2 SLA', options: { bold: true, align: 'center', fill: { color: C_PLUM }, color: C_WHITE } },
    ],
    ...(brandRowsData.length > 0
      ? brandRowsData.map((b, idx): pptxgen.TableRow => {
          const bg = idx % 2 === 0 ? C_WHITE : 'F8FAFC';
          return [
            { text: b.brand, options: { bold: true, fill: { color: bg }, color: C_SLATE_900 } },
            { text: fmt(b.damageCount), options: { align: 'center', bold: true, fill: { color: bg }, color: C_ROSE } },
            { text: fmt(b.installedUnits), options: { align: 'center', fill: { color: bg } } },
            { text: b.installedUnits > 0 ? `${b.failureRatePct}%` : '-', options: { align: 'center', fill: { color: bg } } },
            { text: b.fixedCount > 0 ? `${b.avgRepairDays} hr` : 'Open', options: { align: 'center', fill: { color: bg } } },
          ];
        })
      : ([
          [
            {
              text: 'Belum ada catatan kerusakan merk aset.',
              options: { colspan: 5, align: 'center', fill: { color: C_WHITE }, color: C_SLATE_500 },
            },
          ],
        ] as pptxgen.TableRow[])),
  ];

  s8.addTable(s8BrandRows, {
    x: 6.85,
    y: 2.9,
    w: 5.7,
    colW: [1.9, 0.85, 0.9, 0.95, 1.1],
    fontFace: 'Calibri',
    fontSize: 9.5,
    border: { type: 'solid', pt: 0.75, color: C_BORDER },
    rowH: 0.44,
  });

  const safeSlug = scopeTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Semua_Area';
  const today = new Date().toISOString().slice(0, 10);
  await pptx.writeFile({ fileName: `Slide_Data_Aset_Toilet_${safeSlug}_${today}.pptx` });
}
