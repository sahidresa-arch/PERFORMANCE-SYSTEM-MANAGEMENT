export interface User {
  id: string;
  username: string;
  name: string;
  role: 'admin' | 'area_manager' | 'manager' | 'cleaner' | 'quality_control';
  outletId?: string; // If manager or cleaner, restricted to this outlet
  areaId?: string; // If area_manager, restricted to this area
  assignedAreas?: string[]; // Optional array of area IDs
  allowedMenuGroups?: string[]; // Optional whitelist of menu groups (e.g. ['inspection']); empty array = unrestricted
  class?: string;
  classMigratedV3?: boolean;
  password?: string;
  isActive?: boolean;
}

export interface Area {
  id: string;
  name: string;
  targetArea: number;
}

export interface Outlet {
  id: string;
  name: string;
  areaId: string;
  targetHead: number;
  umr?: number;
  class?: string;
  classMigratedV3?: boolean;
  address?: string;
  openingDate?: string; // YYYY-MM-DD (Tanggal Operasi / Opening)
  studios?: { name: string; capacity: number }[];
}

export interface ShowSaleInput {
  showNumber: number; // 1 to 5
  omsetCinema: number;
  omsetFnB: number;
  bill: number;
  penonton: number;
  updatedAt?: string;
  isFilled: boolean;
  isLocked?: boolean;
}

export interface DailySalesRecord {
  id: string;
  outletId: string;
  date: string; // YYYY-MM-DD
  shows: ShowSaleInput[];
  notes?: string;
  isMigrated?: boolean;
  updatedAt?: string;
}

export interface ComputedShowMetrics {
  omsetCinema: number;
  omsetFnB: number;
  totalOmset: number;
  bill: number;
  penonton: number;
  dayaSerap: number; // %
  head: number; // SPH (Rp)
  at: number; // Avg Transaksi (Rp)
  targetHead: number;
  achievement: number; // %
  selisih: number; // Rp
  gboPercent: number; // %
}

export interface BakingProduct {
  id: number;
  name: string;
  unit: string; // PCS, BTL, TPIS
  targetDefault: number;
}

export interface BakingSaleRecord {
  id: string;
  outletId: string;
  year: number;
  month: number; // 1 to 12
  dailySales: { [day: number]: { [productId: number]: number } };
  productTargets: { [productId: number]: number };
  updatedAt?: string;
}

export interface ToiletChecklist {
  bau: 'B' | 'K' | 'R' | '-' | '';
  lantai: 'B' | 'K' | 'R' | '-' | '';
  dinding: 'B' | 'K' | 'R' | '-' | '';
  pintu: 'B' | 'K' | 'R' | '-' | '';
  tSampah: 'B' | 'K' | 'R' | '-' | '';
  cermin: 'B' | 'K' | 'R' | '-' | '';
  closet: 'B' | 'K' | 'R' | '-' | '';
  urinoir: 'B' | 'K' | 'R' | '-' | '';
  tissu: 'B' | 'K' | 'R' | '-' | '';
  wastafel: 'B' | 'K' | 'R' | '-' | '';
  soap: 'B' | 'K' | 'R' | '-' | '';
  janitor: 'B' | 'K' | 'R' | '-' | '';
  lampu: 'B' | 'K' | 'R' | '-' | '';
  floorDrain: 'B' | 'K' | 'R' | '-' | '';
  calmatic: 'B' | 'K' | 'R' | '-' | '';
  calfresh: 'B' | 'K' | 'R' | '-' | '';
  gantungan?: 'B' | 'K' | 'R' | '-' | '';
  sticker?: 'B' | 'K' | 'R' | '-' | '';
  fhu?: 'B' | 'K' | 'R' | '-' | '';
  exhaust?: 'B' | 'K' | 'R' | '-' | '';
}

export type ToiletPhotoSlotKey = keyof ToiletChecklist | 'general';

export interface ToiletInspectionPhoto {
  fileId: string;
  url: string;
  thumbnailUrl: string;
  viewUrl?: string;
  capturedAt: string;
  fileName?: string;
}

export interface ToiletInspectionRecord {
  id: string;
  outletId: string;
  date: string;
  showNumber: number; // 1 to 5
  type: 'Pria' | 'Wanita';
  inspectorName: string;
  time: string;
  notes?: string;
  checklist: ToiletChecklist;
  photos?: Partial<Record<ToiletPhotoSlotKey, ToiletInspectionPhoto>>;
  status: 'Sudah Lapor' | 'Belum Lapor';
}

export interface ToiletAssetBrandEntry {
  id: string;
  brand: string;
  count: number;
  variant?: string; // e.g., 'JET WASHER' | 'ECO WASHER' for bidet
}

export interface ToiletAssetCategoryData {
  hasMultipleBrands: boolean;
  none?: boolean;
  items: ToiletAssetBrandEntry[];
}

export interface ToiletAssetSideData {
  closet: ToiletAssetCategoryData;
  urinoir: ToiletAssetCategoryData;
  wastafel: ToiletAssetCategoryData;
  kran?: ToiletAssetCategoryData;
  bidet?: ToiletAssetCategoryData;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ToiletAssetRecord {
  id: string; // normalized outletId
  outletId: string;
  pria?: ToiletAssetSideData;
  wanita?: ToiletAssetSideData;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ToiletDamageHistoryRecord {
  id: string;
  outletId: string;
  outletName?: string;
  toiletType: 'Pria' | 'Wanita';
  itemKey: keyof ToiletChecklist;
  itemLabel: string;
  assetCategory?: 'closet' | 'urinoir' | 'wastafel';
  brand?: string;
  status: 'OPEN' | 'FIXED';
  startDate: string; // YYYY-MM-DD
  startShow: number;
  reportedBy: string;
  lastDamagedDate: string; // YYYY-MM-DD
  lastDamagedShow: number;
  fixedDate?: string; // YYYY-MM-DD
  fixedShow?: number;
  fixedBy?: string;
  durationDays?: number;
  notes?: string;
  repairNote?: string;
  updatedAt: string;
}

export interface StudioOccupancyShow {
  studioName: string;
  capacity: number;
  shows: { [showNum: number]: number }; // penonton per show 1-6
  notes?: string;
}

export interface StudioOccupancyRecord {
  id: string;
  outletId: string;
  date: string;
  studios: StudioOccupancyShow[];
}

export interface MovieScreeningRecord {
  id: string;
  outletId: string;
  date: string;
  studioName: string;
  movieTitle: string;
  genre: 'Action' | 'Drama' | 'Horror' | 'Comedy' | 'Family' | 'Religion' | 'Animation' | 'Thriller' | 'Romance' | 'Sci-Fi' | 'Adventure' | 'Fantasy' | 'Biography';
  capacity: number;
  shows: { [showNum: number]: number }; // show 1-6 penonton
}

export interface SystemConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseConnected: boolean;
  egressFreeMode?: boolean;
  mistralApiKey: string;
  ocrProvider: 'gemini' | 'mistral';
  activeTheme: 'gold_dark' | 'fresh_light';
}

export interface OutletAdministrationRecord {
  id: string;
  outletId: string;
  month: string; // YYYY-MM
  cogs: number;
  adjustment: number;
  spoil: number;
  waste: number;
  usage: number;
  updatedAt?: string;
}

export interface BopoRecord {
  id: string;
  outletId: string; // 'ALL' or specific outlet id
  month: string; // YYYY-MM
  pendapatanTiket: number;
  pendapatanFnb: number;
  pendapatanLain: number;
  biayaGaji: number;
  biayaSewa: number;
  biayaUtilitas: number;
  biayaMarketing: number;
  biayaPemeliharaan: number;
  biayaLainnya: number;
  updatedAt?: string;
}

export interface Employee {
  id: string;
  nik: string;
  name: string;
  jabatan: string;
  divisi: 'Cinema' | 'F&B' | 'Kasir' | 'Teknisi' | 'Cleaning' | 'Admin' | 'Manager';
  outletId: string;
  gender: 'L' | 'P';
  tanggalLahir?: string; // YYYY-MM-DD
  statusKerja: 'Tetap' | 'Kontrak' | 'Freelance' | 'Probation' | 'Magang' | 'Resign' | 'Terminate';
  tanggalKontrak: string; // YYYY-MM-DD
  habisKontrak: string; // YYYY-MM-DD
  phone: string;
  photoUrl?: string;
}

export interface EmployeeKpiRecord {
  id: string;
  employeeId: string;
  month: string; // YYYY-MM
  score: number; // 0 - 100
  notes: string;
  gradedBy: string;
}

export interface LostAndFoundRecord {
  id: string;
  outletId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  location: string;
  showNumber?: number;
  category: 'Elektronik/HP' | 'Dompet/Dokumen' | 'Kunci' | 'Pakaian/Aksesoris' | 'Kacamata' | 'Lainnya';
  itemName: string;
  description: string;
  finderName: string;
  status: 'Tersimpan' | 'Dikembalikan' | 'Disposal';
  claimedBy?: string;
  claimedPhone?: string;
  claimedIdentity?: string;
  claimedDate?: string;
  notes?: string;
}

export interface WarehouseItem {
  id: string;
  outletId: string;
  code?: string; // Kode Barang (e.g., BRG-001)
  name: string;
  unit: string;
  initialStock: number; // Saldo Awal Gudang
  initialFloorStock?: number; // Saldo Awal Stock Harian Depan (Floor)
  minStock: number;
  category?: string;
  notes?: string;
  updatedAt?: string;
}

export interface StockTransaction {
  id: string;
  outletId: string;
  itemId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  location?: 'warehouse' | 'floor'; // 'warehouse' = Kartu Stock Gudang, 'floor' = Stock Harian Depan
  type: 'IN' | 'OUT';
  qty: number;
  referenceNo?: string;
  notes: string;
  createdBy: string;
  linkedTxId?: string; // Auto-transfer link between Gudang OUT and Floor IN
}

export interface StockOpnameItemResult {
  itemId: string;
  itemCode?: string;
  itemName: string;
  category?: string;
  unit: string;
  systemStock: number; // Total system (warehouse + floor)
  physicalStock: number; // Total physical (warehouse + floor)
  difference: number; // Total diff
  warehouseInitial?: number;
  warehouseIn?: number;
  warehouseOut?: number;
  warehouseSystemStock?: number;
  warehousePhysicalStock?: number;
  warehouseDiff?: number;
  floorInitial?: number;
  floorIn?: number;
  floorOut?: number;
  floorSystemStock?: number;
  floorPhysicalStock?: number;
  floorDiff?: number;
  reason?: string;
}

export interface StockOpnameHistory {
  id: string;
  outletId: string;
  periodMonth?: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  performedBy: string;
  items: StockOpnameItemResult[];
  notes?: string;
  autoAdjusted?: boolean;
}

export interface StockOpnameDraftEntry {
  warehousePhysical?: string;
  floorPhysical?: string;
  reason?: string;
}

export interface CashierShowSaleInput {
  showNumber: number; // 1 to 5
  omsetCinema: number;
  omsetFnB: number; // Total F&B (omsetOffline + omsetMolling)
  omsetOffline?: number;
  omsetMolling?: number;
  bill: number;
  penonton: number; // Auto-synced from Outlet DailySalesRecord
  updatedAt?: string;
  isFilled: boolean;
  isLocked?: boolean;
}

export interface CashierDailyPerformanceRecord {
  id: string; // `${outletId}_${cashierId}_${date}`
  outletId: string;
  cashierId: string;
  cashierName: string;
  cashierNik?: string;
  date: string; // YYYY-MM-DD
  shows: CashierShowSaleInput[];
  notes?: string;
  updatedAt?: string;
}

export interface CashierProductItem {
  id: string;
  name: string;
  unit: string; // PCS, CUP, BOX, COMBO, dll
  category?: string;
}

export interface CashierMonthlyProductRecord {
  id: string; // `${outletId}_${cashierId}_${year}_${month}`
  outletId: string;
  cashierId: string;
  cashierName: string;
  year: number;
  month: number; // 1 to 12
  items: CashierProductItem[];
  dailySales: { [day: number]: { [itemId: string]: number } };
  updatedAt?: string;
}

export interface DailySectionSalesRecord {
  id: string; // `${outletId}_${date}`
  outletId: string;
  date: string; // YYYY-MM-DD
  omsetCafeBox: number;
  cafeBoxCashierId?: string;
  cafeBoxCashierName?: string;
  omsetGerobak: number;
  omsetDelivery: number;
  omsetGofood: number;
  omsetGrabfood: number;
  omsetShopeefood: number;
  notes?: string;
  updatedAt?: string;
}

export type MaintenanceCategory =
  | 'kursi_studio'
  | 'karpet'
  | 'filter_fluux'
  | 'filter_sediment'
  | 'lampu_uv'
  | 'apar';

export interface CarpetAreaEntry {
  id: string;
  name: string;
  checked: boolean;
  areaSqm: number; // Luas dalam meter persegi (m²)
  isCustom?: boolean;
}

export interface AparUnitEntry {
  id: string;
  brand: string; // Merk APAR (misal: Servvo, Gunnebo, Yamato, Chubb)
  mediaType?: string; // Jenis media (ABC Powder, CO2, Foam, Clean Agent)
  location?: string; // Lokasi penempatan (Lobi, Ruang Projector, Server, Cafe, Studio)
  qty: number; // Jumlah tabung
  expDate?: string; // YYYY-MM-DD (Tanggal expired khusus baris ini)
}

export interface MaintenanceMonthEntry {
  date: string; // YYYY-MM-DD (Tanggal pencucian / pergantian / service APAR)
  quantity?: number; // Jumlah kursi / luas m² / titik / unit / tabung APAR
  aparBrand?: string; // Merk APAR (khusus kategori apar)
  aparUnits?: AparUnitEntry[]; // Rincian opsional jika outlet memiliki >1 merk/jenis APAR
  selectedStudios?: string[]; // Daftar nama studio yang diceklis (khusus kursi_studio)
  carpetAreas?: CarpetAreaEntry[]; // Rincian area karpet & luas m² (khusus karpet)
  customExpiryDate?: string; // YYYY-MM-DD (Tanggal expired / jadwal berikutnya)
  notes?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface MaintenanceScheduleRecord {
  id: string; // `${outletId}_${category}_${year}`
  outletId: string;
  category: MaintenanceCategory;
  year: number;
  months: { [month: number]: MaintenanceMonthEntry }; // 1 to 12
  keterangan?: string;
  updatedAt?: string;
}

export interface DailyQuoteRecord {
  id: string; // `${outletId}_${date}`
  outletId: string;
  outletName: string;
  date: string; // YYYY-MM-DD
  status: 'submitted' | 'skipped';
  quoteText: string;
  authorName: string;
  authorRole: string;
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export type IotRoomType = 'server' | 'projector' | 'studio' | 'lobby' | 'other';

export interface IotSensorDevice {
  id: string;
  outletId: string;
  deviceId: string; // Hardware identifier sent by ESP32, e.g. ESP32-TPS-SERVER-01
  roomName: string; // e.g. "Ruang Server", "Ruang Projector", "Studio 1", "Lobi Utama"
  roomType: IotRoomType;
  connectionType: 'wifi' | 'ethernet';
  sensorModel: string; // e.g. "ESP32 + SHT31"
  occupancyOverridePct?: number | null; // Optional test/manual override % for studio SOP check; null = auto from Rekap Okupansi
  notes?: string;
  lastTemperature?: number | null;
  lastHumidity?: number | null; // Monitored & displayed specifically for 'projector'
  lastSeenAt?: string | null;
  lastSource?: 'hardware' | 'simulation' | 'manual' | null;
  signalRssi?: number | null;
  updatedAt: string;
  deleted?: boolean;
}

export interface IotTelemetryReading {
  id: string;
  outletId: string;
  deviceId: string;
  roomName: string;
  roomType: IotRoomType;
  temperature: number;
  humidity?: number | null;
  source: 'hardware' | 'simulation' | 'manual';
  occupancyPct?: number | null;
  sopMinTemp: number;
  sopMaxTemp: number;
  isTempWithinSop: boolean;
  isHumidityWithinSop?: boolean | null;
  recordedAt: string;
}

