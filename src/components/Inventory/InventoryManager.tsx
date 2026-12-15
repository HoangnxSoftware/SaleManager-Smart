import React, { useState, useMemo } from 'react';
import { Customer, Supplier, PurchaseBill, Product, AppSettings, AppUser } from '../../types';
import { formatCurrency, formatPrecise, formatDate, formatQuantity, getQuantityDecimals, roundQuantity } from '../../utils/formatters';
import {
  exportPurchasesToExcel,
  downloadPurchaseTemplate,
  parseExcelFile,
  parseExcelSheetByName,
  PURCHASE_IMPORT_SHEET_NAME,
  exportSuppliersToExcel,
  downloadSupplierTemplate,
  EXCEL_IMPORT_ACCEPT,
} from '../../services/excelService';
import { PurchaseFormModal } from './PurchaseFormModal';
import { PurchaseDetailModal } from './PurchaseDetailModal';
import { SupplierModal } from './SupplierModal';
import { BatchUpdateSuppliersModal } from './BatchUpdateSuppliersModal';
import { AddSuppliersToCustomersModal } from './AddSuppliersToCustomersModal';
import { SupplierCustomerSyncModal } from './SupplierCustomerSyncModal';
import {
  compareSupplierWithCustomers,
  SupplierCustomerComparison,
} from '../../services/supplierCustomerSyncService';
import { ColumnVisibilityMenu, ColumnOption } from '../Common/ColumnVisibilityMenu';
import { ExcelDuplicateConflictModal, ConflictItem } from '../Common/ExcelDuplicateConflictModal';
import { CatalogExcelImportModal, CatalogImportCheckItem, CatalogImportFieldDiff } from '../Common/CatalogExcelImportModal';
import { PurchaseExcelSyncModal, ParsedBillCheck, ParsedItemCheck } from './PurchaseExcelSyncModal';
import { useConfirm } from '../../context/ConfirmContext';
import {
  Package,
  Plus,
  Search,
  Building2,
  FileSpreadsheet,
  Download,
  Upload,
  Edit,
  Trash2,
  Eye,
  Layers,
  ClipboardList,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Info,
  CheckSquare,
  Square,
  Calendar,
  X,
  UserPlus,
  RefreshCw,
  CheckCircle2
} from 'lucide-react';

const PURCHASE_DETAIL_COLS_STORAGE_KEY = 'sm_cols_purchase_details_v1';

const PURCHASE_DETAIL_COLUMNS: ColumnOption[] = [
  { key: 'select', label: 'Chọn', required: true },
  { key: 'stt', label: 'STT', required: true },
  { key: 'billNo', label: 'Mã phiếu (Bill No)', required: true },
  { key: 'purchaseDate', label: 'Ngày nhập' },
  { key: 'supplierTaxCode', label: 'MST' },
  { key: 'supplierCode', label: 'Đơn vị CC' },
  { key: 'supplierName', label: 'Tên Đơn vị CC' },
  { key: 'productCode', label: 'Mã HH' },
  { key: 'productName', label: 'Tên Hàng Hóa' },
  { key: 'purchaseUnit', label: 'ĐVT_Mua' },
  { key: 'quantity', label: 'Số lượng' },
  { key: 'unitPrice', label: 'Đơn giá nhập (10 số TP)' },
  { key: 'amount', label: 'Thành tiền' },
  { key: 'vatRate', label: 'Thuế %' },
  { key: 'vatAmount', label: 'Tiền thuế GTGT' },
  { key: 'billSubtotal', label: 'Thành tiền tổng Bill' },
  { key: 'billTotalVat', label: 'Tổng thuế GTGT' },
  { key: 'billTotalAmount', label: 'TT thanh toán' },
  { key: 'cumulativeQuantity', label: 'SL nhập lũy kế' },
  { key: 'actions', label: 'Thao tác', required: true },
];

const DEFAULT_PURCHASE_DETAIL_COL_KEYS = PURCHASE_DETAIL_COLUMNS.map((c) => c.key);

type ReceiptDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

const toLocalDateStr = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

interface InventoryManagerProps {
  purchases: PurchaseBill[];
  suppliers: Supplier[];
  customers?: Customer[];
  products: Product[];
  currentUser: AppUser;
  settings: AppSettings;
  onSavePurchase: (bill: PurchaseBill) => void;
  onDeletePurchase: (billId: string) => void;
  onBatchDeletePurchases?: (billIds: string[]) => void;
  onBatchUpdatePurchases: (bills: PurchaseBill[]) => void;
  onSaveSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplierId: string) => void;
  onBatchDeleteSuppliers?: (supplierIds: string[]) => void;
  onBatchUpdateSuppliers?: (suppliers: Supplier[]) => void;
  onSaveCustomer?: (customer: Customer) => void;
  onBatchUpdateCustomers?: (customers: Customer[]) => void;
  onAddNewProduct: (product: Product) => void;
  onBatchUpdateProducts?: (products: Product[]) => void;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  purchases,
  suppliers,
  customers = [],
  products,
  currentUser,
  settings,
  onSavePurchase,
  onDeletePurchase,
  onBatchDeletePurchases,
  onBatchUpdatePurchases,
  onSaveSupplier,
  onDeleteSupplier,
  onBatchDeleteSuppliers,
  onBatchUpdateSuppliers,
  onSaveCustomer,
  onBatchUpdateCustomers,
  onAddNewProduct,
  onBatchUpdateProducts,
}) => {
  const confirm = useConfirm();
  const isEnterprise = settings.uiTheme === 'enterprise_minimal';
  const isAdmin = currentUser?.role === 'admin';
  const [activeSubTab, setActiveSubTab] = useState<'receipts' | 'purchases' | 'suppliers'>('receipts');

  // Excel Purchase Inspection & Sync Modal
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [parsedExcelBills, setParsedExcelBills] = useState<ParsedBillCheck[]>([]);

  // Fast set of existing product codes for checking uncataloged items (báo đỏ)
  const existingProductCodesMap = useMemo(
    () => new Set(products.map((p) => p.code.trim().toUpperCase())),
    [products]
  );

  // Fast sets of existing suppliers for checking uncataloged / missing suppliers
  const existingSupplierMap = useMemo(() => {
    const codeSet = new Set<string>();
    const taxSet = new Set<string>();
    const nameSet = new Set<string>();
    suppliers.forEach((s) => {
      if (s.code?.trim()) codeSet.add(s.code.trim().toUpperCase());
      if (s.taxCode?.trim()) taxSet.add(s.taxCode.trim().toUpperCase());
      if (s.name?.trim()) nameSet.add(s.name.trim().toLowerCase());
    });
    return { codeSet, taxSet, nameSet };
  }, [suppliers]);

  // Helpers to check missing product code or uncataloged product
  const isItemMissingProductCode = (item: { productCode?: string }) => {
    const code = (item.productCode || '').trim();
    if (!code) return true;
    return !existingProductCodesMap.has(code.toUpperCase());
  };

  const isBillMissingProduct = (bill: PurchaseBill) => {
    if (!bill.items || bill.items.length === 0) return true;
    return bill.items.some((it) => isItemMissingProductCode(it));
  };

  // Helper to check missing or uncataloged supplier
  const isBillMissingSupplier = (bill: PurchaseBill) => {
    const supCode = (bill.supplierCode || '').trim().toUpperCase();
    const supTax = (bill.supplierTaxCode || '').trim().toUpperCase();
    const supName = (bill.supplierName || '').trim().toLowerCase();

    // If completely empty code and name
    if (!supCode && !supName) return true;
    if (!supCode || supCode === 'NCC-MOI' || supCode === 'CHUA-CO-NCC') return true;

    const matchCode = existingSupplierMap.codeSet.has(supCode);
    const matchTax = supTax ? existingSupplierMap.taxSet.has(supTax) : false;
    const matchName = supName ? existingSupplierMap.nameSet.has(supName) : false;

    return !matchCode && !matchTax && !matchName;
  };

  // Filter by missing product code or missing supplier (Requirement: lọc phiếu chưa có mã hàng, đơn vị cung cấp)
  const [missingFilter, setMissingFilter] = useState<'all' | 'missing_product' | 'missing_supplier' | 'missing_both' | 'missing_any'>('all');

  // Real-time bill counts for missing info
  const missingInfoStats = useMemo(() => {
    let missingProductBills = 0;
    let missingSupplierBills = 0;
    let missingBothBills = 0;
    let missingAnyBills = 0;

    purchases.forEach((b) => {
      const missProd = isBillMissingProduct(b);
      const missSup = isBillMissingSupplier(b);
      if (missProd) missingProductBills++;
      if (missSup) missingSupplierBills++;
      if (missProd && missSup) missingBothBills++;
      if (missProd || missSup) missingAnyBills++;
    });

    return {
      missingProductBills,
      missingSupplierBills,
      missingBothBills,
      missingAnyBills,
    };
  }, [purchases, existingProductCodesMap, existingSupplierMap]);

  // Duplicate Mã phiếu (billNo) detection across all purchase bills
  const duplicateBillNos = useMemo(() => {
    const map = new Map<string, Set<string>>();
    purchases.forEach((b) => {
      const code = (b.billNo || '').trim().toUpperCase();
      if (!code) return;
      if (!map.has(code)) map.set(code, new Set());
      map.get(code)!.add(b.id);
    });
    const dupes = new Set<string>();
    map.forEach((ids, code) => {
      if (ids.size > 1) dupes.add(code);
    });
    return dupes;
  }, [purchases]);

  const duplicateBillCount = useMemo(() => {
    return purchases.filter((b) => b.billNo && duplicateBillNos.has(b.billNo.trim().toUpperCase())).length;
  }, [purchases, duplicateBillNos]);

  // Search & Date range filter (for Chi tiết nhập hàng tab)
  const [searchTerm, setSearchTerm] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [filterDuplicateBillNo, setFilterDuplicateBillNo] = useState(false);

  const hasActivePurchasesFilter =
    searchTerm.trim() !== '' ||
    startDate !== '' ||
    endDate !== '' ||
    missingFilter !== 'all' ||
    filterDuplicateBillNo;

  const handleResetPurchasesFilter = () => {
    setSearchTerm('');
    setStartDate('');
    setEndDate('');
    setMissingFilter('all');
    setFilterDuplicateBillNo(false);
  };

  // Column visibility state for Chi tiết nhập hàng (Đầu vào)
  const [visibleDetailColumns, setVisibleDetailColumns] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(PURCHASE_DETAIL_COLS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const requiredKeys = PURCHASE_DETAIL_COLUMNS.filter((c) => c.required).map((c) => c.key);
          return Array.from(new Set([...requiredKeys, ...parsed]));
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_PURCHASE_DETAIL_COL_KEYS;
  });

  const handleToggleDetailColumn = (key: string) => {
    const col = PURCHASE_DETAIL_COLUMNS.find((c) => c.key === key);
    if (col?.required) return;
    setVisibleDetailColumns((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        localStorage.setItem(PURCHASE_DETAIL_COLS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleShowAllDetailColumns = () => {
    setVisibleDetailColumns(DEFAULT_PURCHASE_DETAIL_COL_KEYS);
    try {
      localStorage.setItem(PURCHASE_DETAIL_COLS_STORAGE_KEY, JSON.stringify(DEFAULT_PURCHASE_DETAIL_COL_KEYS));
    } catch {
      // ignore
    }
  };

  const isDetailColVisible = (key: string) => visibleDetailColumns.includes(key);
  const visibleDetailColCount = PURCHASE_DETAIL_COLUMNS.filter((c) => isDetailColVisible(c.key)).length;
  const leadingDetailColCount = [
    'select',
    'stt',
    'billNo',
    'purchaseDate',
    'supplierTaxCode',
    'supplierCode',
    'supplierName',
    'productCode',
    'productName',
    'purchaseUnit',
    'quantity',
    'unitPrice',
    'amount',
    'vatRate',
    'vatAmount',
  ].filter((k) => isDetailColVisible(k)).length;

  // Selected bills for batch delete
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);

  // Filters, sort & multi-select for Danh sách phiếu nhập tab
  const [receiptSearchTerm, setReceiptSearchTerm] = useState('');
  const [receiptStartDate, setReceiptStartDate] = useState('');
  const [receiptEndDate, setReceiptEndDate] = useState('');
  const [receiptDatePreset, setReceiptDatePreset] = useState<ReceiptDatePreset>('all');
  const [receiptSupplierFilter, setReceiptSupplierFilter] = useState<string>('all');
  const [receiptFilterDuplicate, setReceiptFilterDuplicate] = useState(false);
  const [receiptSortField, setReceiptSortField] = useState<'billNo' | 'purchaseDate' | 'supplierCode'>('purchaseDate');
  const [receiptSortDirection, setReceiptSortDirection] = useState<'asc' | 'desc'>('desc');
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<string[]>([]);

  const handleApplyReceiptDatePreset = (preset: ReceiptDatePreset) => {
    setReceiptDatePreset(preset);
    const now = new Date();
    const todayStr = toLocalDateStr(now);

    if (preset === 'all') {
      setReceiptStartDate('');
      setReceiptEndDate('');
    } else if (preset === 'today') {
      setReceiptStartDate(todayStr);
      setReceiptEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = toLocalDateStr(y);
      setReceiptStartDate(yStr);
      setReceiptEndDate(yStr);
    } else if (preset === '7days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      setReceiptStartDate(toLocalDateStr(d));
      setReceiptEndDate(todayStr);
    } else if (preset === '30days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      setReceiptStartDate(toLocalDateStr(d));
      setReceiptEndDate(todayStr);
    } else if (preset === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setReceiptStartDate(toLocalDateStr(start));
      setReceiptEndDate(todayStr);
    } else if (preset === 'last_month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      setReceiptStartDate(toLocalDateStr(start));
      setReceiptEndDate(toLocalDateStr(end));
    } else if (preset === 'this_year') {
      const start = new Date(now.getFullYear(), 0, 1);
      setReceiptStartDate(toLocalDateStr(start));
      setReceiptEndDate(todayStr);
    }
  };

  const handleSortReceipts = (field: 'billNo' | 'purchaseDate' | 'supplierCode') => {
    if (receiptSortField === field) {
      setReceiptSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setReceiptSortField(field);
      setReceiptSortDirection(field === 'purchaseDate' ? 'desc' : 'asc');
    }
  };

  const hasActiveReceiptFilter =
    receiptSearchTerm.trim() !== '' ||
    receiptStartDate !== '' ||
    receiptEndDate !== '' ||
    receiptSupplierFilter !== 'all' ||
    receiptFilterDuplicate;

  const handleResetReceiptFilter = () => {
    setReceiptSearchTerm('');
    setReceiptStartDate('');
    setReceiptEndDate('');
    setReceiptDatePreset('all');
    setReceiptSupplierFilter('all');
    setReceiptFilterDuplicate(false);
  };

  // Modals
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<PurchaseBill | null>(null);
  const [viewingBill, setViewingBill] = useState<PurchaseBill | null>(null);

  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);

  const purchaseDecimals = settings.purchasePriceDecimals ?? 10;
  const quantityDecimals = getQuantityDecimals(settings);

  // Flattened items view with cumulative quantities and bill grouping
  const flattenedPurchaseItems = useMemo(() => {
    // 1. Calculate cumulative quantity chronologically (oldest to newest)
    const chronologicalBills = [...purchases].sort((a, b) =>
      a.purchaseDate.localeCompare(b.purchaseDate) || a.createdAt.localeCompare(b.createdAt)
    );

    const cumulativeMap = new Map<string, number>();
    const itemCumulativeMap = new Map<string, number>();

    for (const bill of chronologicalBills) {
      for (const item of bill.items) {
        const prevCumulative = cumulativeMap.get(item.productCode) || 0;
        const currentCumulative = prevCumulative + item.quantity;
        cumulativeMap.set(item.productCode, currentCumulative);
        itemCumulativeMap.set(`${bill.id}_${item.id}`, currentCumulative);
      }
    }

    // 2. Sort bills newest first for display, preserving item order within each bill
    const displayBills = [...purchases].sort((a, b) =>
      b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt)
    );

    const rows: any[] = [];

    for (const bill of displayBills) {
      if (!bill.items || bill.items.length === 0) {
        rows.push({
          billId: bill.id,
          billNo: bill.billNo,
          purchaseDate: bill.purchaseDate,
          supplierCode: bill.supplierCode,
          supplierTaxCode: bill.supplierTaxCode,
          supplierName: bill.supplierName,
          itemId: `empty-${bill.id}`,
          itemIndex: 0,
          isFirstRowInBill: true,
          totalItemsInBill: 0,
          productCode: '',
          productName: '(Phiếu chưa có mặt hàng nào)',
          purchaseUnit: '—',
          quantity: 0,
          unitPrice: 0,
          amount: 0,
          vatRate: 0,
          vatAmount: 0,
          billSubtotal: bill.subtotal || 0,
          billTotalVat: bill.totalVat || 0,
          billTotalAmount: bill.totalAmount || 0,
          billPaidAmount: bill.paidAmount || 0,
          billPaymentStatus: bill.paymentStatus || 'unpaid',
          cumulativeQuantity: 0,
          rawBill: bill,
        });
        continue;
      }

      bill.items.forEach((item, itemIdx) => {
        const currentCumulative = itemCumulativeMap.get(`${bill.id}_${item.id}`) ?? item.quantity;

        rows.push({
          billId: bill.id,
          billNo: bill.billNo,
          purchaseDate: bill.purchaseDate,
          supplierCode: bill.supplierCode,
          supplierTaxCode: bill.supplierTaxCode,
          supplierName: bill.supplierName,
          itemId: item.id,
          itemIndex: itemIdx,
          isFirstRowInBill: itemIdx === 0,
          totalItemsInBill: bill.items.length,
          productCode: item.productCode,
          productName: item.productName,
          purchaseUnit: item.purchaseUnit,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          amount: item.amount,
          vatRate: item.vatRate,
          vatAmount: item.vatAmount,
          billSubtotal: bill.subtotal,
          billTotalVat: bill.totalVat,
          billTotalAmount: bill.totalAmount,
          billPaidAmount: bill.paidAmount,
          billPaymentStatus: bill.paymentStatus,
          cumulativeQuantity: currentCumulative,
          rawBill: bill,
        });
      });
    }

    // Filter by date range (Requirement 5)
    let filtered = rows;
    if (startDate || endDate) {
      filtered = filtered.filter(
        (r) => (!startDate || r.purchaseDate >= startDate) && (!endDate || r.purchaseDate <= endDate)
      );
    }

    // Filter by search query
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.billNo.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.productCode.toLowerCase().includes(q) ||
          r.supplierName.toLowerCase().includes(q) ||
          (r.supplierCode && r.supplierCode.toLowerCase().includes(q)) ||
          (r.supplierTaxCode && r.supplierTaxCode.toLowerCase().includes(q))
      );
    }

    // Filter by missing product code or missing supplier (Requirement: lọc phiếu chưa có mã hàng, đơn vị cung cấp)
    if (missingFilter !== 'all') {
      filtered = filtered.filter((r) => {
        const missProd = isBillMissingProduct(r.rawBill);
        const missSup = isBillMissingSupplier(r.rawBill);
        if (missingFilter === 'missing_product') return missProd;
        if (missingFilter === 'missing_supplier') return missSup;
        if (missingFilter === 'missing_both') return missProd && missSup;
        if (missingFilter === 'missing_any') return missProd || missSup;
        return true;
      });
    }

    // Filter by duplicate Mã phiếu
    if (filterDuplicateBillNo) {
      filtered = filtered.filter((r) => r.billNo && duplicateBillNos.has(r.billNo.trim().toUpperCase()));
    }

    return filtered;
  }, [purchases, searchTerm, startDate, endDate, missingFilter, filterDuplicateBillNo, duplicateBillNos, existingProductCodesMap, existingSupplierMap]);

  // Unique bill IDs currently visible in the table
  const uniqueFilteredBillIds = useMemo(() => {
    return Array.from(new Set(flattenedPurchaseItems.map((r) => r.billId)));
  }, [flattenedPurchaseItems]);

  const handleToggleSelectAllBills = () => {
    if (selectedBillIds.length === uniqueFilteredBillIds.length) {
      setSelectedBillIds([]);
    } else {
      setSelectedBillIds(uniqueFilteredBillIds);
    }
  };

  const handleToggleSelectBill = (billId: string) => {
    setSelectedBillIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const handleBatchDeletePurchases = async () => {
    if (selectedBillIds.length === 0) {
      alert('Vui lòng chọn ít nhất một phiếu nhập kho để xóa.');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận xóa phiếu nhập hàng hàng loạt',
      message: `Bạn có chắc chắn muốn xóa vĩnh viễn ${selectedBillIds.length} phiếu nhập kho đã chọn không? Thao tác này sẽ cập nhật lại số lượng tồn kho và công nợ!`,
      confirmText: 'Xác nhận xóa',
      type: 'danger',
    });
    if (ok) {
      if (onBatchDeletePurchases) {
        onBatchDeletePurchases(selectedBillIds);
      } else {
        selectedBillIds.forEach((id) => onDeletePurchase(id));
      }
      setSelectedBillIds([]);
    }
  };

  // Aggregate KPI stats for purchases
  const kpiStats = useMemo(() => {
    let totalQuantity = 0;
    let totalSubtotal = 0;
    let totalVat = 0;
    let totalAmount = 0;
    const uniqueBillIds = new Set<string>();

    flattenedPurchaseItems.forEach((r) => {
      totalQuantity += r.quantity || 0;
      if (!uniqueBillIds.has(r.billId)) {
        uniqueBillIds.add(r.billId);
        totalSubtotal += r.billSubtotal || 0;
        totalVat += r.billTotalVat || 0;
        totalAmount += r.billTotalAmount || 0;
      }
    });

    return {
      billCount: uniqueBillIds.size,
      rowCount: flattenedPurchaseItems.length,
      totalQuantity,
      totalSubtotal,
      totalVat,
      totalAmount,
    };
  }, [flattenedPurchaseItems]);

  // Supplier dropdown options for Danh sách phiếu nhập
  const receiptSupplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    suppliers.forEach((s) => {
      const code = (s.code || '').trim();
      if (code) map.set(code, s.name || code);
    });
    purchases.forEach((b) => {
      const code = (b.supplierCode || '').trim();
      if (code && !map.has(code)) {
        map.set(code, b.supplierName || code);
      }
    });
    return Array.from(map.entries())
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  }, [suppliers, purchases]);

  // Filtered and sorted receipt bills for Danh sách phiếu nhập
  const filteredReceipts = useMemo(() => {
    let list = [...purchases];

    if (receiptStartDate || receiptEndDate) {
      list = list.filter(
        (b) => (!receiptStartDate || b.purchaseDate >= receiptStartDate) && (!receiptEndDate || b.purchaseDate <= receiptEndDate)
      );
    }

    if (receiptSupplierFilter !== 'all') {
      list = list.filter((b) => (b.supplierCode || '').trim() === receiptSupplierFilter);
    }

    if (receiptFilterDuplicate) {
      list = list.filter((b) => b.billNo && duplicateBillNos.has(b.billNo.trim().toUpperCase()));
    }

    if (receiptSearchTerm.trim()) {
      const q = receiptSearchTerm.toLowerCase();
      list = list.filter(
        (b) =>
          (b.billNo || '').toLowerCase().includes(q) ||
          (b.supplierName || '').toLowerCase().includes(q) ||
          (b.supplierCode || '').toLowerCase().includes(q) ||
          (b.supplierTaxCode || '').toLowerCase().includes(q)
      );
    }

    const dir = receiptSortDirection === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (receiptSortField === 'billNo') {
        const cmp = (a.billNo || '').localeCompare(b.billNo || '', 'vi', { numeric: true });
        return cmp !== 0 ? cmp * dir : (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
      }
      if (receiptSortField === 'supplierCode') {
        const cmp = (a.supplierCode || '').localeCompare(b.supplierCode || '', 'vi', { numeric: true });
        return cmp !== 0 ? cmp * dir : (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
      }
      const dateCmp = (a.purchaseDate || '').localeCompare(b.purchaseDate || '');
      if (dateCmp !== 0) return dateCmp * dir;
      return (a.createdAt || '').localeCompare(b.createdAt || '') * dir;
    });

    return list;
  }, [
    purchases,
    receiptStartDate,
    receiptEndDate,
    receiptSupplierFilter,
    receiptFilterDuplicate,
    receiptSearchTerm,
    receiptSortField,
    receiptSortDirection,
    duplicateBillNos,
  ]);

  const receiptTotals = useMemo(() => {
    return filteredReceipts.reduce(
      (acc, b) => {
        acc.subtotal += b.subtotal || 0;
        acc.totalVat += b.totalVat || 0;
        acc.totalAmount += b.totalAmount || 0;
        return acc;
      },
      { subtotal: 0, totalVat: 0, totalAmount: 0 }
    );
  }, [filteredReceipts]);

  const handleToggleSelectAllReceipts = () => {
    if (!isAdmin) return;
    if (filteredReceipts.length > 0 && selectedReceiptIds.length === filteredReceipts.length) {
      setSelectedReceiptIds([]);
    } else {
      setSelectedReceiptIds(filteredReceipts.map((b) => b.id));
    }
  };

  const handleToggleSelectReceipt = (billId: string) => {
    if (!isAdmin) return;
    setSelectedReceiptIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const handleBatchDeleteReceipts = async () => {
    if (!isAdmin || selectedReceiptIds.length === 0) return;
    const ok = await confirm({
      title: 'Xác nhận xóa phiếu nhập kho đã chọn',
      message: `Bạn có chắc chắn muốn xóa vĩnh viễn ${selectedReceiptIds.length} phiếu nhập kho đã chọn không? Thao tác này sẽ cập nhật lại tồn kho và công nợ nhà cung cấp!`,
      confirmText: 'Xác nhận xóa',
      type: 'danger',
    });
    if (ok) {
      if (onBatchDeletePurchases) {
        onBatchDeletePurchases(selectedReceiptIds);
      } else {
        selectedReceiptIds.forEach((id) => onDeletePurchase(id));
      }
      setSelectedReceiptIds([]);
    }
  };

  // Filtered suppliers with duplicate tax filtering, customer diff filtering, multi-select & sorting
  const [supplierFilterDuplicateTax, setSupplierFilterDuplicateTax] = useState(false);
  const [supplierFilterCustomerDiff, setSupplierFilterCustomerDiff] = useState(false);
  const [supplierSortField, setSupplierSortField] = useState<'default' | 'code' | 'taxCode'>('default');
  const [supplierSortDirection, setSupplierSortDirection] = useState<'asc' | 'desc'>('asc');

  // Supplier multi-select & batch actions state
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [isBatchUpdateSuppliersOpen, setIsBatchUpdateSuppliersOpen] = useState(false);
  const [suppliersToAddCustomer, setSuppliersToAddCustomer] = useState<Supplier[] | null>(null);
  const [syncModalSuppliers, setSyncModalSuppliers] = useState<Supplier[] | null>(null);
  const [syncModalInitialFilter, setSyncModalInitialFilter] = useState<'all' | 'diff' | 'matched_same' | 'unmatched' | undefined>(undefined);
  const [supplierActionBanner, setSupplierActionBanner] = useState<string | null>(null);

  // Compare suppliers against Customers catalog (by Code & Tax Code)
  const supplierComparisonMap = useMemo(() => {
    const map = new Map<string, SupplierCustomerComparison>();
    suppliers.forEach((s) => {
      map.set(s.id, compareSupplierWithCustomers(s, customers));
    });
    return map;
  }, [suppliers, customers]);

  const supplierCustomerDiffCount = useMemo(() => {
    let count = 0;
    suppliers.forEach((s) => {
      if (supplierComparisonMap.get(s.id)?.hasDiff) {
        count += 1;
      }
    });
    return count;
  }, [suppliers, supplierComparisonMap]);

  // Duplicate tax codes check for suppliers (REQUIREMENT: nếu trong danh mục có trùng mã số thuế thì bôi đỏ)
  const duplicateSupplierTaxCodes = useMemo(() => {
    const counts = new Map<string, number>();
    suppliers.forEach((s) => {
      const t = s.taxCode?.trim();
      if (t) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    });
    const dupes = new Set<string>();
    counts.forEach((count, tax) => {
      if (count > 1) dupes.add(tax);
    });
    return dupes;
  }, [suppliers]);

  const duplicateSupplierCount = useMemo(() => {
    return suppliers.filter((s) => s.taxCode && duplicateSupplierTaxCodes.has(s.taxCode.trim())).length;
  }, [suppliers, duplicateSupplierTaxCodes]);

  const filteredSuppliers = useMemo(() => {
    let list = suppliers;
    if (supplierSearch.trim()) {
      const q = supplierSearch.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          (s.softwareCode && s.softwareCode.toLowerCase().includes(q)) ||
          (s.reconciliationName && s.reconciliationName.toLowerCase().includes(q)) ||
          s.taxCode.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q)
      );
    }

    if (supplierFilterDuplicateTax) {
      list = list.filter((s) => s.taxCode && duplicateSupplierTaxCodes.has(s.taxCode.trim()));
    }

    if (supplierFilterCustomerDiff) {
      list = list.filter((s) => supplierComparisonMap.get(s.id)?.hasDiff);
    }

    if (supplierSortField !== 'default') {
      list = [...list].sort((a, b) => {
        let valA = '';
        let valB = '';
        if (supplierSortField === 'code') {
          valA = a.code || '';
          valB = b.code || '';
        } else if (supplierSortField === 'taxCode') {
          valA = a.taxCode || '';
          valB = b.taxCode || '';
        }

        if (!valA && valB) return 1;
        if (valA && !valB) return -1;
        if (!valA && !valB) return 0;

        const cmp = valA.localeCompare(valB, 'vi', { numeric: true, sensitivity: 'base' });
        return supplierSortDirection === 'asc' ? cmp : -cmp;
      });
    }

    return list;
  }, [
    suppliers,
    supplierSearch,
    supplierFilterDuplicateTax,
    supplierFilterCustomerDiff,
    duplicateSupplierTaxCodes,
    supplierComparisonMap,
    supplierSortField,
    supplierSortDirection,
  ]);

  const validSelectedSupplierIds = useMemo(() => {
    const existingIds = new Set(suppliers.map((s) => s.id));
    return selectedSupplierIds.filter((id) => existingIds.has(id));
  }, [selectedSupplierIds, suppliers]);

  const selectedSuppliersList = useMemo(() => {
    const idSet = new Set(validSelectedSupplierIds);
    return suppliers.filter((s) => idSet.has(s.id));
  }, [suppliers, validSelectedSupplierIds]);

  const allFilteredSuppliersSelected = useMemo(() => {
    if (filteredSuppliers.length === 0) return false;
    const idSet = new Set(validSelectedSupplierIds);
    return filteredSuppliers.every((s) => idSet.has(s.id));
  }, [filteredSuppliers, validSelectedSupplierIds]);

  const handleToggleSelectAllSuppliers = () => {
    const filteredIds = filteredSuppliers.map((s) => s.id);
    if (filteredIds.length === 0) return;
    if (allFilteredSuppliersSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedSupplierIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedSupplierIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleToggleSelectSupplier = (supplierId: string) => {
    setSelectedSupplierIds((prev) =>
      prev.includes(supplierId) ? prev.filter((id) => id !== supplierId) : [...prev, supplierId]
    );
  };

  const handleBatchDeleteSelectedSuppliers = async () => {
    if (validSelectedSupplierIds.length === 0) return;
    const ok = await confirm({
      title: 'Xác nhận xóa đơn vị cung cấp đã chọn',
      message: `Bạn có chắc chắn muốn xóa ${validSelectedSupplierIds.length} đơn vị cung cấp đã chọn khỏi danh mục không?`,
      confirmText: `Xóa ${validSelectedSupplierIds.length} ĐVCC`,
      type: 'danger',
    });
    if (!ok) return;

    if (onBatchDeleteSuppliers) {
      onBatchDeleteSuppliers(validSelectedSupplierIds);
    } else {
      validSelectedSupplierIds.forEach((id) => onDeleteSupplier(id));
    }
    setSupplierActionBanner(`Đã xóa ${validSelectedSupplierIds.length} đơn vị cung cấp khỏi danh mục.`);
    setSelectedSupplierIds([]);
  };

  const handleApplyBatchUpdateSuppliers = (updatedSuppliers: Supplier[]) => {
    if (updatedSuppliers.length === 0) return;
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(updatedSuppliers);
    } else {
      updatedSuppliers.forEach((s) => onSaveSupplier(s));
    }
    setSupplierActionBanner(`Đã cập nhật thông tin cho ${updatedSuppliers.length} đơn vị cung cấp.`);
    setSelectedSupplierIds([]);
  };

  const handleApplyAddSuppliersToCustomers = (customersToSave: Customer[]) => {
    if (customersToSave.length === 0) return;
    if (onBatchUpdateCustomers) {
      onBatchUpdateCustomers(customersToSave);
    } else if (onSaveCustomer) {
      customersToSave.forEach((c) => onSaveCustomer(c));
    }
    setSupplierActionBanner(
      `Đã thêm/cập nhật ${customersToSave.length} đơn vị vào Danh sách Khách hàng (Mặc định: Tổ chức).`
    );
    setSelectedSupplierIds([]);
  };

  const handleApplySyncFromCustomers = (updatedSuppliers: Supplier[]) => {
    if (updatedSuppliers.length === 0) return;
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(updatedSuppliers);
    } else {
      updatedSuppliers.forEach((s) => onSaveSupplier(s));
    }
    setSupplierActionBanner(
      `Đã đồng bộ thông tin cho ${updatedSuppliers.length} đơn vị cung cấp từ Danh sách Khách hàng.`
    );
  };

  const handleSupplierSort = (field: 'code' | 'taxCode') => {
    if (supplierSortField === field) {
      setSupplierSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupplierSortField(field);
      setSupplierSortDirection('asc');
    }
  };

  // Supplier Excel Import Check State
  const [supplierImportModalOpen, setSupplierImportModalOpen] = useState(false);
  const [supplierImportCheckItems, setSupplierImportCheckItems] = useState<CatalogImportCheckItem<Supplier>[]>([]);
  const [supplierImportFileName, setSupplierImportFileName] = useState<string>('');

  // Purchase Bill Excel Duplicate State
  const [purchaseConflictModalOpen, setPurchaseConflictModalOpen] = useState(false);
  const [pendingPurchaseConflicts, setPendingPurchaseConflicts] = useState<ConflictItem[]>([]);
  const [pendingNewBills, setPendingNewBills] = useState<PurchaseBill[]>([]);
  const [pendingOverwrittenBills, setPendingOverwrittenBills] = useState<PurchaseBill[]>([]);
  const [totalBillsImportedCount, setTotalBillsImportedCount] = useState(0);

  const handleSupplierExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const rows = await parseExcelFile(file);
      if (!rows || rows.length === 0) {
        alert('File Excel rỗng.');
        e.target.value = '';
        return;
      }

      const importedByCode = new Map<string, Supplier>();
      rows.forEach((r: any, idx: number) => {
        const sCode = String(r['Mã đơn vị CC'] || r['Mã NCC'] || r['Đơn vị CC'] || `NCC-IMP-${Date.now()}-${idx}`).trim().toUpperCase();
        const rawName = String(r['Tên đơn vị cung cấp'] || r['Tên NCC'] || r['Tên ĐVCC'] || 'NHÀ CUNG CẤP MỚI').trim();
        const sName = rawName.toUpperCase();
        const rawShort = String(r['Tên gợi nhớ'] || sName).trim();
        const sShort = rawShort.toUpperCase();
        const sSoftwareCode = String(r['Mã Phần Mềm'] || r['Mã phần mềm'] || r['Mã PM'] || '').trim();
        const sReconciliationName = String(r['Tên Đối Chiếu'] || r['Tên đối chiếu'] || '').trim();
        const sTax = String(r['Mã Số Thuế'] || r['Mã số thuế'] || r['MST'] || '').trim();
        const sPhone = String(r['Số điện thoại'] || r['SĐT'] || '').trim();
        const sAddr = String(r['Địa chỉ'] || '').trim();
        const sNotes = String(r['Ghi chú'] || '').trim();

        importedByCode.set(sCode, {
          id: `sup-imp-${Date.now()}-${idx}`,
          code: sCode,
          name: sName,
          shortName: sShort,
          softwareCode: sSoftwareCode,
          reconciliationName: sReconciliationName,
          taxCode: sTax,
          phone: sPhone,
          address: sAddr,
          notes: sNotes,
          createdAt: new Date().toISOString().slice(0, 10),
        });
      });

      const existingMap = new Map<string, Supplier>();
      suppliers.forEach((s) => existingMap.set(s.code.toUpperCase(), s));

      const checkItems: CatalogImportCheckItem<Supplier>[] = Array.from(importedByCode.values()).map((item) => {
        const existing = existingMap.get(item.code.toUpperCase());
        const previewFields = [
          { label: 'Tên gợi nhớ', value: item.shortName || '' },
          { label: 'MST', value: item.taxCode || '' },
          { label: 'SĐT', value: item.phone || '' },
          { label: 'Địa chỉ', value: item.address || '' },
          ...(item.softwareCode ? [{ label: 'Mã PM', value: item.softwareCode }] : []),
          ...(item.reconciliationName ? [{ label: 'Tên ĐC', value: item.reconciliationName }] : []),
        ];

        if (!existing) {
          return {
            code: item.code,
            name: item.name,
            status: 'new',
            diffs: [],
            previewFields,
            incomingItem: item,
          };
        }

        const fieldPairs: Array<{ label: string; oldVal: string; newVal: string }> = [
          { label: 'Tên nhà cung cấp', oldVal: (existing.name || '').trim(), newVal: (item.name || '').trim() },
          { label: 'Tên gợi nhớ', oldVal: (existing.shortName || '').trim(), newVal: (item.shortName || '').trim() },
          { label: 'Mã phần mềm', oldVal: (existing.softwareCode || '').trim(), newVal: (item.softwareCode || '').trim() },
          { label: 'Tên đối chiếu', oldVal: (existing.reconciliationName || '').trim(), newVal: (item.reconciliationName || '').trim() },
          { label: 'MST', oldVal: (existing.taxCode || '').trim(), newVal: (item.taxCode || '').trim() },
          { label: 'SĐT', oldVal: (existing.phone || '').trim(), newVal: (item.phone || '').trim() },
          { label: 'Địa chỉ', oldVal: (existing.address || '').trim(), newVal: (item.address || '').trim() },
          { label: 'Ghi chú', oldVal: (existing.notes || '').trim(), newVal: (item.notes || '').trim() },
        ];

        const diffs: CatalogImportFieldDiff[] = fieldPairs
          .filter((fp) => fp.oldVal !== fp.newVal)
          .map((fp) => ({ label: fp.label, oldValue: fp.oldVal, newValue: fp.newVal }));

        return {
          code: item.code,
          name: item.name,
          status: diffs.length > 0 ? 'changed' : 'unchanged',
          diffs,
          previewFields,
          incomingItem: {
            ...item,
            id: existing.id,
            createdAt: existing.createdAt,
          },
          existingId: existing.id,
        };
      });

      setSupplierImportFileName(file.name);
      setSupplierImportCheckItems(checkItems);
      setSupplierImportModalOpen(true);
      e.target.value = '';
    } catch (err: any) {
      alert(`Lỗi đọc file Excel: ${err.message}`);
      e.target.value = '';
    }
  };

  const handleConfirmSupplierImport = (selectedNew: Supplier[], selectedUpdates: Supplier[]) => {
    const payload = [...selectedUpdates, ...selectedNew];
    if (payload.length === 0) {
      setSupplierImportModalOpen(false);
      return;
    }
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(payload);
    } else {
      payload.forEach(onSaveSupplier);
    }
    setSupplierImportModalOpen(false);
    alert(
      `Đã hoàn tất nhập danh mục nhà cung cấp từ Excel: thêm mới ${selectedNew.length} mã, cập nhật ${selectedUpdates.length} mã!`
    );
  };

  // Skip duplicate purchase bills (keep existing, import new)
  const handleSkipPurchaseDuplicates = () => {
    onBatchUpdatePurchases([...purchases, ...pendingNewBills]);
    setPurchaseConflictModalOpen(false);
    alert(`Đã bỏ qua các phiếu trùng. Đã thêm thành công ${pendingNewBills.length} phiếu nhập kho mới từ Excel!`);
  };

  // Overwrite duplicate purchase bills (update existing with Excel data, add new)
  const handleOverwritePurchaseDuplicates = () => {
    onBatchUpdatePurchases(pendingOverwrittenBills);
    setPurchaseConflictModalOpen(false);
    alert(`Đã cập nhật/thêm thành công ${pendingOverwrittenBills.length} phiếu nhập kho từ Excel!`);
  };

  // Handle Excel Import Purchases with Product & Supplier Validation and Synchronization
  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const sheetResult = await parseExcelSheetByName(file, PURCHASE_IMPORT_SHEET_NAME);
      if (!sheetResult.found) {
        const availableText =
          sheetResult.availableSheets.length > 0
            ? `\n\nCác Sheet hiện có trong file: ${sheetResult.availableSheets.join(', ')}`
            : '\n\nFile Excel không có Sheet dữ liệu nào.';
        await confirm({
          title: 'Không tìm được Sheet dữ liệu Phiếu nhập hàng',
          message: `Không tìm được Sheet có tên "${PURCHASE_IMPORT_SHEET_NAME}" trong file "${file.name}".${availableText}\n\nVui lòng kiểm tra lại tên Sheet trước khi tải lên.`,
          confirmText: 'Đã hiểu',
          cancelText: 'Đóng',
          type: 'warning',
        });
        e.target.value = '';
        return;
      }

      const rows = sheetResult.rows;
      if (!rows || rows.length === 0) {
        await confirm({
          title: 'Sheet dữ liệu trống',
          message: `Sheet "${sheetResult.sheetName}" trong file "${file.name}" không có dòng dữ liệu nào.`,
          confirmText: 'Đã hiểu',
          cancelText: 'Đóng',
          type: 'warning',
        });
        e.target.value = '';
        return;
      }

      // Group by Bill No
      const billGroups = new Map<string, any[]>();
      rows.forEach((r: any) => {
        const bNo = String(r['Mã phiếu (Bill No)'] || r['Mã phiếu'] || r['Số phiếu'] || `PNK-IMP-${Date.now()}`).trim();
        const list = billGroups.get(bNo) || [];
        list.push(r);
        billGroups.set(bNo, list);
      });

      // Prepare lookup maps
      const existingProductMap = new Map(products.map((p) => [p.code.trim().toUpperCase(), p]));
      const existingSupplierCodeMap = new Map(suppliers.map((s) => [s.code.trim().toUpperCase(), s]));
      const existingSupplierTaxMap = new Map(
        suppliers.filter((s) => s.taxCode).map((s) => [s.taxCode.trim().toUpperCase(), s])
      );
      const existingBillsMap = new Map<string, PurchaseBill>();
      purchases.forEach((p) => existingBillsMap.set(p.billNo.trim().toUpperCase(), p));

      const checkedBillsList: ParsedBillCheck[] = [];

      for (const [bNo, itemsList] of billGroups.entries()) {
        const first = itemsList[0];

        const rawSupCode =
          first['Mã đơn vị CC'] ??
          first['Mã NCC'] ??
          first['Đơn vị CC'] ??
          first['Mã Đơn vị CC'] ??
          first['Mã nhà cung cấp'] ??
          '';
        const supCode = String(rawSupCode).trim().toUpperCase();

        const rawSupName =
          first['Tên đơn vị cung cấp'] ??
          first['Tên Đơn vị CC'] ??
          first['Tên NCC'] ??
          first['Tên ĐVCC'] ??
          first['Tên nhà cung cấp'] ??
          '';
        const excelSupName = String(rawSupName).trim().toUpperCase();
        const rawSupTax = String(first['MST NCC'] || first['Mã Số Thuế'] || first['Mã số thuế'] || first['MST'] || '').trim();

        // Match supplier case-insensitively by Code or Tax
        const matchedSup = supCode
          ? existingSupplierCodeMap.get(supCode) || (rawSupTax ? existingSupplierTaxMap.get(rawSupTax.toUpperCase()) : undefined)
          : (rawSupTax ? existingSupplierTaxMap.get(rawSupTax.toUpperCase()) : undefined);

        const isNewSupplier = !matchedSup;
        const finalSupCode = matchedSup ? matchedSup.code : (supCode || 'NCC-MOI');
        const finalSupName = matchedSup ? matchedSup.name : (excelSupName || supCode || 'NHÀ CUNG CẤP MỚI');
        const finalSupTax = matchedSup?.taxCode || rawSupTax;

        let subtotal = 0;
        let totalVat = 0;

        const checkedItems: ParsedItemCheck[] = itemsList.map((row: any, idx: number) => {
          const pCode =
            String(row['Mã HH'] ?? row['Mã hàng hóa'] ?? row['Mã hàng'] ?? '')
              .trim()
              .toUpperCase() || 'PROD';

          // Check if product code exists in software's catalog (báo đỏ nếu chưa có)
          const matchedProd = existingProductMap.get(pCode);
          const finalProductCode = matchedProd ? matchedProd.code : pCode;
          const isUncataloged = !matchedProd;

          const autoFilledFields: string[] = [];

          const rawName = String(
            row['Tên Hàng Hóa'] ?? row['Tên HH'] ?? row['Tên hàng hóa'] ?? row['Tên hàng'] ?? ''
          ).trim();
          let pName = rawName;
          if (!pName && matchedProd?.name?.trim()) {
            pName = matchedProd.name.trim();
            autoFilledFields.push('Tên HH');
          } else if (!pName) {
            pName = finalProductCode;
          }

          const rawUnit = String(
            row['ĐVT_Mua'] ?? row['Đơn vị tính'] ?? row['ĐVT'] ?? ''
          ).trim();
          let pUnit = rawUnit;
          if (!pUnit && matchedProd) {
            const catalogUnit = (matchedProd.purchaseUnit || matchedProd.saleUnit || '').trim();
            if (catalogUnit) {
              pUnit = catalogUnit;
              autoFilledFields.push('ĐVT');
            }
          }
          if (!pUnit) {
            pUnit = 'Cái';
          }

          const rawQty =
            row['Số lượng'] !== undefined && row['Số lượng'] !== '' && row['Số lượng'] !== null
              ? Number(row['Số lượng'])
              : 0;
          const qty = isNaN(rawQty) ? 0 : roundQuantity(rawQty, quantityDecimals);

          const rawAmt =
            row['Thành tiền'] !== undefined && row['Thành tiền'] !== '' && row['Thành tiền'] !== null
              ? Number(row['Thành tiền'])
              : 0;
          const amt = isNaN(rawAmt) ? 0 : rawAmt;

          const rawVat = row['Thuế suất (%)'] ?? row['Thuế suất'] ?? row['VAT'];
          const isVatBlank = rawVat === undefined || rawVat === null || String(rawVat).trim() === '';
          let vat = 0;
          if (isVatBlank && matchedProd && typeof matchedProd.vatRate === 'number' && !isNaN(matchedProd.vatRate)) {
            vat = matchedProd.vatRate;
            autoFilledFields.push('Thuế %');
          } else {
            const parsedVat = Number(rawVat);
            vat = isNaN(parsedVat) ? 0 : parsedVat;
          }

          const rawUnitPrice = row['Đơn giá nhập'] ?? row['Đơn giá'] ?? (qty > 0 ? amt / qty : 0);
          const uPrice = qty > 0 ? Number((amt / qty).toFixed(purchaseDecimals)) : (Number(rawUnitPrice) || 0);
          const vatAmt = (amt * vat) / 100;

          subtotal += amt;
          totalVat += vatAmt;

          return {
            id: `pi-imp-${Date.now()}-${idx}-${Math.random()}`,
            productCode: finalProductCode,
            productName: pName,
            purchaseUnit: pUnit,
            quantity: qty,
            unitPrice: uPrice,
            amount: amt,
            vatRate: vat,
            vatAmount: vatAmt,
            totalAmount: amt + vatAmt,
            isUncataloged,
            matchedProduct: matchedProd,
            autoFilledFields: autoFilledFields.length > 0 ? autoFilledFields : undefined,
          };
        });

        const totalAmt = subtotal + totalVat;
        const rawPaid = first['Đã trả'] ?? first['Đã thanh toán'];
        const paid = rawPaid !== undefined && rawPaid !== '' ? Number(rawPaid) : totalAmt;

        const existingBill = existingBillsMap.get(bNo.toUpperCase());
        const isDuplicateBill = !!existingBill;
        const hasUncatalogedProducts = checkedItems.some((it) => it.isUncataloged);

        checkedBillsList.push({
          id: existingBill ? existingBill.id : `bill-imp-${Date.now()}-${Math.random()}`,
          billNo: bNo,
          purchaseDate: first['Ngày nhập (YYYY-MM-DD)'] || first['Ngày nhập'] || new Date().toISOString().slice(0, 10),
          supplierCode: finalSupCode,
          supplierTaxCode: finalSupTax,
          supplierName: finalSupName,
          isNewSupplier,
          matchedSupplier: matchedSup,
          items: checkedItems,
          subtotal,
          totalVat,
          totalAmount: totalAmt,
          paidAmount: paid,
          paymentStatus: paid >= totalAmt ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
          isDuplicateBill,
          existingBill,
          hasUncatalogedProducts,
        });
      }

      setParsedExcelBills(checkedBillsList);
      setIsSyncModalOpen(true);
      e.target.value = '';
    } catch (err: any) {
      await confirm({
        title: 'Lỗi đọc file Excel',
        message: `Không thể đọc file Excel: ${err?.message || 'Định dạng không hợp lệ'}`,
        confirmText: 'Đã hiểu',
        cancelText: 'Đóng',
        type: 'danger',
      });
      e.target.value = '';
    }
  };

  // Confirm Import & Sync Handler
  const handleConfirmSyncImport = (config: {
    billsToImport: PurchaseBill[];
    newProductsToCreate: Product[];
    newSuppliersToCreate: Supplier[];
    suppliersToUpdate: Supplier[];
    duplicateAction: 'overwrite' | 'skip';
  }) => {
    const {
      billsToImport,
      newProductsToCreate,
      newSuppliersToCreate,
      suppliersToUpdate,
      duplicateAction,
    } = config;

    // 1. Sync & Batch Add New Products to Catalog
    if (newProductsToCreate.length > 0) {
      if (onBatchUpdateProducts) {
        onBatchUpdateProducts([...products, ...newProductsToCreate]);
      } else {
        newProductsToCreate.forEach(onAddNewProduct);
      }
    }

    // 2. Sync & Batch Add New Suppliers to Catalog
    if (newSuppliersToCreate.length > 0 || suppliersToUpdate.length > 0) {
      const mergedSuppliers = [...suppliers];
      // Update existing ones
      suppliersToUpdate.forEach((up) => {
        const idx = mergedSuppliers.findIndex((s) => s.id === up.id);
        if (idx >= 0) mergedSuppliers[idx] = up;
      });
      // Add brand new
      newSuppliersToCreate.forEach((ns) => {
        if (!mergedSuppliers.some((s) => s.code.toUpperCase() === ns.code.toUpperCase())) {
          mergedSuppliers.push(ns);
        }
      });

      if (onBatchUpdateSuppliers) {
        onBatchUpdateSuppliers(mergedSuppliers);
      } else {
        newSuppliersToCreate.forEach(onSaveSupplier);
        suppliersToUpdate.forEach(onSaveSupplier);
      }
    }

    // 3. Save Bills (Handling duplicates overwrite or skip)
    let finalPurchases = [...purchases];

    if (duplicateAction === 'overwrite') {
      const billsMap = new Map(finalPurchases.map((p) => [p.billNo.trim().toUpperCase(), p]));
      billsToImport.forEach((b) => {
        const existing = billsMap.get(b.billNo.trim().toUpperCase());
        if (existing) {
          billsMap.set(b.billNo.trim().toUpperCase(), { ...b, id: existing.id });
        } else {
          billsMap.set(b.billNo.trim().toUpperCase(), b);
        }
      });
      finalPurchases = Array.from(billsMap.values());
    } else {
      const existingNos = new Set(finalPurchases.map((p) => p.billNo.trim().toUpperCase()));
      const brandNewBills = billsToImport.filter((b) => !existingNos.has(b.billNo.trim().toUpperCase()));
      finalPurchases = [...finalPurchases, ...brandNewBills];
    }

    onBatchUpdatePurchases(finalPurchases);
    setIsSyncModalOpen(false);

    let msg = `Đã nhập thành công ${billsToImport.length} phiếu nhập kho từ Excel!`;
    if (newProductsToCreate.length > 0) {
      msg += `\n• Đã tự động thêm ${newProductsToCreate.length} mã hàng hóa mới vào Danh mục sản phẩm.`;
    }
    if (newSuppliersToCreate.length > 0) {
      msg += `\n• Đã tự động thêm ${newSuppliersToCreate.length} nhà cung cấp mới vào Danh mục NCC.`;
    }
    alert(msg);
  };

  return (
    <div className={isEnterprise ? 'space-y-5' : 'space-y-6'}>
      {/* Top Banner */}
      <div
        className={
          isEnterprise
            ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-[#E2E8F0]'
            : 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs'
        }
      >
        <div>
          <div className="flex items-center gap-2">
            {!isEnterprise && <Package className="w-6 h-6 text-teal-600" />}
            <h1 className={isEnterprise ? 'text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight' : 'text-xl sm:text-2xl font-black text-slate-900 tracking-tight'}>
              Quản lý Nhập hàng (Đầu vào)
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Quản lý danh sách phiếu nhập, chi tiết nhập hàng đầu vào, giá nhập chuẩn xác đến 10 số thập phân và nhà cung cấp
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingBill(null);
            setIsPurchaseModalOpen(true);
          }}
          className={
            isEnterprise
              ? 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066CC] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer shrink-0 shadow-2xs'
              : 'inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-bold text-sm sm:text-base shadow-lg shadow-teal-500/25 transition-all cursor-pointer'
          }
        >
          <Plus className={isEnterprise ? 'w-4 h-4' : 'w-5 h-5'} />
          <span>{isEnterprise ? 'Lập phiếu nhập hàng' : 'LẬP PHIẾU NHẬP HÀNG'}</span>
        </button>
      </div>

      {/* Tabs */}
      {isEnterprise ? (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSubTab('receipts')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'receipts'
                  ? 'bg-[#0F766E] text-white border-2 border-[#115E59] font-bold shadow-xs'
                  : 'bg-teal-50/70 hover:bg-teal-100/80 text-teal-800 border border-teal-300 font-semibold'
              }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>Danh sách phiếu nhập</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('purchases')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'purchases'
                  ? 'bg-[#0D9488] text-white border-2 border-[#0F766E] font-bold shadow-xs'
                  : 'bg-teal-50/70 hover:bg-teal-100/80 text-teal-800 border border-teal-300 font-semibold'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>Chi tiết nhập hàng (Đầu vào)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('suppliers')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'suppliers'
                  ? 'bg-[#D97706] text-white border-2 border-[#B45309] font-bold shadow-xs'
                  : 'bg-amber-50/70 hover:bg-amber-100/80 text-amber-900 border border-amber-300 font-semibold'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Danh mục Đơn vị cung cấp</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveSubTab('receipts')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'receipts'
                ? 'bg-[#0F766E] text-white border-2 border-[#115E59] font-bold shadow-xs'
                : 'bg-teal-50/70 hover:bg-teal-100/80 text-teal-800 border border-teal-300 font-semibold'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span>Danh sách phiếu nhập</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('purchases')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'purchases'
                ? 'bg-[#0D9488] text-white border-2 border-[#0F766E] font-bold shadow-xs'
                : 'bg-teal-50/70 hover:bg-teal-100/80 text-teal-800 border border-teal-300 font-semibold'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>Chi tiết nhập hàng (Đầu vào)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('suppliers')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'suppliers'
                ? 'bg-[#D97706] text-white border-2 border-[#B45309] font-bold shadow-xs'
                : 'bg-amber-50/70 hover:bg-amber-100/80 text-amber-900 border border-amber-300 font-semibold'
            }`}
          >
            <Building2 className="w-4 h-4 shrink-0" />
            <span>Danh mục Đơn vị cung cấp</span>
          </button>
        </div>
      )}

      {activeSubTab === 'receipts' ? (
        <div className="space-y-4">
          {/* Toolbar for Danh sách phiếu nhập */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
            {/* Row 1: Search Input + Actions */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="Tìm kiếm phiếu nhập (Mã phiếu, MST, Mã ĐVCC, Tên ĐVCC)..."
                  value={receiptSearchTerm}
                  onChange={(e) => setReceiptSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-9 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-teal-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                {receiptSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setReceiptSearchTerm('')}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    title="Xóa từ khóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isAdmin && selectedReceiptIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleBatchDeleteReceipts}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                    title="Xóa các phiếu nhập kho đã chọn (Admin)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa các phiếu đã chọn ({selectedReceiptIds.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => exportPurchasesToExcel(filteredReceipts)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Kết xuất Excel</span>
                </button>
              </div>
            </div>

            {/* Row 2: Từ ngày - Đến ngày & Thời gian */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-slate-100">
              <div className="w-full sm:w-auto bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs min-w-0">
                <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Từ ngày:</span>
                    <input
                      type="date"
                      value={receiptStartDate}
                      onChange={(e) => {
                        setReceiptStartDate(e.target.value);
                        setReceiptDatePreset('custom');
                      }}
                      className="w-full sm:w-auto min-w-0 bg-white px-2 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 focus:outline-hidden cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Đến ngày:</span>
                    <input
                      type="date"
                      value={receiptEndDate}
                      onChange={(e) => {
                        setReceiptEndDate(e.target.value);
                        setReceiptDatePreset('custom');
                      }}
                      className="w-full sm:w-auto min-w-0 bg-white px-2 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 focus:outline-hidden cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Quick Time Presets */}
              <div className="flex flex-wrap items-center gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'today', label: 'Hôm nay' },
                    { id: 'yesterday', label: 'Hôm qua' },
                    { id: '7days', label: '7 ngày qua' },
                    { id: '30days', label: '30 ngày qua' },
                    { id: 'this_month', label: 'Tháng này' },
                    { id: 'last_month', label: 'Tháng trước' },
                    { id: 'this_year', label: 'Năm nay' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyReceiptDatePreset(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      receiptDatePreset === p.id
                        ? 'bg-teal-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 3: Supplier Filter + Sort Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs">
                  <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                  <span className="font-semibold text-slate-600 whitespace-nowrap">Mã Đơn vị cung cấp:</span>
                  <select
                    value={receiptSupplierFilter}
                    onChange={(e) => setReceiptSupplierFilter(e.target.value)}
                    className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 max-w-[260px] cursor-pointer focus:outline-hidden"
                  >
                    <option value="all">Tất cả ĐVCC ({receiptSupplierOptions.length})</option>
                    {receiptSupplierOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.code} - {opt.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs">
                  <span className="font-semibold text-slate-600 whitespace-nowrap">Sắp xếp:</span>
                  <select
                    value={receiptSortField}
                    onChange={(e) => setReceiptSortField(e.target.value as 'billNo' | 'purchaseDate' | 'supplierCode')}
                    className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-hidden"
                  >
                    <option value="purchaseDate">Ngày tháng</option>
                    <option value="billNo">Mã phiếu</option>
                    <option value="supplierCode">Mã Đơn vị cung cấp</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setReceiptSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-teal-700 font-bold cursor-pointer"
                    title="Đổi chiều sắp xếp"
                  >
                    {receiptSortDirection === 'asc' ? (
                      <>
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>Tăng</span>
                      </>
                    ) : (
                      <>
                        <ArrowDown className="w-3.5 h-3.5" />
                        <span>Giảm</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {hasActiveReceiptFilter && (
                <button
                  type="button"
                  onClick={handleResetReceiptFilter}
                  className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 font-semibold cursor-pointer px-2.5 py-1.5 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Đặt lại bộ lọc</span>
                </button>
              )}
            </div>
          </div>

          {/* Duplicate Mã phiếu Alert Banner */}
          {duplicateBillNos.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cảnh báo trùng mã phiếu:</strong> Phát hiện <strong>{duplicateBillNos.size}</strong> mã phiếu bị trùng giữa <strong>{duplicateBillCount}</strong> phiếu nhập kho (các phiếu trùng được đánh dấu nổi bật bên dưới).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setReceiptFilterDuplicate(!receiptFilterDuplicate)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {receiptFilterDuplicate ? 'Xem tất cả phiếu' : 'Lọc chỉ xem phiếu trùng mã'}
              </button>
            </div>
          )}

          {/* Receipts Summary Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800 uppercase font-bold text-xs tracking-wide border-b border-slate-200 shadow-xs">
                  <tr>
                    {isAdmin && (
                      <th className="p-2.5 w-10 text-center border-r border-slate-200">
                        <button
                          type="button"
                          onClick={handleToggleSelectAllReceipts}
                          className="cursor-pointer inline-flex items-center justify-center"
                          title="Chọn tất cả phiếu để xóa"
                        >
                          {filteredReceipts.length > 0 && selectedReceiptIds.length === filteredReceipts.length ? (
                            <CheckSquare className="w-4 h-4 text-teal-700" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </th>
                    )}
                    <th className="p-2.5 w-12 text-center">STT</th>
                    <th
                      onClick={() => handleSortReceipts('billNo')}
                      className="p-2.5 text-left cursor-pointer select-none hover:bg-slate-200/80 transition-colors"
                      title="Bấm để sắp xếp theo Mã phiếu"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã phiếu</span>
                        {receiptSortField === 'billNo' ? (
                          receiptSortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-teal-700" /> : <ArrowDown className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSortReceipts('purchaseDate')}
                      className="p-2.5 text-left cursor-pointer select-none hover:bg-slate-200/80 transition-colors"
                      title="Bấm để sắp xếp theo Ngày nhập"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Ngày nhập</span>
                        {receiptSortField === 'purchaseDate' ? (
                          receiptSortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-teal-700" /> : <ArrowDown className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </div>
                    </th>
                    <th className="p-2.5 text-left">MST</th>
                    <th
                      onClick={() => handleSortReceipts('supplierCode')}
                      className="p-2.5 text-left cursor-pointer select-none hover:bg-slate-200/80 transition-colors"
                      title="Bấm để sắp xếp theo Mã Đơn vị cung cấp"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã Đơn vị cung cấp</span>
                        {receiptSortField === 'supplierCode' ? (
                          receiptSortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-teal-700" /> : <ArrowDown className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </div>
                    </th>
                    <th className="p-2.5 min-w-44 text-left">Tên đơn vị Cung cấp</th>
                    <th className="p-2.5 text-right bg-teal-100/90 text-teal-950">Tổng tiền thanh toán</th>
                    <th className="p-2.5 text-right bg-amber-100/80 text-amber-950">Thuế GTGT</th>
                    <th className="p-2.5 text-right bg-slate-200/70 text-slate-900">Giá trị trước thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 10 : 9} className="p-12 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <ClipboardList className="w-8 h-8 text-slate-300" />
                          <p className="font-semibold text-slate-600">
                            {hasActiveReceiptFilter
                              ? 'Không tìm thấy phiếu nhập kho nào phù hợp với bộ lọc hiện tại.'
                              : 'Chưa có phiếu nhập kho nào.'}
                          </p>
                          {hasActiveReceiptFilter && (
                            <button
                              type="button"
                              onClick={handleResetReceiptFilter}
                              className="text-xs text-teal-600 hover:text-teal-800 underline font-semibold mt-1 cursor-pointer"
                            >
                              Xóa bộ lọc để xem toàn bộ {purchases.length} phiếu nhập
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredReceipts.map((bill, idx) => {
                      const isDupBillNo = Boolean(bill.billNo && duplicateBillNos.has(bill.billNo.trim().toUpperCase()));
                      return (
                        <tr
                          key={bill.id}
                          className={`transition-colors ${
                            isDupBillNo
                              ? 'bg-rose-50/70 hover:bg-rose-100/70'
                              : 'hover:bg-teal-50/30 bg-white'
                          }`}
                        >
                          {isAdmin && (
                            <td className="p-2.5 text-center border-r border-slate-100">
                              <button
                                type="button"
                                onClick={() => handleToggleSelectReceipt(bill.id)}
                                className="cursor-pointer text-slate-500 hover:text-teal-600 inline-flex items-center justify-center"
                                title="Chọn phiếu này"
                              >
                                {selectedReceiptIds.includes(bill.id) ? (
                                  <CheckSquare className="w-4 h-4 text-teal-600" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </button>
                            </td>
                          )}
                          <td className="p-2.5 text-center text-slate-400 font-mono">{idx + 1}</td>
                          <td className="p-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setViewingBill(bill)}
                                className="inline-flex items-center gap-1 font-mono font-bold text-teal-700 hover:text-teal-950 hover:underline cursor-pointer"
                                title="Bấm để xem chi tiết phiếu nhập kho"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0" />
                                <span>{bill.billNo}</span>
                              </button>
                              {isDupBillNo && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded font-bold bg-rose-600 text-white"
                                  title="Mã phiếu này đang bị trùng với một phiếu nhập khác"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  Trùng mã phiếu
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2.5 text-slate-700 whitespace-nowrap">{formatDate(bill.purchaseDate)}</td>
                          <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{bill.supplierTaxCode || '—'}</td>
                          <td className="p-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">{bill.supplierCode || '—'}</td>
                          <td className="p-2.5 font-medium text-slate-900 min-w-44">{bill.supplierName || '—'}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-teal-900 bg-teal-50/40 whitespace-nowrap">
                            {formatCurrency(bill.totalAmount || 0)}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold text-amber-900 bg-amber-50/35 whitespace-nowrap">
                            {formatCurrency(bill.totalVat || 0)}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold text-slate-800 bg-slate-50/50 whitespace-nowrap">
                            {formatCurrency(bill.subtotal || 0)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredReceipts.length > 0 && (
                  <tfoot className="sticky bottom-0 z-10 bg-slate-100 border-t-2 border-slate-300 text-xs font-bold text-slate-900">
                    <tr>
                      <td colSpan={isAdmin ? 7 : 6} className="p-2.5 text-right uppercase tracking-wide text-slate-700">
                        Tổng cộng ({filteredReceipts.length} phiếu):
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-teal-950 bg-teal-100/80 whitespace-nowrap">
                        {formatCurrency(receiptTotals.totalAmount)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-amber-950 bg-amber-100/70 whitespace-nowrap">
                        {formatCurrency(receiptTotals.totalVat)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-slate-900 bg-slate-200/70 whitespace-nowrap">
                        {formatCurrency(receiptTotals.subtotal)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      ) : activeSubTab === 'purchases' ? (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
            {/* Row 1: Search Input + Batch/Excel Actions */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="Tìm kiếm phiếu (Bill No, Tên hàng, Mã HH, NCC)..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-9 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-teal-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    title="Xóa từ khóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {/* Batch Delete Purchases - Requirement 6 */}
                {selectedBillIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleBatchDeletePurchases}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                    title="Xóa các phiếu nhập kho đã chọn"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa các phiếu đã chọn ({selectedBillIds.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => exportPurchasesToExcel(purchases)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Kết xuất Excel</span>
                </button>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Nhập từ Excel</span>
                  <input
                    type="file"
                    accept={EXCEL_IMPORT_ACCEPT}
                    onChange={handleExcelImport}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={downloadPurchaseTemplate}
                  className="text-xs text-slate-500 hover:text-teal-600 underline cursor-pointer"
                >
                  Tải mẫu Excel
                </button>

                <ColumnVisibilityMenu
                  columns={PURCHASE_DETAIL_COLUMNS}
                  visibleKeys={new Set(visibleDetailColumns)}
                  onToggleColumn={handleToggleDetailColumn}
                  onShowAll={handleShowAllDetailColumns}
                  onResetDefault={handleShowAllDetailColumns}
                  isEnterprise={isEnterprise}
                  align="right"
                />
              </div>
            </div>

            {/* Row 2: Từ ngày - Đến ngày (dưới ô Tìm kiếm phiếu) & Missing Info Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
              {/* Date range filter - below Search box */}
              <div className="w-full sm:w-auto bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs min-w-0">
                <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Từ ngày:</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full sm:w-auto min-w-0 bg-white px-2 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 focus:outline-hidden cursor-pointer"
                      title="Chọn ngày bắt đầu"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Đến ngày:</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full sm:w-auto min-w-0 bg-white px-2 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 focus:outline-hidden cursor-pointer"
                      title="Chọn ngày kết thúc"
                    />
                  </div>

                  {(startDate || endDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setStartDate('');
                        setEndDate('');
                      }}
                      className="text-[11px] text-rose-600 hover:underline font-semibold cursor-pointer whitespace-nowrap px-1"
                      title="Xóa lọc ngày"
                    >
                      Xóa lọc
                    </button>
                  )}
                </div>
              </div>

              {/* Lọc phiếu chưa có mã hàng / đơn vị cung cấp */}
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={missingFilter}
                  onChange={(e) => setMissingFilter(e.target.value as any)}
                  className={`px-3 py-1.5 border rounded-xl text-xs cursor-pointer font-medium transition-all ${
                    missingFilter !== 'all'
                      ? 'border-amber-500 bg-amber-50 text-amber-950 font-bold shadow-2xs'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                  title="Lọc phiếu nhập hàng thiếu mã hàng hoặc nhà cung cấp"
                >
                  <option value="all">Tất cả phiếu nhập ({purchases.length})</option>
                  <option value="missing_product">
                    ⚠️ Chưa có / chưa khớp Mã hàng ({missingInfoStats.missingProductBills})
                  </option>
                  <option value="missing_supplier">
                    🏢 Chưa có / chưa khớp Đơn vị CC ({missingInfoStats.missingSupplierBills})
                  </option>
                  <option value="missing_any">
                    ⚡ Thiếu Mã hàng HOẶC Đơn vị CC ({missingInfoStats.missingAnyBills})
                  </option>
                  <option value="missing_both">
                    ❌ Thiếu CẢ Mã hàng VÀ Đơn vị CC ({missingInfoStats.missingBothBills})
                  </option>
                </select>

                {/* Quick Toggle Filter Badges */}
                <div className="hidden sm:flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMissingFilter((prev) => (prev === 'missing_product' ? 'all' : 'missing_product'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      missingFilter === 'missing_product'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : missingInfoStats.missingProductBills > 0
                        ? 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                    title="Bấm để lọc các phiếu có mã hàng chưa có trong danh mục sản phẩm"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Thiếu mã HH ({missingInfoStats.missingProductBills})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMissingFilter((prev) => (prev === 'missing_supplier' ? 'all' : 'missing_supplier'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      missingFilter === 'missing_supplier'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : missingInfoStats.missingSupplierBills > 0
                        ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                    title="Bấm để lọc các phiếu chưa có hoặc nhà cung cấp chưa có trong danh mục"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Thiếu ĐVCC ({missingInfoStats.missingSupplierBills})</span>
                  </button>
                </div>

                {hasActivePurchasesFilter && (
                  <button
                    type="button"
                    onClick={handleResetPurchasesFilter}
                    className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 font-semibold cursor-pointer px-2.5 py-1.5 hover:bg-rose-50 rounded-lg transition-colors"
                    title="Xóa toàn bộ bộ lọc để xem tất cả phiếu nhập"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Đặt lại</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {hasActivePurchasesFilter && (
            <div className="text-xs text-slate-600 bg-amber-50/70 border border-amber-200 px-3 py-2 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-amber-950">Đang lọc danh mục nhập:</span>
                {missingFilter === 'missing_product' && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold text-[11px] shadow-2xs">
                    Phiếu chưa có / chưa khớp Mã hàng ({missingInfoStats.missingProductBills})
                  </span>
                )}
                {missingFilter === 'missing_supplier' && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white font-bold text-[11px] shadow-2xs">
                    Phiếu chưa có / chưa khớp Đơn vị CC ({missingInfoStats.missingSupplierBills})
                  </span>
                )}
                {missingFilter === 'missing_any' && (
                  <span className="px-2 py-0.5 rounded-full bg-orange-600 text-white font-bold text-[11px] shadow-2xs">
                    Phiếu thiếu Mã hàng HOẶC Đơn vị CC ({missingInfoStats.missingAnyBills})
                  </span>
                )}
                {missingFilter === 'missing_both' && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-700 text-white font-bold text-[11px] shadow-2xs">
                    Phiếu thiếu CẢ Mã hàng VÀ Đơn vị CC ({missingInfoStats.missingBothBills})
                  </span>
                )}
                {searchTerm && (
                  <span className="text-slate-600">
                    Từ khóa: &ldquo;<strong>{searchTerm}</strong>&rdquo;
                  </span>
                )}
                {(startDate || endDate) && (
                  <span className="text-slate-600">
                    Từ {startDate || '...'} đến {endDate || '...'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 font-semibold text-slate-700">
                <span>
                  Hiển thị: <strong>{uniqueFilteredBillIds.length}</strong> / <strong>{purchases.length}</strong> phiếu ({flattenedPurchaseItems.length} dòng hàng)
                </span>
                <button
                  type="button"
                  onClick={handleResetPurchasesFilter}
                  className="text-xs text-rose-600 hover:text-rose-800 underline font-bold cursor-pointer"
                >
                  Bỏ lọc
                </button>
              </div>
            </div>
          )}

          {/* Duplicate Mã phiếu Alert Banner in Chi tiết nhập hàng */}
          {duplicateBillNos.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cảnh báo trùng mã phiếu:</strong> Phát hiện <strong>{duplicateBillNos.size}</strong> mã phiếu bị trùng giữa <strong>{duplicateBillCount}</strong> phiếu nhập kho (đã đánh dấu màu đỏ nổi bật bên dưới).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFilterDuplicateBillNo(!filterDuplicateBillNo)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {filterDuplicateBillNo ? 'Xem tất cả phiếu' : 'Lọc chỉ xem phiếu trùng mã'}
              </button>
            </div>
          )}

          {/* Accounting Rule Notice */}
          <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-xl text-xs text-teal-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <span>
              <strong>Quy tắc hiển thị kế toán:</strong> Các cột thông tin cấp phiếu nhập (<strong>Mã phiếu (Bill No), Ngày nhập, MST, Đơn vị CC, Tên Đơn vị CC, Thành tiền tổng Bill, Tổng thuế GTGT, TT thanh toán</strong>) chỉ hiển thị tại dòng đầu tiên của phiếu để tránh trùng lặp số liệu.
            </span>
          </div>

          {/* Full Detailed Purchase Table meeting user specification */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto max-h-[72vh] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[1400px]">
                <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800 uppercase font-bold text-xs tracking-wide border-b border-slate-200 shadow-xs">
                  <tr>
                    <th className="p-2.5 w-10 text-center border-r border-slate-200">
                      <button
                        type="button"
                        onClick={handleToggleSelectAllBills}
                        className="cursor-pointer inline-flex items-center justify-center"
                        title="Chọn tất cả phiếu"
                      >
                        {selectedBillIds.length > 0 && selectedBillIds.length === uniqueFilteredBillIds.length ? (
                          <CheckSquare className="w-4 h-4 text-teal-600" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-2.5 w-10 text-left">STT</th>
                    <th className="p-2.5 text-left">Mã phiếu (Bill No)</th>
                    {isDetailColVisible('purchaseDate') && <th className="p-2.5 text-left">Ngày nhập</th>}
                    {isDetailColVisible('supplierTaxCode') && <th className="p-2.5 text-left">MST</th>}
                    {isDetailColVisible('supplierCode') && <th className="p-2.5 text-left">Đơn vị CC</th>}
                    {isDetailColVisible('supplierName') && <th className="p-2.5 min-w-36 text-left">Tên Đơn vị CC</th>}
                    {isDetailColVisible('productCode') && <th className="p-2.5 font-mono text-left">Mã HH</th>}
                    {isDetailColVisible('productName') && <th className="p-2.5 min-w-40 text-left">Tên Hàng Hóa</th>}
                    {isDetailColVisible('purchaseUnit') && <th className="p-2.5 text-left">ĐVT_Mua</th>}
                    {isDetailColVisible('quantity') && <th className="p-2.5 text-right">Số lượng</th>}
                    {isDetailColVisible('unitPrice') && (
                      <th className="p-2.5 text-right min-w-32 bg-amber-100/80 text-amber-950">Đơn giá nhập (10 số TP)</th>
                    )}
                    {isDetailColVisible('amount') && <th className="p-2.5 text-right">Thành tiền</th>}
                    {isDetailColVisible('vatRate') && <th className="p-2.5 text-center">Thuế %</th>}
                    {isDetailColVisible('vatAmount') && <th className="p-2.5 text-right">Tiền thuế GTGT</th>}
                    {isDetailColVisible('billSubtotal') && (
                      <th className="p-2.5 text-right bg-slate-200/70 text-slate-900">Thành tiền tổng Bill</th>
                    )}
                    {isDetailColVisible('billTotalVat') && (
                      <th className="p-2.5 text-right bg-amber-100/70 text-amber-950">Tổng thuế GTGT</th>
                    )}
                    {isDetailColVisible('billTotalAmount') && (
                      <th className="p-2.5 text-right font-bold bg-teal-100/90 text-teal-950">TT thanh toán</th>
                    )}
                    {isDetailColVisible('cumulativeQuantity') && (
                      <th className="p-2.5 text-right font-bold bg-blue-100/80 text-blue-950">SL nhập lũy kế</th>
                    )}
                    <th className="p-2.5 text-center w-16">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {flattenedPurchaseItems.length === 0 ? (
                    <tr>
                      <td colSpan={visibleDetailColCount} className="p-12 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Package className="w-8 h-8 text-slate-300" />
                          <p className="font-semibold text-slate-600">
                            {hasActivePurchasesFilter
                              ? 'Không tìm thấy phiếu nhập nào phù hợp với điều kiện tìm kiếm hoặc bộ lọc hiện tại.'
                              : 'Chưa có dữ liệu nhập hàng. Bấm "LẬP PHIẾU NHẬP HÀNG" để tạo mới.'}
                          </p>
                          {hasActivePurchasesFilter && (
                            <button
                              type="button"
                              onClick={handleResetPurchasesFilter}
                              className="text-xs text-teal-600 hover:text-teal-800 underline font-semibold mt-1 cursor-pointer"
                            >
                              Xóa bộ lọc để hiển thị toàn bộ {purchases.length} phiếu nhập kho
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    flattenedPurchaseItems.map((row, idx) => {
                      const isFirstRowOfBill = idx === 0 || row.billId !== flattenedPurchaseItems[idx - 1]?.billId;
                      const isNewBill = idx > 0 && row.billId !== flattenedPurchaseItems[idx - 1]?.billId;
                      const billBorderClass = isNewBill ? 'border-t-2 border-slate-300' : '';

                      // Product check
                      const isItemEmptyProduct = !row.productCode || row.productCode.trim() === '';
                      const isUncatalogedProduct = isItemEmptyProduct || !existingProductCodesMap.has(row.productCode.trim().toUpperCase());
                      const billHasMissingProduct = isBillMissingProduct(row.rawBill);

                      // Supplier check
                      const billHasMissingSupplier = isBillMissingSupplier(row.rawBill);
                      const isSupplierUncataloged = billHasMissingSupplier;

                      // Duplicate Mã phiếu check
                      const isDuplicateBillNo = Boolean(row.billNo && duplicateBillNos.has(row.billNo.trim().toUpperCase()));

                      return (
                        <tr
                          key={`${row.billId}-${row.itemId}-${idx}`}
                          className={`hover:bg-teal-50/30 transition-colors ${billBorderClass} ${
                            isUncatalogedProduct || isDuplicateBillNo
                              ? 'bg-rose-50/40 hover:bg-rose-50/70'
                              : isSupplierUncataloged
                              ? 'bg-amber-50/30 hover:bg-amber-50/60'
                              : isFirstRowOfBill
                              ? 'bg-white'
                              : 'bg-slate-50/20'
                          }`}
                        >
                          {/* Checkbox chọn phiếu */}
                          <td className="p-2.5 text-center border-r border-slate-100">
                            {isFirstRowOfBill && (
                              <button
                                type="button"
                                onClick={() => handleToggleSelectBill(row.billId)}
                                className="cursor-pointer text-slate-500 hover:text-teal-600 inline-flex items-center justify-center"
                                title="Chọn phiếu này để xóa hàng loạt"
                              >
                                {selectedBillIds.includes(row.billId) ? (
                                  <CheckSquare className="w-4 h-4 text-teal-600" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </button>
                            )}
                          </td>

                          {/* STT */}
                          <td className="p-2.5 text-center text-slate-400 font-mono">
                            {idx + 1}
                          </td>

                          {/* 1. Mã phiếu (Bill No) - chỉ hiện tại dòng đầu tiên của phiếu */}
                          <td className="p-2.5 font-mono font-bold text-teal-800 whitespace-nowrap">
                            {isFirstRowOfBill ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => setViewingBill(row.rawBill)}
                                  className="hover:underline hover:text-teal-950 text-left cursor-pointer"
                                  title="Bấm để xem phiếu nhập kho"
                                >
                                  {row.billNo}
                                </button>
                                {isDuplicateBillNo && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-bold bg-rose-600 text-white shadow-xs"
                                    title="Mã phiếu này đang bị trùng với phiếu nhập khác!"
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    Trùng mã phiếu
                                  </span>
                                )}
                                {billHasMissingProduct && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-black bg-rose-600 text-white shadow-xs animate-pulse"
                                    title="Phiếu này có mặt hàng chưa có trong Danh mục sản phẩm hoặc bị trống mã hàng!"
                                  >
                                    <AlertTriangle className="w-3 h-3 text-rose-200" />
                                    Chưa có mã hàng
                                  </span>
                                )}
                                {billHasMissingSupplier && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-black bg-amber-600 text-white shadow-xs"
                                    title="Phiếu này chưa có thông tin nhà cung cấp hoặc nhà cung cấp chưa có trong Danh mục ĐVCC!"
                                  >
                                    <Building2 className="w-3 h-3 text-amber-200" />
                                    Chưa có ĐVCC
                                  </span>
                                )}
                                {row.totalItemsInBill > 1 && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-100 text-teal-800 font-normal">
                                    {row.totalItemsInBill} món
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-300 select-none">—</span>
                            )}
                          </td>

                          {/* 2. Ngày nhập */}
                          {isDetailColVisible('purchaseDate') && (
                            <td className="p-2.5 text-slate-600 whitespace-nowrap">
                              {isFirstRowOfBill ? formatDate(row.purchaseDate) : <span className="text-slate-300 select-none">—</span>}
                            </td>
                          )}

                          {/* 3. MST */}
                          {isDetailColVisible('supplierTaxCode') && (
                            <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">
                              {isFirstRowOfBill ? (row.supplierTaxCode || '—') : <span className="text-slate-300 select-none">—</span>}
                            </td>
                          )}

                          {/* 4. Đơn vị CC */}
                          {isDetailColVisible('supplierCode') && (
                            <td className="p-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">
                              {isFirstRowOfBill ? (
                                isSupplierUncataloged ? (
                                  <div className="flex flex-col gap-0.5">
                                    <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded text-xs w-fit">
                                      <Building2 className="w-3 h-3 text-amber-600 shrink-0" />
                                      {row.supplierCode || '(Trống mã ĐVCC)'}
                                    </span>
                                    <span className="text-[10px] text-amber-700 font-bold">
                                      Chưa có trong DM NCC
                                    </span>
                                  </div>
                                ) : (
                                  row.supplierCode || '—'
                                )
                              ) : (
                                <span className="text-slate-300 select-none">—</span>
                              )}
                            </td>
                          )}

                          {/* 5. Tên Đơn vị CC */}
                          {isDetailColVisible('supplierName') && (
                            <td className="p-2.5 font-medium text-slate-900 min-w-36">
                              {isFirstRowOfBill ? (
                                isSupplierUncataloged ? (
                                  <span className="font-bold text-amber-950">
                                    {row.supplierName || '(Chưa có tên ĐVCC)'}
                                  </span>
                                ) : (
                                  row.supplierName
                                )
                              ) : (
                                <span className="text-slate-300 italic select-none">〃</span>
                              )}
                            </td>
                          )}

                          {/* 6. Mã HH */}
                          {isDetailColVisible('productCode') && (
                            <td className="p-2.5 font-mono font-semibold whitespace-nowrap">
                              {isUncatalogedProduct ? (
                                <div className="flex flex-col gap-0.5">
                                  <span className="inline-flex items-center gap-1 font-mono font-black text-rose-700 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded text-xs w-fit">
                                    <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                                    {row.productCode || '(Trống mã HH)'}
                                  </span>
                                  <span className="text-[10px] text-rose-600 font-bold">
                                    {isItemEmptyProduct ? 'Trống mã hàng' : 'Chưa có trong DM'}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-700">{row.productCode}</span>
                              )}
                            </td>
                          )}

                          {/* 7. Tên Hàng Hóa */}
                          {isDetailColVisible('productName') && (
                            <td className="p-2.5 font-semibold text-slate-900 min-w-40">
                              {row.productName}
                            </td>
                          )}

                          {/* 8. ĐVT_Mua */}
                          {isDetailColVisible('purchaseUnit') && (
                            <td className="p-2.5 text-center text-slate-600">
                              {row.purchaseUnit}
                            </td>
                          )}

                          {/* 9. Số lượng */}
                          {isDetailColVisible('quantity') && (
                            <td className="p-2.5 text-right font-bold text-slate-900">
                              {formatQuantity(row.quantity, quantityDecimals)}
                            </td>
                          )}

                          {/* 10. Đơn giá nhập (10 số TP) */}
                          {isDetailColVisible('unitPrice') && (
                            <td className="p-2.5 text-right bg-amber-50/60 font-mono font-bold text-amber-900 whitespace-nowrap">
                              {formatPrecise(row.unitPrice, purchaseDecimals)}
                            </td>
                          )}

                          {/* 11. Thành tiền */}
                          {isDetailColVisible('amount') && (
                            <td className="p-2.5 text-right font-medium text-slate-800 whitespace-nowrap">
                              {formatCurrency(row.amount)}
                            </td>
                          )}

                          {/* 12. Thuế % */}
                          {isDetailColVisible('vatRate') && (
                            <td className="p-2.5 text-center text-slate-600">
                              {row.vatRate}%
                            </td>
                          )}

                          {/* 13. Tiền thuế GTGT */}
                          {isDetailColVisible('vatAmount') && (
                            <td className="p-2.5 text-right text-slate-600 whitespace-nowrap">
                              {formatCurrency(row.vatAmount)}
                            </td>
                          )}

                          {/* 14. Thành tiền tổng Bill */}
                          {isDetailColVisible('billSubtotal') && (
                            <td className="p-2.5 text-right text-slate-800 bg-slate-50/50 whitespace-nowrap font-mono font-semibold">
                              {isFirstRowOfBill ? formatCurrency(row.billSubtotal) : <span className="text-slate-200 select-none">—</span>}
                            </td>
                          )}

                          {/* 15. Tổng thuế GTGT */}
                          {isDetailColVisible('billTotalVat') && (
                            <td className="p-2.5 text-right text-amber-900 bg-amber-50/35 whitespace-nowrap font-mono font-semibold">
                              {isFirstRowOfBill ? formatCurrency(row.billTotalVat) : <span className="text-slate-200 select-none">—</span>}
                            </td>
                          )}

                          {/* 16. TT thanh toán */}
                          {isDetailColVisible('billTotalAmount') && (
                            <td className="p-2.5 text-right font-bold bg-teal-50/45 whitespace-nowrap font-mono">
                              {isFirstRowOfBill ? (
                                <span className="text-teal-900 font-bold">
                                  {formatCurrency(row.billTotalAmount)}
                                </span>
                              ) : (
                                <span className="text-slate-200 select-none">—</span>
                              )}
                            </td>
                          )}

                          {/* 17. SL nhập lũy kế */}
                          {isDetailColVisible('cumulativeQuantity') && (
                            <td className="p-2.5 text-right bg-blue-50/60 font-bold text-blue-900 whitespace-nowrap">
                              {formatQuantity(row.cumulativeQuantity, quantityDecimals)}
                            </td>
                          )}

                          {/* 18. Thao tác */}
                          <td className="p-2.5 text-center">
                            {isFirstRowOfBill ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBill(row.rawBill);
                                    setIsPurchaseModalOpen(true);
                                  }}
                                  className="p-1 text-slate-500 hover:text-teal-600 rounded cursor-pointer"
                                  title="Chỉnh sửa phiếu nhập này"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await confirm({
                                      title: 'Xác nhận xóa phiếu nhập',
                                      message: `Bạn có chắc muốn xóa phiếu nhập ${row.billNo} từ NCC "${row.supplierName}"?`,
                                      confirmText: 'Xóa phiếu',
                                      type: 'danger',
                                    });
                                    if (ok) {
                                      onDeletePurchase(row.billId);
                                    }
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                  title="Xóa phiếu"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-200 select-none">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {flattenedPurchaseItems.length > 0 && (
                  <tfoot className="sticky bottom-0 z-10 bg-slate-100 border-t-2 border-slate-300 text-xs font-bold text-slate-900">
                    <tr>
                      <td colSpan={leadingDetailColCount} className="p-2.5 text-right uppercase tracking-wide text-slate-700">
                        Tổng cộng ({kpiStats.billCount} phiếu):
                      </td>
                      {isDetailColVisible('billSubtotal') && (
                        <td className="p-2.5 text-right font-mono font-bold text-slate-900 bg-slate-200/70 whitespace-nowrap">
                          {formatCurrency(kpiStats.totalSubtotal)}
                        </td>
                      )}
                      {isDetailColVisible('billTotalVat') && (
                        <td className="p-2.5 text-right font-mono font-bold text-amber-950 bg-amber-100/70 whitespace-nowrap">
                          {formatCurrency(kpiStats.totalVat)}
                        </td>
                      )}
                      {isDetailColVisible('billTotalAmount') && (
                        <td className="p-2.5 text-right font-mono font-bold text-teal-950 bg-teal-100/80 whitespace-nowrap">
                          {formatCurrency(kpiStats.totalAmount)}
                        </td>
                      )}
                      {isDetailColVisible('cumulativeQuantity') && <td className="p-2.5 bg-blue-100/40" />}
                      <td className="p-2.5" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Suppliers Sub Tab */
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  placeholder="Tìm NCC (Mã, Tên, MST, SĐT)..."
                  value={supplierSearch}
                  onChange={(e) => setSupplierSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-teal-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              </div>

              {/* Duplicate Tax Filter Toggle */}
              <button
                type="button"
                onClick={() => setSupplierFilterDuplicateTax(!supplierFilterDuplicateTax)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  supplierFilterDuplicateTax
                    ? 'bg-rose-100 text-rose-800 border-rose-300 ring-2 ring-rose-400 shadow-xs'
                    : duplicateSupplierTaxCodes.size > 0
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
                title="Lọc danh sách các nhà cung cấp có mã số thuế bị trùng nhau"
              >
                <AlertTriangle className={`w-3.5 h-3.5 ${supplierFilterDuplicateTax || duplicateSupplierTaxCodes.size > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
                <span>Lọc trùng MST</span>
                {duplicateSupplierTaxCodes.size > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    supplierFilterDuplicateTax ? 'bg-rose-600 text-white' : 'bg-rose-200 text-rose-800'
                  }`}>
                    {duplicateSupplierCount} NCC
                  </span>
                )}
              </button>

              {/* Customer Mismatch Filter Toggle (Yellow Warning) */}
              <button
                type="button"
                onClick={() => setSupplierFilterCustomerDiff(!supplierFilterCustomerDiff)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  supplierFilterCustomerDiff
                    ? 'bg-amber-100 text-amber-900 border-amber-400 ring-2 ring-amber-400 shadow-xs'
                    : supplierCustomerDiffCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
                title="Lọc các đơn vị cung cấp có thông tin khác với Danh sách Khách hàng (cảnh báo vàng)"
              >
                <AlertTriangle className={`w-3.5 h-3.5 ${supplierFilterCustomerDiff || supplierCustomerDiffCount > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
                <span>Lệch DS KH</span>
                {supplierCustomerDiffCount > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    supplierFilterCustomerDiff ? 'bg-amber-600 text-white' : 'bg-amber-200 text-amber-900'
                  }`}>
                    {supplierCustomerDiffCount} ĐVCC
                  </span>
                )}
              </button>

              {/* Sort selector */}
              <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700">
                <span className="text-slate-500 font-medium whitespace-nowrap">Sắp xếp:</span>
                <select
                  value={supplierSortField}
                  onChange={(e) => setSupplierSortField(e.target.value as any)}
                  className="bg-transparent font-semibold text-slate-800 focus:outline-hidden cursor-pointer"
                >
                  <option value="default">Mặc định</option>
                  <option value="code">Mã đơn vị CC</option>
                  <option value="taxCode">Mã số thuế</option>
                </select>
                {supplierSortField !== 'default' && (
                  <button
                    type="button"
                    onClick={() => setSupplierSortDirection(d => d === 'asc' ? 'desc' : 'asc')}
                    className="p-1 hover:bg-slate-200 rounded text-teal-700 font-bold cursor-pointer transition-colors"
                    title={supplierSortDirection === 'asc' ? 'Đang tăng dần (A-Z). Bấm chuyển giảm dần (Z-A)' : 'Đang giảm dần (Z-A). Bấm chuyển tăng dần (A-Z)'}
                  >
                    {supplierSortDirection === 'asc' ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↑ A-Z</span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↓ Z-A</span>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Sync / Check Suppliers against Customer List */}
              <button
                type="button"
                onClick={() => {
                  setSyncModalInitialFilter(supplierCustomerDiffCount > 0 ? 'diff' : 'all');
                  setSyncModalSuppliers(suppliers);
                }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-xs transition-colors cursor-pointer border ${
                  supplierCustomerDiffCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                }`}
                title="Đối chiếu & đồng bộ thông tin Đơn vị cung cấp từ Danh sách Khách hàng qua Mã và MST"
              >
                <RefreshCw className={`w-4 h-4 ${supplierCustomerDiffCount > 0 ? 'text-amber-600' : 'text-indigo-600'}`} />
                <span>Đồng bộ / Kiểm tra từ DS KH</span>
                {supplierCustomerDiffCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                    {supplierCustomerDiffCount}
                  </span>
                )}
              </button>

              {/* Download Excel Template */}
              <button
                type="button"
                onClick={downloadSupplierTemplate}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                title="Tải file mẫu Excel nhập danh mục nhà cung cấp"
              >
                <Download className="w-4 h-4 text-slate-600" />
                <span>Mẫu Excel</span>
              </button>

              {/* Export to Excel */}
              <button
                type="button"
                onClick={() => exportSuppliersToExcel(suppliers)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-xs transition-colors cursor-pointer"
                title="Xuất danh sách nhà cung cấp ra Excel"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Xuất Excel</span>
              </button>

              {/* Import from Excel */}
              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-semibold text-xs transition-colors cursor-pointer">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>Nhập Excel</span>
                <input
                  type="file"
                  accept={EXCEL_IMPORT_ACCEPT}
                  onChange={handleSupplierExcelImport}
                  className="hidden"
                />
              </label>

              {/* Add New Supplier */}
              <button
                type="button"
                onClick={() => {
                  setEditingSupplier(null);
                  setIsSupplierModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs sm:text-sm shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Thêm mới</span>
              </button>
            </div>
          </div>

          {/* ACTION SUCCESS BANNER */}
          {supplierActionBanner && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-medium">{supplierActionBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setSupplierActionBanner(null)}
                className="p-1 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* DUPLICATE TAX CODE ALERT BANNER */}
          {duplicateSupplierTaxCodes.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cảnh báo trùng mã số thuế:</strong> Phát hiện <strong>{duplicateSupplierTaxCodes.size}</strong> mã số thuế bị trùng giữa <strong>{duplicateSupplierCount}</strong> nhà cung cấp (các dòng được bôi đỏ nổi bật bên dưới).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSupplierFilterDuplicateTax(!supplierFilterDuplicateTax)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {supplierFilterDuplicateTax ? 'Xem toàn bộ đơn vị CC' : 'Lọc chỉ xem NCC trùng MST'}
              </button>
            </div>
          )}

          {/* CUSTOMER MISMATCH YELLOW ALERT BANNER */}
          {supplierCustomerDiffCount > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Cảnh báo lệch thông tin với Danh sách Khách hàng:</strong> Phát hiện{' '}
                  <strong>{supplierCustomerDiffCount}</strong> đơn vị cung cấp có thông tin khác với bản ghi tương ứng trong Danh sách Khách hàng (đối chiếu qua Mã hoặc MST — các dòng được cảnh báo vàng bên dưới).
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setSupplierFilterCustomerDiff(!supplierFilterCustomerDiff)}
                  className="px-3 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-400 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                >
                  {supplierFilterCustomerDiff ? 'Xem tất cả ĐVCC' : 'Lọc ĐVCC lệch DS KH'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncModalInitialFilter('diff');
                    setSyncModalSuppliers(suppliers);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Kiểm tra & Đồng bộ ngay
                </button>
              </div>
            </div>
          )}

          {/* MULTI-SELECT SUPPLIER BATCH ACTION BAR */}
          {validSelectedSupplierIds.length > 0 && (
            <div className="p-3 bg-teal-50/90 border border-teal-300 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-teal-950">
                <CheckSquare className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  Đã chọn <strong>{validSelectedSupplierIds.length}</strong> đơn vị cung cấp
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSupplierIds([])}
                  className="text-xs text-teal-700 hover:text-teal-900 underline font-medium cursor-pointer ml-1"
                >
                  Bỏ chọn
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsBatchUpdateSuppliersOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5" />
                  Cập nhật thông tin ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={() => setSuppliersToAddCustomer(selectedSuppliersList)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  title="Thêm các đơn vị cung cấp đã chọn vào Danh sách Khách hàng (mặc định: Tổ chức)"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Thêm sang DS Khách hàng ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSyncModalInitialFilter('all');
                    setSyncModalSuppliers(selectedSuppliersList);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Đồng bộ từ DS KH ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={handleBatchDeleteSelectedSuppliers}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa ĐVCC ({validSelectedSupplierIds.length})
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left border-collapse">
                <thead className="bg-slate-100 text-slate-700 uppercase font-bold text-[11px] sm:text-xs">
                  <tr>
                    <th className="p-3 w-10 text-center">
                      <button
                        type="button"
                        onClick={handleToggleSelectAllSuppliers}
                        className="p-0.5 text-slate-600 hover:text-teal-700 cursor-pointer inline-flex items-center justify-center"
                        title={allFilteredSuppliersSelected ? 'Bỏ chọn tất cả đang lọc' : 'Chọn tất cả đang lọc'}
                      >
                        {allFilteredSuppliersSelected ? (
                          <CheckSquare className="w-4 h-4 text-teal-600" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3 w-10 text-left">STT</th>
                    <th
                      onClick={() => handleSupplierSort('code')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã đơn vị cung cấp"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã đơn vị CC</span>
                        {supplierSortField === 'code' ? (
                          supplierSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-teal-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Tên đơn vị cung cấp</th>
                    <th className="p-3 text-left">Tên gợi nhớ</th>
                    <th className="p-3 text-left">Mã Phần Mềm</th>
                    <th className="p-3 text-left">Tên Đối Chiếu</th>
                    <th
                      onClick={() => handleSupplierSort('taxCode')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã số thuế"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã Số Thuế</span>
                        {supplierSortField === 'taxCode' ? (
                          supplierSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-teal-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Số điện thoại</th>
                    <th className="p-3 text-left">Địa chỉ</th>
                    <th className="p-3 text-left">Ghi chú</th>
                    <th className="p-3 text-left">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuppliers.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="p-10 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Building2 className="w-8 h-8 text-slate-300" />
                          <p className="font-semibold text-slate-600">
                            {supplierFilterDuplicateTax
                              ? 'Không tìm thấy nhà cung cấp nào trùng mã số thuế.'
                              : supplierFilterCustomerDiff
                              ? 'Không có đơn vị cung cấp nào lệch thông tin với Danh sách Khách hàng.'
                              : 'Không tìm thấy nhà cung cấp nào phù hợp.'}
                          </p>
                          {(supplierFilterDuplicateTax || supplierFilterCustomerDiff) && (
                            <button
                              type="button"
                              onClick={() => {
                                setSupplierFilterDuplicateTax(false);
                                setSupplierFilterCustomerDiff(false);
                              }}
                              className="text-xs text-teal-600 hover:text-teal-800 underline font-semibold mt-1 cursor-pointer"
                            >
                              Bỏ bộ lọc và hiển thị tất cả nhà cung cấp
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredSuppliers.map((sup, idx) => {
                      const isDupTax = Boolean(sup.taxCode && duplicateSupplierTaxCodes.has(sup.taxCode.trim()));
                      const comp = supplierComparisonMap.get(sup.id);
                      const hasCustomerDiff = Boolean(comp?.hasDiff);
                      const isSelected = validSelectedSupplierIds.includes(sup.id);

                      const diffTooltip = hasCustomerDiff && comp
                        ? `Thông tin khác với KH "${comp.matchedCustomer?.code} - ${comp.matchedCustomer?.name}" (${comp.matchLabel}):\n` +
                          comp.diffs
                            .map(
                              (d) =>
                                `• ${d.label}: ĐVCC "${d.supplierValue || 'Trống'}" ≠ KH "${d.customerValue || 'Trống'}"`
                            )
                            .join('\n')
                        : '';

                      return (
                        <tr
                          key={sup.id}
                          className={`transition-colors ${
                            isDupTax
                              ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                              : hasCustomerDiff
                              ? 'bg-amber-50/75 hover:bg-amber-100/75 border-l-4 border-l-amber-500'
                              : isSelected
                              ? 'bg-teal-50/60 hover:bg-teal-50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectSupplier(sup.id)}
                              className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                              aria-label={`Chọn ${sup.name}`}
                            />
                          </td>
                          <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                          <td className="p-3 font-mono font-bold text-teal-800">{sup.code}</td>
                          <td className="p-3 font-semibold text-slate-900">
                            <div>{sup.name}</div>
                            {hasCustomerDiff && comp && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSyncModalInitialFilter('diff');
                                  setSyncModalSuppliers([sup]);
                                }}
                                title={diffTooltip}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer transition-colors"
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>Lệch DS KH ({comp.diffs.length} trường)</span>
                              </button>
                            )}
                          </td>
                          <td className="p-3 text-slate-600">{sup.shortName}</td>
                          <td className="p-3 font-mono text-indigo-700">{sup.softwareCode || '—'}</td>
                          <td className="p-3 text-slate-700">{sup.reconciliationName || '—'}</td>
                          <td className="p-3">
                            {isDupTax ? (
                              <span className="inline-flex items-center gap-1 font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>{sup.taxCode}</span>
                                <span className="text-[10px] text-rose-800 font-semibold">(Trùng MST)</span>
                              </span>
                            ) : (
                              <span className="font-mono text-slate-700">{sup.taxCode || '—'}</span>
                            )}
                          </td>
                          <td className="p-3 text-slate-700">{sup.phone || '—'}</td>
                          <td className="p-3 text-slate-600">{sup.address || '—'}</td>
                          <td className="p-3 text-slate-500 text-xs">{sup.notes || '—'}</td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSuppliersToAddCustomer([sup])}
                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                title="Thêm sang Danh sách Khách hàng (Mặc định: Tổ chức)"
                              >
                                <UserPlus className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSupplier(sup);
                                  setIsSupplierModalOpen(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-teal-600 hover:bg-teal-50 rounded-lg cursor-pointer"
                                title="Sửa NCC"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: 'Xác nhận xóa nhà cung cấp',
                                    message: `Bạn có chắc muốn xóa nhà cung cấp "${sup.name}" (Mã: ${sup.code})?`,
                                    confirmText: 'Xóa NCC',
                                    type: 'danger',
                                  });
                                  if (ok) {
                                    onDeleteSupplier(sup.id);
                                  }
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="Xóa NCC"
                              >
                                <Trash2 className="w-4 h-4" />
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
          </div>
        </div>
      )}

      {/* Supplier Excel Import Check Modal */}
      {supplierImportModalOpen && (
        <CatalogExcelImportModal
          isOpen={supplierImportModalOpen}
          entityTitle="Nhà cung cấp"
          fileName={supplierImportFileName}
          items={supplierImportCheckItems}
          onConfirm={handleConfirmSupplierImport}
          onCancel={() => setSupplierImportModalOpen(false)}
        />
      )}


      {/* Purchase Excel Duplicate Conflict Modal */}
      {purchaseConflictModalOpen && (
        <ExcelDuplicateConflictModal
          isOpen={purchaseConflictModalOpen}
          entityTitle="Phiếu nhập kho"
          totalImportedCount={totalBillsImportedCount}
          newItemsCount={pendingNewBills.length}
          conflicts={pendingPurchaseConflicts}
          onSkipDuplicates={handleSkipPurchaseDuplicates}
          onOverwriteDuplicates={handleOverwritePurchaseDuplicates}
          onCancel={() => setPurchaseConflictModalOpen(false)}
        />
      )}

      {/* Purchase Excel Synchronization & Catalog Validation Modal */}
      {isSyncModalOpen && (
        <PurchaseExcelSyncModal
          isOpen={isSyncModalOpen}
          onClose={() => setIsSyncModalOpen(false)}
          parsedBills={parsedExcelBills}
          existingProducts={products}
          existingSuppliers={suppliers}
          existingPurchases={purchases}
          currentUser={currentUser}
          settings={settings}
          onConfirmImport={handleConfirmSyncImport}
        />
      )}

      {/* Purchase Modal */}
      {isPurchaseModalOpen && (
        <PurchaseFormModal
          isOpen={isPurchaseModalOpen}
          onClose={() => setIsPurchaseModalOpen(false)}
          onSave={onSavePurchase}
          initialBill={editingBill}
          suppliers={suppliers}
          products={products}
          currentUser={currentUser}
          settings={settings}
          allPurchases={purchases}
          onAddNewProduct={onAddNewProduct}
          onSaveSupplier={onSaveSupplier}
        />
      )}

      {/* Purchase Receipt Detail View Modal */}
      {viewingBill && (
        <PurchaseDetailModal
          isOpen={!!viewingBill}
          onClose={() => setViewingBill(null)}
          bill={viewingBill}
          settings={settings}
          isDuplicateBillNo={Boolean(
            viewingBill.billNo && duplicateBillNos.has(viewingBill.billNo.trim().toUpperCase())
          )}
          onEdit={(bill) => {
            setEditingBill(bill);
            setIsPurchaseModalOpen(true);
          }}
        />
      )}

      {/* Supplier Modal */}
      {isSupplierModalOpen && (
        <SupplierModal
          isOpen={isSupplierModalOpen}
          onClose={() => setIsSupplierModalOpen(false)}
          onSave={onSaveSupplier}
          initialSupplier={editingSupplier}
          existingCount={suppliers.length}
          existingSuppliers={suppliers}
        />
      )}

      {/* Batch Update Suppliers Modal */}
      {isBatchUpdateSuppliersOpen && (
        <BatchUpdateSuppliersModal
          isOpen={isBatchUpdateSuppliersOpen}
          suppliers={selectedSuppliersList}
          onClose={() => setIsBatchUpdateSuppliersOpen(false)}
          onApply={handleApplyBatchUpdateSuppliers}
        />
      )}

      {/* Add Suppliers to Customer List Modal (Defaults type to 'organization') */}
      {suppliersToAddCustomer && (
        <AddSuppliersToCustomersModal
          isOpen={Boolean(suppliersToAddCustomer)}
          suppliers={suppliersToAddCustomer}
          existingCustomers={customers}
          onClose={() => setSuppliersToAddCustomer(null)}
          onApply={handleApplyAddSuppliersToCustomers}
        />
      )}

      {/* Sync / Inspect Suppliers against Customer List Modal */}
      {syncModalSuppliers && (
        <SupplierCustomerSyncModal
          isOpen={Boolean(syncModalSuppliers)}
          suppliers={syncModalSuppliers}
          customers={customers}
          initialFilter={syncModalInitialFilter}
          onClose={() => setSyncModalSuppliers(null)}
          onApplySync={handleApplySyncFromCustomers}
        />
      )}
    </div>
  );
};
