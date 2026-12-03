import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  User,
  WarehouseItem,
  StockTransaction,
  StockOpnameHistory,
  StockOpnameDraftEntry,
  StockOpnameItemResult,
} from '../../types';
import { StorageService } from '../../lib/storage';
import {
  Boxes,
  Store,
  ClipboardCheck,
  Plus,
  Search,
  Download,
  Upload,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  History,
  Edit2,
  Trash2,
  X,
  FileSpreadsheet,
  AlertTriangle,
  Save,
  RotateCcw,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface StockOpnameViewProps {
  currentUser: User | null;
  activeMenu: string;
  selectedDate: string;
  onDateChange: (date: string) => void;
  onNavigate: (menu: string) => void;
}

interface ComputedItemMetrics {
  item: WarehouseItem;
  // Warehouse monthly
  whOpening: number;
  whIn: number;
  whOut: number;
  whClosing: number;
  // Floor monthly
  flOpening: number;
  flIn: number;
  flOut: number;
  flClosing: number;
  // Floor daily (on selectedDate)
  flDayOpening: number;
  flDayIn: number;
  flDayOut: number;
  flDayClosing: number;
}

const DEFAULT_CATEGORIES = [
  'Kemasan Cafe',
  'Bahan Baku',
  'Minuman & Syrup',
  'Makanan & Snack',
  'Sanitasi',
  'ATK & Operasional',
  'Lainnya',
];

const DEFAULT_UNITS = ['Pcs', 'Pack', 'Box', 'Bag', 'Roll', 'Botol', 'Kanister', 'Gallon', 'Kg', 'Dus', 'Liter'];

function getMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const names = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  return `${names[m - 1] || m} ${y}`;
}

function getCurrentMonthString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getLastDayOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return new Date().toISOString().substring(0, 10);
  const last = new Date(y, m, 0);
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
}

export const StockOpnameView: React.FC<StockOpnameViewProps> = ({
  currentUser,
  activeMenu,
  selectedDate,
  onDateChange,
  onNavigate,
}) => {
  const areas = useMemo(() => StorageService.getAreas(), []);
  const allOutlets = useMemo(() => StorageService.getOutlets(), []);

  const isOutletLocked =
    (currentUser?.role === 'manager' || currentUser?.role === 'cleaner') && Boolean(currentUser?.outletId);

  const permittedAreas = useMemo(() => {
    if (currentUser?.role === 'area_manager') {
      const ids =
        currentUser.assignedAreas && currentUser.assignedAreas.length > 0
          ? currentUser.assignedAreas
          : currentUser.areaId
          ? [currentUser.areaId]
          : [];
      if (ids.length > 0) return areas.filter((a) => ids.includes(a.id));
    }
    return areas;
  }, [areas, currentUser]);

  const permittedOutlets = useMemo(() => {
    if (isOutletLocked && currentUser?.outletId) {
      return allOutlets.filter((o) => o.id === currentUser.outletId);
    }
    if (currentUser?.role === 'area_manager') {
      const areaIds = permittedAreas.map((a) => a.id);
      return allOutlets.filter((o) => areaIds.includes(o.areaId));
    }
    return allOutlets;
  }, [allOutlets, currentUser, isOutletLocked, permittedAreas]);

  const [selectedAreaId, setSelectedAreaId] = useState<string>('all');
  const [selectedOutletId, setSelectedOutletId] = useState<string>(() => {
    if (currentUser?.outletId) return currentUser.outletId;
    return permittedOutlets[0]?.id || 'the-park-sawangan-xxi';
  });
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    selectedDate ? selectedDate.substring(0, 7) : getCurrentMonthString()
  );

  // Keep selectedMonth aligned when selectedDate changes to another month on Daily Floor tab
  useEffect(() => {
    if (selectedDate && activeMenu === 'stock_daily_floor') {
      const m = selectedDate.substring(0, 7);
      if (m && m !== selectedMonth) {
        setSelectedMonth(m);
      }
    }
  }, [selectedDate, activeMenu]);

  const filteredOutlets = useMemo(() => {
    const list =
      selectedAreaId === 'all'
        ? permittedOutlets
        : permittedOutlets.filter((o) => o.areaId === selectedAreaId);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [permittedOutlets, selectedAreaId]);

  useEffect(() => {
    if (filteredOutlets.length > 0 && !filteredOutlets.some((o) => o.id === selectedOutletId)) {
      setSelectedOutletId(filteredOutlets[0].id);
    }
  }, [filteredOutlets, selectedOutletId]);

  const currentOutlet = useMemo(
    () => allOutlets.find((o) => o.id === selectedOutletId) || filteredOutlets[0],
    [allOutlets, filteredOutlets, selectedOutletId]
  );
  const currentArea = useMemo(
    () => areas.find((a) => a.id === currentOutlet?.areaId),
    [areas, currentOutlet]
  );

  // Storage states
  const [allItems, setAllItems] = useState<WarehouseItem[]>(() => StorageService.getWarehouseItems());
  const [allTxs, setAllTxs] = useState<StockTransaction[]>(() => StorageService.getStockTransactions());
  const [opnameHistory, setOpnameHistory] = useState<StockOpnameHistory[]>(() =>
    StorageService.getStockOpnameHistory()
  );
  const [drafts, setDrafts] = useState<Record<string, StockOpnameDraftEntry>>(() =>
    StorageService.getStockOpnameDraft(selectedOutletId, selectedMonth)
  );

  useEffect(() => {
    setDrafts(StorageService.getStockOpnameDraft(selectedOutletId, selectedMonth));
  }, [selectedOutletId, selectedMonth]);

  useEffect(() => {
    const handleSync = (e: any) => {
      const type = e?.detail?.type;
      if (
        !type ||
        type === 'warehouse-items' ||
        type === 'stock-transactions' ||
        type === 'stock-opname' ||
        type === 'stock-opname-drafts' ||
        type === 'all-reset'
      ) {
        setAllItems(StorageService.getWarehouseItems());
        setAllTxs(StorageService.getStockTransactions());
        setOpnameHistory(StorageService.getStockOpnameHistory());
        setDrafts(StorageService.getStockOpnameDraft(selectedOutletId, selectedMonth));
      }
    };
    window.addEventListener('cinema-xxi-storage-update', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('cinema-xxi-storage-update', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [selectedOutletId, selectedMonth]);

  // Filters & View Modes
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [opnameStatusFilter, setOpnameStatusFilter] = useState<'all' | 'unchecked' | 'matched' | 'diff'>('all');
  const [warehouseViewMode, setWarehouseViewMode] = useState<'card_by_date' | 'summary' | 'daily_log'>('card_by_date');
  const [floorViewMode, setFloorViewMode] = useState<'daily_table' | 'card_by_date' | 'daily_log'>('daily_table');
  const [selectedCardItemId, setSelectedCardItemId] = useState<string>('');
  const [logFilterDate, setLogFilterDate] = useState<string>('');
  const [toast, setToast] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  // Outlet-scoped items & transactions
  const outletItems = useMemo(
    () =>
      allItems
        .filter((i) => i.outletId === selectedOutletId)
        .sort((a, b) => (a.code || a.name).localeCompare(b.code || b.name)),
    [allItems, selectedOutletId]
  );

  // Keep selectedCardItemId synced to a valid item in current outlet
  useEffect(() => {
    if (outletItems.length === 0) {
      if (selectedCardItemId) setSelectedCardItemId('');
      return;
    }
    if (!selectedCardItemId || !outletItems.some((i) => i.id === selectedCardItemId)) {
      setSelectedCardItemId(outletItems[0].id);
    }
  }, [outletItems, selectedCardItemId]);

  const outletTxs = useMemo(
    () =>
      allTxs
        .filter((t) => t.outletId === selectedOutletId)
        .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)),
    [allTxs, selectedOutletId]
  );

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    outletItems.forEach((i) => {
      if (i.category) cats.add(i.category);
    });
    return Array.from(cats).sort();
  }, [outletItems]);

  // Core ledger calculations per item
  const computedMetricsMap = useMemo(() => {
    const map = new Map<string, ComputedItemMetrics>();
    const monthStart = `${selectedMonth}-01`;

    outletItems.forEach((item) => {
      const itemTxs = outletTxs.filter((t) => t.itemId === item.id);

      let whNetBefore = 0;
      let whIn = 0;
      let whOut = 0;

      let flNetBefore = 0;
      let flIn = 0;
      let flOut = 0;

      let flNetBeforeDay = 0;
      let flDayIn = 0;
      let flDayOut = 0;

      itemTxs.forEach((tx) => {
        const loc = tx.location || 'warehouse';
        const qty = Number(tx.qty) || 0;
        const signed = tx.type === 'IN' ? qty : -qty;

        if (loc === 'warehouse') {
          if (tx.date < monthStart) {
            whNetBefore += signed;
          } else if (tx.date.startsWith(selectedMonth)) {
            if (tx.type === 'IN') whIn += qty;
            else whOut += qty;
          }
        } else {
          if (tx.date < monthStart) {
            flNetBefore += signed;
          } else if (tx.date.startsWith(selectedMonth)) {
            if (tx.type === 'IN') flIn += qty;
            else flOut += qty;
          }

          if (tx.date < selectedDate) {
            flNetBeforeDay += signed;
          } else if (tx.date === selectedDate) {
            if (tx.type === 'IN') flDayIn += qty;
            else flDayOut += qty;
          }
        }
      });

      const whOpening = (Number(item.initialStock) || 0) + whNetBefore;
      const whClosing = whOpening + whIn - whOut;

      const flOpening = (Number(item.initialFloorStock) || 0) + flNetBefore;
      const flClosing = flOpening + flIn - flOut;

      const flDayOpening = (Number(item.initialFloorStock) || 0) + flNetBeforeDay;
      const flDayClosing = flDayOpening + flDayIn - flDayOut;

      map.set(item.id, {
        item,
        whOpening,
        whIn,
        whOut,
        whClosing,
        flOpening,
        flIn,
        flOut,
        flClosing,
        flDayOpening,
        flDayIn,
        flDayOut,
        flDayClosing,
      });
    });

    return map;
  }, [outletItems, outletTxs, selectedMonth, selectedDate]);

  const filteredItemMetrics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return outletItems
      .map((item) => computedMetricsMap.get(item.id)!)
      .filter((m) => {
        if (!m) return false;
        if (selectedCategory !== 'all' && (m.item.category || 'Lainnya') !== selectedCategory) {
          return false;
        }
        if (q) {
          const matchCode = (m.item.code || '').toLowerCase().includes(q);
          const matchName = m.item.name.toLowerCase().includes(q);
          const matchCat = (m.item.category || '').toLowerCase().includes(q);
          if (!matchCode && !matchName && !matchCat) return false;
        }
        if (activeMenu === 'stock_final_opname' && opnameStatusFilter !== 'all') {
          const d = drafts[m.item.id];
          const hasWh = d?.warehousePhysical !== undefined && d.warehousePhysical !== '';
          const hasFl = d?.floorPhysical !== undefined && d.floorPhysical !== '';
          const checked = hasWh && hasFl;
          if (opnameStatusFilter === 'unchecked') return !checked;
          if (!checked) return false;
          const whDiff = Number(d.warehousePhysical) - m.whClosing;
          const flDiff = Number(d.floorPhysical) - m.flClosing;
          const hasDiff = whDiff !== 0 || flDiff !== 0;
          if (opnameStatusFilter === 'matched') return !hasDiff;
          if (opnameStatusFilter === 'diff') return hasDiff;
        }
        return true;
      });
  }, [outletItems, computedMetricsMap, selectedCategory, searchQuery, activeMenu, opnameStatusFilter, drafts]);

  // =========================================================================
  // MODALS STATE: ADD/EDIT ITEM, STOCK TX, ITEM CARD HISTORY, SAVE OPNAME
  // =========================================================================
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<WarehouseItem | null>(null);
  const [itemCodeInput, setItemCodeInput] = useState('');
  const [itemNameInput, setItemNameInput] = useState('');
  const [itemCategoryInput, setItemCategoryInput] = useState('Kemasan Cafe');
  const [itemUnitInput, setItemUnitInput] = useState('Pcs');
  const [itemInitWhInput, setItemInitWhInput] = useState<string>('0');
  const [itemInitFlInput, setItemInitFlInput] = useState<string>('0');
  const [itemMinInput, setItemMinInput] = useState<string>('10');
  const [deletingItem, setDeletingItem] = useState<WarehouseItem | null>(null);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txLocation, setTxLocation] = useState<'warehouse' | 'floor'>('warehouse');
  const [txType, setTxType] = useState<'IN' | 'OUT'>('IN');
  const [txItemId, setTxItemId] = useState<string>('');
  const [txDate, setTxDate] = useState<string>(selectedDate);
  const [txQty, setTxQty] = useState<string>('');
  const [txRefNo, setTxRefNo] = useState<string>('');
  const [txNotes, setTxNotes] = useState<string>('');
  const [autoTransferToFloor, setAutoTransferToFloor] = useState<boolean>(true);

  const [cardItem, setCardItem] = useState<WarehouseItem | null>(null);
  const [cardTab, setCardTab] = useState<'warehouse' | 'floor'>('warehouse');

  const [saveOpnameModalOpen, setSaveOpnameModalOpen] = useState(false);
  const [opnameNotes, setOpnameNotes] = useState('');
  const [autoAdjustSystem, setAutoAdjustSystem] = useState(false);

  // Inline Quick Daily Floor Output Editor
  const [editingFloorRowId, setEditingFloorRowId] = useState<string | null>(null);
  const [quickFloorOutQty, setQuickFloorOutQty] = useState<string>('');
  const [quickFloorOutNote, setQuickFloorOutNote] = useState<string>('Terjual / Pemakaian Harian');

  const openAddItemModal = () => {
    setEditingItem(null);
    setItemCodeInput(`BRG-${String(outletItems.length + 1).padStart(3, '0')}`);
    setItemNameInput('');
    setItemCategoryInput('Kemasan Cafe');
    setItemUnitInput('Pcs');
    setItemInitWhInput('0');
    setItemInitFlInput('0');
    setItemMinInput('10');
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: WarehouseItem) => {
    setEditingItem(item);
    setItemCodeInput(item.code || '');
    setItemNameInput(item.name);
    setItemCategoryInput(item.category || 'Kemasan Cafe');
    setItemUnitInput(item.unit || 'Pcs');
    setItemInitWhInput(String(item.initialStock ?? 0));
    setItemInitFlInput(String(item.initialFloorStock ?? 0));
    setItemMinInput(String(item.minStock ?? 0));
    setItemModalOpen(true);
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemNameInput.trim()) return;
    const itemToSave: WarehouseItem = {
      id: editingItem?.id || `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      outletId: selectedOutletId,
      code: itemCodeInput.trim().toUpperCase(),
      name: itemNameInput.trim(),
      category: itemCategoryInput.trim() || 'Lainnya',
      unit: itemUnitInput.trim() || 'Pcs',
      initialStock: Number(itemInitWhInput) || 0,
      initialFloorStock: Number(itemInitFlInput) || 0,
      minStock: Number(itemMinInput) || 0,
      updatedAt: new Date().toISOString(),
    };
    const updated = StorageService.saveWarehouseItem(itemToSave);
    setAllItems(updated);
    setItemModalOpen(false);
    showToast(
      editingItem
        ? `Data barang "${itemToSave.code} - ${itemToSave.name}" berhasil diperbarui.`
        : `Barang baru "${itemToSave.code} - ${itemToSave.name}" berhasil ditambahkan.`
    );
  };

  const handleConfirmDeleteItem = () => {
    if (!deletingItem) return;
    const updated = StorageService.deleteWarehouseItem(deletingItem.id);
    setAllItems(updated);
    setDeletingItem(null);
    showToast(`Barang "${deletingItem.name}" telah dihapus.`);
  };

  const openTxModal = (
    location: 'warehouse' | 'floor',
    type: 'IN' | 'OUT',
    presetItemId?: string,
    presetDate?: string
  ) => {
    setTxLocation(location);
    setTxType(type);
    setTxItemId(presetItemId || selectedCardItemId || outletItems[0]?.id || '');
    const defaultWhDate = `${selectedMonth}-${new Date().toISOString().substring(8, 10)}`;
    setTxDate(presetDate || (location === 'floor' ? selectedDate : defaultWhDate));
    setTxQty('');
    setTxRefNo('');
    setTxNotes(
      location === 'warehouse'
        ? type === 'IN'
          ? 'Terima barang masuk ke gudang'
          : 'Keluar barang ke Stock Harian Depan (Floor)'
        : type === 'IN'
        ? 'Tambah persediaan depan'
        : 'Terjual / Pemakaian operasional depan'
    );
    setAutoTransferToFloor(location === 'warehouse' && type === 'OUT');
    setTxModalOpen(true);
  };

  const handleSaveTx = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(txQty);
    if (!txItemId || !qtyNum || qtyNum <= 0) return;

    const nowTime = new Date().toTimeString().substring(0, 5);
    const mainId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const author = currentUser?.name || currentUser?.username || 'Staff XXI';

    const batch: StockTransaction[] = [];
    if (txLocation === 'warehouse' && txType === 'OUT' && autoTransferToFloor) {
      const floorTxId = `tx_${Date.now() + 1}_${Math.random().toString(36).slice(2, 6)}`;
      batch.push({
        id: mainId,
        outletId: selectedOutletId,
        itemId: txItemId,
        date: txDate,
        time: nowTime,
        location: 'warehouse',
        type: 'OUT',
        qty: qtyNum,
        referenceNo: txRefNo.trim() || undefined,
        notes: txNotes.trim() || 'Keluar ke Stock Harian Depan',
        createdBy: author,
        linkedTxId: floorTxId,
      });
      batch.push({
        id: floorTxId,
        outletId: selectedOutletId,
        itemId: txItemId,
        date: txDate,
        time: nowTime,
        location: 'floor',
        type: 'IN',
        qty: qtyNum,
        referenceNo: txRefNo.trim() || undefined,
        notes: `Terima dari Gudang${txNotes.trim() ? ` (${txNotes.trim()})` : ''}`,
        createdBy: author,
        linkedTxId: mainId,
      });
    } else {
      batch.push({
        id: mainId,
        outletId: selectedOutletId,
        itemId: txItemId,
        date: txDate,
        time: nowTime,
        location: txLocation,
        type: txType,
        qty: qtyNum,
        referenceNo: txRefNo.trim() || undefined,
        notes: txNotes.trim() || (txType === 'IN' ? 'Stok Masuk' : 'Stok Keluar'),
        createdBy: author,
      });
    }

    const updated = StorageService.saveStockTransactionsBatch(batch);
    setAllTxs(updated);
    setTxModalOpen(false);
    const targetItem = outletItems.find((i) => i.id === txItemId);
    showToast(
      txLocation === 'warehouse' && txType === 'OUT' && autoTransferToFloor
        ? `Tercatat OUT Gudang (${qtyNum} ${targetItem?.unit || ''}) & otomatis masuk ke Stock Harian Depan.`
        : `Mutasi ${txType} (${qtyNum} ${targetItem?.unit || ''}) berhasil disimpan.`
    );
  };

  const handleSaveQuickFloorOut = (item: WarehouseItem) => {
    const qtyNum = Number(quickFloorOutQty);
    if (!qtyNum || qtyNum <= 0) return;
    const nowTime = new Date().toTimeString().substring(0, 5);
    const tx: StockTransaction = {
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      outletId: selectedOutletId,
      itemId: item.id,
      date: selectedDate,
      time: nowTime,
      location: 'floor',
      type: 'OUT',
      qty: qtyNum,
      notes: quickFloorOutNote.trim() || 'Terjual / Pemakaian Harian',
      createdBy: currentUser?.name || currentUser?.username || 'Staff XXI',
    };
    const updated = StorageService.saveStockTransaction(tx);
    setAllTxs(updated);
    setEditingFloorRowId(null);
    setQuickFloorOutQty('');
    showToast(`Pengurangan Stock Depan (${qtyNum} ${item.unit}) untuk ${item.name} tercatat.`);
  };

  const handleDeleteTx = (txId: string) => {
    const updated = StorageService.deleteStockTransaction(txId);
    setAllTxs(updated);
    showToast('Transaksi mutasi stok dihapus.');
  };

  // =========================================================================
  // IMPORT MASTER BARANG EXCEL & DOWNLOAD TEMPLATE
  // =========================================================================
  const handleDownloadImportTemplate = () => {
    const templateRows = [
      {
        'KODE BARANG': 'KMS-001',
        'NAMA BARANG': 'Popcorn Bucket 46oz XXI',
        'KATEGORI': 'Kemasan Cafe',
        'SATUAN': 'Pcs',
        'SALDO AWAL GUDANG': 500,
        'SALDO AWAL DEPAN': 40,
        'MIN STOCK': 100,
      },
      {
        'KODE BARANG': 'BHN-001',
        'NAMA BARANG': 'Jagung Popcorn Kernel 25kg',
        'KATEGORI': 'Bahan Baku',
        'SATUAN': 'Bag',
        'SALDO AWAL GUDANG': 15,
        'SALDO AWAL DEPAN': 2,
        'MIN STOCK': 3,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateRows);
    ws['!cols'] = [
      { wch: 16 },
      { wch: 36 },
      { wch: 20 },
      { wch: 12 },
      { wch: 20 },
      { wch: 20 },
      { wch: 14 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Barang');
    XLSX.writeFile(wb, 'Template_Import_Master_Barang_XXI.xlsx');
    showToast('Template Excel Master Barang berhasil diunduh.');
  };

  const handleImportExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet, { defval: '' });

      const parsedItems: WarehouseItem[] = [];
      rows.forEach((row, idx) => {
        const norm: Record<string, any> = {};
        Object.keys(row).forEach((k) => {
          norm[k.toLowerCase().trim()] = row[k];
        });

        const code = String(
          norm['kode barang'] ?? norm['kode'] ?? norm['sku'] ?? norm['code'] ?? ''
        ).trim();
        const name = String(
          norm['nama barang'] ?? norm['nama'] ?? norm['item'] ?? norm['name'] ?? ''
        ).trim();
        if (!name) return;

        const category = String(norm['kategori'] ?? norm['category'] ?? 'Lainnya').trim() || 'Lainnya';
        const unit = String(norm['satuan'] ?? norm['unit'] ?? norm['uom'] ?? 'Pcs').trim() || 'Pcs';
        const initialStock =
          Number(
            norm['saldo awal gudang'] ??
              norm['stock gudang'] ??
              norm['stok gudang'] ??
              norm['saldo awal'] ??
              0
          ) || 0;
        const initialFloorStock =
          Number(
            norm['saldo awal depan'] ??
              norm['stock depan'] ??
              norm['stok depan'] ??
              norm['stock floor'] ??
              0
          ) || 0;
        const minStock = Number(norm['min stock'] ?? norm['stok minimum'] ?? 5) || 0;

        parsedItems.push({
          id: `wh_imp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          outletId: selectedOutletId,
          code: code || `BRG-${String(outletItems.length + parsedItems.length + 1).padStart(3, '0')}`,
          name,
          category,
          unit,
          initialStock,
          initialFloorStock,
          minStock,
          updatedAt: new Date().toISOString(),
        });
      });

      if (parsedItems.length === 0) {
        showToast('Tidak ditemukan baris valid dengan kolom Nama Barang di file Excel tersebut.');
      } else {
        const updated = StorageService.bulkSaveWarehouseItems(parsedItems);
        setAllItems(updated);
        showToast(`${parsedItems.length} barang berhasil diimport ke ${currentOutlet?.name || 'outlet'}.`);
      }
    } catch {
      showToast('Gagal membaca file Excel. Pastikan format .xlsx/.xls/.csv valid.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // =========================================================================
  // STOCK OPNAME DRAFT HANDLERS
  // =========================================================================
  const updateDraftField = (
    itemId: string,
    field: keyof StockOpnameDraftEntry,
    value: string
  ) => {
    setDrafts((prev) => {
      const next: Record<string, StockOpnameDraftEntry> = {
        ...prev,
        [itemId]: {
          ...prev[itemId],
          [field]: value,
        },
      };
      StorageService.saveStockOpnameDraft(selectedOutletId, selectedMonth, next);
      return next;
    });
  };

  const handleMatchAllWithSystem = () => {
    const next: Record<string, StockOpnameDraftEntry> = { ...drafts };
    outletItems.forEach((item) => {
      const m = computedMetricsMap.get(item.id);
      if (!m) return;
      const existing = next[item.id] || {};
      next[item.id] = {
        warehousePhysical:
          existing.warehousePhysical !== undefined && existing.warehousePhysical !== ''
            ? existing.warehousePhysical
            : String(m.whClosing),
        floorPhysical:
          existing.floorPhysical !== undefined && existing.floorPhysical !== ''
            ? existing.floorPhysical
            : String(m.flClosing),
        reason: existing.reason || '',
      };
    });
    setDrafts(next);
    StorageService.saveStockOpnameDraft(selectedOutletId, selectedMonth, next);
    showToast('Seluruh baris yang belum diisi telah dicocokkan dengan saldo sistem.');
  };

  const handleMatchSingleRow = (m: ComputedItemMetrics) => {
    const next: Record<string, StockOpnameDraftEntry> = {
      ...drafts,
      [m.item.id]: {
        warehousePhysical: String(m.whClosing),
        floorPhysical: String(m.flClosing),
        reason: drafts[m.item.id]?.reason || '',
      },
    };
    setDrafts(next);
    StorageService.saveStockOpnameDraft(selectedOutletId, selectedMonth, next);
  };

  const handleResetDrafts = () => {
    setDrafts({});
    StorageService.saveStockOpnameDraft(selectedOutletId, selectedMonth, {});
    showToast('Input angka fisik opname bulan ini dibersihkan.');
  };

  // =========================================================================
  // EXPORTS: GUDANG, HARIAN DEPAN, LEMBAR CEK FISIK, & LAPORAN PUSAT
  // =========================================================================
  const handleExportWarehouseExcel = () => {
    if (filteredItemMetrics.length === 0) {
      showToast('Belum ada data barang untuk diexport.');
      return;
    }
    const rows = filteredItemMetrics.map((m, idx) => ({
      NO: idx + 1,
      'KODE BARANG': m.item.code || '-',
      'NAMA BARANG': m.item.name,
      KATEGORI: m.item.category || '-',
      SATUAN: m.item.unit,
      'SALDO AWAL GUDANG': m.whOpening,
      'MASUK (IN)': m.whIn,
      'KELUAR (OUT)': m.whOut,
      'SALDO AKHIR GUDANG': m.whClosing,
      'MIN STOCK': m.item.minStock,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 36 },
      { wch: 18 },
      { wch: 10 },
      { wch: 18 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kartu Stock Gudang');
    const safeOutlet = (currentOutlet?.name || selectedOutletId).replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Kartu_Stock_Gudang_${safeOutlet}_${selectedMonth}.xlsx`);
    showToast('Excel Kartu Stock Gudang berhasil diunduh.');
  };

  const handleExportFloorExcel = () => {
    if (filteredItemMetrics.length === 0) {
      showToast('Belum ada data barang untuk diexport.');
      return;
    }
    const rows = filteredItemMetrics.map((m, idx) => ({
      NO: idx + 1,
      'KODE BARANG': m.item.code || '-',
      'NAMA BARANG': m.item.name,
      KATEGORI: m.item.category || '-',
      SATUAN: m.item.unit,
      'AWAL HARIAN DEPAN': m.flDayOpening,
      'TERIMA DARI GUDANG (IN)': m.flDayIn,
      'TERJUAL / KELUAR (OUT)': m.flDayOut,
      'SISA DEPAN HARI INI': m.flDayClosing,
      'TOTAL IN BULAN INI': m.flIn,
      'TOTAL OUT BULAN INI': m.flOut,
      'SALDO AKHIR BULAN DEPAN': m.flClosing,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 36 },
      { wch: 18 },
      { wch: 10 },
      { wch: 18 },
      { wch: 22 },
      { wch: 22 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Stock Harian Depan');
    const safeOutlet = (currentOutlet?.name || selectedOutletId).replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Stock_Harian_Depan_${safeOutlet}_${selectedDate}.xlsx`);
    showToast('Excel Stock Harian Depan berhasil diunduh.');
  };

  const shiftDateStr = (dateStr: string, deltaDays: number): string => {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const dt = new Date(y, m - 1, d + deltaDays);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };

  const buildDailyStockCardRows = (itemId: string, location: 'warehouse' | 'floor') => {
    const item = outletItems.find((i) => i.id === itemId);
    const metrics = item ? computedMetricsMap.get(item.id) : undefined;
    const [y, m] = selectedMonth.split('-').map(Number);
    if (!item || !metrics || !y || !m) {
      return { item: undefined, monthOpening: 0, totalIn: 0, totalOut: 0, monthClosing: 0, rows: [] as any[] };
    }

    const daysInMonth = new Date(y, m, 0).getDate();
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthOpening = location === 'warehouse' ? metrics.whOpening : metrics.flOpening;
    let running = monthOpening;
    let totalIn = 0;
    let totalOut = 0;

    const itemMonthTxs = outletTxs.filter(
      (t) =>
        t.itemId === item.id &&
        (t.location || 'warehouse') === location &&
        t.date.startsWith(selectedMonth)
    );

    const rows = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      const dow = dayNames[new Date(y, m - 1, day).getDay()];
      const dayLabel = `${String(day).padStart(2, '0')} ${monthNamesShort[m - 1] || m} · ${dow}`;
      const dayTxs = itemMonthTxs
        .filter((t) => t.date === dateStr)
        .sort((a, b) => a.time.localeCompare(b.time));

      const dayOpening = running;
      let inQty = 0;
      let outQty = 0;
      dayTxs.forEach((t) => {
        const q = Number(t.qty) || 0;
        if (t.type === 'IN') inQty += q;
        else outQty += q;
      });
      const dayClosing = dayOpening + inQty - outQty;
      running = dayClosing;
      totalIn += inQty;
      totalOut += outQty;

      return {
        day,
        dateStr,
        dayLabel,
        opening: dayOpening,
        inQty,
        outQty,
        closing: dayClosing,
        txs: dayTxs,
      };
    });

    return { item, monthOpening, totalIn, totalOut, monthClosing: running, rows };
  };

  const handleExportDailyCardExcel = (location: 'warehouse' | 'floor') => {
    const card = buildDailyStockCardRows(selectedCardItemId, location);
    if (!card.item) {
      showToast('Pilih barang terlebih dahulu.');
      return;
    }
    const headerRows: any[][] = [
      [
        location === 'warehouse'
          ? 'KARTU STOCK GUDANG PERTANGGAL (1-31) - CINEMA XXI'
          : 'KARTU STOCK HARIAN DEPAN PERTANGGAL (1-31) - CINEMA XXI',
      ],
      [`Outlet: ${currentOutlet?.name || '-'}`, '', `Periode: ${getMonthLabel(selectedMonth)}`],
      [
        `Kode Barang: ${card.item.code || '-'}`,
        '',
        `Nama Barang: ${card.item.name}`,
        '',
        `Satuan: ${card.item.unit}`,
      ],
      [],
      ['TANGGAL', 'HARI', 'SALDO AWAL', 'MASUK (IN)', 'KELUAR (OUT)', 'SALDO AKHIR', 'NO. SJ / KETERANGAN'],
    ];

    card.rows.forEach((r) => {
      const notesText = r.txs
        .map((t: StockTransaction) => `${t.type === 'IN' ? '+' : '-'}${t.qty}${t.referenceNo ? ` [${t.referenceNo}]` : ''} ${t.notes}`)
        .join(' | ');
      headerRows.push([
        r.dateStr,
        r.dayLabel.split(' · ')[1] || '',
        r.opening,
        r.inQty,
        r.outQty,
        r.closing,
        notesText,
      ]);
    });

    headerRows.push([
      'TOTAL BULAN INI',
      '',
      card.monthOpening,
      card.totalIn,
      card.totalOut,
      card.monthClosing,
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(headerRows);
    ws['!cols'] = [
      { wch: 14 },
      { wch: 8 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 48 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kartu Stock 1-31');
    const safeCode = (card.item.code || card.item.name).replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(
      wb,
      `Kartu_Stock_${location === 'warehouse' ? 'Gudang' : 'Depan'}_${safeCode}_${selectedMonth}.xlsx`
    );
    showToast('Excel Kartu Stock Pertanggal (1–31) berhasil diunduh.');
  };

  const handleDownloadPhysicalCheckSheet = () => {
    if (outletItems.length === 0) {
      showToast('Tambahkan atau import daftar barang terlebih dahulu.');
      return;
    }
    const headerRows: any[][] = [
      ['LEMBAR KERJA STOCK OPNAME FISIK (GUDANG & DEPAN) - CINEMA XXI'],
      [`Outlet: ${currentOutlet?.name || '-'}`, '', `Area: ${currentArea?.name || '-'}`, '', `Periode: ${getMonthLabel(selectedMonth)}`],
      [`Dicetak Oleh: ${currentUser?.name || '-'}`, '', `Tanggal Cetak: ${new Date().toLocaleDateString('id-ID')}`],
      [],
      [
        'NO',
        'KODE BARANG',
        'NAMA BARANG',
        'KATEGORI',
        'SATUAN',
        'SISTEM GUDANG',
        'FISIK GUDANG (ISI)',
        'SISTEM DEPAN (FLOOR)',
        'FISIK DEPAN (ISI)',
        'KETERANGAN / SELISIH',
      ],
    ];

    outletItems.forEach((item, idx) => {
      const m = computedMetricsMap.get(item.id);
      if (!m) return;
      headerRows.push([
        idx + 1,
        item.code || '-',
        item.name,
        item.category || '-',
        item.unit,
        m.whClosing,
        '',
        m.flClosing,
        '',
        '',
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(headerRows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 36 },
      { wch: 18 },
      { wch: 10 },
      { wch: 15 },
      { wch: 18 },
      { wch: 20 },
      { wch: 18 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Lembar Cek Fisik');
    const safeOutlet = (currentOutlet?.name || selectedOutletId).replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Lembar_Cek_Fisik_Opname_${safeOutlet}_${selectedMonth}.xlsx`);
    showToast('Lembar Cek Fisik (Excel siap cetak) berhasil diunduh.');
  };

  const handleExportFinalCenterReport = (historyRecord?: StockOpnameHistory) => {
    const safeOutlet = (currentOutlet?.name || selectedOutletId).replace(/[^a-zA-Z0-9]/g, '_');
    const periodLabel = historyRecord?.periodMonth || selectedMonth;

    const headerRows: any[][] = [
      ['LAPORAN STOCK OPNAME AKHIR BULAN (KIRIM PUSAT) - CINEMA XXI'],
      [
        `Outlet: ${currentOutlet?.name || '-'}`,
        '',
        `Area: ${currentArea?.name || '-'}`,
        '',
        `Periode: ${getMonthLabel(periodLabel)}`,
      ],
      [
        `Pemeriksa: ${historyRecord?.performedBy || currentUser?.name || '-'}`,
        '',
        `Tanggal Laporan: ${historyRecord?.date || new Date().toISOString().substring(0, 10)}`,
      ],
      [],
      [
        'NO',
        'KODE BARANG',
        'NAMA BARANG',
        'KATEGORI',
        'SATUAN',
        'AWAL GUDANG',
        'IN GUDANG',
        'OUT GUDANG',
        'SISTEM AKHIR GUDANG',
        'FISIK GUDANG',
        'SELISIH GUDANG',
        'AWAL DEPAN',
        'IN DEPAN',
        'OUT DEPAN',
        'SISTEM AKHIR DEPAN',
        'FISIK DEPAN',
        'SELISIH DEPAN',
        'TOTAL AKHIR SISTEM',
        'TOTAL AKHIR FISIK',
        'TOTAL SELISIH',
        'KETERANGAN',
      ],
    ];

    const sourceItems: StockOpnameItemResult[] = historyRecord
      ? historyRecord.items
      : outletItems.map((item) => {
          const m = computedMetricsMap.get(item.id)!;
          const d = drafts[item.id] || {};
          const whPhys =
            d.warehousePhysical !== undefined && d.warehousePhysical !== ''
              ? Number(d.warehousePhysical)
              : m.whClosing;
          const flPhys =
            d.floorPhysical !== undefined && d.floorPhysical !== ''
              ? Number(d.floorPhysical)
              : m.flClosing;
          const whDiff = whPhys - m.whClosing;
          const flDiff = flPhys - m.flClosing;
          return {
            itemId: item.id,
            itemCode: item.code || '-',
            itemName: item.name,
            category: item.category || '-',
            unit: item.unit,
            warehouseInitial: m.whOpening,
            warehouseIn: m.whIn,
            warehouseOut: m.whOut,
            warehouseSystemStock: m.whClosing,
            warehousePhysicalStock: whPhys,
            warehouseDiff: whDiff,
            floorInitial: m.flOpening,
            floorIn: m.flIn,
            floorOut: m.flOut,
            floorSystemStock: m.flClosing,
            floorPhysicalStock: flPhys,
            floorDiff: flDiff,
            systemStock: m.whClosing + m.flClosing,
            physicalStock: whPhys + flPhys,
            difference: whDiff + flDiff,
            reason: d.reason || '',
          };
        });

    if (sourceItems.length === 0) {
      showToast('Belum ada data barang untuk diexport.');
      return;
    }

    sourceItems.forEach((it, idx) => {
      headerRows.push([
        idx + 1,
        it.itemCode || '-',
        it.itemName,
        it.category || '-',
        it.unit,
        it.warehouseInitial ?? 0,
        it.warehouseIn ?? 0,
        it.warehouseOut ?? 0,
        it.warehouseSystemStock ?? 0,
        it.warehousePhysicalStock ?? 0,
        it.warehouseDiff ?? 0,
        it.floorInitial ?? 0,
        it.floorIn ?? 0,
        it.floorOut ?? 0,
        it.floorSystemStock ?? 0,
        it.floorPhysicalStock ?? 0,
        it.floorDiff ?? 0,
        it.systemStock,
        it.physicalStock,
        it.difference,
        it.reason || '',
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(headerRows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 32 },
      { wch: 16 },
      { wch: 9 },
      { wch: 13 },
      { wch: 11 },
      { wch: 11 },
      { wch: 18 },
      { wch: 13 },
      { wch: 14 },
      { wch: 12 },
      { wch: 11 },
      { wch: 11 },
      { wch: 18 },
      { wch: 13 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 13 },
      { wch: 26 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan Pusat');
    XLSX.writeFile(wb, `Laporan_Stock_Opname_Pusat_${safeOutlet}_${periodLabel}.xlsx`);
    showToast('Excel Laporan Stock Akhir siap kirim ke pusat berhasil diunduh.');
  };

  // Save final opname snapshot
  const handleConfirmSaveOpname = () => {
    const now = new Date();
    const results: StockOpnameItemResult[] = outletItems.map((item) => {
      const m = computedMetricsMap.get(item.id)!;
      const d = drafts[item.id] || {};
      const whPhys =
        d.warehousePhysical !== undefined && d.warehousePhysical !== ''
          ? Number(d.warehousePhysical)
          : m.whClosing;
      const flPhys =
        d.floorPhysical !== undefined && d.floorPhysical !== ''
          ? Number(d.floorPhysical)
          : m.flClosing;
      const whDiff = whPhys - m.whClosing;
      const flDiff = flPhys - m.flClosing;
      return {
        itemId: item.id,
        itemCode: item.code || '-',
        itemName: item.name,
        category: item.category || '-',
        unit: item.unit,
        warehouseInitial: m.whOpening,
        warehouseIn: m.whIn,
        warehouseOut: m.whOut,
        warehouseSystemStock: m.whClosing,
        warehousePhysicalStock: whPhys,
        warehouseDiff: whDiff,
        floorInitial: m.flOpening,
        floorIn: m.flIn,
        floorOut: m.flOut,
        floorSystemStock: m.flClosing,
        floorPhysicalStock: flPhys,
        floorDiff: flDiff,
        systemStock: m.whClosing + m.flClosing,
        physicalStock: whPhys + flPhys,
        difference: whDiff + flDiff,
        reason: d.reason || '',
      };
    });

    if (autoAdjustSystem) {
      const adjustDate = getLastDayOfMonth(selectedMonth);
      const adjustTime = now.toTimeString().substring(0, 5);
      const author = currentUser?.name || currentUser?.username || 'Staff XXI';
      const adjBatch: StockTransaction[] = [];

      results.forEach((r, idx) => {
        if (r.warehouseDiff && r.warehouseDiff !== 0) {
          adjBatch.push({
            id: `tx_adj_wh_${Date.now()}_${idx}`,
            outletId: selectedOutletId,
            itemId: r.itemId,
            date: adjustDate,
            time: adjustTime,
            location: 'warehouse',
            type: r.warehouseDiff > 0 ? 'IN' : 'OUT',
            qty: Math.abs(r.warehouseDiff),
            notes: `Penyesuaian Stock Opname ${getMonthLabel(selectedMonth)}${r.reason ? ` (${r.reason})` : ''}`,
            createdBy: author,
          });
        }
        if (r.floorDiff && r.floorDiff !== 0) {
          adjBatch.push({
            id: `tx_adj_fl_${Date.now()}_${idx}`,
            outletId: selectedOutletId,
            itemId: r.itemId,
            date: adjustDate,
            time: adjustTime,
            location: 'floor',
            type: r.floorDiff > 0 ? 'IN' : 'OUT',
            qty: Math.abs(r.floorDiff),
            notes: `Penyesuaian Opname Depan ${getMonthLabel(selectedMonth)}${r.reason ? ` (${r.reason})` : ''}`,
            createdBy: author,
          });
        }
      });

      if (adjBatch.length > 0) {
        const updatedTxs = StorageService.saveStockTransactionsBatch(adjBatch);
        setAllTxs(updatedTxs);
      }
    }

    const historyEntry: StockOpnameHistory = {
      id: `opn_${Date.now()}`,
      outletId: selectedOutletId,
      periodMonth: selectedMonth,
      date: now.toISOString().substring(0, 10),
      time: now.toTimeString().substring(0, 5),
      performedBy: currentUser?.name || currentUser?.username || 'Staff XXI',
      items: results,
      notes: opnameNotes.trim() || `Stock Opname ${getMonthLabel(selectedMonth)}`,
      autoAdjusted: autoAdjustSystem,
    };

    const updatedHist = StorageService.saveStockOpnameHistory(historyEntry);
    setOpnameHistory(updatedHist);
    setSaveOpnameModalOpen(false);
    setOpnameNotes('');
    showToast(
      autoAdjustSystem
        ? 'Hasil Stock Opname tersimpan & saldo sistem otomatis disesuaikan ke fisik.'
        : 'Hasil Stock Opname akhir bulan berhasil disimpan ke arsip.'
    );
  };

  // Summary KPIs
  const summaryStats = useMemo(() => {
    let totalItems = outletItems.length;
    let totalWhClosing = 0;
    let totalFlClosing = 0;
    let lowStockCount = 0;
    let checkedCount = 0;
    let diffCount = 0;

    outletItems.forEach((item) => {
      const m = computedMetricsMap.get(item.id);
      if (!m) return;
      totalWhClosing += m.whClosing;
      totalFlClosing += m.flClosing;
      if (m.whClosing <= (item.minStock || 0)) lowStockCount += 1;

      const d = drafts[item.id];
      if (d?.warehousePhysical !== undefined && d.warehousePhysical !== '' && d?.floorPhysical !== undefined && d.floorPhysical !== '') {
        checkedCount += 1;
        const whDiff = Number(d.warehousePhysical) - m.whClosing;
        const flDiff = Number(d.floorPhysical) - m.flClosing;
        if (whDiff !== 0 || flDiff !== 0) diffCount += 1;
      }
    });

    return {
      totalItems,
      totalWhClosing,
      totalFlClosing,
      lowStockCount,
      checkedCount,
      diffCount,
    };
  }, [outletItems, computedMetricsMap, drafts]);

  const outletOpnameHistory = useMemo(
    () => opnameHistory.filter((h) => h.outletId === selectedOutletId),
    [opnameHistory, selectedOutletId]
  );

  const cardTransactions = useMemo(() => {
    if (!cardItem) return [];
    const list = outletTxs
      .filter(
        (t) =>
          t.itemId === cardItem.id &&
          (t.location || 'warehouse') === cardTab &&
          t.date.startsWith(selectedMonth)
      )
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

    const metrics = computedMetricsMap.get(cardItem.id);
    let running = cardTab === 'warehouse' ? metrics?.whOpening ?? 0 : metrics?.flOpening ?? 0;

    return list.map((t) => {
      const qty = Number(t.qty) || 0;
      running = t.type === 'IN' ? running + qty : running - qty;
      return { ...t, runningBalance: running };
    });
  }, [cardItem, cardTab, outletTxs, selectedMonth, computedMetricsMap]);

  return (
    <div className="space-y-4">
      {/* Hidden Printable Worksheet for window.print() */}
      <div className="hidden print:block p-4 text-black bg-white">
        <h1 className="text-lg font-bold uppercase">
          Lembar Kerja Stock Opname Fisik (Gudang &amp; Depan) — Cinema XXI
        </h1>
        <p className="text-xs mb-3">
          Outlet: {currentOutlet?.name || '-'} · Area: {currentArea?.name || '-'} · Periode:{' '}
          {getMonthLabel(selectedMonth)}
        </p>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className="border border-slate-400 px-2 py-1 text-left">No</th>
              <th className="border border-slate-400 px-2 py-1 text-left">Kode</th>
              <th className="border border-slate-400 px-2 py-1 text-left">Nama Barang</th>
              <th className="border border-slate-400 px-2 py-1 text-left">Satuan</th>
              <th className="border border-slate-400 px-2 py-1 text-right">Sistem Gudang</th>
              <th className="border border-slate-400 px-2 py-1 text-right">Fisik Gudang</th>
              <th className="border border-slate-400 px-2 py-1 text-right">Sistem Depan</th>
              <th className="border border-slate-400 px-2 py-1 text-right">Fisik Depan</th>
              <th className="border border-slate-400 px-2 py-1 text-left">Catatan</th>
            </tr>
          </thead>
          <tbody>
            {outletItems.map((item, idx) => {
              const m = computedMetricsMap.get(item.id);
              return (
                <tr key={item.id}>
                  <td className="border border-slate-400 px-2 py-1">{idx + 1}</td>
                  <td className="border border-slate-400 px-2 py-1 font-mono">{item.code || '-'}</td>
                  <td className="border border-slate-400 px-2 py-1">{item.name}</td>
                  <td className="border border-slate-400 px-2 py-1">{item.unit}</td>
                  <td className="border border-slate-400 px-2 py-1 text-right">{m?.whClosing ?? 0}</td>
                  <td className="border border-slate-400 px-2 py-1 h-7"></td>
                  <td className="border border-slate-400 px-2 py-1 text-right">{m?.flClosing ?? 0}</td>
                  <td className="border border-slate-400 px-2 py-1 h-7"></td>
                  <td className="border border-slate-400 px-2 py-1"></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Screen UI */}
      <div className="space-y-4 print:hidden">
        {/* Top Header & Sub-Menu Tabs */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                Stock &amp; Opname Persediaan
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {currentOutlet?.name || 'Outlet XXI'} · {currentArea?.name || 'Area XXI'} · Periode{' '}
                {getMonthLabel(selectedMonth)}
              </p>
            </div>

            {/* Segmented Sub-Menu Switcher */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => onNavigate('stock_warehouse')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  activeMenu === 'stock_warehouse'
                    ? 'bg-[#581c87] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Boxes className="w-3.5 h-3.5" />
                <span>Kartu Stock Gudang</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('stock_daily_floor')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  activeMenu === 'stock_daily_floor'
                    ? 'bg-[#581c87] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                <span>Stock Harian Depan</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('stock_final_opname')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  activeMenu === 'stock_final_opname'
                    ? 'bg-[#581c87] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Stock Akhir &amp; Opname</span>
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {!isOutletLocked && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Area Wilayah
                </label>
                <select
                  value={selectedAreaId}
                  onChange={(e) => setSelectedAreaId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden"
                >
                  <option value="all">Semua Area</option>
                  {permittedAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Outlet Bioskop
              </label>
              <select
                value={selectedOutletId}
                disabled={isOutletLocked}
                onChange={(e) => setSelectedOutletId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden disabled:opacity-75"
              >
                {filteredOutlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>

            {activeMenu === 'stock_daily_floor' ? (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Tanggal Operasional
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Periode Bulan
                </label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Kategori Barang
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden"
              >
                <option value="all">Semua Kategori</option>
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Cari Kode / Nama Barang
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ketik kode atau nama..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 focus:bg-white focus:border-[#7C3AED] outline-hidden"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Toast Feedback */}
        {toast && (
          <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{toast}</span>
            </span>
            <button onClick={() => setToast('')} className="text-emerald-700 hover:text-emerald-950 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Summary Strip (Single-level flat surface) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 font-medium">Total Item Terdaftar</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {summaryStats.totalItems}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {summaryStats.lowStockCount > 0
                ? `${summaryStats.lowStockCount} item di bawah min stock`
                : 'Semua stok gudang aman'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 font-medium">Saldo Sistem Gudang</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {summaryStats.totalWhClosing.toLocaleString('id-ID')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Total unit di gudang utama</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 font-medium">Saldo Sistem Depan (Floor)</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {summaryStats.totalFlClosing.toLocaleString('id-ID')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Total unit siap jual di depan</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 font-medium">Progres Opname ({getMonthLabel(selectedMonth)})</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {summaryStats.checkedCount} / {summaryStats.totalItems}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {summaryStats.diffCount > 0
                ? `${summaryStats.diffCount} item ada selisih fisik`
                : 'Siap export laporan pusat'}
            </div>
          </div>
        </div>

        {/* =====================================================================
            SUBMENU 1: KARTU STOCK GUDANG
           ===================================================================== */}
        {activeMenu === 'stock_warehouse' && (() => {
          const whCard = buildDailyStockCardRows(selectedCardItemId, 'warehouse');
          const whMonthLogs = outletTxs.filter(
            (t) =>
              (t.location || 'warehouse') === 'warehouse' &&
              t.date.startsWith(selectedMonth) &&
              (!logFilterDate || t.date === logFilterDate)
          );

          return (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {/* Toolbar */}
              <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Kartu Stock Gudang (IN &amp; OUT Pertanggal)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Catat masuk/keluar per tanggal seperti kartu stok fisik gudang · OUT gudang otomatis diteruskan ke Depan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportExcelFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={handleDownloadImportTemplate}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                    <span>Template Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#7C3AED]" />
                    <span>Import Master Barang</span>
                  </button>
                  <button
                    type="button"
                    onClick={openAddItemModal}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Barang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('warehouse', 'IN')}
                    className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Terima Barang (IN)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('warehouse', 'OUT')}
                    className="px-3 py-2 rounded-lg bg-[#581c87] hover:bg-[#4c1d95] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Keluar ke Depan (OUT)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      warehouseViewMode === 'card_by_date'
                        ? handleExportDailyCardExcel('warehouse')
                        : handleExportWarehouseExcel()
                    }
                    className="px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {warehouseViewMode === 'card_by_date' ? 'Export Kartu (1–31)' : 'Export Excel'}
                    </span>
                  </button>
                </div>
              </div>

              {/* View Mode Switcher */}
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setWarehouseViewMode('card_by_date')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      warehouseViewMode === 'card_by_date'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Kartu Stock Pertanggal (1–31)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWarehouseViewMode('summary')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      warehouseViewMode === 'summary'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Rekap Semua Barang ({filteredItemMetrics.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWarehouseViewMode('daily_log')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      warehouseViewMode === 'daily_log'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Log Mutasi Pertanggal</span>
                  </button>
                </div>

                {warehouseViewMode === 'card_by_date' && outletItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Pilih Barang:</span>
                    <select
                      value={selectedCardItemId}
                      onChange={(e) => setSelectedCardItemId(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden max-w-[300px]"
                    >
                      {outletItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.code ? `[${it.code}] ` : ''}
                          {it.name} ({it.unit})
                        </option>
                      ))}
                    </select>
                    {whCard.item && (
                      <button
                        type="button"
                        onClick={() => openEditItemModal(whCard.item!)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Edit Master
                      </button>
                    )}
                  </div>
                )}

                {warehouseViewMode === 'daily_log' && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Filter Tanggal:</span>
                    <input
                      type="date"
                      value={logFilterDate}
                      onChange={(e) => setLogFilterDate(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                    />
                    {logFilterDate && (
                      <button
                        type="button"
                        onClick={() => setLogFilterDate('')}
                        className="text-xs font-semibold text-[#581c87] hover:underline cursor-pointer"
                      >
                        Semua Tgl
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* MODE 1: KARTU STOCK PERTANGGAL (1 - 31) */}
              {warehouseViewMode === 'card_by_date' && (
                <div>
                  {!whCard.item ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      <p className="font-semibold text-slate-700 mb-2">
                        Belum ada data barang di gudang untuk outlet ini.
                      </p>
                      <button
                        type="button"
                        onClick={openAddItemModal}
                        className="px-4 py-2 rounded-lg bg-[#581c87] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Barang Pertama</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Physical Stock Card Header Strip */}
                      <div className="px-4 py-3 bg-purple-50/40 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-4">
                          <div>
                            <span className="text-slate-500">Kode:</span>{' '}
                            <span className="font-mono font-extrabold text-slate-900">
                              {whCard.item.code || '-'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">Nama Barang:</span>{' '}
                            <span className="font-extrabold text-slate-900">{whCard.item.name}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Satuan:</span>{' '}
                            <span className="font-bold text-slate-800">{whCard.item.unit}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                          <div>
                            <span className="text-slate-500 font-sans">Awal Bulan:</span>{' '}
                            <strong className="text-slate-900">
                              {whCard.monthOpening.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Total IN:</span>{' '}
                            <strong className="text-emerald-700">
                              +{whCard.totalIn.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Total OUT:</span>{' '}
                            <strong className="text-rose-700">
                              -{whCard.totalOut.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Saldo Akhir:</span>{' '}
                            <strong className="text-[#581c87] text-sm">
                              {whCard.monthClosing.toLocaleString('id-ID')}
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                            <tr>
                              <th className="py-2 px-3 w-36">Tanggal</th>
                              <th className="py-2 px-3 text-right">Saldo Awal</th>
                              <th className="py-2 px-3 text-right">Masuk (IN)</th>
                              <th className="py-2 px-3 text-right">Keluar (OUT)</th>
                              <th className="py-2 px-3 text-right">Saldo Akhir</th>
                              <th className="py-2 px-3">Rincian Mutasi / No. SJ / Keterangan</th>
                              <th className="py-2 px-3 text-center w-32">Input Tgl Ini</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {whCard.rows.map((r) => {
                              const hasActivity = r.inQty > 0 || r.outQty > 0;
                              return (
                                <tr
                                  key={r.dateStr}
                                  className={`transition-colors ${
                                    hasActivity ? 'bg-purple-50/20 hover:bg-purple-50/40' : 'hover:bg-slate-50/80'
                                  }`}
                                >
                                  <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {r.dayLabel}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                    {r.opening.toLocaleString('id-ID')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                                    {r.inQty > 0 ? `+${r.inQty.toLocaleString('id-ID')}` : '-'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-700">
                                    {r.outQty > 0 ? `-${r.outQty.toLocaleString('id-ID')}` : '-'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                                    {r.closing.toLocaleString('id-ID')}
                                  </td>
                                  <td className="py-2 px-3">
                                    {r.txs.length === 0 ? (
                                      <span className="text-slate-300">-</span>
                                    ) : (
                                      <div className="space-y-1">
                                        {r.txs.map((t: StockTransaction) => (
                                          <div
                                            key={t.id}
                                            className="flex items-center justify-between gap-2 text-[11px]"
                                          >
                                            <span className="text-slate-700">
                                              <span
                                                className={`font-mono font-bold mr-1.5 ${
                                                  t.type === 'IN' ? 'text-emerald-700' : 'text-rose-700'
                                                }`}
                                              >
                                                [{t.type} {t.qty}]
                                              </span>
                                              {t.referenceNo ? (
                                                <span className="font-mono text-slate-500 mr-1">
                                                  {t.referenceNo} ·
                                                </span>
                                              ) : null}
                                              {t.notes}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteTx(t.id)}
                                              title="Hapus mutasi ini"
                                              className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openTxModal('warehouse', 'IN', whCard.item!.id, r.dateStr)
                                        }
                                        className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] cursor-pointer"
                                      >
                                        +IN
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openTxModal('warehouse', 'OUT', whCard.item!.id, r.dateStr)
                                        }
                                        className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] cursor-pointer"
                                      >
                                        -OUT
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* MODE 2: REKAP SEMUA BARANG */}
              {warehouseViewMode === 'summary' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-3 w-10">No</th>
                        <th className="py-2.5 px-3">Kode Barang</th>
                        <th className="py-2.5 px-3">Nama Barang</th>
                        <th className="py-2.5 px-3">Kategori</th>
                        <th className="py-2.5 px-3">Satuan</th>
                        <th className="py-2.5 px-3 text-right">Saldo Awal</th>
                        <th className="py-2.5 px-3 text-right">Masuk (IN)</th>
                        <th className="py-2.5 px-3 text-right">Keluar (OUT)</th>
                        <th className="py-2.5 px-3 text-right">Saldo Akhir Gudang</th>
                        <th className="py-2.5 px-3 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredItemMetrics.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-12 text-center text-slate-500">
                            <p className="font-semibold text-slate-700 mb-2">
                              Belum ada data barang di gudang untuk outlet ini.
                            </p>
                            <button
                              type="button"
                              onClick={openAddItemModal}
                              className="px-4 py-2 rounded-lg bg-[#581c87] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Tambah Barang Pertama</span>
                            </button>
                          </td>
                        </tr>
                      ) : (
                        filteredItemMetrics.map((m, idx) => {
                          const isLow = m.whClosing <= (m.item.minStock || 0);
                          return (
                            <tr key={m.item.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                {m.item.code || '-'}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCardItemId(m.item.id);
                                    setWarehouseViewMode('card_by_date');
                                  }}
                                  className="text-left hover:text-[#581c87] hover:underline cursor-pointer"
                                >
                                  {m.item.name}
                                </button>
                                {isLow && (
                                  <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1 mt-0.5">
                                    <AlertTriangle className="w-3 h-3" />
                                    <span>Stok menipis (Min: {m.item.minStock})</span>
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{m.item.category || '-'}</td>
                              <td className="py-2.5 px-3 text-slate-600">{m.item.unit}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {m.whOpening.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {m.whIn > 0 ? `+${m.whIn.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-700">
                                {m.whOut > 0 ? `-${m.whOut.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-extrabold ${
                                  isLow ? 'text-amber-700' : 'text-slate-900'
                                }`}
                              >
                                {m.whClosing.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedCardItemId(m.item.id);
                                      setWarehouseViewMode('card_by_date');
                                    }}
                                    title="Buka Kartu Stock Tgl 1-31"
                                    className="px-2 py-1 rounded border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] whitespace-nowrap cursor-pointer"
                                  >
                                    Kartu 1–31
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openTxModal('warehouse', 'IN', m.item.id)}
                                    title="Catat Barang Masuk (IN)"
                                    className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] cursor-pointer"
                                  >
                                    +IN
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openTxModal('warehouse', 'OUT', m.item.id)}
                                    title="Catat Keluar ke Depan (OUT)"
                                    className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] cursor-pointer"
                                  >
                                    -OUT
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditItemModal(m.item)}
                                    title="Edit Barang"
                                    className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingItem(m.item)}
                                    title="Hapus Barang"
                                    className="p-1.5 rounded border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* MODE 3: LOG MUTASI PERTANGGAL SEMUA BARANG */}
              {warehouseViewMode === 'daily_log' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3">Kode</th>
                        <th className="py-2.5 px-3">Nama Barang</th>
                        <th className="py-2.5 px-3 text-center">Jenis</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3">No. SJ / Keterangan</th>
                        <th className="py-2.5 px-3">Oleh</th>
                        <th className="py-2.5 px-3 text-center">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {whMonthLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-400">
                            Belum ada mutasi gudang pada periode ini.
                          </td>
                        </tr>
                      ) : (
                        whMonthLogs.map((tx) => {
                          const it = outletItems.find((i) => i.id === tx.itemId);
                          return (
                            <tr key={tx.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                                {tx.date} {tx.time}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                                {it?.code || '-'}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">
                                {it?.name || tx.itemId}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                    tx.type === 'IN'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {tx.type}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                                {tx.qty.toLocaleString('id-ID')} {it?.unit || ''}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700">
                                {tx.referenceNo ? <span className="font-mono font-semibold mr-1.5">[{tx.referenceNo}]</span> : null}
                                {tx.notes}
                              </td>
                              <td className="py-2.5 px-3 text-slate-500">{tx.createdBy}</td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTx(tx.id)}
                                  className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* =====================================================================
            SUBMENU 2: STOCK HARIAN DEPAN (FLOOR)
           ===================================================================== */}
        {activeMenu === 'stock_daily_floor' && (() => {
          const flCard = buildDailyStockCardRows(selectedCardItemId, 'floor');
          const flMonthLogs = outletTxs.filter(
            (t) =>
              (t.location || 'warehouse') === 'floor' &&
              t.date.startsWith(selectedMonth) &&
              (!logFilterDate || t.date === logFilterDate)
          );

          return (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Stock Harian Depan (Floor / Persediaan Penjualan)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tanggal {selectedDate} · Pantau per tanggal (1–31) atau input penjualan/pemakaian harian depan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openTxModal('floor', 'IN')}
                    className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Tambah Masuk Depan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('floor', 'OUT')}
                    className="px-3 py-2 rounded-lg bg-[#581c87] hover:bg-[#4c1d95] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Catat Terjual / Pakai (OUT)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      floorViewMode === 'card_by_date'
                        ? handleExportDailyCardExcel('floor')
                        : handleExportFloorExcel()
                    }
                    className="px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {floorViewMode === 'card_by_date' ? 'Export Kartu Depan (1–31)' : 'Export Excel'}
                    </span>
                  </button>
                </div>
              </div>

              {/* View Mode & Date Stepper Bar */}
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setFloorViewMode('daily_table')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      floorViewMode === 'daily_table'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Input Harian ({selectedDate})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFloorViewMode('card_by_date')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      floorViewMode === 'card_by_date'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Kartu Depan Pertanggal (1–31)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFloorViewMode('daily_log')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      floorViewMode === 'daily_log'
                        ? 'bg-[#581c87] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Log Mutasi Pertanggal</span>
                  </button>
                </div>

                {floorViewMode === 'daily_table' && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onDateChange(shiftDateStr(selectedDate, -1))}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Kemarin</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDateChange(new Date().toISOString().substring(0, 10))}
                      className="h-8 px-2.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-xs font-bold text-[#581c87] cursor-pointer"
                    >
                      Hari Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => onDateChange(shiftDateStr(selectedDate, 1))}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Besok</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {floorViewMode === 'card_by_date' && outletItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Pilih Barang:</span>
                    <select
                      value={selectedCardItemId}
                      onChange={(e) => setSelectedCardItemId(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden max-w-[300px]"
                    >
                      {outletItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.code ? `[${it.code}] ` : ''}
                          {it.name} ({it.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {floorViewMode === 'daily_log' && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Filter Tanggal:</span>
                    <input
                      type="date"
                      value={logFilterDate}
                      onChange={(e) => setLogFilterDate(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                    />
                    {logFilterDate && (
                      <button
                        type="button"
                        onClick={() => setLogFilterDate('')}
                        className="text-xs font-semibold text-[#581c87] hover:underline cursor-pointer"
                      >
                        Semua Tgl
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* FLOOR MODE 1: INPUT HARIAN PER TANGGAL */}
              {floorViewMode === 'daily_table' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-3 w-10">No</th>
                        <th className="py-2.5 px-3">Kode Barang</th>
                        <th className="py-2.5 px-3">Nama Barang</th>
                        <th className="py-2.5 px-3">Satuan</th>
                        <th className="py-2.5 px-3 text-right">Awal Depan</th>
                        <th className="py-2.5 px-3 text-right">Terima Gudang (IN)</th>
                        <th className="py-2.5 px-3 text-right">Terjual / Keluar (OUT)</th>
                        <th className="py-2.5 px-3 text-right">Sisa Stock Depan</th>
                        <th className="py-2.5 px-3 text-right">Sisa Gudang Saat Ini</th>
                        <th className="py-2.5 px-3 text-center">Aksi Cepat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredItemMetrics.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-12 text-center text-slate-500">
                            Belum ada data barang. Tambahkan barang dari menu Kartu Stock Gudang.
                          </td>
                        </tr>
                      ) : (
                        filteredItemMetrics.map((m, idx) => {
                          const isEditingRow = editingFloorRowId === m.item.id;
                          return (
                            <tr key={m.item.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                {m.item.code || '-'}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCardItemId(m.item.id);
                                    setFloorViewMode('card_by_date');
                                  }}
                                  className="text-left hover:text-[#581c87] hover:underline cursor-pointer"
                                >
                                  {m.item.name}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{m.item.unit}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {m.flDayOpening.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {m.flDayIn > 0 ? `+${m.flDayIn.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-700">
                                {m.flDayOut > 0 ? `-${m.flDayOut.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                                {m.flDayClosing.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                                {m.whClosing.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3">
                                {isEditingRow ? (
                                  <div className="flex items-center justify-center gap-1">
                                    <input
                                      type="number"
                                      min="1"
                                      value={quickFloorOutQty}
                                      onChange={(e) => setQuickFloorOutQty(e.target.value)}
                                      placeholder="Qty keluar"
                                      className="w-20 px-2 py-1 rounded border border-[#7C3AED] text-xs font-mono text-right bg-white"
                                    />
                                    <input
                                      type="text"
                                      value={quickFloorOutNote}
                                      onChange={(e) => setQuickFloorOutNote(e.target.value)}
                                      placeholder="Catatan"
                                      className="w-28 px-2 py-1 rounded border border-slate-200 text-xs bg-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveQuickFloorOut(m.item)}
                                      className="p-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                      title="Simpan Pemakaian"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingFloorRowId(null)}
                                      className="p-1.5 rounded bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
                                      title="Batal"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedCardItemId(m.item.id);
                                        setFloorViewMode('card_by_date');
                                      }}
                                      title="Buka Kartu Depan Tgl 1-31"
                                      className="px-2 py-1 rounded border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] whitespace-nowrap cursor-pointer"
                                    >
                                      Kartu 1–31
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingFloorRowId(m.item.id);
                                        setQuickFloorOutQty('');
                                        setQuickFloorOutNote('Terjual / Pemakaian Harian');
                                      }}
                                      className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] whitespace-nowrap cursor-pointer"
                                    >
                                      - Jual/Pakai
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* FLOOR MODE 2: KARTU STOCK DEPAN PERTANGGAL (1 - 31) */}
              {floorViewMode === 'card_by_date' && (
                <div>
                  {!flCard.item ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      Belum ada data barang. Tambahkan barang dari menu Kartu Stock Gudang.
                    </div>
                  ) : (
                    <>
                      <div className="px-4 py-3 bg-amber-50/50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-4">
                          <div>
                            <span className="text-slate-500">Kode:</span>{' '}
                            <span className="font-mono font-extrabold text-slate-900">
                              {flCard.item.code || '-'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">Nama Barang:</span>{' '}
                            <span className="font-extrabold text-slate-900">{flCard.item.name}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Satuan:</span>{' '}
                            <span className="font-bold text-slate-800">{flCard.item.unit}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                          <div>
                            <span className="text-slate-500 font-sans">Awal Bulan Depan:</span>{' '}
                            <strong className="text-slate-900">
                              {flCard.monthOpening.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Total Terima (IN):</span>{' '}
                            <strong className="text-emerald-700">
                              +{flCard.totalIn.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Total Jual/Pakai (OUT):</span>{' '}
                            <strong className="text-rose-700">
                              -{flCard.totalOut.toLocaleString('id-ID')}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 font-sans">Sisa Akhir Depan:</span>{' '}
                            <strong className="text-[#581c87] text-sm">
                              {flCard.monthClosing.toLocaleString('id-ID')}
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                            <tr>
                              <th className="py-2 px-3 w-36">Tanggal</th>
                              <th className="py-2 px-3 text-right">Awal Hari</th>
                              <th className="py-2 px-3 text-right">Terima Gudang (IN)</th>
                              <th className="py-2 px-3 text-right">Terjual / Keluar (OUT)</th>
                              <th className="py-2 px-3 text-right">Sisa Depan</th>
                              <th className="py-2 px-3">Rincian Mutasi / Keterangan</th>
                              <th className="py-2 px-3 text-center w-32">Input Tgl Ini</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {flCard.rows.map((r) => {
                              const hasActivity = r.inQty > 0 || r.outQty > 0;
                              return (
                                <tr
                                  key={r.dateStr}
                                  className={`transition-colors ${
                                    hasActivity ? 'bg-amber-50/30 hover:bg-amber-50/50' : 'hover:bg-slate-50/80'
                                  }`}
                                >
                                  <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {r.dayLabel}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                    {r.opening.toLocaleString('id-ID')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                                    {r.inQty > 0 ? `+${r.inQty.toLocaleString('id-ID')}` : '-'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-700">
                                    {r.outQty > 0 ? `-${r.outQty.toLocaleString('id-ID')}` : '-'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                                    {r.closing.toLocaleString('id-ID')}
                                  </td>
                                  <td className="py-2 px-3">
                                    {r.txs.length === 0 ? (
                                      <span className="text-slate-300">-</span>
                                    ) : (
                                      <div className="space-y-1">
                                        {r.txs.map((t: StockTransaction) => (
                                          <div
                                            key={t.id}
                                            className="flex items-center justify-between gap-2 text-[11px]"
                                          >
                                            <span className="text-slate-700">
                                              <span
                                                className={`font-mono font-bold mr-1.5 ${
                                                  t.type === 'IN' ? 'text-emerald-700' : 'text-rose-700'
                                                }`}
                                              >
                                                [{t.type} {t.qty}]
                                              </span>
                                              {t.notes}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteTx(t.id)}
                                              title="Hapus mutasi ini"
                                              className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openTxModal('floor', 'IN', flCard.item!.id, r.dateStr)
                                        }
                                        className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] cursor-pointer"
                                      >
                                        +IN
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openTxModal('floor', 'OUT', flCard.item!.id, r.dateStr)
                                        }
                                        className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-[#581c87] font-bold text-[11px] cursor-pointer"
                                      >
                                        -OUT
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* FLOOR MODE 3: LOG MUTASI PERTANGGAL SEMUA BARANG */}
              {floorViewMode === 'daily_log' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3">Kode</th>
                        <th className="py-2.5 px-3">Nama Barang</th>
                        <th className="py-2.5 px-3 text-center">Jenis</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3">Keterangan</th>
                        <th className="py-2.5 px-3">Oleh</th>
                        <th className="py-2.5 px-3 text-center">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {flMonthLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-400">
                            Belum ada mutasi stock depan pada periode ini.
                          </td>
                        </tr>
                      ) : (
                        flMonthLogs.map((tx) => {
                          const it = outletItems.find((i) => i.id === tx.itemId);
                          return (
                            <tr key={tx.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                                {tx.date} {tx.time}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                                {it?.code || '-'}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">
                                {it?.name || tx.itemId}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                    tx.type === 'IN'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {tx.type}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                                {tx.qty.toLocaleString('id-ID')} {it?.unit || ''}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700">{tx.notes}</td>
                              <td className="py-2.5 px-3 text-slate-500">{tx.createdBy}</td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTx(tx.id)}
                                  className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* =====================================================================
            SUBMENU 3: STOCK AKHIR & OPNAME (LAPORAN PUSAT)
           ===================================================================== */}
        {activeMenu === 'stock_final_opname' && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Stock Akhir &amp; Stock Opname Akhir Bulan (Gudang &amp; Depan Terpisah)
                  </h2>
                  <p className="text-xs text-slate-500">
                    1) Print/Download Lembar Cek Fisik · 2) Cocokkan &amp; isi angka fisik jika ada selisih · 3) Download Excel Siap Kirim Pusat.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Lembar Opname</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPhysicalCheckSheet}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600" />
                    <span>Excel Cek Fisik</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMatchAllWithSystem}
                    className="px-3 py-2 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[#581c87] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Cocokkan Semua Sesuai Sistem</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDrafts}
                    title="Kosongkan input fisik bulan ini"
                    className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaveOpnameModalOpen(true)}
                    disabled={outletItems.length === 0}
                    className="px-3 py-2 rounded-lg bg-[#581c87] hover:bg-[#4c1d95] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Simpan Arsip Opname</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportFinalCenterReport()}
                    disabled={outletItems.length === 0}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Excel Kirim Pusat</span>
                  </button>
                </div>
              </div>

              {/* Status Filter Bar */}
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  {(
                    [
                      { key: 'all', label: 'Semua Barang' },
                      { key: 'unchecked', label: 'Belum Diisi Fisik' },
                      { key: 'matched', label: 'Cocok' },
                      { key: 'diff', label: 'Ada Selisih' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setOpnameStatusFilter(tab.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        opnameStatusFilter === tab.key
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-slate-500">
                  Menampilkan {filteredItemMetrics.length} dari {outletItems.length} barang
                </span>
              </div>

              {/* Main Separated Opname Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <tr>
                      <th className="py-2.5 px-3 w-10">No</th>
                      <th className="py-2.5 px-3">Kode</th>
                      <th className="py-2.5 px-3">Nama Barang</th>
                      <th className="py-2.5 px-3">Satuan</th>
                      <th className="py-2.5 px-3 text-right bg-purple-50/60">Sistem Gudang</th>
                      <th className="py-2.5 px-3 text-center bg-purple-50/60">Fisik Gudang</th>
                      <th className="py-2.5 px-3 text-right bg-purple-50/60">Selisih Gudang</th>
                      <th className="py-2.5 px-3 text-right bg-amber-50/60">Sistem Depan</th>
                      <th className="py-2.5 px-3 text-center bg-amber-50/60">Fisik Depan</th>
                      <th className="py-2.5 px-3 text-right bg-amber-50/60">Selisih Depan</th>
                      <th className="py-2.5 px-3 text-right">Total Fisik</th>
                      <th className="py-2.5 px-3">Catatan Selisih</th>
                      <th className="py-2.5 px-3 text-center">Cocok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItemMetrics.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="py-10 text-center text-slate-500">
                          Tidak ada barang yang cocok dengan filter ini.
                        </td>
                      </tr>
                    ) : (
                      filteredItemMetrics.map((m, idx) => {
                        const d = drafts[m.item.id] || {};
                        const hasWh = d.warehousePhysical !== undefined && d.warehousePhysical !== '';
                        const hasFl = d.floorPhysical !== undefined && d.floorPhysical !== '';
                        const whPhys = hasWh ? Number(d.warehousePhysical) : m.whClosing;
                        const flPhys = hasFl ? Number(d.floorPhysical) : m.flClosing;
                        const whDiff = hasWh ? whPhys - m.whClosing : 0;
                        const flDiff = hasFl ? flPhys - m.flClosing : 0;
                        const totalPhys = whPhys + flPhys;

                        return (
                          <tr key={m.item.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-2 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {m.item.code || '-'}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-900 min-w-[180px]">
                              {m.item.name}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{m.item.unit}</td>

                            {/* Gudang */}
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-800 bg-purple-50/20">
                              {m.whClosing.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2 px-2 text-center bg-purple-50/20">
                              <input
                                type="number"
                                value={d.warehousePhysical ?? ''}
                                onChange={(e) =>
                                  updateDraftField(m.item.id, 'warehousePhysical', e.target.value)
                                }
                                placeholder={String(m.whClosing)}
                                className="w-20 px-2 py-1 rounded border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                              />
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono tabular-nums font-bold bg-purple-50/20 ${
                                !hasWh
                                  ? 'text-slate-400'
                                  : whDiff === 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {!hasWh ? '-' : whDiff > 0 ? `+${whDiff}` : whDiff}
                            </td>

                            {/* Depan / Floor */}
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-800 bg-amber-50/20">
                              {m.flClosing.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2 px-2 text-center bg-amber-50/20">
                              <input
                                type="number"
                                value={d.floorPhysical ?? ''}
                                onChange={(e) =>
                                  updateDraftField(m.item.id, 'floorPhysical', e.target.value)
                                }
                                placeholder={String(m.flClosing)}
                                className="w-20 px-2 py-1 rounded border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-bold text-slate-900 focus:border-amber-500 outline-hidden"
                              />
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono tabular-nums font-bold bg-amber-50/20 ${
                                !hasFl
                                  ? 'text-slate-400'
                                  : flDiff === 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {!hasFl ? '-' : flDiff > 0 ? `+${flDiff}` : flDiff}
                            </td>

                            {/* Total Fisik & Notes */}
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                              {totalPhys.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={d.reason ?? ''}
                                onChange={(e) => updateDraftField(m.item.id, 'reason', e.target.value)}
                                placeholder="Catatan selisih..."
                                className="w-36 px-2 py-1 rounded border border-slate-200 bg-white text-xs text-slate-700 focus:border-[#7C3AED] outline-hidden"
                              />
                            </td>
                            <td className="py-2 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleMatchSingleRow(m)}
                                title="Set fisik sama dengan sistem"
                                className="p-1.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Riwayat Arsip Opname Bulanan */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Arsip Laporan Stock Opname Tersimpan
                  </h3>
                  <p className="text-xs text-slate-500">
                    Klik Download Excel untuk mengunduh ulang laporan siap kirim pusat kapan saja.
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {outletOpnameHistory.length} Arsip
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="py-2.5 px-3">Periode</th>
                      <th className="py-2.5 px-3">Tanggal Simpan</th>
                      <th className="py-2.5 px-3">Pemeriksa</th>
                      <th className="py-2.5 px-3 text-right">Jumlah Item</th>
                      <th className="py-2.5 px-3 text-right">Item Selisih</th>
                      <th className="py-2.5 px-3">Catatan</th>
                      <th className="py-2.5 px-3 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {outletOpnameHistory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Belum ada arsip stock opname tersimpan untuk outlet ini.
                        </td>
                      </tr>
                    ) : (
                      outletOpnameHistory.map((h) => {
                        const diffItems = h.items.filter((i) => i.difference !== 0).length;
                        return (
                          <tr key={h.id} className="hover:bg-slate-50/80">
                            <td className="py-2.5 px-3 font-bold text-slate-900">
                              {h.periodMonth ? getMonthLabel(h.periodMonth) : h.date.substring(0, 7)}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {h.date} {h.time}
                            </td>
                            <td className="py-2.5 px-3 text-slate-800">{h.performedBy}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {h.items.length}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                              <span className={diffItems > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                                {diffItems}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {h.notes || '-'}
                              {h.autoAdjusted ? ' · Saldo disesuaikan' : ''}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleExportFinalCenterReport(h)}
                                className="px-2.5 py-1 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>Download Excel</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            MODAL: TAMBAH / EDIT BARANG
           ===================================================================== */}
        {itemModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingItem ? 'Edit Data Barang' : 'Tambah Barang Baru'}
                </h3>
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveItem} className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Kode Barang
                    </label>
                    <input
                      type="text"
                      value={itemCodeInput}
                      onChange={(e) => setItemCodeInput(e.target.value)}
                      required
                      placeholder="KMS-001"
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nama Barang
                    </label>
                    <input
                      type="text"
                      value={itemNameInput}
                      onChange={(e) => setItemNameInput(e.target.value)}
                      required
                      placeholder="Contoh: Popcorn Bucket 46oz XXI"
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Kategori
                    </label>
                    <select
                      value={itemCategoryInput}
                      onChange={(e) => setItemCategoryInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-800 focus:border-[#7C3AED] outline-hidden"
                    >
                      {DEFAULT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Satuan
                    </label>
                    <select
                      value={itemUnitInput}
                      onChange={(e) => setItemUnitInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-800 focus:border-[#7C3AED] outline-hidden"
                    >
                      {DEFAULT_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Saldo Awal Gudang
                    </label>
                    <input
                      type="number"
                      value={itemInitWhInput}
                      onChange={(e) => setItemInitWhInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Saldo Awal Depan
                    </label>
                    <input
                      type="number"
                      value={itemInitFlInput}
                      onChange={(e) => setItemInitFlInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Min Stock
                    </label>
                    <input
                      type="number"
                      value={itemMinInput}
                      onChange={(e) => setItemMinInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setItemModalOpen(false)}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#581c87] hover:bg-[#4c1d95] text-white font-bold cursor-pointer"
                  >
                    Simpan Barang
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================================
            MODAL: KONFIRMASI HAPUS BARANG
           ===================================================================== */}
        {deletingItem && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4 text-xs">
              <h3 className="text-sm font-extrabold text-slate-900">Hapus Barang?</h3>
              <p className="text-slate-600">
                Barang <strong>{deletingItem.code} — {deletingItem.name}</strong> akan dihapus dari
                daftar master outlet ini.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingItem(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteItem}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                >
                  Ya, Hapus
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            MODAL: CATAT TRANSAKSI MUTASI (IN / OUT)
           ===================================================================== */}
        {txModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-900">
                  {txLocation === 'warehouse'
                    ? txType === 'IN'
                      ? 'Terima Barang Masuk Gudang (IN)'
                      : 'Keluar Barang dari Gudang (OUT)'
                    : txType === 'IN'
                    ? 'Tambah Stock Harian Depan (IN)'
                    : 'Catat Penjualan / Pemakaian Depan (OUT)'}
                </h3>
                <button
                  type="button"
                  onClick={() => setTxModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveTx} className="space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Pilih Barang
                  </label>
                  <select
                    value={txItemId}
                    onChange={(e) => setTxItemId(e.target.value)}
                    required
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                  >
                    {outletItems.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.code ? `[${i.code}] ` : ''}
                        {i.name} ({i.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tanggal
                    </label>
                    <input
                      type="date"
                      value={txDate}
                      onChange={(e) => setTxDate(e.target.value)}
                      required
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Jumlah (Qty)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={txQty}
                      onChange={(e) => setTxQty(e.target.value)}
                      required
                      placeholder="0"
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 focus:border-[#7C3AED] outline-hidden"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    No. Surat Jalan / Referensi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={txRefNo}
                    onChange={(e) => setTxRefNo(e.target.value)}
                    placeholder="Contoh: SJ-2026-11-001"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-slate-800 focus:border-[#7C3AED] outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Keterangan
                  </label>
                  <input
                    type="text"
                    value={txNotes}
                    onChange={(e) => setTxNotes(e.target.value)}
                    placeholder="Catatan mutasi barang..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-slate-800 focus:border-[#7C3AED] outline-hidden"
                  />
                </div>

                {txLocation === 'warehouse' && txType === 'OUT' && (
                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-purple-50 border border-purple-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoTransferToFloor}
                      onChange={(e) => setAutoTransferToFloor(e.target.checked)}
                      className="mt-0.5 w-4 h-4 text-[#581c87] rounded border-purple-300 cursor-pointer"
                    />
                    <span className="text-xs text-slate-700 font-medium">
                      Otomatis masukkan ke <strong>Stock Harian Depan (Floor)</strong> agar tidak perlu input ulang
                    </span>
                  </label>
                )}

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTxModalOpen(false)}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className={`px-4 py-2 rounded-lg text-white font-bold cursor-pointer ${
                      txType === 'IN'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-[#581c87] hover:bg-[#4c1d95]'
                    }`}
                  >
                    Simpan Mutasi
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================================
            MODAL: KARTU STOCK DETAIL PER BARANG
           ===================================================================== */}
        {cardItem && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Kartu Stock — {cardItem.code ? `${cardItem.code} · ` : ''}
                    {cardItem.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Periode {getMonthLabel(selectedMonth)} · Satuan {cardItem.unit}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCardItem(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCardTab('warehouse')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      cardTab === 'warehouse' ? 'bg-[#581c87] text-white' : 'text-slate-600'
                    }`}
                  >
                    Kartu Gudang
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardTab('floor')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      cardTab === 'floor' ? 'bg-[#581c87] text-white' : 'text-slate-600'
                    }`}
                  >
                    Kartu Depan (Floor)
                  </button>
                </div>
                <span className="text-xs font-semibold text-slate-700 font-mono">
                  Saldo Awal Bulan:{' '}
                  {(cardTab === 'warehouse'
                    ? computedMetricsMap.get(cardItem.id)?.whOpening ?? 0
                    : computedMetricsMap.get(cardItem.id)?.flOpening ?? 0
                  ).toLocaleString('id-ID')}
                </span>
              </div>

              <div className="overflow-y-auto flex-1">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Tanggal</th>
                      <th className="py-2 px-3">Ref / Keterangan</th>
                      <th className="py-2 px-3 text-right">Masuk (IN)</th>
                      <th className="py-2 px-3 text-right">Keluar (OUT)</th>
                      <th className="py-2 px-3 text-right">Saldo</th>
                      <th className="py-2 px-3">Oleh</th>
                      <th className="py-2 px-3 text-center">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cardTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Belum ada mutasi pada bulan {getMonthLabel(selectedMonth)}.
                        </td>
                      </tr>
                    ) : (
                      cardTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                            {tx.date} {tx.time}
                          </td>
                          <td className="py-2 px-3 text-slate-800">
                            {tx.referenceNo ? <span className="font-mono font-semibold mr-1.5">[{tx.referenceNo}]</span> : null}
                            {tx.notes}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                            {tx.type === 'IN' ? tx.qty.toLocaleString('id-ID') : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-700">
                            {tx.type === 'OUT' ? tx.qty.toLocaleString('id-ID') : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                            {tx.runningBalance.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2 px-3 text-slate-500">{tx.createdBy}</td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteTx(tx.id)}
                              className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Hapus transaksi ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            MODAL: SIMPAN ARSIP STOCK OPNAME
           ===================================================================== */}
        {saveOpnameModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Simpan Laporan Stock Opname ({getMonthLabel(selectedMonth)})
                </h3>
                <button
                  type="button"
                  onClick={() => setSaveOpnameModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">
                  Total barang: <strong>{summaryStats.totalItems}</strong> · Item terisi fisik:{' '}
                  <strong>{summaryStats.checkedCount}</strong> · Item ada selisih:{' '}
                  <strong>{summaryStats.diffCount}</strong>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Catatan Opname Bulan Ini
                  </label>
                  <input
                    type="text"
                    value={opnameNotes}
                    onChange={(e) => setOpnameNotes(e.target.value)}
                    placeholder={`Stock Opname ${getMonthLabel(selectedMonth)}`}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-slate-800 focus:border-[#7C3AED] outline-hidden"
                  />
                </div>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoAdjustSystem}
                    onChange={(e) => setAutoAdjustSystem(e.target.checked)}
                    className="mt-0.5 w-4 h-4 text-[#581c87] rounded cursor-pointer"
                  />
                  <span className="text-slate-700">
                    Sesuaikan saldo sistem gudang &amp; depan otomatis mengikuti angka fisik (buat transaksi penyesuaian untuk selisih).
                  </span>
                </label>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveOpnameModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSaveOpname}
                  className="px-4 py-2 rounded-lg bg-[#581c87] hover:bg-[#4c1d95] text-white font-bold cursor-pointer"
                >
                  Simpan Opname
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
