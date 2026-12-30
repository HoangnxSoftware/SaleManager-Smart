import React, { useState, useMemo, useEffect } from 'react';
import { Customer, Order, Product, PurchaseBill, AppUser, AppSettings, DebtPayment, DeliveryStatus, DeletedOrderRecord } from '../../types';
import { formatCurrency, formatDate, formatPaymentMethod, parsePaymentMethod, parseVietnameseNumber, getQuantityDecimals, roundQuantity } from '../../utils/formatters';
import {
  exportOrdersToExcel,
  exportOrderDetailsToExcel,
  downloadOrderTemplate,
  parseExcelFile,
  parseExcelSheetByName,
  normalizeExcelDateToYMD,
  EXCEL_IMPORT_ACCEPT,
} from '../../services/excelService';
import { OrderFormModal } from './OrderFormModal';
import { OrderDetailModal } from './OrderDetailModal';
import { RecalculatePricesModal } from './RecalculatePricesModal';
import { OrderImportCheckModal } from './OrderImportCheckModal';
import {
  matchProductCode,
  matchCustomerCode,
  analyzeOrderImportCodes,
  CodeSyncDetail,
} from '../../services/codeSyncService';
import {
  DEFAULT_ORDER_CODE_RULES,
  generateNextRootCode,
  deduplicateOrders,
  sortOrdersOldestFirst,
  generateStatusSpecialOrderCode,
  assignBatchStatusOrderCodes,
  restoreOrderCodeIfSpecial,
  getLocalTodayYMD,
} from '../../services/orderCodeService';
import { BatchRegenerateOrderCodeModal } from './BatchRegenerateOrderCodeModal';
import { BatchUpdateOrderCustomerModal } from './BatchUpdateOrderCustomerModal';
import { OrderPrintModal } from '../Print/OrderPrintModal';
import { OrderDetailsTab } from './OrderDetailsTab';
import {
  evaluateOrdersPriceVariance,
  formatPriceVarianceWindowLabel,
  getNormalizedPriceVarianceConfig,
} from '../../services/priceVarianceService';
import { evaluateOrdersNegativeStock } from '../../services/negativeStockService';
import { ErrorBoundary } from '../Common/ErrorBoundary';
import { useConfirm } from '../../context/ConfirmContext';
import {
  Plus,
  Search,
  Printer,
  FileSpreadsheet,
  Download,
  Upload,
  Copy,
  CheckCircle,
  Eye,
  Edit,
  Trash2,
  ShoppingCart,
  Calculator,
  Filter,
  CheckSquare,
  Square,
  AlertTriangle,
  ChevronDown,
  Layers,
  UserCheck,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  MoreHorizontal,
  X,
  Ban,
  RotateCcw,
  Lock,
  Hash,
  PackageX,
} from 'lucide-react';

interface SalesManagerProps {
  orders: Order[];
  deletedOrders?: DeletedOrderRecord[];
  customers: Customer[];
  products: Product[];
  purchases: PurchaseBill[];
  debtPayments: DebtPayment[];
  currentUser: AppUser;
  settings: AppSettings;
  users?: AppUser[];
  onSaveOrder: (order: Order) => void;
  onBatchUpdateOrders: (orders: Order[]) => void;
  onDeleteOrder: (orderId: string) => void;
  onBatchDeleteOrders?: (orderIds: string[]) => void;
  onSaveCustomer: (customer: Customer) => void;
  onBatchUpdateCustomers?: (customers: Customer[]) => void;
  onAddNewProduct?: (product: Product) => void;
  onBatchUpdateProducts?: (products: Product[]) => void;
}

export const SalesManager: React.FC<SalesManagerProps> = ({
  orders,
  deletedOrders = [],
  customers,
  products,
  purchases,
  debtPayments,
  currentUser,
  settings,
  users = [],
  onSaveOrder,
  onBatchUpdateOrders,
  onDeleteOrder,
  onBatchDeleteOrders,
  onSaveCustomer,
  onBatchUpdateCustomers,
  onAddNewProduct,
  onBatchUpdateProducts,
}) => {
  const confirm = useConfirm();
  const isEnterprise = settings.uiTheme === 'enterprise_minimal';
  const isAdmin = currentUser.role === 'admin';
  const isSalesperson = currentUser.role === 'salesperson';
  const canEditOrder = (order: Order) => order.deliveryStatus !== 'completed' || isAdmin;
  const [activeSubTab, setActiveSubTab] = useState<'orders' | 'order-details'>('orders');
  const [openRowMenu, setOpenRowMenu] = useState<{
    orderId: string;
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);

  useEffect(() => {
    if (!openRowMenu) return;
    const closeMenu = () => setOpenRowMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openRowMenu]);

  // Search, filter & sort
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [salespersonFilter, setSalespersonFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [activeDatePreset, setActiveDatePreset] = useState<string>('all');
  const [orderSortField, setOrderSortField] = useState<'orderDate' | 'orderCode'>('orderDate');
  const [orderSortDirection, setOrderSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleOrderSort = (field: 'orderCode' | 'orderDate') => {
    if (orderSortField === field) {
      setOrderSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderSortField(field);
      setOrderSortDirection(field === 'orderDate' ? 'desc' : 'asc');
    }
  };

  const handleApplyDatePreset = (preset: string) => {
    setActiveDatePreset(preset);
    const now = new Date();
    const formatYMD = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    if (preset === 'today') {
      const today = formatYMD(now);
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'yesterday') {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      const yestStr = formatYMD(yest);
      setStartDate(yestStr);
      setEndDate(yestStr);
    } else if (preset === 'last_7_days') {
      const past = new Date(now);
      past.setDate(past.getDate() - 6);
      setStartDate(formatYMD(past));
      setEndDate(formatYMD(now));
    } else if (preset === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setStartDate(formatYMD(firstDay));
      setEndDate(formatYMD(lastDay));
    } else if (preset === 'last_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      setStartDate(formatYMD(firstDay));
      setEndDate(formatYMD(lastDay));
    } else if (preset === 'this_year') {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      const lastDay = new Date(now.getFullYear(), 11, 31);
      setStartDate(formatYMD(firstDay));
      setEndDate(formatYMD(lastDay));
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  // Helper tra cứu chính xác người tạo đơn từ danh mục tài khoản / nhân viên
  const getOrderCreator = (order: Order) => {
    const matched = users.find(
      (u) =>
        u.id === order.createdById ||
        (order.createdByName &&
          (u.fullName.toLowerCase() === order.createdByName.toLowerCase() ||
            u.username.toLowerCase() === order.createdByName.toLowerCase()))
    );

    const displayName =
      order.createdByName?.trim() ||
      matched?.fullName ||
      matched?.username ||
      (order.createdById ? `ID: ${order.createdById}` : 'Chưa xác định');

    const role = matched?.role;
    return {
      name: displayName,
      role,
      user: matched,
    };
  };

  // Extract unique salespeople (bao gồm cả users hệ thống và tên trong đơn hàng)
  const salespeople = useMemo(() => {
    const set = new Set<string>();
    // Thêm nhân viên từ hệ thống
    users.forEach((u) => {
      if (u.fullName) set.add(u.fullName.trim());
      else if (u.username) set.add(u.username.trim());
    });
    // Thêm người tạo từ các đơn hàng
    orders.forEach((o) => {
      const info = getOrderCreator(o);
      if (info.name && info.name !== 'Chưa xác định') {
        set.add(info.name);
      }
    });
    return Array.from(set).sort();
  }, [orders, users]);

  // Selected orders for batch actions
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);

  // Modals state
  const [isOrderFormOpen, setIsOrderFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);

  const [isRecalcModalOpen, setIsRecalcModalOpen] = useState(false);
  const [isRegenerateCodeModalOpen, setIsRegenerateCodeModalOpen] = useState(false);
  const [isBatchCustomerModalOpen, setIsBatchCustomerModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [ordersToPrint, setOrdersToPrint] = useState<Order[]>([]);

  const [filterDuplicateOrderCode, setFilterDuplicateOrderCode] = useState(false);
  const [filterPriceVarianceOrder, setFilterPriceVarianceOrder] = useState(false);
  const [filterNegativeStockOrder, setFilterNegativeStockOrder] = useState(false);

  // Filtered orders (strictly deduplicated so 1 rootCode/orderCode appears only once)
  const uniqueOrders = useMemo(() => deduplicateOrders(orders), [orders]);

  // Duplicate Mã đơn check across distinct orders
  const duplicateOrderCodes = useMemo(() => {
    const counts = new Map<string, number>();
    uniqueOrders.forEach((o) => {
      const code = String(o.orderCode || '').trim().toUpperCase();
      if (code) {
        counts.set(code, (counts.get(code) || 0) + 1);
      }
    });
    const dupes = new Set<string>();
    counts.forEach((count, code) => {
      if (count > 1) dupes.add(code);
    });
    return dupes;
  }, [uniqueOrders]);

  const duplicateOrderCount = useMemo(() => {
    return uniqueOrders.filter((o) => {
      const code = String(o.orderCode || '').trim().toUpperCase();
      return code && duplicateOrderCodes.has(code);
    }).length;
  }, [uniqueOrders, duplicateOrderCodes]);

  const orderPriceVarianceMap = useMemo(() => {
    if (!settings.enableSalePriceVarianceAlert) {
      return new Map();
    }
    return evaluateOrdersPriceVariance(uniqueOrders, products, purchases, settings);
  }, [uniqueOrders, products, purchases, settings]);

  useEffect(() => {
    if (!settings.enableSalePriceVarianceAlert || orderPriceVarianceMap.size === 0) {
      setFilterPriceVarianceOrder(false);
    }
  }, [settings.enableSalePriceVarianceAlert, orderPriceVarianceMap.size]);

  const negativeStockEvaluation = useMemo(() => {
    return evaluateOrdersNegativeStock(uniqueOrders, products, purchases, settings);
  }, [uniqueOrders, products, purchases, settings]);

  const orderNegativeStockMap = negativeStockEvaluation.orderMap;
  const negativeStockCutoffYmd = negativeStockEvaluation.cutoffYmd;
  const negativeStockProductCount = negativeStockEvaluation.negativeProductCodes.size;

  useEffect(() => {
    if (orderNegativeStockMap.size === 0) {
      setFilterNegativeStockOrder(false);
    }
  }, [orderNegativeStockMap.size]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return uniqueOrders.filter((o) => {
      const creatorInfo = getOrderCreator(o);
      const ordCode = String(o.orderCode || '');
      const custName = String(o.customerName || '');
      const custCode = String(o.customerCode || '');
      const ordDate = String(o.orderDate || '');
      const itemsList = Array.isArray(o.items) ? o.items : [];

      const matchSearch =
        !searchTerm.trim() ||
        ordCode.toLowerCase().includes(q) ||
        custName.toLowerCase().includes(q) ||
        custCode.toLowerCase().includes(q) ||
        (o.createdByName && String(o.createdByName).toLowerCase().includes(q)) ||
        String(creatorInfo.name || '').toLowerCase().includes(q);

      const normCustCode = custCode.trim().toUpperCase();
      const isCustomerUncataloged = !customers.some(
        (c) =>
          (Boolean(normCustCode) && String(c.code || '').trim().toUpperCase() === normCustCode) ||
          (Boolean(o.customerId) && c.id === o.customerId)
      );
      const hasUncatalogedProds = itemsList.some(
        (it) => !products.some((p) => String(p.code || '').trim().toUpperCase() === String(it.productCode || '').trim().toUpperCase())
      );
      const isRedFlagged = isCustomerUncataloged || hasUncatalogedProds;

      const matchStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'red_flagged'
          ? isRedFlagged
          : o.deliveryStatus === statusFilter;

      const matchDate =
        (!startDate || ordDate >= startDate) && (!endDate || ordDate <= endDate);
      const matchSalesperson =
        salespersonFilter === 'all' ||
        creatorInfo.name === salespersonFilter ||
        o.createdByName === salespersonFilter;

      const matchDuplicateOrder =
        !filterDuplicateOrderCode ||
        duplicateOrderCodes.has(String(o.orderCode || '').trim().toUpperCase());

      const matchPriceVariance =
        !filterPriceVarianceOrder ||
        !settings.enableSalePriceVarianceAlert ||
        orderPriceVarianceMap.has(o.id);

      const matchNegativeStock =
        !filterNegativeStockOrder || orderNegativeStockMap.has(o.id);

      return (
        matchSearch &&
        matchStatus &&
        matchDate &&
        matchSalesperson &&
        matchDuplicateOrder &&
        matchPriceVariance &&
        matchNegativeStock
      );
    }).sort((a, b) => {
      const dir = orderSortDirection === 'asc' ? 1 : -1;
      const codeA = String(a.orderCode || '');
      const codeB = String(b.orderCode || '');
      const dateA = String(a.orderDate || '');
      const dateB = String(b.orderDate || '');
      if (orderSortField === 'orderCode') {
        const cmp = codeA.localeCompare(codeB, 'vi', { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp * dir;
        return dateA.localeCompare(dateB) * dir;
      }
      const dateCmp = dateA.localeCompare(dateB);
      if (dateCmp !== 0) return dateCmp * dir;
      const codeCmp = codeA.localeCompare(codeB, 'vi', { numeric: true, sensitivity: 'base' });
      if (codeCmp !== 0) return codeCmp * dir;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || '')) * dir;
    });
  }, [uniqueOrders, searchTerm, statusFilter, startDate, endDate, salespersonFilter, filterDuplicateOrderCode, duplicateOrderCodes, filterPriceVarianceOrder, settings.enableSalePriceVarianceAlert, orderPriceVarianceMap, filterNegativeStockOrder, orderNegativeStockMap, customers, products, users, orderSortField, orderSortDirection]);

  // Toggle selection
  const handleToggleSelectAll = () => {
    if (selectedOrderIds.length === filteredOrders.length) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filteredOrders.map((o) => o.id));
    }
  };

  const handleToggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Single Order Copy
  const handleCopyOrder = (src: Order) => {
    const today = new Date().toISOString().slice(0, 10);
    const datePart = today.replace(/-/g, '');
    const newCode = `DH-${datePart}-${Math.floor(100 + Math.random() * 900)}`;

    const nowIso = new Date().toISOString();
    const copied: Order = {
      ...src,
      id: `ord-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      rootCode: generateNextRootCode(orders, deletedOrders, nowIso),
      orderCode: newCode,
      orderDate: today,
      deliveryStatus: 'pending', // Mặc định: Chờ giao
      paidAmount: 0,
      debtAmount: src.totalAmount,
      createdById: currentUser.id,
      createdByName: currentUser.fullName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    onSaveOrder(copied);
    alert(`Đã sao chép thành công đơn hàng mới với mã: ${newCode}`);
  };

  // Batch Complete Orders (CHỈ TÀI KHOẢN ADMIN MỚI ĐƯỢC TÍCH HOÀN THÀNH)
  const handleBatchComplete = () => {
    if (!isAdmin) {
      alert('Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng!');
      return;
    }
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng tích chọn các đơn hàng cần hoàn thành.');
      return;
    }
    const rulesList =
      settings.orderCodeRules && settings.orderCodeRules.length > 0
        ? settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;
    const todayYmd = getLocalTodayYMD();
    const selectedSet = new Set(selectedOrderIds);
    const runningOrders: Order[] = uniqueOrders.filter((o) => !selectedSet.has(o.id));
    const targets = sortOrdersOldestFirst(
      uniqueOrders.filter((o) => selectedSet.has(o.id)),
      rulesList
    );
    const baseTime = Date.now();

    const updated = targets.map((o, idx) => {
      const wasInactive = o.deliveryStatus === 'cancelled' || o.deliveryStatus === 'undeliverable';
      const nextOrderDate = wasInactive ? todayYmd : o.orderDate;
      const nextCode = wasInactive
        ? restoreOrderCodeIfSpecial(
            { ...o, orderDate: nextOrderDate },
            runningOrders,
            rulesList,
            settings.defaultOrderCodeRuleId
          )
        : o.orderCode;
      const nextOrd: Order = {
        ...o,
        orderCode: nextCode,
        orderDate: nextOrderDate,
        debtAmount: wasInactive ? Math.max(0, o.totalAmount - o.paidAmount) : o.debtAmount,
        deliveryStatus: 'completed' as DeliveryStatus,
        updatedById: currentUser.id,
        updatedByName: currentUser.fullName,
        updatedAt: new Date(baseTime + idx).toISOString(),
      };
      runningOrders.push(nextOrd);
      return nextOrd;
    });

    const shouldExportDetails = Boolean(settings.exportOrderDetailsOnBatchComplete);
    if (shouldExportDetails && updated.length > 0) {
      exportOrderDetailsToExcel(updated, `HoanThanh_${todayYmd}`);
    }

    onBatchUpdateOrders(updated);
    setSelectedOrderIds([]);
    alert(
      shouldExportDetails
        ? `Đã hoàn thành ${updated.length} đơn hàng và tự động tải toàn bộ file Chi tiết đơn hàng (.xlsx) về máy.`
        : `Đã hoàn thành ${updated.length} đơn hàng.`
    );
  };

  // Single Order Quick Complete (CHỈ TÀI KHOẢN ADMIN)
  const handleQuickCompleteOrder = async (order: Order) => {
    if (!isAdmin) {
      alert('Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng!');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận hoàn thành đơn hàng',
      message: `Xác nhận đánh dấu HOÀN THÀNH đơn hàng ${order.orderCode} (${order.customerName})? Sau khi hoàn thành, chỉ tài khoản Admin mới có quyền chỉnh sửa đơn hàng này.`,
      confirmText: 'Xác nhận hoàn thành',
      type: 'info',
    });
    if (!ok) return;

    const updatedOrder: Order = {
      ...order,
      deliveryStatus: 'completed',
      updatedById: currentUser.id,
      updatedByName: currentUser.fullName,
      updatedAt: new Date().toISOString(),
    };
    onSaveOrder(updatedOrder);
  };

  // Batch Copy Orders (thứ tự từ đơn cũ nhất đến mới nhất, mã đơn lấy theo mã phiếu gốc ROOT mới sinh)
  const handleBatchCopy = () => {
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng tích chọn các đơn hàng cần sao chép.');
      return;
    }

    const rulesList =
      settings.orderCodeRules && settings.orderCodeRules.length > 0
        ? settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;

    const selectedOrdersSorted = sortOrdersOldestFirst(
      orders.filter((o) => selectedOrderIds.includes(o.id)),
      rulesList
    );

    if (selectedOrdersSorted.length === 0) {
      alert('Không tìm thấy đơn hàng hợp lệ để sao chép.');
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const baseTime = Date.now();
    const newOrders: Order[] = [];

    selectedOrdersSorted.forEach((src, idx) => {
      const itemIso = new Date(baseTime + idx * 10).toISOString();
      const clonedItems = (src.items || []).map((it, itemIdx) => ({
        ...it,
        id: `oi-${baseTime + idx}-${itemIdx}-${Math.floor(100 + Math.random() * 900)}`,
      }));
      const newRootCode = generateNextRootCode([...orders, ...newOrders], deletedOrders, itemIso);
      newOrders.push({
        ...src,
        items: clonedItems,
        id: `ord-${baseTime + idx}-${idx}-${Math.floor(100 + Math.random() * 900)}`,
        rootCode: newRootCode,
        orderCode: newRootCode,
        orderCodeRuleId: undefined,
        orderDate: today,
        deliveryStatus: 'pending',
        paidAmount: 0,
        debtAmount: src.totalAmount,
        createdById: currentUser.id,
        createdByName: currentUser.fullName,
        updatedById: undefined,
        updatedByName: undefined,
        createdAt: itemIso,
        updatedAt: itemIso,
      });
    });

    onBatchUpdateOrders(newOrders);
    setSelectedOrderIds(newOrders.map((o) => o.id));
    alert(
      isAdmin
        ? `Đã sao chép thành công ${newOrders.length} đơn hàng theo thứ tự từ cũ nhất đến mới nhất (mã đơn lấy theo mã phiếu gốc ROOT mới sinh).\n\nCác đơn mới tạo đã được chọn sẵn — bạn có thể bấm "Tạo lại mã đơn hàng loạt" để đánh lại mã theo quy tắc nếu cần.`
        : `Đã sao chép thành công ${newOrders.length} đơn hàng theo thứ tự từ cũ nhất đến mới nhất (mã đơn lấy theo mã phiếu gốc ROOT mới sinh).`
    );
  };

  // Batch Delete Orders (Requirement 6)
  const handleBatchDeleteOrders = async () => {
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng chọn ít nhất một đơn hàng để xóa.');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận xóa đơn hàng hàng loạt',
      message: `Bạn có chắc chắn muốn xóa vĩnh viễn ${selectedOrderIds.length} đơn hàng đã chọn không? Thao tác này không thể hoàn tác!`,
      confirmText: 'Xác nhận xóa',
      type: 'danger',
    });
    if (ok) {
      if (onBatchDeleteOrders) {
        onBatchDeleteOrders(selectedOrderIds);
      } else {
        selectedOrderIds.forEach((id) => onDeleteOrder(id));
      }
      setSelectedOrderIds([]);
    }
  };

  // Toggle Cancel Order (Đánh dấu đơn hàng bị hủy -> HUY-YYMMDD-STT / Khôi phục)
  const handleToggleCancelOrder = async (order: Order) => {
    if (order.deliveryStatus === 'completed' && !isAdmin) {
      alert('Đơn hàng đã hoàn thành! Chỉ tài khoản Admin mới được phép chỉnh sửa hoặc thay đổi trạng thái.');
      return;
    }
    const rulesList =
      settings.orderCodeRules && settings.orderCodeRules.length > 0
        ? settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;
    const isCancelled = order.deliveryStatus === 'cancelled';
    if (!isCancelled) {
      const nextCancelCode = generateStatusSpecialOrderCode('cancelled', order.orderDate, uniqueOrders, order.id);
      const ok = await confirm({
        title: 'Xác nhận hủy đơn hàng',
        message: `Bạn có chắc chắn muốn ĐÁNH DẤU HỦY đơn hàng ${order.orderCode} (Khách: ${order.customerName})?\nMã đơn sẽ được đánh lại thành ${nextCancelCode}. Đơn hàng bị hủy sẽ không trừ tồn kho hàng hóa và không tính vào công nợ khách hàng.`,
        confirmText: 'Đánh dấu hủy',
        type: 'danger',
      });
      if (ok) {
        const [updatedOrder] = assignBatchStatusOrderCodes({
          targetOrders: [order],
          allOrders: uniqueOrders,
          status: 'cancelled',
          rules: rulesList,
          updatedById: currentUser.id,
          updatedByName: currentUser.fullName,
        });
        onSaveOrder(updatedOrder);
        if (viewingOrder?.id === order.id) {
          setViewingOrder(updatedOrder);
        }
      }
    } else {
      const todayYmd = getLocalTodayYMD();
      const ok = await confirm({
        title: 'Khôi phục đơn hàng',
        message: `Bạn có muốn KHÔI PHỤC đơn hàng ${order.orderCode}? Đơn hàng sẽ trở lại trạng thái Chờ giao, đánh lại ngày đặt hàng theo ngày hiện tại (${formatDate(todayYmd)}), cấp lại mã đơn thường và kích hoạt lại tính công nợ.`,
        confirmText: 'Khôi phục đơn',
        type: 'info',
      });
      if (ok) {
        const restoredCode = restoreOrderCodeIfSpecial(
          { ...order, orderDate: todayYmd },
          uniqueOrders,
          rulesList,
          settings.defaultOrderCodeRuleId
        );
        const updatedOrder: Order = {
          ...order,
          orderCode: restoredCode,
          orderDate: todayYmd,
          deliveryStatus: 'pending',
          debtAmount: Math.max(0, order.totalAmount - order.paidAmount),
          updatedById: currentUser.id,
          updatedByName: currentUser.fullName,
          updatedAt: new Date().toISOString(),
        };
        onSaveOrder(updatedOrder);
        if (viewingOrder?.id === order.id) {
          setViewingOrder(updatedOrder);
        }
      }
    }
  };

  // Toggle Undeliverable Order (Đánh dấu Không giao được -> KGD-YYMMDD-STT / Khôi phục)
  const handleToggleUndeliverableOrder = async (order: Order) => {
    if (order.deliveryStatus === 'completed' && !isAdmin) {
      alert('Đơn hàng đã hoàn thành! Chỉ tài khoản Admin mới được phép chỉnh sửa hoặc thay đổi trạng thái.');
      return;
    }
    const rulesList =
      settings.orderCodeRules && settings.orderCodeRules.length > 0
        ? settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;
    const isUndeliverable = order.deliveryStatus === 'undeliverable';
    if (!isUndeliverable) {
      const nextKgdCode = generateStatusSpecialOrderCode('undeliverable', order.orderDate, uniqueOrders, order.id);
      const ok = await confirm({
        title: 'Xác nhận đơn Không giao được',
        message: `Bạn có chắc chắn muốn đánh dấu KHÔNG GIAO ĐƯỢC đơn hàng ${order.orderCode} (Khách: ${order.customerName})?\nMã đơn sẽ được đánh lại thành ${nextKgdCode}. Đơn hàng này không trừ tồn kho và không tính vào công nợ.`,
        confirmText: 'Đánh dấu Không giao được',
        type: 'danger',
      });
      if (ok) {
        const [updatedOrder] = assignBatchStatusOrderCodes({
          targetOrders: [order],
          allOrders: uniqueOrders,
          status: 'undeliverable',
          rules: rulesList,
          updatedById: currentUser.id,
          updatedByName: currentUser.fullName,
        });
        onSaveOrder(updatedOrder);
        if (viewingOrder?.id === order.id) {
          setViewingOrder(updatedOrder);
        }
      }
    } else {
      const todayYmd = getLocalTodayYMD();
      const ok = await confirm({
        title: 'Khôi phục đơn Không giao được',
        message: `Bạn có muốn KHÔI PHỤC đơn hàng ${order.orderCode}? Đơn hàng sẽ trở lại trạng thái Chờ giao, đánh lại ngày đặt hàng theo ngày hiện tại (${formatDate(todayYmd)}), cấp lại mã đơn thường và kích hoạt lại tính công nợ.`,
        confirmText: 'Khôi phục đơn',
        type: 'info',
      });
      if (ok) {
        const restoredCode = restoreOrderCodeIfSpecial(
          { ...order, orderDate: todayYmd },
          uniqueOrders,
          rulesList,
          settings.defaultOrderCodeRuleId
        );
        const updatedOrder: Order = {
          ...order,
          orderCode: restoredCode,
          orderDate: todayYmd,
          deliveryStatus: 'pending',
          debtAmount: Math.max(0, order.totalAmount - order.paidAmount),
          updatedById: currentUser.id,
          updatedByName: currentUser.fullName,
          updatedAt: new Date().toISOString(),
        };
        onSaveOrder(updatedOrder);
        if (viewingOrder?.id === order.id) {
          setViewingOrder(updatedOrder);
        }
      }
    }
  };

  // Batch Cancel Orders (Đánh dấu hủy hàng loạt -> đánh lại mã HUY-YYMMDD-STT)
  const handleBatchCancel = async () => {
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng chọn ít nhất một đơn hàng để đánh dấu hủy.');
      return;
    }
    const eligibleOrders = uniqueOrders.filter(
      (o) => selectedOrderIds.includes(o.id) && (isAdmin || o.deliveryStatus !== 'completed')
    );
    if (eligibleOrders.length === 0) {
      alert('Các đơn hàng đã chọn đều đã Hoàn thành. Chỉ tài khoản Admin mới có thể thay đổi trạng thái đơn đã hoàn thành.');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận hủy đơn hàng hàng loạt',
      message: `Bạn có chắc chắn muốn ĐÁNH DẤU HỦY ${eligibleOrders.length} đơn hàng đã chọn?\nCác đơn sẽ được đánh lại mã theo cấu trúc HUY-YYMMDD-STT, không tính vào công nợ và không xuất kho.`,
      confirmText: 'Đánh dấu hủy hàng loạt',
      type: 'danger',
    });
    if (ok) {
      const rulesList =
        settings.orderCodeRules && settings.orderCodeRules.length > 0
          ? settings.orderCodeRules
          : DEFAULT_ORDER_CODE_RULES;
      const updated = assignBatchStatusOrderCodes({
        targetOrders: eligibleOrders,
        allOrders: uniqueOrders,
        status: 'cancelled',
        rules: rulesList,
        updatedById: currentUser.id,
        updatedByName: currentUser.fullName,
      });
      onBatchUpdateOrders(updated);
      setSelectedOrderIds([]);
      alert(`Đã đánh dấu hủy và cấp lại mã HUY-YYMMDD-STT cho ${updated.length} đơn hàng.`);
    }
  };

  // Batch Undeliverable Orders (Đánh dấu Không giao được hàng loạt -> đánh lại mã KGD-YYMMDD-STT)
  const handleBatchUndeliverable = async () => {
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng chọn ít nhất một đơn hàng để đánh dấu Không giao được.');
      return;
    }
    const eligibleOrders = uniqueOrders.filter(
      (o) => selectedOrderIds.includes(o.id) && (isAdmin || o.deliveryStatus !== 'completed')
    );
    if (eligibleOrders.length === 0) {
      alert('Các đơn hàng đã chọn đều đã Hoàn thành. Chỉ tài khoản Admin mới có thể thay đổi trạng thái đơn đã hoàn thành.');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận đánh dấu Không giao được hàng loạt',
      message: `Bạn có chắc chắn muốn đánh dấu KHÔNG GIAO ĐƯỢC cho ${eligibleOrders.length} đơn hàng đã chọn?\nCác đơn sẽ được gạch ngang, tô vàng, đánh lại mã theo cấu trúc KGD-YYMMDD-STT, không tính vào công nợ và không xuất kho.`,
      confirmText: 'Đánh dấu Không giao được',
      type: 'danger',
    });
    if (ok) {
      const rulesList =
        settings.orderCodeRules && settings.orderCodeRules.length > 0
          ? settings.orderCodeRules
          : DEFAULT_ORDER_CODE_RULES;
      const updated = assignBatchStatusOrderCodes({
        targetOrders: eligibleOrders,
        allOrders: uniqueOrders,
        status: 'undeliverable',
        rules: rulesList,
        updatedById: currentUser.id,
        updatedByName: currentUser.fullName,
      });
      onBatchUpdateOrders(updated);
      setSelectedOrderIds([]);
      alert(`Đã đánh dấu Không giao được và cấp lại mã KGD-YYMMDD-STT cho ${updated.length} đơn hàng.`);
    }
  };

  // Batch Restore Orders (Khôi phục đơn hàng loạt)
  const handleBatchRestore = () => {
    if (selectedOrderIds.length === 0) {
      alert('Vui lòng chọn ít nhất một đơn hàng để khôi phục.');
      return;
    }
    const rulesList =
      settings.orderCodeRules && settings.orderCodeRules.length > 0
        ? settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;
    const selectedSet = new Set(selectedOrderIds);
    const runningOrders: Order[] = uniqueOrders.filter((o) => !selectedSet.has(o.id));
    const targets = sortOrdersOldestFirst(
      uniqueOrders.filter((o) => selectedSet.has(o.id)),
      rulesList
    );
    const todayYmd = getLocalTodayYMD();
    const baseTime = Date.now();
    const updated = targets.map((o, idx) => {
      const wasInactive = o.deliveryStatus === 'cancelled' || o.deliveryStatus === 'undeliverable';
      const nextOrderDate = wasInactive ? todayYmd : o.orderDate;
      const restoredCode = restoreOrderCodeIfSpecial(
        { ...o, orderDate: nextOrderDate },
        runningOrders,
        rulesList,
        settings.defaultOrderCodeRuleId
      );
      const nextOrd: Order = {
        ...o,
        orderCode: restoredCode,
        orderDate: nextOrderDate,
        deliveryStatus: 'pending' as DeliveryStatus,
        debtAmount: Math.max(0, o.totalAmount - o.paidAmount),
        updatedById: currentUser.id,
        updatedByName: currentUser.fullName,
        updatedAt: new Date(baseTime + idx).toISOString(),
      };
      runningOrders.push(nextOrd);
      return nextOrd;
    });
    onBatchUpdateOrders(updated);
    setSelectedOrderIds([]);
    alert(`Đã khôi phục ${updated.length} đơn hàng về ngày ${formatDate(todayYmd)}.`);
  };

  // Batch Print Orders
  const handleOpenBatchPrint = () => {
    if (selectedOrderIds.length === 0) {
      // If none selected, offer printing all filtered orders or by date
      if (filteredOrders.length > 0) {
        setOrdersToPrint(filteredOrders);
        setIsPrintModalOpen(true);
      } else {
        alert('Không có đơn hàng nào để in.');
      }
    } else {
      const selected = orders.filter((o) => selectedOrderIds.includes(o.id));
      setOrdersToPrint(selected);
      setIsPrintModalOpen(true);
    }
  };

  // Order Excel Import Check Modal State
  const [isOrderImportCheckModalOpen, setIsOrderImportCheckModalOpen] = useState(false);
  const [pendingImportOrders, setPendingImportOrders] = useState<Order[]>([]);
  const [pendingProductSync, setPendingProductSync] = useState<CodeSyncDetail[]>([]);
  const [pendingCustomerSync, setPendingCustomerSync] = useState<CodeSyncDetail[]>([]);

  const handleConfirmImportOrders = (options: {
    finalOrders: Order[];
    newCustomersToAdd: Customer[];
    newProductsToAdd: Product[];
  }) => {
    if (isSalesperson) {
      alert('Tài khoản Nhân viên bán hàng không được phép nhập đơn hàng từ Excel!');
      return;
    }
    const { finalOrders, newCustomersToAdd, newProductsToAdd } = options;

    if (newCustomersToAdd.length > 0 && onBatchUpdateCustomers) {
      onBatchUpdateCustomers(newCustomersToAdd);
    }
    if (newProductsToAdd.length > 0 && onBatchUpdateProducts) {
      onBatchUpdateProducts(newProductsToAdd);
    }

    onBatchUpdateOrders(finalOrders);
    setIsOrderImportCheckModalOpen(false);
    setPendingImportOrders([]);
    setPendingProductSync([]);
    setPendingCustomerSync([]);

    const adjustedProds = pendingProductSync.filter((p) => p.isAdjusted).length;
    const adjustedCusts = pendingCustomerSync.filter((c) => c.isAdjusted).length;
    let msg = `Đã nhập thành công ${finalOrders.length} đơn hàng từ Excel vào phần mềm!`;
    if (newCustomersToAdd.length > 0) {
      msg += `\n+ Đã thêm ${newCustomersToAdd.length} khách hàng mới vào Danh mục khách hàng`;
    }
    if (newProductsToAdd.length > 0) {
      msg += `\n+ Đã thêm ${newProductsToAdd.length} mã hàng mới vào Danh mục sản phẩm`;
    }
    if (adjustedProds > 0 || adjustedCusts > 0) {
      msg += `\n(Đã tự động chuẩn hóa & đồng bộ ${adjustedProds} mã hàng hóa và ${adjustedCusts} mã khách hàng)`;
    }
    alert(msg);
  };

  // Import orders from Excel
  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isSalesperson) {
      e.target.value = '';
      alert('Tài khoản Nhân viên bán hàng không được phép nhập đơn hàng từ Excel!');
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    // REQUIREMENT: Khi up dữ liệu từ excel ở tất cả dữ liệu, xuất hiện thông báo xác nhận xem có thực hiện hay không
    const ok = await confirm({
      title: 'Xác nhận nhập danh sách đơn hàng từ Excel',
      message: `Bạn có chắc chắn muốn tải lên và kiểm tra dữ liệu đơn hàng từ file "${file.name}" vào hệ thống không?`,
      confirmText: 'Xác nhận nhập',
      type: 'info',
    });
    if (!ok) {
      e.target.value = '';
      return;
    }

    try {
      const rawRows = await parseExcelFile(file);
      const rows = (rawRows || []).filter(
        (r: any) =>
          r &&
          typeof r === 'object' &&
          Object.values(r).some((val) => val !== undefined && val !== null && String(val).trim() !== '')
      );
      if (rows.length === 0) {
        alert('File Excel rỗng hoặc không đúng định dạng mẫu.');
        return;
      }

      const parseExcelNum = (val: unknown, fallback = 0): number => {
        if (val === undefined || val === null || val === '') return fallback;
        if (typeof val === 'number') return isNaN(val) ? fallback : val;
        const parsed = parseVietnameseNumber(String(val));
        return isNaN(parsed) ? fallback : parsed;
      };

      // REQUIREMENT: Đồng bộ mã hàng hóa và mã khách hàng (loại bỏ dấu cách thừa, viết hoa để khớp với phần mềm)
      // Thu thập thông tin cảnh báo đồng bộ mã trước khi đẩy dữ liệu vào phần mềm
      const syncSummary = analyzeOrderImportCodes(rows, products, customers);
      setPendingProductSync(syncSummary.productSyncList);
      setPendingCustomerSync(syncSummary.customerSyncList);

      // Group rows by Order code (also support continuation rows with empty Mã đơn if exported from ChiTietDonHang)
      const orderGroups = new Map<string, any[]>();
      let lastOrderCode = '';
      rows.forEach((r: any, rowIdx: number) => {
        const rawCodeVal = r['Mã đơn'] ?? r['Mã đơn hàng'] ?? r['Số đơn'] ?? '';
        const explicitCode = String(rawCodeVal).trim();
        const code = explicitCode || lastOrderCode || `DH-IMP-${Date.now()}-${rowIdx + 1}`;
        if (explicitCode) lastOrderCode = explicitCode;
        const list = orderGroups.get(code) || [];
        list.push(r);
        orderGroups.set(code, list);
      });

      const newOrdersList: Order[] = [];

      for (const [code, itemsList] of orderGroups.entries()) {
        const first = itemsList[0] || {};
        const rawCustCode = String(first['Mã KH'] ?? first['Mã khách hàng'] ?? '').trim();
        
        // Đồng bộ Mã khách hàng: loại bỏ dấu cách thừa, viết hoa, tìm khớp với danh mục
        const custMatch = matchCustomerCode(rawCustCode, customers);
        const cust = custMatch.matchedCustomer;
        const syncedCustCode = custMatch.syncedCode;
        const custName = cust
          ? cust.name
          : String(
              first['Tên khách hàng'] || (syncedCustCode ? `Khách hàng ${syncedCustCode}` : 'Khách lẻ')
            )
              .trim()
              .toUpperCase();

        let totalPreTax = 0;
        let totalVat = 0;
        let totalDiscount = 0;

        const orderItems = itemsList.map((row: any, idx: number) => {
          const rawPCode = String(row['Mã HH'] ?? row['Mã hàng hóa'] ?? row['Mã hàng'] ?? 'PROD');
          
          // Đồng bộ Mã hàng hóa: loại bỏ dấu cách thừa, viết hoa, tìm khớp với danh mục
          const prodMatch = matchProductCode(rawPCode, products);
          const prod = prodMatch.matchedProduct;
          const syncedPCode = prodMatch.syncedCode;

          // REQUIREMENT: Cho phép nhập phiếu có số lượng và đơn giá bán sau thuế = 0.
          // Tuyệt đối không được chuyển số lượng 0 thành 1, không được chuyển đơn giá 0 thành giá mặc định!
          const rawQtyVal =
            row['Số lượng'] !== undefined && row['Số lượng'] !== '' && row['Số lượng'] !== null
              ? row['Số lượng']
              : row['SL'];
          const qty = roundQuantity(parseExcelNum(rawQtyVal, 0), getQuantityDecimals(settings));

          const rawVatVal =
            row['Thuế suất (%)'] ??
            row['Thuế suất GTGT từng mặt hàng (%)'] ??
            row['Thuế suất'] ??
            row['VAT'];
          const vat =
            rawVatVal !== undefined && rawVatVal !== '' && rawVatVal !== null
              ? parseExcelNum(rawVatVal, 0)
              : 10;

          const itemDisc = parseExcelNum(
            row['Chiết khấu mặt hàng'] ?? row['Chiết khấu giảm giá từng mặt hàng'] ?? row['Chiết khấu'],
            0
          );

          const rawPostPriceVal =
            row['Đơn giá bán sau thuế'] !== undefined && row['Đơn giá bán sau thuế'] !== '' && row['Đơn giá bán sau thuế'] !== null
              ? row['Đơn giá bán sau thuế']
              : row['Đơn giá sau thuế'] !== undefined && row['Đơn giá sau thuế'] !== '' && row['Đơn giá sau thuế'] !== null
              ? row['Đơn giá sau thuế']
              : row['Giá bán sau thuế'] !== undefined && row['Giá bán sau thuế'] !== '' && row['Giá bán sau thuế'] !== null
              ? row['Giá bán sau thuế']
              : undefined;

          const rawLegacyPrePriceVal =
            row['Đơn giá trước thuế'] !== undefined && row['Đơn giá trước thuế'] !== '' && row['Đơn giá trước thuế'] !== null
              ? row['Đơn giá trước thuế']
              : row['Đơn giá bán trước thuế'] !== undefined && row['Đơn giá bán trước thuế'] !== '' && row['Đơn giá bán trước thuế'] !== null
              ? row['Đơn giá bán trước thuế']
              : row['Đơn giá'];

          const salePriceDecimals = settings.salePriceDecimals ?? 2;
          const rate = 1 + vat / 100;

          let postPrice = 0;
          let prePrice = 0;
          let sub = 0;
          let vatAmt = 0;
          let tot = 0;

          if (
            rawPostPriceVal !== undefined ||
            rawLegacyPrePriceVal === undefined ||
            rawLegacyPrePriceVal === '' ||
            rawLegacyPrePriceVal === null
          ) {
            postPrice = parseExcelNum(rawPostPriceVal, 0);
            if (itemDisc === 0) {
              tot = Math.round(Math.max(0, qty * postPrice));
              sub = rate > 0 ? Math.round(tot / rate) : tot;
              vatAmt = tot - sub;
              prePrice =
                qty > 0
                  ? Number((sub / qty).toFixed(salePriceDecimals))
                  : rate > 0
                  ? Number((postPrice / rate).toFixed(salePriceDecimals))
                  : postPrice;
            } else {
              const grossTot = Math.round(Math.max(0, qty * postPrice));
              sub = rate > 0 ? Math.round(grossTot / rate) : grossTot;
              prePrice =
                qty > 0
                  ? Number((sub / qty).toFixed(salePriceDecimals))
                  : rate > 0
                  ? Number((postPrice / rate).toFixed(salePriceDecimals))
                  : postPrice;
              const netSub = Math.max(0, sub - itemDisc);
              vatAmt = Math.round((netSub * vat) / 100);
              tot = netSub + vatAmt;
            }
          } else {
            prePrice = parseExcelNum(rawLegacyPrePriceVal, 0);
            postPrice = Number((prePrice * rate).toFixed(salePriceDecimals));
            sub = qty * prePrice;
            vatAmt = ((sub - itemDisc) * vat) / 100;
            tot = sub - itemDisc + vatAmt;
          }

          totalPreTax += sub;
          totalVat += vatAmt;
          totalDiscount += itemDisc;

          return {
            id: `oi-imp-${Date.now()}-${idx}-${Math.random()}`,
            productCode: syncedPCode,
            productName: String(prod?.name || row['Tên HH'] || row['Tên hàng hóa'] || syncedPCode),
            saleUnit: String(prod?.saleUnit || row['Đơn vị tính'] || row['ĐVT'] || row['ĐVT_Bán'] || 'Cái'),
            quantity: qty,
            preTaxPrice: prePrice,
            postTaxPrice: postPrice,
            itemDiscount: itemDisc,
            vatRate: vat,
            vatAmount: vatAmt,
            subtotal: sub,
            totalAmount: tot,
          };
        });

        const ordDiscount = parseExcelNum(
          first['Chiết khấu tổng đơn'] ?? first['Chiết khấu giảm giá tổng đơn hàng'],
          0
        );
        const grandTotal = Math.max(0, totalPreTax - totalDiscount - ordDiscount) + totalVat;
        const paid = parseExcelNum(first['Đã thanh toán'], 0);

        // Extract and map creator from Excel
        const rawCreator = String(
          first['Người tạo đơn/Bán hàng'] ||
          first['Người tạo đơn'] ||
          first['Người bán hàng'] ||
          first['Nhân viên bán hàng'] ||
          first['NV bán hàng'] ||
          first['Người tạo'] ||
          ''
        ).trim();

        let impCreatedById = currentUser.id;
        let impCreatedByName = currentUser.fullName || currentUser.username || 'Admin';

        if (rawCreator) {
          const matchedUser = users.find(
            (u) =>
              (u.fullName && u.fullName.toLowerCase() === rawCreator.toLowerCase()) ||
              (u.username && u.username.toLowerCase() === rawCreator.toLowerCase()) ||
              u.id === rawCreator
          );
          if (matchedUser) {
            impCreatedById = matchedUser.id;
            impCreatedByName = matchedUser.fullName || matchedUser.username;
          } else {
            impCreatedByName = rawCreator;
          }
        }

        const normalizedOrderDate = normalizeExcelDateToYMD(
          first['Ngày (YYYY-MM-DD)'] ??
            first['Ngày đặt'] ??
            first['Ngày tháng'] ??
            first['Ngày đơn'] ??
            first['Ngày']
        );

        const nowIso = new Date().toISOString();
        newOrdersList.push({
          id: `ord-imp-${Date.now()}-${Math.floor(100 + Math.random() * 900)}-${newOrdersList.length}`,
          rootCode: generateNextRootCode([...orders, ...newOrdersList], deletedOrders, nowIso),
          orderCode: code,
          orderDate: normalizedOrderDate,
          customerId: cust?.id || (syncedCustCode ? `cust-imp-${syncedCustCode}` : ''),
          customerCode: syncedCustCode,
          customerName: custName,
          customerTaxCode: String(cust?.taxCode || first['Mã số thuế'] || first['MST'] || ''),
          customerIdCard: String(cust?.idCard || first['Số CCCD'] || first['CCCD'] || ''),
          customerAddress: String(cust?.address || first['Địa chỉ'] || ''),
          items: orderItems,
          itemDiscountTotal: totalDiscount,
          orderDiscount: ordDiscount,
          orderDiscountPercent: 0,
          totalPreTax,
          totalVat,
          totalAmount: grandTotal,
          paymentMethod: parsePaymentMethod(
            first['Phương thức thanh toán'] !== undefined ? String(first['Phương thức thanh toán']) : ''
          ),
          paidAmount: paid,
          debtAmount: Math.max(0, grandTotal - paid),
          deliveryStatus: 'pending',
          notes: String(first['Ghi chú'] || 'Nhập từ file Excel'),
          createdById: impCreatedById,
          createdByName: impCreatedByName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      // REQUIREMENT: Khi up đơn bán hàng, có phần kiểm tra, chọn quy tắc tạo mã trong danh sách quy tắc tạo mã, phần mềm tự động đánh lại số đơn hàng theo thứ tự tăng dần
      setPendingImportOrders(newOrdersList);
      setIsOrderImportCheckModalOpen(true);
    } catch (err: any) {
      console.error('Lỗi nhập Excel đơn hàng:', err);
      alert(`Lỗi khi đọc file Excel: ${err?.message || 'Định dạng không hợp lệ'}`);
    } finally {
      e.target.value = '';
    }
  };

  const openRowMenuOrder = useMemo(
    () => (openRowMenu ? filteredOrders.find((o) => o.id === openRowMenu.orderId) || null : null),
    [openRowMenu, filteredOrders]
  );

  return (
    <div className={isEnterprise ? 'space-y-5' : 'space-y-6'}>
      {isEnterprise ? (
        <>
          {/* CARD 1: Module Header */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
                  Quản lý Bán hàng (Đầu ra)
                </h1>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  Tạo đơn, theo dõi giao hàng, quản lý công nợ khách hàng và tính toán giá bán thông minh
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingOrder(null);
                    setIsOrderFormOpen(true);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066CC] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer shadow-2xs"
                >
                  <Plus className="w-4 h-4 stroke-[2.25]" />
                  <span>Tạo đơn hàng mới</span>
                </button>
              </div>
            </div>
          </div>

          {/* CARD 2: Bordered Colored Tabs + Filters + Clean Toolbar */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
            {/* Bordered & Colored Tab Strip + Primary Print/Excel Utilities */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 self-start">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('orders')}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                    activeSubTab === 'orders'
                      ? 'bg-[#1D4ED8] text-white border-2 border-[#1E40AF] font-bold shadow-xs'
                      : 'bg-blue-50/70 hover:bg-blue-100/80 text-blue-800 border border-blue-300 font-semibold'
                  }`}
                >
                  <ShoppingCart className="w-4 h-4 shrink-0" />
                  <span>Danh sách Đơn hàng</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubTab('order-details')}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                    activeSubTab === 'order-details'
                      ? 'bg-[#059669] text-white border-2 border-[#047857] font-bold shadow-xs'
                      : 'bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-800 border border-emerald-300 font-semibold'
                  }`}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>Chi tiết đơn hàng</span>
                </button>
              </div>

              {activeSubTab === 'orders' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenBatchPrint}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>In đơn ({selectedOrderIds.length || 'Tất cả'})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => exportOrdersToExcel(filteredOrders)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#059669] hover:bg-[#047857] text-white transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Xuất Excel (.xlsx)</span>
                  </button>

                  {!isSalesperson ? (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] transition-colors cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#64748B]" />
                      <span>Nhập Excel</span>
                      <input
                        type="file"
                        accept={EXCEL_IMPORT_ACCEPT}
                        onChange={handleExcelImport}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0] cursor-not-allowed"
                      title="Tài khoản Nhân viên bán hàng không được phép nhập đơn hàng từ Excel"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span>Nhập Excel</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={downloadOrderTemplate}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#0F172A] hover:underline cursor-pointer"
                  >
                    Tải mẫu Excel
                  </button>
                </div>
              )}
            </div>

            {activeSubTab === 'orders' && (
              <>
                {/* Search, Status & Creator Filter Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-1">
                  <div className="sm:col-span-2 lg:col-span-6 relative">
                    <input
                      type="text"
                      placeholder="Tìm theo Mã đơn, Tên KH, Mã KH, Người tạo đơn..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 border border-[#E2E8F0] rounded-lg text-xs sm:text-sm text-[#0F172A] placeholder:text-[#94A3B8] bg-white focus:outline-hidden focus:border-[#0F172A]"
                    />
                    <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2.5 top-2.5 text-[#94A3B8] hover:text-[#0F172A] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="lg:col-span-3">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs sm:text-sm bg-white cursor-pointer font-medium text-[#334155] focus:outline-hidden focus:border-[#0F172A]"
                    >
                      <option value="all">Trạng thái: Tất cả</option>
                      <option value="red_flagged">Báo đỏ (Chưa có trong danh mục)</option>
                      <option value="pending">Chờ giao (Mặc định)</option>
                      <option value="delivering">Đang giao</option>
                      <option value="completed">Hoàn thành</option>
                      <option value="undeliverable">Không giao được</option>
                      <option value="cancelled">Đã hủy</option>
                    </select>
                  </div>

                  <div className="lg:col-span-3">
                    <select
                      value={salespersonFilter}
                      onChange={(e) => setSalespersonFilter(e.target.value)}
                      className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs sm:text-sm bg-white cursor-pointer font-medium text-[#334155] focus:outline-hidden focus:border-[#0F172A]"
                      title="Lọc theo người tạo đơn/bán hàng"
                    >
                      <option value="all">Người tạo đơn: Tất cả</option>
                      {salespeople.map((sp) => (
                        <option key={sp} value={sp}>
                          {sp}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Exact Date Inputs & Quick Date Presets (Từ ngày - Đến ngày trước khối Thời gian) */}
                <div className="pt-3 border-t border-[#E5E5EA] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  {/* Từ ngày - Đến ngày inline inputs */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="inline-flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-[#007AFF]" />
                      <span className="text-xs font-medium text-[#6E6E73]">Từ ngày</span>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          setActiveDatePreset('custom');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D1D1D6] bg-white text-xs font-medium text-[#1D1D1F] tabular-nums focus:outline-hidden focus:border-[#007AFF] cursor-pointer"
                        title="Chọn ngày bắt đầu"
                      />
                    </div>
                    <div className="inline-flex items-center gap-2">
                      <span className="text-xs font-medium text-[#6E6E73]">Đến ngày</span>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                          setEndDate(e.target.value);
                          setActiveDatePreset('custom');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D1D1D6] bg-white text-xs font-medium text-[#1D1D1F] tabular-nums focus:outline-hidden focus:border-[#007AFF] cursor-pointer"
                        title="Chọn ngày kết thúc"
                      />
                    </div>
                    {(startDate || endDate) && (
                      <button
                        type="button"
                        onClick={() => {
                          setStartDate('');
                          setEndDate('');
                          setActiveDatePreset('all');
                        }}
                        className="text-xs text-rose-600 hover:underline font-medium cursor-pointer"
                      >
                        Xóa lọc
                      </button>
                    )}
                  </div>

                  {/* Khối Thời gian */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] mr-1">
                      <span>Thời gian:</span>
                    </span>
                    <div className="inline-flex flex-wrap items-center gap-1 bg-[#F2F2F7] p-1 rounded-lg">
                      {[
                        { id: 'all', label: 'Tất cả' },
                        { id: 'today', label: 'Hôm nay' },
                        { id: 'yesterday', label: 'Hôm qua' },
                        { id: 'last_7_days', label: '7 ngày qua' },
                        { id: 'this_month', label: 'Tháng này' },
                        { id: 'last_month', label: 'Tháng trước' },
                        { id: 'this_year', label: 'Năm nay' },
                      ].map((p) => {
                        const isSelected = activeDatePreset === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleApplyDatePreset(p.id)}
                            className={`px-2.5 py-1 rounded-md text-xs transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#007AFF] text-white font-semibold shadow-2xs'
                                : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-white/70 font-medium'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Tidy Batch Actions Toolbar */}
                <div className="pt-3 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleSelectAll}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#334155] cursor-pointer"
                    >
                      {selectedOrderIds.length > 0 && selectedOrderIds.length === filteredOrders.length ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#0F172A]" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[#94A3B8]" />
                      )}
                      <span>Chọn tất cả ({selectedOrderIds.length}/{filteredOrders.length})</span>
                    </button>

                    {isAdmin ? (
                      <button
                        type="button"
                        disabled={selectedOrderIds.length === 0}
                        onClick={handleBatchComplete}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5] border border-[#A7F3D0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        title={
                          settings.exportOrderDetailsOnBatchComplete
                            ? 'Tích hoàn thành các đơn hàng đã chọn và tự động tải file Chi tiết đơn hàng (.xlsx) (Chỉ Admin)'
                            : 'Tích hoàn thành các đơn hàng đã chọn (Chỉ Admin)'
                        }
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>
                          {settings.exportOrderDetailsOnBatchComplete
                            ? 'Hoàn thành hàng loạt (+ Tải chi tiết)'
                            : 'Hoàn thành hàng loạt'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0] cursor-not-allowed"
                        title="Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                        <span>Hoàn thành (Admin)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={selectedOrderIds.length === 0}
                      onClick={() => setIsBatchCustomerModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1] border border-[#99F6E4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Cập nhật thông tin khách hàng cho các đơn hàng đã chọn"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Cập nhật thông tin KH ({selectedOrderIds.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedOrderIds.length === 0}
                      onClick={handleBatchCopy}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Sao chép các đơn đã chọn theo thứ tự từ cũ nhất đến mới nhất"
                    >
                      <Copy className="w-3.5 h-3.5 text-[#64748B]" />
                      <span>Copy đơn</span>
                    </button>

                    {isAdmin ? (
                      <button
                        type="button"
                        disabled={uniqueOrders.length === 0}
                        onClick={() => setIsRegenerateCodeModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        title="Tạo lại mã đơn hàng loạt theo quy tắc tạo mã"
                      >
                        <Hash className="w-3.5 h-3.5 text-[#64748B]" />
                        <span>Tạo lại mã đơn</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0] cursor-not-allowed"
                        title="Chỉ tài khoản Admin mới được phép tạo lại mã đơn hàng loạt"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                        <span>Tạo lại mã đơn (Admin)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={selectedOrderIds.length === 0}
                      onClick={handleBatchCancel}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6] border border-[#FECDD3] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Đánh dấu các đơn đã chọn là ĐÃ HỦY (cấp lại mã HUY-YYMMDD-STT)"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Đánh dấu Hủy ({selectedOrderIds.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedOrderIds.length === 0}
                      onClick={handleBatchUndeliverable}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-yellow-50 text-yellow-900 hover:bg-yellow-100 border border-yellow-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Đánh dấu các đơn đã chọn là KHÔNG GIAO ĐƯỢC (cấp lại mã KGD-YYMMDD-STT)"
                    >
                      <PackageX className="w-3.5 h-3.5 text-yellow-700" />
                      <span>Không giao được ({selectedOrderIds.length})</span>
                    </button>

                    {selectedOrderIds.some((id) => {
                      const st = orders.find((o) => o.id === id)?.deliveryStatus;
                      return st === 'cancelled' || st === 'undeliverable';
                    }) && (
                      <button
                        type="button"
                        onClick={handleBatchRestore}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7] border border-[#FDE68A] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Khôi phục đơn đã hủy / KGD</span>
                      </button>
                    )}

                    {currentUser.role === 'admin' && selectedOrderIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleBatchDeleteOrders}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                        title="Chỉ tài khoản Admin mới có quyền xóa đơn hàng"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa ({selectedOrderIds.length})</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isSalesperson ? (
                      <button
                        type="button"
                        onClick={() => setIsRecalcModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7] border border-[#FDE68A] cursor-pointer"
                        title="Mở bảng xem trước chi tiết tính lại giá bán theo khoảng ngày"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        <span>Tùy chỉnh tính giá</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0] cursor-not-allowed"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                        <span>Tùy chỉnh tính giá</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveSubTab('order-details')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#EEF2FF] text-[#4338CA] hover:bg-[#E0E7FF] border border-[#C7D2FE] cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>
                        Xem chi tiết mặt hàng
                        {startDate || endDate ? ` (${filteredOrders.length} đơn)` : ''}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Top Banner / Actions Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-6 h-6 text-blue-600" />
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Quản lý Bán hàng (Đầu ra)
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Tạo đơn, theo dõi giao hàng, công nợ khách hàng và tính toán giá bán thông minh
              </p>
            </div>

            {/* Nút Tạo đơn hàng - cực kỳ dễ nhận diện trên cả mobile & desktop */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingOrder(null);
                  setIsOrderFormOpen(true);
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-sm sm:text-base shadow-lg shadow-blue-500/25 ring-2 ring-blue-500/30 transition-all transform active:scale-95 cursor-pointer"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
                <span>TẠO ĐƠN HÀNG MỚI</span>
              </button>
            </div>
          </div>

          {/* Tabs: Đơn hàng vs Chi tiết đơn hàng */}
          <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs">
            <button
              type="button"
              onClick={() => setActiveSubTab('orders')}
              className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer ${
                activeSubTab === 'orders'
                  ? 'bg-[#1D4ED8] text-white border-2 border-[#1E40AF] font-bold shadow-xs'
                  : 'bg-blue-50/70 hover:bg-blue-100/80 text-blue-800 border border-blue-300 font-semibold'
              }`}
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span>Danh sách Đơn hàng</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('order-details')}
              className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer ${
                activeSubTab === 'order-details'
                  ? 'bg-[#059669] text-white border-2 border-[#047857] font-bold shadow-xs'
                  : 'bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-800 border border-emerald-300 font-semibold'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>Chi tiết đơn hàng</span>
            </button>
          </div>
        </>
      )}

      {activeSubTab === 'orders' ? (
        <div className={isEnterprise ? 'space-y-4' : 'space-y-4'}>
          {/* Controls & Batch Action Bar (Classic / Modern SaaS only; Enterprise uses Card 2 above) */}
          {!isEnterprise && (
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
            {/* Top filter row: Search, Status, Salesperson */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              {/* Search */}
              <div className="sm:col-span-2 lg:col-span-6 relative">
                <input
                  type="text"
                  placeholder="Tìm theo Mã đơn, Tên KH, Mã KH, Người tạo đơn..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 shadow-2xs"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Status filter */}
              <div className="lg:col-span-3">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm bg-white cursor-pointer shadow-2xs font-medium text-slate-700"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="red_flagged">🚨 Báo đỏ (Chưa có trong danh mục)</option>
                  <option value="pending">⏳ Chờ giao (Mặc định)</option>
                  <option value="delivering">🚚 Đang giao</option>
                  <option value="completed">✅ Hoàn thành</option>
                  <option value="undeliverable">⚠️ Không giao được</option>
                  <option value="cancelled">❌ Đã hủy</option>
                </select>
              </div>

              {/* Salesperson filter */}
              <div className="lg:col-span-3">
                <select
                  value={salespersonFilter}
                  onChange={(e) => setSalespersonFilter(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm bg-white cursor-pointer shadow-2xs font-medium text-slate-700"
                  title="Lọc theo người tạo đơn/bán hàng"
                >
                  <option value="all">Tất cả người tạo đơn</option>
                  {salespeople.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Redesigned Date Filter Strip: Custom Date Range (Từ ngày - Đến ngày) BEFORE Thời gian Presets */}
            <div className="p-3 bg-gradient-to-r from-slate-50 via-blue-50/30 to-indigo-50/20 rounded-xl border border-slate-200/80 space-y-2.5">
              {/* Row 1: Exact Date Inputs (Từ ngày - Đến ngày) + Sort & Count */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full min-w-0">
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto min-w-0">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                    <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                      Từ ngày:
                    </label>
                    <div className="flex items-center bg-white px-2.5 py-1.5 rounded-xl border border-slate-300 shadow-2xs min-w-0 flex-1 sm:flex-initial">
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          setActiveDatePreset('custom');
                        }}
                        className="w-full min-w-0 text-xs font-semibold text-slate-800 bg-transparent focus:outline-hidden cursor-pointer"
                        title="Chọn ngày bắt đầu"
                      />
                    </div>
                  </div>

                  <div className="min-w-0 flex items-center gap-1.5">
                    <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                      Đến ngày:
                    </label>
                    <div className="flex items-center bg-white px-2.5 py-1.5 rounded-xl border border-slate-300 shadow-2xs min-w-0 flex-1 sm:flex-initial">
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => {
                          setEndDate(e.target.value);
                          setActiveDatePreset('custom');
                        }}
                        className="w-full min-w-0 text-xs font-semibold text-slate-800 bg-transparent focus:outline-hidden cursor-pointer"
                        title="Chọn ngày kết thúc"
                      />
                    </div>
                  </div>

                  {(startDate || endDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setStartDate('');
                        setEndDate('');
                        setActiveDatePreset('all');
                      }}
                      className="text-xs text-rose-600 hover:underline font-semibold cursor-pointer whitespace-nowrap px-1"
                      title="Xóa lọc ngày"
                    >
                      Xóa lọc
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                  {/* Sort Order List by Date or Order Code */}
                  <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 shadow-2xs shrink-0">
                    <ArrowUpDown className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="text-slate-500 font-medium hidden xs:inline">Sắp xếp:</span>
                    <select
                      value={orderSortField}
                      onChange={(e) => {
                        const nextField = e.target.value as 'orderDate' | 'orderCode';
                        setOrderSortField(nextField);
                        setOrderSortDirection(nextField === 'orderDate' ? 'desc' : 'asc');
                      }}
                      className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
                      aria-label="Sắp xếp danh sách đơn hàng theo"
                    >
                      <option value="orderDate">Ngày tháng</option>
                      <option value="orderCode">Mã đơn</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setOrderSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-slate-100 hover:bg-blue-100 rounded text-[11px] font-bold text-blue-700 cursor-pointer transition-colors"
                      title={
                        orderSortDirection === 'asc'
                          ? 'Đang sắp xếp tăng dần. Bấm để đổi sang giảm dần'
                          : 'Đang sắp xếp giảm dần. Bấm để đổi sang tăng dần'
                      }
                    >
                      {orderSortDirection === 'asc' ? (
                        <>
                          <ArrowUp className="w-3 h-3" />
                          <span>Tăng</span>
                        </>
                      ) : (
                        <>
                          <ArrowDown className="w-3 h-3" />
                          <span>Giảm</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 shadow-2xs shrink-0 ml-auto sm:ml-0">
                    <span className="text-slate-400 font-normal">Đang xem:</span>
                    <span className="text-blue-700 font-bold font-mono">{filteredOrders.length}</span>
                    <span className="text-slate-500 font-normal">/ {uniqueOrders.length} đơn</span>
                  </div>
                </div>
              </div>

              {/* Row 2: Thời gian Presets Pills */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-200/70">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mr-1 shrink-0">
                  <span>Thời gian:</span>
                </div>
                {[
                  { id: 'all', label: 'Tất cả' },
                  { id: 'today', label: 'Hôm nay' },
                  { id: 'yesterday', label: 'Hôm qua' },
                  { id: 'last_7_days', label: '7 ngày qua' },
                  { id: 'this_month', label: 'Tháng này' },
                  { id: 'last_month', label: 'Tháng trước' },
                  { id: 'this_year', label: 'Năm nay' },
                ].map((p) => {
                  const isSelected = activeDatePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleApplyDatePreset(p.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-500/20'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Batch actions & Buttons toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {/* Select All Checkbox */}
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {selectedOrderIds.length > 0 && selectedOrderIds.length === filteredOrders.length ? (
                    <CheckSquare className="w-4 h-4 text-blue-600" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  <span>Chọn tất cả ({selectedOrderIds.length}/{filteredOrders.length})</span>
                </button>

                {/* Batch Complete - CHỈ CHO PHÉP TÀI KHOẢN ADMIN */}
                {isAdmin ? (
                  <button
                    type="button"
                    disabled={selectedOrderIds.length === 0}
                    onClick={handleBatchComplete}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title={
                      settings.exportOrderDetailsOnBatchComplete
                        ? 'Tích hoàn thành các đơn hàng đã chọn và tự động tải file Chi tiết đơn hàng (.xlsx) (Chỉ Admin)'
                        : 'Tích hoàn thành các đơn hàng đã chọn (Chỉ Admin)'
                    }
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>
                      {settings.exportOrderDetailsOnBatchComplete
                        ? 'Hoàn thành hàng loạt (+ Tải chi tiết)'
                        : 'Hoàn thành hàng loạt'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-75"
                    title="Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span>Hoàn thành hàng loạt (Chỉ Admin)</span>
                  </button>
                )}

                {/* Batch Update Customer Info */}
                <button
                  type="button"
                  disabled={selectedOrderIds.length === 0}
                  onClick={() => setIsBatchCustomerModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Cập nhật thông tin khách hàng cho các đơn hàng đã chọn"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Cập nhật thông tin KH ({selectedOrderIds.length})</span>
                </button>

                {/* Batch Copy */}
                <button
                  type="button"
                  disabled={selectedOrderIds.length === 0}
                  onClick={handleBatchCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Sao chép các đơn đã chọn theo thứ tự từ cũ nhất đến mới nhất, mã đơn mới lấy theo mã gốc ROOT mới sinh"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy đơn hàng loạt</span>
                </button>

                {/* Batch Regenerate Order Codes - CHỈ CHO TÀI KHOẢN ADMIN */}
                {isAdmin ? (
                  <button
                    type="button"
                    disabled={uniqueOrders.length === 0}
                    onClick={() => setIsRegenerateCodeModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title="Tạo lại mã đơn hàng loạt theo quy tắc tạo mã"
                  >
                    <Hash className="w-3.5 h-3.5" />
                    <span>Tạo lại mã đơn hàng loạt</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-75"
                    title="Chỉ tài khoản Admin mới được phép thực hiện chức năng Tạo lại mã đơn hàng loạt"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span>Tạo lại mã đơn hàng loạt (Chỉ Admin)</span>
                  </button>
                )}

                {/* Batch Cancel Orders (Đánh dấu hủy đơn) */}
                <button
                  type="button"
                  disabled={selectedOrderIds.length === 0}
                  onClick={handleBatchCancel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Đánh dấu các đơn đã chọn là ĐÃ HỦY (mã HUY-YYMMDD-STT, không tính công nợ, không xuất kho)"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Đánh dấu Hủy ({selectedOrderIds.length})</span>
                </button>

                {/* Batch Undeliverable Orders (Đánh dấu Không giao được) */}
                <button
                  type="button"
                  disabled={selectedOrderIds.length === 0}
                  onClick={handleBatchUndeliverable}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-yellow-50 text-yellow-900 hover:bg-yellow-100 border border-yellow-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Đánh dấu các đơn đã chọn là KHÔNG GIAO ĐƯỢC (mã KGD-YYMMDD-STT, không tính công nợ, không xuất kho)"
                >
                  <PackageX className="w-3.5 h-3.5 text-yellow-700" />
                  <span>Không giao được ({selectedOrderIds.length})</span>
                </button>

                {/* Batch Restore Orders (Khôi phục đơn) */}
                {selectedOrderIds.some((id) => {
                  const st = orders.find((o) => o.id === id)?.deliveryStatus;
                  return st === 'cancelled' || st === 'undeliverable';
                }) && (
                  <button
                    type="button"
                    onClick={handleBatchRestore}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-300 cursor-pointer"
                    title="Khôi phục các đơn đã hủy hoặc không giao được về trạng thái Chờ giao"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Khôi phục đơn đã hủy / KGD</span>
                  </button>
                )}

                {/* Batch Delete Orders - CHỈ CHO TÀI KHOẢN ADMIN XÓA ĐƠN HÀNG */}
                {currentUser.role === 'admin' && (
                  <button
                    type="button"
                    disabled={selectedOrderIds.length === 0}
                    onClick={handleBatchDeleteOrders}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-100 text-red-800 hover:bg-red-200 border border-red-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title="Chỉ tài khoản Admin mới có quyền xóa đơn hàng"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-600" />
                    <span>Xóa các đơn đã chọn ({selectedOrderIds.length})</span>
                  </button>
                )}

                {/* Recalculate Prices Advanced Modal Button - KHÔNG CHO PHÉP NHÂN VIÊN BÁN HÀNG */}
                {!isSalesperson ? (
                  <button
                    type="button"
                    onClick={() => setIsRecalcModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-300 shadow-2xs cursor-pointer"
                    title="Mở bảng xem trước chi tiết tính lại giá bán theo khoảng ngày"
                  >
                    <Calculator className="w-3.5 h-3.5 text-amber-600" />
                    <span className="hidden sm:inline">Tùy chỉnh tính giá</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-75"
                    title="Tài khoản Nhân viên bán hàng không được phép tính lại giá hàng loạt"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span className="hidden sm:inline">Tùy chỉnh tính giá</span>
                  </button>
                )}
              </div>

              {/* Excel & Print Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Batch Print */}
                <button
                  type="button"
                  onClick={handleOpenBatchPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>In đơn hàng ({selectedOrderIds.length || 'Tất cả'})</span>
                </button>

                {/* Export Excel */}
                <button
                  type="button"
                  onClick={() => exportOrdersToExcel(filteredOrders)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất Excel</span>
                </button>

                {/* Import Excel - KHÔNG CHO PHÉP NHÂN VIÊN BÁN HÀNG */}
                {!isSalesperson ? (
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Nhập Excel</span>
                    <input
                      type="file"
                      accept={EXCEL_IMPORT_ACCEPT}
                      onChange={handleExcelImport}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-75"
                    title="Tài khoản Nhân viên bán hàng không được phép nhập đơn hàng từ Excel"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span>Nhập Excel</span>
                  </button>
                )}

                {/* Shortcut to view order details from date to date */}
                <button
                  type="button"
                  onClick={() => setActiveSubTab('order-details')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors cursor-pointer"
                  title="Chuyển sang xem bảng chi tiết từng mặt hàng của các đơn hàng trong khoảng thời gian này"
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    Xem chi tiết mặt hàng
                    {startDate || endDate ? ` (${filteredOrders.length} đơn)` : ''}
                  </span>
                </button>

                {/* Template download */}
                <button
                  type="button"
                  onClick={downloadOrderTemplate}
                  className="text-xs text-slate-500 hover:text-blue-600 underline cursor-pointer"
                >
                  Tải mẫu Excel
                </button>
              </div>
            </div>
          </div>
          )}

          {/* DUPLICATE ORDER CODE ALERT BANNER */}
          {duplicateOrderCodes.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-start sm:items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong>Cảnh báo trùng Mã đơn:</strong> Phát hiện <strong>{duplicateOrderCodes.size}</strong> mã đơn bị trùng giữa <strong>{duplicateOrderCount}</strong> đơn hàng ({Array.from(duplicateOrderCodes).slice(0, 6).join(', ')}{duplicateOrderCodes.size > 6 ? '...' : ''}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFilterDuplicateOrderCode((prev) => !prev)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {filterDuplicateOrderCode ? 'Xem toàn bộ đơn hàng' : 'Lọc chỉ xem đơn trùng mã'}
              </button>
            </div>
          )}

          {/* NEGATIVE STOCK RED ALERT BANNER */}
          {orderNegativeStockMap.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-start sm:items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong>
                    Cảnh báo đỏ đơn hàng có mặt hàng bị âm kho (đến ngày {formatDate(negativeStockCutoffYmd)}):
                  </strong>{' '}
                  Phát hiện <strong>{orderNegativeStockMap.size}</strong> đơn hàng có mặt hàng đang âm tồn kho (
                  <strong>{negativeStockProductCount}</strong> mã hàng bị âm kho). Vui lòng kiểm tra lại phiếu nhập kho hoặc số lượng xuất bán.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFilterNegativeStockOrder((prev) => !prev)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {filterNegativeStockOrder ? 'Xem toàn bộ đơn hàng' : 'Lọc chỉ xem đơn âm kho'}
              </button>
            </div>
          )}

          {/* PRICE VARIANCE ALERT BANNER */}
          {settings.enableSalePriceVarianceAlert && orderPriceVarianceMap.size > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-start sm:items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong>
                    Cảnh báo biến động giá bán lớn (&gt; ±{settings.salePriceVarianceThresholdPercent ?? 20}% | Áp dụng {formatPriceVarianceWindowLabel(getNormalizedPriceVarianceConfig(settings))}):
                  </strong>{' '}
                  Phát hiện <strong>{orderPriceVarianceMap.size}</strong> đơn hàng có mặt hàng lệch giá đáng kể. Vui lòng kiểm tra lại đơn giá bán.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFilterPriceVarianceOrder((prev) => !prev)}
                className="shrink-0 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {filterPriceVarianceOrder ? 'Xem toàn bộ đơn hàng' : 'Lọc chỉ xem đơn cảnh báo giá'}
              </button>
            </div>
          )}

          {/* CARD 3: Orders Table */}
          <div
            className={
              isEnterprise
                ? 'bg-white rounded-xl border border-[#E2E8F0] overflow-hidden max-w-full'
                : 'bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden max-w-full'
            }
          >
            {isEnterprise && (
              <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold text-[#0F172A]">
                      Danh sách Đơn hàng
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0] tabular-nums">
                      {filteredOrders.length} / {uniqueOrders.length} đơn
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Đang chọn: <strong className="text-[#0F172A] tabular-nums">{selectedOrderIds.length}</strong> đơn hàng
                    <span className="hidden sm:inline"> · Bấm &ldquo;Xem chi tiết →&rdquo; hoặc nút ⋯ để xử lý nhanh</span>
                  </p>
                </div>

                {/* Quick Sort Control */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-xs text-[#334155]">
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                    <span className="text-[#64748B] font-medium">Sắp xếp:</span>
                    <select
                      value={orderSortField}
                      onChange={(e) => {
                        const nextField = e.target.value as 'orderDate' | 'orderCode';
                        setOrderSortField(nextField);
                        setOrderSortDirection(nextField === 'orderDate' ? 'desc' : 'asc');
                      }}
                      className="bg-transparent font-semibold text-[#0F172A] focus:outline-hidden cursor-pointer"
                      aria-label="Sắp xếp danh sách đơn hàng theo"
                    >
                      <option value="orderDate">Ngày tháng</option>
                      <option value="orderCode">Mã đơn</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setOrderSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded text-[11px] font-semibold text-[#0F172A] cursor-pointer transition-colors"
                    >
                      {orderSortDirection === 'asc' ? (
                        <>
                          <ArrowUp className="w-3 h-3" />
                          <span>Tăng</span>
                        </>
                      ) : (
                        <>
                          <ArrowDown className="w-3 h-3" />
                          <span>Giảm</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="overflow-x-auto overflow-y-auto max-h-[68vh] max-w-full overscroll-contain table-scrollbar">
              <table className="w-full text-xs sm:text-sm text-left border-collapse">
                <thead
                  className={
                    isEnterprise
                      ? 'sticky top-0 z-20 bg-[#F8FAFC] text-[#475569] font-semibold text-xs border-b border-[#E2E8F0]'
                      : 'sticky top-0 z-20 bg-slate-100 text-slate-700 uppercase font-bold text-[11px] sm:text-xs tracking-wider shadow-xs border-b border-slate-200'
                  }
                >
                  <tr>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-left w-10' : 'p-3 text-left w-10'}>
                      <input
                        type="checkbox"
                        checked={selectedOrderIds.length > 0 && selectedOrderIds.length === filteredOrders.length}
                        onChange={handleToggleSelectAll}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                    <th
                      onClick={() => handleOrderSort('orderCode')}
                      className={
                        isEnterprise
                          ? 'py-3 px-3.5 text-left cursor-pointer select-none hover:bg-[#F1F5F9] transition-colors group'
                          : 'p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group'
                      }
                      title="Bấm để sắp xếp theo Mã đơn"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã đơn</span>
                        {orderSortField === 'orderCode' ? (
                          orderSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-[#0F172A]" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-[#0F172A]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleOrderSort('orderDate')}
                      className={
                        isEnterprise
                          ? 'py-3 px-3.5 text-left cursor-pointer select-none hover:bg-[#F1F5F9] transition-colors group'
                          : 'p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group'
                      }
                      title="Bấm để sắp xếp theo Ngày tháng"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Ngày tháng</span>
                        {orderSortField === 'orderDate' ? (
                          orderSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-[#0F172A]" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-[#0F172A]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-left min-w-44' : 'p-3 text-left min-w-44'}>Khách hàng</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-right' : 'p-3 text-left'}>Tổng tiền TT</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-right' : 'p-3 text-left'}>Đã trả</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-right' : 'p-3 text-left'}>Còn nợ</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-center' : 'p-3 text-left'}>Phương thức TT</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-center' : 'p-3 text-left'}>Trạng thái giao</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-center min-w-36' : 'p-3 text-left min-w-32'}>Thao tác</th>
                    <th className={isEnterprise ? 'py-3 px-3.5 text-left min-w-40' : 'p-3 text-left min-w-40'}>Người tạo đơn/Bán hàng</th>
                  </tr>
                </thead>
                <tbody className={isEnterprise ? 'divide-y divide-[#F1F5F9]' : 'divide-y divide-slate-100'}>
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-12 text-center text-slate-400">
                        Không có đơn hàng nào phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const isSelected = selectedOrderIds.includes(order.id);
                      const ordCustCode = String(order.customerCode || '').trim().toUpperCase();
                      const isCustomerUncataloged = !customers.some(
                        (c) =>
                          (Boolean(ordCustCode) && String(c.code || '').trim().toUpperCase() === ordCustCode) ||
                          (Boolean(order.customerId) && c.id === order.customerId)
                      );
                      const ordItems = Array.isArray(order.items) ? order.items : [];
                      const uncatalogedItemCodes = ordItems
                        .filter((it) => !products.some((p) => String(p.code || '').trim().toUpperCase() === String(it.productCode || '').trim().toUpperCase()))
                        .map((it) => it.productCode);
                      const hasUncatalogedProds = uncatalogedItemCodes.length > 0;
                      const isOrderRedFlagged = isCustomerUncataloged || hasUncatalogedProds;
                      const isCancelled = order.deliveryStatus === 'cancelled';
                      const isUndeliverable = order.deliveryStatus === 'undeliverable';
                      const normalizedOrdCode = String(order.orderCode || '').trim().toUpperCase();
                      const isDuplicateOrderCode = Boolean(normalizedOrdCode && duplicateOrderCodes.has(normalizedOrdCode));
                      const priceVarianceSummary = settings.enableSalePriceVarianceAlert
                        ? orderPriceVarianceMap.get(order.id)
                        : undefined;
                      const hasPriceVariance = Boolean(priceVarianceSummary);
                      const negativeStockSummary = orderNegativeStockMap.get(order.id);
                      const hasNegativeStock = Boolean(negativeStockSummary);

                      return (
                        <tr
                          key={order.id}
                          className={`transition-colors ${
                            isUndeliverable
                              ? 'bg-yellow-50/90 hover:bg-yellow-100/80 border-l-4 border-l-yellow-500'
                              : isCancelled
                              ? 'bg-slate-50/80 opacity-75 hover:bg-slate-100/80 border-l-4 border-l-rose-400'
                              : isDuplicateOrderCode || hasNegativeStock
                              ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-600'
                              : isOrderRedFlagged
                              ? 'bg-rose-50/50 hover:bg-rose-50/80 border-l-4 border-l-rose-500'
                              : hasPriceVariance
                              ? 'bg-amber-50/55 hover:bg-amber-100/50 border-l-4 border-l-amber-500'
                              : isSelected
                              ? isEnterprise
                                ? 'bg-[#F8FAFC]'
                                : 'bg-blue-50/60'
                              : isEnterprise
                              ? 'hover:bg-[#F8FAFC]'
                              : 'hover:bg-blue-50/40'
                          }`}
                        >
                          <td className={isEnterprise ? 'py-3 px-3.5 text-center' : 'p-3 text-center'}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectOrder(order.id)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                          </td>
                          <td
                            className={`whitespace-nowrap font-mono tabular-nums ${
                              isEnterprise ? 'py-3 px-3.5 font-semibold text-[#0F172A]' : 'p-3 font-bold text-blue-700'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingOrder(order);
                                  setIsDetailModalOpen(true);
                                }}
                                className={`inline-flex items-center gap-1 hover:underline cursor-pointer group text-left ${
                                  isUndeliverable
                                    ? 'line-through text-yellow-800 hover:text-yellow-950 font-bold'
                                    : isCancelled
                                    ? 'line-through text-slate-500'
                                    : isDuplicateOrderCode
                                    ? 'text-rose-700 font-bold'
                                    : isEnterprise
                                    ? 'hover:text-[#059669]'
                                    : 'hover:text-blue-900'
                                }`}
                                title="Bấm để xem chi tiết đơn hàng"
                              >
                                <span>{order.orderCode}</span>
                                {!isEnterprise && (
                                  <Eye className="w-3.5 h-3.5 text-blue-400 group-hover:text-blue-700 opacity-60 group-hover:opacity-100 transition-opacity" />
                                )}
                              </button>
                              {isDuplicateOrderCode && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-rose-600 text-white shadow-2xs"
                                  title={`Cảnh báo: Mã đơn "${order.orderCode}" đang bị trùng lặp với đơn hàng khác`}
                                >
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  Trùng mã đơn
                                </span>
                              )}
                              {isUndeliverable && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-yellow-200 text-yellow-950 border border-yellow-400"
                                  title="Đơn hàng Không giao được: không trừ tồn kho và không tính vào công nợ"
                                >
                                  KHÔNG GIAO ĐƯỢC
                                </span>
                              )}
                              {isCancelled && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]"
                                  title="Đơn hàng này đã bị hủy: không trừ tồn kho và không tính vào công nợ"
                                >
                                  ĐÃ HỦY
                                </span>
                              )}
                              {order.rootCode && (
                                <span
                                  className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded font-mono font-normal bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0]"
                                  title="Mã gốc quy chiếu tự sinh để đồng bộ chuẩn xác giữa các thiết bị"
                                >
                                  Gốc: {order.rootCode}
                                </span>
                              )}
                              {isOrderRedFlagged && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-rose-600 text-white"
                                  title={`Đơn hàng có thông tin chưa trong danh mục: ${isCustomerUncataloged ? 'Khách hàng mới chưa có trong DM. ' : ''}${hasUncatalogedProds ? `Mã hàng chưa có trong DM: ${uncatalogedItemCodes.join(', ')}` : ''}`}
                                >
                                  <AlertTriangle className="w-3 h-3 text-rose-200 shrink-0" />
                                  Báo đỏ
                                </span>
                              )}
                              {hasNegativeStock && negativeStockSummary && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-rose-600 text-white shadow-2xs"
                                  title={`Cảnh báo đỏ: Đơn hàng có mặt hàng bị âm kho đến ${formatDate(negativeStockSummary.cutoffDate)}:\n${negativeStockSummary.summaryLines.join('\n')}`}
                                >
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  Âm kho ({negativeStockSummary.negativeProductCount} món)
                                </span>
                              )}
                              {hasPriceVariance && priceVarianceSummary && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-amber-100 text-amber-900 border border-amber-300"
                                  title={`Cảnh báo biến động giá bán lớn:\n${priceVarianceSummary.summaryLines.join('\n')}`}
                                >
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  Cảnh báo giá ({priceVarianceSummary.flaggedItemCount} món, ±{priceVarianceSummary.maxAbsDiffPercent.toFixed(1)}%)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5' : 'p-3'} text-slate-600 whitespace-nowrap tabular-nums`}>
                            {formatDate(order.orderDate)}
                          </td>
                          <td className={isEnterprise ? 'py-3 px-3.5' : 'p-3'}>
                            <div className="font-semibold text-[#0F172A]">{order.customerName}</div>
                            <div className="text-[11px] text-[#64748B] font-mono tabular-nums flex items-center gap-1.5 flex-wrap mt-0.5">
                              <span>{order.customerCode} {order.customerTaxCode && `• MST: ${order.customerTaxCode}`}</span>
                              {isCustomerUncataloged && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-300">
                                  <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                                  KH chưa có trong DM
                                </span>
                              )}
                            </div>
                            {hasUncatalogedProds && (
                              <div className="mt-0.5 text-[10px] text-rose-700 font-bold flex items-center gap-1 flex-wrap">
                                <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                                <span>Mã chưa có trong DM:</span>
                                {uncatalogedItemCodes.slice(0, 3).map((code, cIdx) => (
                                  <span key={cIdx} className="font-mono bg-rose-100 text-rose-800 px-1 py-0.2 rounded border border-rose-200">
                                    {code}
                                  </span>
                                ))}
                                {uncatalogedItemCodes.length > 3 && (
                                  <span>+{uncatalogedItemCodes.length - 3}</span>
                                )}
                              </div>
                            )}
                            {hasNegativeStock && negativeStockSummary && (
                              <div
                                className="mt-0.5 text-[10px] text-rose-700 font-bold flex items-center gap-1 flex-wrap"
                                title={negativeStockSummary.summaryLines.join('\n')}
                              >
                                <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                                <span>Âm kho hiện tại:</span>
                                {negativeStockSummary.negativeProducts.slice(0, 3).map((neg, nIdx) => (
                                  <span
                                    key={nIdx}
                                    className="font-mono bg-rose-100 text-rose-800 px-1 py-0.2 rounded border border-rose-300"
                                    title={neg.summaryText}
                                  >
                                    {neg.productCode} ({neg.formattedInStock})
                                  </span>
                                ))}
                                {negativeStockSummary.negativeProducts.length > 3 && (
                                  <span>+{negativeStockSummary.negativeProducts.length - 3}</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5 font-semibold text-[#0F172A]' : 'p-3 font-black text-slate-900'} text-right tabular-nums`}>
                            {isUndeliverable ? (
                              <span className="line-through text-yellow-800 font-semibold" title="Đơn hàng không giao được - không tính doanh thu">
                                {formatCurrency(order.totalAmount)}
                              </span>
                            ) : isCancelled ? (
                              <span className="line-through text-slate-400 font-semibold" title="Đơn hàng đã hủy - không tính doanh thu">
                                {formatCurrency(order.totalAmount)}
                              </span>
                            ) : (
                              <div>
                                <div>{formatCurrency(order.totalAmount)}</div>
                                {hasPriceVariance && priceVarianceSummary && (
                                  <div
                                    className="text-[10px] font-semibold text-amber-700 mt-0.5"
                                    title={priceVarianceSummary.summaryLines.join('\n')}
                                  >
                                    Lệch giá tới ±{priceVarianceSummary.maxAbsDiffPercent.toFixed(1)}%
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5 font-medium text-[#059669]' : 'p-3 font-semibold text-emerald-600'} text-right tabular-nums`}>
                            {formatCurrency(order.paidAmount)}
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5 font-medium' : 'p-3 font-semibold'} text-right tabular-nums`}>
                            {isUndeliverable ? (
                              <span className="text-yellow-900 font-semibold text-xs bg-yellow-100 border border-yellow-300 px-2 py-0.5 rounded">
                                0 đ (KGD)
                              </span>
                            ) : isCancelled ? (
                              <span className="text-slate-400 font-medium text-xs bg-slate-100 px-2 py-0.5 rounded">
                                0 đ (Đã hủy)
                              </span>
                            ) : (
                              <span className={order.debtAmount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                                {formatCurrency(order.debtAmount)}
                              </span>
                            )}
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5' : 'p-3'} text-center`}>
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                                isEnterprise
                                  ? order.paymentMethod === 'debt_offset'
                                    ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                                    : order.paymentMethod === 'transfer'
                                    ? 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]'
                                    : order.paymentMethod === 'card'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                                  : order.paymentMethod === 'debt_offset'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-transparent'
                              }`}
                            >
                              {formatPaymentMethod(order.paymentMethod)}
                            </span>
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5' : 'p-3'} text-center`}>
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                isEnterprise
                                  ? order.deliveryStatus === 'pending'
                                    ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                                    : order.deliveryStatus === 'delivering'
                                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                                    : order.deliveryStatus === 'completed'
                                    ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]'
                                    : order.deliveryStatus === 'undeliverable'
                                    ? 'bg-yellow-200 text-yellow-950 border border-yellow-400 font-bold'
                                    : 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                                  : order.deliveryStatus === 'pending'
                                  ? 'bg-amber-100 text-amber-800 py-1 font-bold'
                                  : order.deliveryStatus === 'delivering'
                                  ? 'bg-blue-100 text-blue-800 py-1 font-bold'
                                  : order.deliveryStatus === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800 py-1 font-bold'
                                  : order.deliveryStatus === 'undeliverable'
                                  ? 'bg-yellow-200 text-yellow-950 border border-yellow-400 py-1 font-bold'
                                  : 'bg-rose-100 text-rose-800 py-1 font-bold'
                              }`}
                            >
                              {order.deliveryStatus === 'pending'
                                ? 'Chờ giao'
                                : order.deliveryStatus === 'delivering'
                                ? 'Đang giao'
                                : order.deliveryStatus === 'completed'
                                ? 'Hoàn thành'
                                : order.deliveryStatus === 'undeliverable'
                                ? 'Không giao được'
                                : 'Đã hủy'}
                            </span>
                          </td>
                          <td className={`${isEnterprise ? 'py-3 px-3.5' : 'p-3'} text-center`}>
                            {isEnterprise ? (
                              <div className="inline-flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setViewingOrder(order);
                                    setIsDetailModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#4338CA] hover:text-[#312E81] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                                  title="Xem chi tiết đơn hàng"
                                >
                                  <span>Xem chi tiết</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    if (openRowMenu?.orderId === order.id) {
                                      setOpenRowMenu(null);
                                      return;
                                    }
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const openUpward = window.innerHeight - rect.bottom < 240;
                                    setOpenRowMenu({
                                      orderId: order.id,
                                      top: openUpward ? rect.top - 6 : rect.bottom + 6,
                                      right: Math.max(12, window.innerWidth - rect.right),
                                      openUpward,
                                    });
                                  }}
                                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                    openRowMenu?.orderId === order.id
                                      ? 'border-[#0F172A] bg-[#F1F5F9] text-[#0F172A]'
                                      : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#475569]'
                                  }`}
                                  title="Thêm thao tác khác"
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center gap-1">
                                {/* View detail */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setViewingOrder(order);
                                    setIsDetailModalOpen(true);
                                  }}
                                  className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                  title="Xem chi tiết đơn hàng"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>

                                {/* Quick Complete - CHỈ TÀI KHOẢN ADMIN */}
                                {isAdmin &&
                                  order.deliveryStatus !== 'completed' &&
                                  order.deliveryStatus !== 'cancelled' &&
                                  order.deliveryStatus !== 'undeliverable' && (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickCompleteOrder(order)}
                                    className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                    title="Tích hoàn thành đơn hàng (Chỉ Admin)"
                                  >
                                    <CheckCircle className="w-4 h-4" />
                                  </button>
                                )}

                                {/* Edit - KHI ĐÃ HOÀN THÀNH CHỈ ADMIN MỚI SỬA ĐƯỢC */}
                                {canEditOrder(order) ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOrder(order);
                                      setIsOrderFormOpen(true);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                    title="Chỉnh sửa đơn hàng"
                                  >
                                    <Edit className="w-4 h-4" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled
                                    className="p-1.5 text-amber-500 bg-amber-50/70 rounded-lg cursor-not-allowed opacity-80"
                                    title="Đơn hàng đã hoàn thành — Chỉ tài khoản Admin mới chỉnh sửa được"
                                  >
                                    <Lock className="w-4 h-4" />
                                  </button>
                                )}

                                {/* Copy */}
                                <button
                                  type="button"
                                  onClick={() => handleCopyOrder(order)}
                                  className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                  title="Copy đơn hàng"
                                >
                                  <Copy className="w-4 h-4" />
                                </button>

                                {/* Toggle Cancel / Restore */}
                                {!(order.deliveryStatus === 'completed' && !isAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCancelOrder(order)}
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      isCancelled
                                        ? 'text-amber-600 hover:text-emerald-600 hover:bg-emerald-50'
                                        : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                                    }`}
                                    title={isCancelled ? 'Khôi phục đơn hàng' : 'Đánh dấu hủy đơn hàng (HUY-YYMMDD-STT, không trừ kho, không tính nợ)'}
                                  >
                                    {isCancelled ? <RotateCcw className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                                  </button>
                                )}

                                {/* Toggle Undeliverable / Restore */}
                                {!(order.deliveryStatus === 'completed' && !isAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUndeliverableOrder(order)}
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      isUndeliverable
                                        ? 'text-yellow-700 hover:text-emerald-600 hover:bg-emerald-50'
                                        : 'text-slate-400 hover:text-yellow-700 hover:bg-yellow-50'
                                    }`}
                                    title={isUndeliverable ? 'Khôi phục đơn Không giao được' : 'Đánh dấu Không giao được (KGD-YYMMDD-STT, không trừ kho, không tính nợ)'}
                                  >
                                    {isUndeliverable ? <RotateCcw className="w-4 h-4" /> : <PackageX className="w-4 h-4" />}
                                  </button>
                                )}

                                {/* Print */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrdersToPrint([order]);
                                    setIsPrintModalOpen(true);
                                  }}
                                  className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors cursor-pointer"
                                  title="In phiếu bán hàng"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>

                                {/* Delete - CHỈ CHO PHÉP TÀI KHOẢN ADMIN XÓA */}
                                {currentUser.role === 'admin' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await confirm({
                                        title: 'Xác nhận xóa đơn hàng',
                                        message: `Bạn có chắc chắn muốn xóa đơn hàng ${order.orderCode} của khách hàng "${order.customerName}"?`,
                                        confirmText: 'Xóa đơn hàng',
                                        type: 'danger',
                                      });
                                      if (ok) {
                                        onDeleteOrder(order.id);
                                      }
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="Xóa đơn hàng (Chỉ Admin)"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={isEnterprise ? 'py-3 px-3.5' : 'p-3'}>
                            {(() => {
                              const creatorInfo = getOrderCreator(order);
                              return (
                                <div className="space-y-0.5">
                                  <div
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                                      isEnterprise
                                        ? 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0]'
                                        : 'rounded-lg font-semibold bg-slate-100 text-slate-800 border-slate-200'
                                    }`}
                                  >
                                    <UserCheck className={`w-3.5 h-3.5 shrink-0 ${isEnterprise ? 'text-[#64748B]' : 'text-blue-600'}`} />
                                    <span>{creatorInfo.name}</span>
                                    {creatorInfo.role && (
                                      <span
                                        className={`text-[9px] px-1.5 py-0.2 rounded-full font-semibold ${
                                          creatorInfo.role === 'admin'
                                            ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                            : creatorInfo.role === 'manager'
                                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        }`}
                                      >
                                        {creatorInfo.role === 'admin' ? 'Admin' : creatorInfo.role === 'manager' ? 'Quản lý' : 'Bán hàng'}
                                      </span>
                                    )}
                                  </div>
                                  {order.updatedByName && (
                                    <div className="text-[10px] text-slate-400 pl-1">
                                      Sửa: <span className="font-medium text-slate-600">{order.updatedByName}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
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
      ) : (
        <OrderDetailsTab
          orders={uniqueOrders}
          products={products}
          purchases={purchases}
          settings={settings}
          currentUser={currentUser}
          initialStartDate={startDate}
          initialEndDate={endDate}
          uiTheme={settings.uiTheme}
          onSaveOrder={onSaveOrder}
          onViewOrder={(order) => {
            setViewingOrder(order);
            setIsDetailModalOpen(true);
          }}
          onEditOrder={(order) => {
            if (!canEditOrder(order)) {
              alert('Đơn hàng đã hoàn thành. Chỉ tài khoản Admin mới được phép chỉnh sửa!');
              return;
            }
            setEditingOrder(order);
            setIsOrderFormOpen(true);
          }}
        />
      )}


      {/* Order Creation / Edit Modal */}
      {isOrderFormOpen && (
        <OrderFormModal
          isOpen={isOrderFormOpen}
          onClose={() => setIsOrderFormOpen(false)}
          onSave={onSaveOrder}
          initialOrder={editingOrder}
          customers={customers}
          products={products}
          purchases={purchases}
          allOrders={uniqueOrders}
          deletedOrders={deletedOrders}
          debtPayments={debtPayments}
          currentUser={currentUser}
          settings={settings}
          users={users}
          onAddNewCustomer={onSaveCustomer}
        />
      )}

      {/* Order Detail Modal */}
      {isDetailModalOpen && viewingOrder && (
        <OrderDetailModal
          order={viewingOrder}
          allOrders={uniqueOrders}
          products={products}
          purchases={purchases}
          settings={settings}
          currentUser={currentUser}
          isOpen={isDetailModalOpen}
          onClose={() => setIsDetailModalOpen(false)}
          onEdit={(ord) => {
            if (!canEditOrder(ord)) {
              alert('Đơn hàng đã hoàn thành. Chỉ tài khoản Admin mới được phép chỉnh sửa!');
              return;
            }
            setEditingOrder(ord);
            setIsOrderFormOpen(true);
          }}
          onCopy={handleCopyOrder}
          onPrint={(ord) => {
            setOrdersToPrint([ord]);
            setIsPrintModalOpen(true);
          }}
          onToggleCancel={handleToggleCancelOrder}
          onToggleUndeliverable={handleToggleUndeliverableOrder}
        />
      )}

      {/* Recalculate Prices Modal - KHÔNG CHO PHÉP NHÂN VIÊN BÁN HÀNG */}
      {isRecalcModalOpen && !isSalesperson && (
        <RecalculatePricesModal
          orders={uniqueOrders}
          selectedOrderIds={selectedOrderIds}
          products={products}
          purchases={purchases}
          settings={settings}
          currentUser={currentUser}
          isOpen={isRecalcModalOpen}
          onClose={() => setIsRecalcModalOpen(false)}
          onApplyRecalculation={(updated) => {
            if (isSalesperson) return;
            onBatchUpdateOrders(updated);
          }}
        />
      )}

      {/* Batch Regenerate Order Codes Modal - CHỈ CHO TÀI KHOẢN ADMIN */}
      {isRegenerateCodeModalOpen && isAdmin && (
        <BatchRegenerateOrderCodeModal
          isOpen={isRegenerateCodeModalOpen}
          orders={uniqueOrders}
          filteredOrders={filteredOrders}
          selectedOrderIds={selectedOrderIds}
          rules={
            settings.orderCodeRules && settings.orderCodeRules.length > 0
              ? settings.orderCodeRules
              : DEFAULT_ORDER_CODE_RULES
          }
          defaultRuleId={settings.defaultOrderCodeRuleId}
          currentUser={currentUser}
          onClose={() => setIsRegenerateCodeModalOpen(false)}
          onApply={(updatedOrders) => {
            if (!isAdmin) return;
            onBatchUpdateOrders(updatedOrders);
            setSelectedOrderIds([]);
          }}
        />
      )}

      {/* Batch Update Order Customer Info Modal */}
      {isBatchCustomerModalOpen && selectedOrderIds.length > 0 && (
        <BatchUpdateOrderCustomerModal
          isOpen={isBatchCustomerModalOpen}
          orders={uniqueOrders.filter((o) => selectedOrderIds.includes(o.id))}
          customers={customers}
          currentUser={currentUser}
          onClose={() => setIsBatchCustomerModalOpen(false)}
          onApply={(updatedOrders) => {
            onBatchUpdateOrders(updatedOrders);
            setSelectedOrderIds([]);
          }}
        />
      )}

      {/* Batch Print Modal */}
      {isPrintModalOpen && (
        <OrderPrintModal
          orders={ordersToPrint}
          settings={settings}
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
        />
      )}



      {/* Order Excel Import Check & Rule Selection Modal - KHÔNG CHO PHÉP NHÂN VIÊN BÁN HÀNG */}
      {isOrderImportCheckModalOpen && !isSalesperson && (
        <ErrorBoundary
          fallbackTitle="Lỗi khi kiểm tra dữ liệu đơn hàng Excel"
          resetLabel="Đóng cửa sổ nhập Excel"
          onReset={() => {
            setIsOrderImportCheckModalOpen(false);
            setPendingImportOrders([]);
            setPendingProductSync([]);
            setPendingCustomerSync([]);
          }}
        >
          <OrderImportCheckModal
            isOpen={isOrderImportCheckModalOpen}
            importedOrders={pendingImportOrders}
            existingOrders={orders}
            existingProducts={products}
            existingCustomers={customers}
            rules={settings.orderCodeRules && settings.orderCodeRules.length > 0 ? settings.orderCodeRules : DEFAULT_ORDER_CODE_RULES}
            defaultRuleId={settings.defaultOrderCodeRuleId || 'rule-dh'}
            productSyncList={pendingProductSync}
            customerSyncList={pendingCustomerSync}
            onConfirmImport={handleConfirmImportOrders}
            onCancel={() => {
              setIsOrderImportCheckModalOpen(false);
              setPendingImportOrders([]);
              setPendingProductSync([]);
              setPendingCustomerSync([]);
            }}
          />
        </ErrorBoundary>
      )}

      {/* Fixed Action Popover Menu for Enterprise Minimal Row Actions */}
      {isEnterprise && openRowMenu && openRowMenuOrder && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenRowMenu(null)}
          />
          <div
            style={{
              position: 'fixed',
              top: openRowMenu.top,
              right: openRowMenu.right,
              transform: openRowMenu.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-50 w-52 bg-white rounded-xl border border-[#E2E8F0] shadow-lg py-1.5 text-xs text-[#334155]"
          >
            <button
              type="button"
              onClick={() => {
                setViewingOrder(openRowMenuOrder);
                setIsDetailModalOpen(true);
                setOpenRowMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#F8FAFC] text-left font-medium cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Xem chi tiết đơn hàng</span>
            </button>

            {isAdmin &&
              openRowMenuOrder.deliveryStatus !== 'completed' &&
              openRowMenuOrder.deliveryStatus !== 'cancelled' &&
              openRowMenuOrder.deliveryStatus !== 'undeliverable' && (
                <button
                  type="button"
                  onClick={() => {
                    handleQuickCompleteOrder(openRowMenuOrder);
                    setOpenRowMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#ECFDF5] text-[#047857] text-left font-semibold cursor-pointer"
                >
                  <CheckCircle className="w-3.5 h-3.5 text-[#059669]" />
                  <span>Đánh dấu Hoàn thành</span>
                </button>
              )}

            {canEditOrder(openRowMenuOrder) ? (
              <button
                type="button"
                onClick={() => {
                  setEditingOrder(openRowMenuOrder);
                  setIsOrderFormOpen(true);
                  setOpenRowMenu(null);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#F8FAFC] text-left font-medium cursor-pointer"
              >
                <Edit className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Chỉnh sửa đơn hàng</span>
              </button>
            ) : (
              <div className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#94A3B8] cursor-not-allowed">
                <Lock className="w-3.5 h-3.5 text-amber-500" />
                <span>Đã khóa (Chỉ Admin sửa)</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                handleCopyOrder(openRowMenuOrder);
                setOpenRowMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#F8FAFC] text-left font-medium cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Copy đơn hàng</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOrdersToPrint([openRowMenuOrder]);
                setIsPrintModalOpen(true);
                setOpenRowMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#F8FAFC] text-left font-medium cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#64748B]" />
              <span>In phiếu bán hàng</span>
            </button>

            {!(openRowMenuOrder.deliveryStatus === 'completed' && !isAdmin) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleToggleCancelOrder(openRowMenuOrder);
                    setOpenRowMenu(null);
                  }}
                  className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-left font-medium cursor-pointer ${
                    openRowMenuOrder.deliveryStatus === 'cancelled'
                      ? 'hover:bg-[#ECFDF5] text-[#047857]'
                      : 'hover:bg-[#FFF1F2] text-[#BE123C]'
                  }`}
                >
                  {openRowMenuOrder.deliveryStatus === 'cancelled' ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Khôi phục đơn hủy</span>
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5" />
                      <span>Đánh dấu Hủy đơn</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleToggleUndeliverableOrder(openRowMenuOrder);
                    setOpenRowMenu(null);
                  }}
                  className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-left font-medium cursor-pointer ${
                    openRowMenuOrder.deliveryStatus === 'undeliverable'
                      ? 'hover:bg-[#ECFDF5] text-[#047857]'
                      : 'hover:bg-yellow-50 text-yellow-800'
                  }`}
                >
                  {openRowMenuOrder.deliveryStatus === 'undeliverable' ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Khôi phục đơn KGD</span>
                    </>
                  ) : (
                    <>
                      <PackageX className="w-3.5 h-3.5" />
                      <span>Không giao được</span>
                    </>
                  )}
                </button>
              </>
            )}

            {currentUser.role === 'admin' && (
              <>
                <div className="my-1 border-t border-[#F1F5F9]" />
                <button
                  type="button"
                  onClick={async () => {
                    const target = openRowMenuOrder;
                    setOpenRowMenu(null);
                    const ok = await confirm({
                      title: 'Xác nhận xóa đơn hàng',
                      message: `Bạn có chắc chắn muốn xóa đơn hàng ${target.orderCode} của khách hàng "${target.customerName}"?`,
                      confirmText: 'Xóa đơn hàng',
                      type: 'danger',
                    });
                    if (ok) {
                      onDeleteOrder(target.id);
                    }
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#FFF1F2] text-[#BE123C] text-left font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa đơn hàng</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
