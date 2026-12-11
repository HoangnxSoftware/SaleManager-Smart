import React, { useState, useMemo, useEffect } from 'react';
import { Order, OrderItem, AppUser, UiTheme, Product, PurchaseBill, AppSettings } from '../../types';
import { formatCurrency, formatNumber, formatDate, formatPaymentMethod, formatQuantity, getQuantityDecimals } from '../../utils/formatters';
import { exportOrderDetailsToExcel } from '../../services/excelService';
import {
  evaluateOrdersPriceVariance,
  formatPriceVarianceWindowLabel,
  getNormalizedPriceVarianceConfig,
  OrderPriceVarianceSummary,
} from '../../services/priceVarianceService';
import { evaluateOrdersNegativeStock } from '../../services/negativeStockService';
import { ColumnVisibilityMenu, ColumnOption } from '../Common/ColumnVisibilityMenu';
import {
  Search,
  FileSpreadsheet,
  Calendar,
  Eye,
  Edit,
  Check,
  X,
  Layers,
  Info,
  Lock,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Receipt,
  Wallet,
  Percent,
  Calculator
} from 'lucide-react';

const ORDER_DETAIL_COLUMNS: ColumnOption[] = [
  { key: 'stt', label: 'STT', required: true },
  { key: 'orderCode', label: 'Mã đơn', required: true },
  { key: 'orderDate', label: 'Ngày tháng' },
  { key: 'customerCode', label: 'Mã khách hàng' },
  { key: 'customerName', label: 'Tên khách hàng' },
  { key: 'customerTaxCode', label: 'MST' },
  { key: 'customerIdCard', label: 'CCCD' },
  { key: 'customerAddress', label: 'Địa chỉ' },
  { key: 'productCode', label: 'Mã HH' },
  { key: 'productName', label: 'Tên HH' },
  { key: 'saleUnit', label: 'ĐVT_Bán' },
  { key: 'quantity', label: 'Số lượng' },
  { key: 'preTaxPrice', label: 'Đơn giá bán trước thuế' },
  { key: 'itemSubtotal', label: 'Thành tiền từng mặt hàng' },
  { key: 'itemDiscount', label: 'Chiết khấu từng mặt hàng' },
  { key: 'itemVatRate', label: 'Thuế suất GTGT' },
  { key: 'itemVatAmount', label: 'Thuế GTGT từng mặt hàng' },
  { key: 'itemTotalAmount', label: 'Tổng TT từng mặt hàng' },
  { key: 'orderTotalPreTax', label: 'Tổng thành tiền' },
  { key: 'orderDiscount', label: 'Chiết khấu giảm giá tổng đơn' },
  { key: 'orderTotalVat', label: 'Tổng thuế GTGT' },
  { key: 'orderTotalPayment', label: 'Tổng tiền thanh toán' },
  { key: 'postTaxPrice', label: 'Đơn giá bán sau thuế' },
  { key: 'paymentMethod', label: 'Phương thức thanh toán' },
  { key: 'subtotalByVat', label: 'Tổng thành tiền theo từng thuế suất' },
  { key: 'vatByVat', label: 'Tổng thuế theo từng thuế suất' },
  { key: 'actions', label: 'Thao tác' },
];

const ORDER_DETAIL_STORAGE_KEY = 'sm_cols_order_details_v1';

interface OrderDetailsTabProps {
  orders: Order[];
  products?: Product[];
  purchases?: PurchaseBill[];
  settings?: AppSettings;
  currentUser?: AppUser;
  initialStartDate?: string;
  initialEndDate?: string;
  uiTheme?: UiTheme;
  onSaveOrder: (order: Order) => void;
  onViewOrder: (order: Order) => void;
  onEditOrder: (order: Order) => void;
}

interface FlattenedRow {
  rowId: string;
  order: Order;
  item: OrderItem;
  itemIndex: number;
  totalItemsInOrder: number;
  isFirstRow: boolean;
}

export const OrderDetailsTab: React.FC<OrderDetailsTabProps> = ({
  orders,
  products = [],
  purchases = [],
  settings,
  currentUser,
  initialStartDate = '',
  initialEndDate = '',
  uiTheme = 'classic',
  onSaveOrder,
  onViewOrder,
  onEditOrder,
}) => {
  const isEnterprise = uiTheme === 'enterprise_minimal';
  const isAdmin = !currentUser || currentUser.role === 'admin';
  const quantityDecimals = getQuantityDecimals(settings);
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [activeDatePreset, setActiveDatePreset] = useState<string>('all');
  const [sortField, setSortField] = useState<'orderDate' | 'orderCode'>('orderDate');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [filterDuplicateCode, setFilterDuplicateCode] = useState(false);
  const [filterPriceVariance, setFilterPriceVariance] = useState(false);
  const [filterNegativeStock, setFilterNegativeStock] = useState(false);

  const [visibleColumns, setVisibleColumns] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(ORDER_DETAIL_STORAGE_KEY);
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr) && arr.length > 0) return new Set(arr);
      }
    } catch {
      // ignore storage errors
    }
    return new Set(ORDER_DETAIL_COLUMNS.map((c) => c.key));
  });

  const persistVisibleColumns = (next: Set<string>) => {
    setVisibleColumns(next);
    try {
      localStorage.setItem(ORDER_DETAIL_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleColumn = (key: string) => {
    const next = new Set(visibleColumns);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    persistVisibleColumns(next);
  };

  const handleShowAllColumns = () => {
    persistVisibleColumns(new Set(ORDER_DETAIL_COLUMNS.map((c) => c.key)));
  };

  const isColVisible = (key: string) => {
    const col = ORDER_DETAIL_COLUMNS.find((c) => c.key === key);
    if (col?.required) return true;
    return visibleColumns.has(key);
  };

  const visibleColCount = ORDER_DETAIL_COLUMNS.filter((c) => isColVisible(c.key)).length;

  // Duplicate Mã đơn check across distinct orders
  const duplicateOrderCodes = useMemo(() => {
    const codeOrderIds = new Map<string, Set<string>>();
    orders.forEach((o) => {
      const code = String(o.orderCode || '').trim().toUpperCase();
      if (!code) return;
      if (!codeOrderIds.has(code)) codeOrderIds.set(code, new Set());
      codeOrderIds.get(code)!.add(o.id);
    });
    const dupes = new Set<string>();
    codeOrderIds.forEach((idSet, code) => {
      if (idSet.size > 1) dupes.add(code);
    });
    return dupes;
  }, [orders]);

  const duplicateOrderCount = useMemo(() => {
    return orders.filter((o) => {
      const code = String(o.orderCode || '').trim().toUpperCase();
      return code && duplicateOrderCodes.has(code);
    }).length;
  }, [orders, duplicateOrderCodes]);

  const orderPriceVarianceMap = useMemo(() => {
    if (!settings?.enableSalePriceVarianceAlert) {
      return new Map<string, OrderPriceVarianceSummary>();
    }
    return evaluateOrdersPriceVariance(orders, products, purchases, settings);
  }, [orders, products, purchases, settings]);

  const priceVarianceFlaggedItemCount = useMemo(() => {
    let total = 0;
    orderPriceVarianceMap.forEach((summary) => {
      total += summary.flaggedItemCount;
    });
    return total;
  }, [orderPriceVarianceMap]);

  useEffect(() => {
    if (!settings?.enableSalePriceVarianceAlert || orderPriceVarianceMap.size === 0) {
      setFilterPriceVariance(false);
    }
  }, [settings?.enableSalePriceVarianceAlert, orderPriceVarianceMap.size]);

  const negativeStockEvaluation = useMemo(() => {
    return evaluateOrdersNegativeStock(orders, products, purchases, settings);
  }, [orders, products, purchases, settings]);

  const orderNegativeStockMap = negativeStockEvaluation.orderMap;
  const negativeStockCutoffYmd = negativeStockEvaluation.cutoffYmd;
  const negativeStockFlaggedItemCount = useMemo(() => {
    let total = 0;
    orderNegativeStockMap.forEach((summary) => {
      total += summary.flaggedItemCount;
    });
    return total;
  }, [orderNegativeStockMap]);

  useEffect(() => {
    if (orderNegativeStockMap.size === 0) {
      setFilterNegativeStock(false);
    }
  }, [orderNegativeStockMap.size]);

  const handleSort = (field: 'orderDate' | 'orderCode') => {
    if (sortField === field) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'orderDate' ? 'desc' : 'asc');
    }
  };

  // Helper tính ngày cho các mốc lọc nhanh
  const getPresetDates = (preset: string) => {
    const now = new Date();
    const formatYMD = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    if (preset === 'today') {
      const t = formatYMD(now);
      return { start: t, end: t };
    }
    if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = formatYMD(y);
      return { start: yStr, end: yStr };
    }
    if (preset === '7days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { start: formatYMD(d), end: formatYMD(now) };
    }
    if (preset === '30days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      return { start: formatYMD(d), end: formatYMD(now) };
    }
    if (preset === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { start: formatYMD(firstDay), end: formatYMD(lastDay) };
    }
    if (preset === 'last_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      return { start: formatYMD(firstDay), end: formatYMD(lastDay) };
    }
    if (preset === 'this_year') {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      const lastDay = new Date(now.getFullYear(), 11, 31);
      return { start: formatYMD(firstDay), end: formatYMD(lastDay) };
    }
    return { start: '', end: '' };
  };

  const handleApplyPreset = (preset: string) => {
    setActiveDatePreset(preset);
    const { start, end } = getPresetDates(preset);
    setStartDate(start);
    setEndDate(end);
  };

  // Inline editing state for "Đơn giá bán sau thuế"
  // Map key: `${orderId}_${itemId}`
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [tempPostTaxPrice, setTempPostTaxPrice] = useState<string>('');

  // Flatten orders into item rows with Date Range Filtering & Sorting
  const flattenedRows: FlattenedRow[] = useMemo(() => {
    const dir = sortDirection === 'asc' ? 1 : -1;
    const sortedOrders = [...orders].sort((a, b) => {
      if (sortField === 'orderCode') {
        const codeCmp = (a.orderCode || '').localeCompare(b.orderCode || '', 'vi', {
          numeric: true,
          sensitivity: 'base',
        });
        if (codeCmp !== 0) return codeCmp * dir;
        const dateCmp = (a.orderDate || '').localeCompare(b.orderDate || '');
        if (dateCmp !== 0) return dateCmp * dir;
        return (a.createdAt || '').localeCompare(b.createdAt || '') * dir;
      }

      const dateCmp = (a.orderDate || '').localeCompare(b.orderDate || '');
      if (dateCmp !== 0) return dateCmp * dir;
      const codeCmp = (a.orderCode || '').localeCompare(b.orderCode || '', 'vi', {
        numeric: true,
        sensitivity: 'base',
      });
      if (codeCmp !== 0) return codeCmp * dir;
      return (a.createdAt || '').localeCompare(b.createdAt || '') * dir;
    });

    const rows: FlattenedRow[] = [];

    sortedOrders.forEach((order) => {
      // REQUIREMENT: cho phép xem chi tiết đơn hàng từ ngày đến ngày
      const matchStartDate = !startDate || order.orderDate >= startDate;
      const matchEndDate = !endDate || order.orderDate <= endDate;
      if (!matchStartDate || !matchEndDate) return;

      const items = order.items && order.items.length > 0 ? order.items : [];
      if (items.length === 0) return;

      items.forEach((item, idx) => {
        rows.push({
          rowId: `${order.id}-${item.id || idx}`,
          order,
          item,
          itemIndex: idx,
          totalItemsInOrder: items.length,
          isFirstRow: idx === 0,
        });
      });
    });

    const afterDupFilter = filterDuplicateCode
      ? rows.filter((r) => duplicateOrderCodes.has(String(r.order.orderCode || '').trim().toUpperCase()))
      : rows;

    const afterPriceVarFilter =
      filterPriceVariance && settings?.enableSalePriceVarianceAlert
        ? afterDupFilter.filter((r) => {
            const itemKey = r.item.id || `idx_${r.itemIndex}`;
            return Boolean(orderPriceVarianceMap.get(r.order.id)?.itemResults.get(itemKey)?.hasWarning);
          })
        : afterDupFilter;

    const afterNegativeStockFilter = filterNegativeStock
      ? afterPriceVarFilter.filter((r) => {
          const itemKey = r.item.id || `idx_${r.itemIndex}`;
          return Boolean(orderNegativeStockMap.get(r.order.id)?.itemResults.get(itemKey)?.isNegativeStock);
        })
      : afterPriceVarFilter;

    // Apply search query
    if (!searchTerm.trim()) return afterNegativeStockFilter;
    const q = searchTerm.toLowerCase();

    return afterNegativeStockFilter.filter((r) => {
      const o = r.order;
      const it = r.item;
      const paymentLabel = formatPaymentMethod(o.paymentMethod).toLowerCase();
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerCode.toLowerCase().includes(q) ||
        (o.customerTaxCode && o.customerTaxCode.toLowerCase().includes(q)) ||
        (o.customerIdCard && o.customerIdCard.toLowerCase().includes(q)) ||
        (o.customerAddress && o.customerAddress.toLowerCase().includes(q)) ||
        paymentLabel.includes(q) ||
        it.productCode.toLowerCase().includes(q) ||
        it.productName.toLowerCase().includes(q)
      );
    });
  }, [orders, startDate, endDate, searchTerm, sortField, sortDirection, filterDuplicateCode, duplicateOrderCodes, filterPriceVariance, settings?.enableSalePriceVarianceAlert, orderPriceVarianceMap, filterNegativeStock, orderNegativeStockMap]);

  // Unique filtered orders in current date range (preserving current sort order)
  const filteredOrdersList = useMemo(() => {
    const seen = new Set<string>();
    const list: Order[] = [];
    for (const r of flattenedRows) {
      if (!seen.has(r.order.id)) {
        seen.add(r.order.id);
        list.push(r.order);
      }
    }
    return list;
  }, [flattenedRows]);

  // Aggregate KPI stats
  const kpiStats = useMemo(() => {
    let totalQuantity = 0;
    let totalPreTaxSum = 0;
    let totalItemDiscountSum = 0;
    let totalVatSum = 0;
    let totalItemAmountSum = 0;
    let totalPaymentSum = 0;

    const uniqueOrderIds = new Set<string>();

    flattenedRows.forEach((r) => {
      if (r.order.deliveryStatus === 'cancelled' || r.order.deliveryStatus === 'undeliverable') return;

      totalQuantity += r.item.quantity || 0;
      totalPreTaxSum += r.item.subtotal || 0;
      totalItemDiscountSum += r.item.itemDiscount || 0;
      totalVatSum += r.item.vatAmount || 0;
      totalItemAmountSum += r.item.totalAmount || 0;

      if (!uniqueOrderIds.has(r.order.id)) {
        uniqueOrderIds.add(r.order.id);
        totalPaymentSum += r.order.totalAmount || 0;
      }
    });

    return {
      orderCount: uniqueOrderIds.size,
      rowCount: flattenedRows.length,
      totalQuantity,
      totalPreTaxSum,
      totalItemDiscountSum,
      totalVatSum,
      totalItemAmountSum,
      totalPaymentSum,
    };
  }, [flattenedRows]);

  // Handle starting inline edit
  const handleStartEditPostTax = (order: Order, item: OrderItem) => {
    if (order.deliveryStatus === 'completed' && !isAdmin) {
      alert('Đơn hàng đã hoàn thành. Chỉ tài khoản Admin mới được phép chỉnh sửa!');
      return;
    }
    const key = `${order.id}_${item.id}`;
    setEditingKey(key);
    const postTax =
      item.postTaxPrice || Number((item.preTaxPrice * (1 + (item.vatRate || 0) / 100)).toFixed(2));
    setTempPostTaxPrice(String(postTax));
  };

  // Handle saving post-tax price change
  // REQUIREMENT: "trường hợp có sửa đơn giá sau thuế thì đơn giá trước thuế được tự động tính lại, đơn giá trước thuế có 2 số thập phân"
  const handleSavePostTaxPrice = (order: Order, itemIndex: number) => {
    const newPostTax = parseFloat(tempPostTaxPrice);
    if (isNaN(newPostTax) || newPostTax < 0) {
      alert('Đơn giá sau thuế không hợp lệ.');
      return;
    }

    const updatedItems = [...order.items];
    const targetItem = { ...updatedItems[itemIndex] };

    const vatRate = targetItem.vatRate || 0;
    const rateMultiplier = 1 + vatRate / 100;

    // Recalculate pre-tax price with exactly 2 decimal places
    const recalculatedPreTax = Number((newPostTax / rateMultiplier).toFixed(2));

    targetItem.postTaxPrice = newPostTax;
    targetItem.preTaxPrice = recalculatedPreTax;
    targetItem.subtotal = targetItem.quantity * recalculatedPreTax;

    const netBase = Math.max(0, targetItem.subtotal - (targetItem.itemDiscount || 0));
    targetItem.vatAmount = (netBase * vatRate) / 100;
    targetItem.totalAmount = netBase + targetItem.vatAmount;

    updatedItems[itemIndex] = targetItem;

    // Recalculate overall order totals
    let newOrderSubtotal = 0;
    let newOrderItemDiscounts = 0;
    let newOrderVat = 0;

    updatedItems.forEach((it) => {
      newOrderSubtotal += it.subtotal;
      newOrderItemDiscounts += it.itemDiscount || 0;
      newOrderVat += it.vatAmount;
    });

    let newOrderDiscount = order.orderDiscount || 0;
    if (order.orderDiscountPercent && order.orderDiscountPercent > 0) {
      newOrderDiscount =
        ((newOrderSubtotal - newOrderItemDiscounts) * order.orderDiscountPercent) / 100;
    }

    const newNetPreTax = Math.max(0, newOrderSubtotal - newOrderItemDiscounts - newOrderDiscount);
    const newOrderTotalAmount = newNetPreTax + newOrderVat;
    const newDebtAmount = Math.max(0, newOrderTotalAmount - (order.paidAmount || 0));

    const updatedOrder: Order = {
      ...order,
      items: updatedItems,
      totalPreTax: newOrderSubtotal,
      itemDiscountTotal: newOrderItemDiscounts,
      orderDiscount: newOrderDiscount,
      totalVat: newOrderVat,
      totalAmount: newOrderTotalAmount,
      debtAmount: newDebtAmount,
      updatedAt: new Date().toISOString(),
    };

    onSaveOrder(updatedOrder);
    setEditingKey(null);
    setTempPostTaxPrice('');
  };

  const handleCancelEdit = () => {
    setEditingKey(null);
    setTempPostTaxPrice('');
  };

  return (
    <div className="space-y-4">
      {/* Header, Expanded Search & Date Range Row */}
      <div
        className={
          isEnterprise
            ? 'bg-white p-5 rounded-xl border border-[#E5E5EA] space-y-3.5'
            : 'bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5'
        }
      >
        {/* Top Row: Title & Sort / Excel Export */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              {!isEnterprise && <Layers className="w-5 h-5 text-blue-600" />}
              <h2 className={`text-base sm:text-lg font-bold tracking-tight ${isEnterprise ? 'text-[#1D1D1F]' : 'text-[#0F172A]'}`}>
                Chi tiết Đơn hàng & Mặt hàng (Từ ngày đến ngày)
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Tra cứu, lọc và phân tích chi tiết từng mặt hàng của tất cả đơn hàng phát sinh trong khoảng thời gian được chọn
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Sort by Date or Order Code */}
            <div
              className={`inline-flex items-center gap-1.5 bg-white border px-2.5 py-2 text-xs text-slate-700 shrink-0 ${
                isEnterprise ? 'border-[#D1D1D6] rounded-lg shadow-2xs' : 'border-slate-300 rounded-xl shadow-2xs'
              }`}
            >
              <ArrowUpDown className={`w-3.5 h-3.5 shrink-0 ${isEnterprise ? 'text-[#007AFF]' : 'text-blue-600'}`} />
              <span className="text-slate-500 font-medium">Sắp xếp:</span>
              <select
                value={sortField}
                onChange={(e) => {
                  const nextField = e.target.value as 'orderDate' | 'orderCode';
                  setSortField(nextField);
                  setSortDirection(nextField === 'orderDate' ? 'desc' : 'asc');
                }}
                className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
                aria-label="Sắp xếp chi tiết đơn hàng theo"
              >
                <option value="orderDate">Ngày tháng</option>
                <option value="orderCode">Mã đơn</option>
              </select>
              <button
                type="button"
                onClick={() => setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                  isEnterprise
                    ? 'bg-[#F2F2F7] hover:bg-[#E5F1FF] text-[#007AFF]'
                    : 'bg-slate-100 hover:bg-blue-100 text-blue-700'
                }`}
                title={
                  sortDirection === 'asc'
                    ? 'Đang sắp xếp tăng dần. Bấm để đổi sang giảm dần'
                    : 'Đang sắp xếp giảm dần. Bấm để đổi sang tăng dần'
                }
              >
                {sortDirection === 'asc' ? (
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

            <ColumnVisibilityMenu
              columns={ORDER_DETAIL_COLUMNS}
              visibleKeys={visibleColumns}
              onToggleColumn={handleToggleColumn}
              onShowAll={handleShowAllColumns}
              onResetDefault={handleShowAllColumns}
              isEnterprise={isEnterprise}
              align="right"
            />

            <button
              type="button"
              onClick={() => {
                const dateLabel = startDate && endDate
                  ? `${startDate}_den_${endDate}`
                  : startDate
                  ? `tu_${startDate}`
                  : endDate
                  ? `den_${endDate}`
                  : 'tat_ca';
                exportOrderDetailsToExcel(filteredOrdersList, dateLabel);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap ${
                isEnterprise
                  ? 'rounded-lg bg-[#248A3D] hover:bg-[#1E7533] shadow-2xs'
                  : 'rounded-xl bg-emerald-600 hover:bg-emerald-700 font-bold shadow-md shadow-emerald-500/20'
              }`}
              title="Xuất danh sách chi tiết mặt hàng trong khoảng thời gian đã chọn ra file Excel"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Xuất Excel Chi Tiết ({filteredOrdersList.length} đơn)</span>
            </button>
          </div>
        </div>

        {/* Row 1: Expanded Search Box (Mã đơn, KH, MST, Mã HH...) */}
        <div className={`pt-3 border-t ${isEnterprise ? 'border-[#E5E5EA]' : 'border-slate-100'}`}>
          <div className="relative w-full">
            <input
              type="text"
              placeholder="Tìm kiếm theo Mã đơn, Tên khách hàng, Mã KH, MST, CCCD, Địa chỉ, Mã HH, Tên hàng hóa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full pl-10 pr-9 py-2.5 text-xs sm:text-sm transition-colors ${
                isEnterprise
                  ? 'border border-[#D1D1D6] rounded-lg bg-white focus:outline-hidden focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20'
                  : 'border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 shadow-2xs'
              }`}
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
        </div>

        {/* Row 2: Từ ngày - Đến ngày cùng hàng với các lựa chọn thời gian nhanh */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          {/* Date Range: Từ ngày -> Đến ngày */}
          <div
            className={`flex flex-wrap sm:flex-nowrap items-center gap-2 px-2.5 py-1.5 border shrink-0 ${
              isEnterprise
                ? 'bg-[#F9F9FB] border-[#E5E5EA] rounded-lg'
                : 'bg-slate-50 border-slate-300 rounded-xl shadow-2xs'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
              <Calendar className={`w-3.5 h-3.5 shrink-0 ${isEnterprise ? 'text-[#007AFF]' : 'text-blue-600'}`} />
              <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Từ ngày:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setActiveDatePreset('custom');
                }}
                className="bg-white px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer min-w-0 w-full sm:w-auto"
                title="Chọn ngày bắt đầu"
              />
            </div>

            <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
              <span className="text-xs font-bold text-slate-700 whitespace-nowrap">Đến ngày:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setActiveDatePreset('custom');
                }}
                className="bg-white px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer min-w-0 w-full sm:w-auto"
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
                className="text-[11px] text-rose-600 hover:underline font-bold cursor-pointer whitespace-nowrap px-1"
                title="Xóa lọc ngày"
              >
                Đặt lại
              </button>
            )}
          </div>

          {/* Quick Date Presets on same row */}
          <div
            className={
              isEnterprise
                ? 'flex flex-wrap items-center gap-1 p-1 bg-[#F2F2F7] rounded-lg'
                : 'flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl'
            }
          >
            {[
              { id: 'all', label: 'Tất cả' },
              { id: 'today', label: 'Hôm nay' },
              { id: 'yesterday', label: 'Hôm qua' },
              { id: '7days', label: '7 ngày qua' },
              { id: '30days', label: '30 ngày qua' },
              { id: 'this_month', label: 'Tháng này' },
              { id: 'last_month', label: 'Tháng trước' },
              { id: 'this_year', label: 'Năm nay' },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.id)}
                className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer whitespace-nowrap ${
                  isEnterprise
                    ? activeDatePreset === preset.id
                      ? 'bg-[#007AFF] text-white font-semibold shadow-2xs'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-white/70 font-medium'
                    : activeDatePreset === preset.id
                    ? 'bg-blue-600 text-white shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 font-semibold'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Row 3: 4 Ô thống kê theo Từ ngày - Đến ngày */}
        <div
          className={`pt-3 border-t space-y-2 ${
            isEnterprise ? 'border-[#E5E5EA]' : 'border-slate-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-600">
              Thống kê theo khoảng thời gian:{' '}
              <span className={isEnterprise ? 'text-[#007AFF] font-bold' : 'text-blue-700 font-bold'}>
                {startDate && endDate
                  ? `${formatDate(startDate)} → ${formatDate(endDate)}`
                  : startDate
                  ? `Từ ${formatDate(startDate)}`
                  : endDate
                  ? `Đến ${formatDate(endDate)}`
                  : 'Tất cả thời gian'}
              </span>
            </span>
            <span className="text-[11px] text-slate-400">
              (Không tính đơn đã hủy)
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {/* 1. Tổng số đơn hàng */}
            <div
              className={`px-3.5 py-2.5 border transition-colors ${
                isEnterprise
                  ? 'rounded-lg bg-[#F5F9FF] border-[#D0E2FF]'
                  : 'rounded-xl bg-blue-50/75 border-blue-200/90 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-blue-700 uppercase tracking-wide truncate">
                  Tổng số đơn hàng
                </span>
                <div className="p-1.5 rounded-lg bg-blue-100/80 text-blue-700 shrink-0">
                  <Receipt className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-blue-950 tabular-nums leading-tight">
                {formatNumber(kpiStats.orderCount)} <span className="text-xs font-semibold text-blue-700">đơn</span>
              </div>
            </div>

            {/* 2. Tổng tiền thanh toán */}
            <div
              className={`px-3.5 py-2.5 border transition-colors ${
                isEnterprise
                  ? 'rounded-lg bg-[#F2FBF5] border-[#C6EBD2]'
                  : 'rounded-xl bg-emerald-50/75 border-emerald-200/90 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wide truncate">
                  Tổng tiền thanh toán
                </span>
                <div className="p-1.5 rounded-lg bg-emerald-100/80 text-emerald-700 shrink-0">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-emerald-950 font-mono tabular-nums leading-tight truncate" title={formatCurrency(kpiStats.totalPaymentSum)}>
                {formatCurrency(kpiStats.totalPaymentSum)}
              </div>
            </div>

            {/* 3. Tổng thuế GTGT */}
            <div
              className={`px-3.5 py-2.5 border transition-colors ${
                isEnterprise
                  ? 'rounded-lg bg-[#FFFBEB] border-[#FDE68A]'
                  : 'rounded-xl bg-amber-50/75 border-amber-200/90 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wide truncate">
                  Tổng thuế GTGT
                </span>
                <div className="p-1.5 rounded-lg bg-amber-100/90 text-amber-800 shrink-0">
                  <Percent className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-amber-950 font-mono tabular-nums leading-tight truncate" title={formatCurrency(kpiStats.totalVatSum)}>
                {formatCurrency(kpiStats.totalVatSum)}
              </div>
            </div>

            {/* 4. Tổng Giá trị trước thuế */}
            <div
              className={`px-3.5 py-2.5 border transition-colors ${
                isEnterprise
                  ? 'rounded-lg bg-[#F5F7FF] border-[#D8DDFD]'
                  : 'rounded-xl bg-indigo-50/75 border-indigo-200/90 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-indigo-700 uppercase tracking-wide truncate">
                  Tổng Giá trị trước thuế
                </span>
                <div className="p-1.5 rounded-lg bg-indigo-100/80 text-indigo-700 shrink-0">
                  <Calculator className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-indigo-950 font-mono tabular-nums leading-tight truncate" title={formatCurrency(kpiStats.totalPreTaxSum)}>
                {formatCurrency(kpiStats.totalPreTaxSum)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Helper Guideline Box */}
      <div
        className={
          isEnterprise
            ? 'p-3.5 bg-white border border-[#E5E5EA] rounded-xl text-xs text-[#6E6E73] flex items-start gap-2'
            : 'p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2'
        }
      >
        <Info className={`w-4 h-4 shrink-0 mt-0.5 ${isEnterprise ? 'text-[#007AFF]' : 'text-blue-700'}`} />
        <span>
          <strong className={isEnterprise ? 'text-[#1D1D1F]' : ''}>Ghi chú kế toán:</strong> Đang xem chi tiết đơn hàng{' '}
          {startDate && endDate ? (
            <span className={`font-bold underline ${isEnterprise ? 'text-[#0F172A]' : 'text-blue-800'}`}>từ ngày {formatDate(startDate)} đến ngày {formatDate(endDate)}</span>
          ) : startDate ? (
            <span className={`font-bold underline ${isEnterprise ? 'text-[#0F172A]' : 'text-blue-800'}`}>từ ngày {formatDate(startDate)} trở đi</span>
          ) : endDate ? (
            <span className={`font-bold underline ${isEnterprise ? 'text-[#0F172A]' : 'text-blue-800'}`}>đến ngày {formatDate(endDate)}</span>
          ) : (
            <span className={`font-bold ${isEnterprise ? 'text-[#0F172A]' : 'text-blue-800'}`}>toàn bộ các ngày</span>
          )}
          . Các thông tin tổng quan đơn hàng (Mã KH, Tên KH, MST, CCCD, Địa chỉ, Tổng thành tiền, Tổng tiền thanh toán...) chỉ hiển thị tại dòng đầu tiên của mỗi đơn hàng.
        </span>
      </div>

      {/* Duplicate Order Code Alert Banner */}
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
            onClick={() => setFilterDuplicateCode((prev) => !prev)}
            className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
          >
            {filterDuplicateCode ? 'Xem toàn bộ chi tiết' : 'Lọc chỉ xem đơn trùng mã'}
          </button>
        </div>
      )}

      {/* Negative Stock Red Alert Banner */}
      {orderNegativeStockMap.size > 0 && (
        <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-start sm:items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong>
                Cảnh báo đỏ âm kho (đến ngày {formatDate(negativeStockCutoffYmd)}):
              </strong>{' '}
              Phát hiện <strong>{negativeStockFlaggedItemCount}</strong> dòng mặt hàng thuộc{' '}
              <strong>{orderNegativeStockMap.size}</strong> đơn hàng có tồn kho hiện tại bị âm. Vui lòng kiểm tra lại số lượng xuất bán hoặc phiếu nhập kho.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFilterNegativeStock((prev) => !prev)}
            className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
          >
            {filterNegativeStock ? 'Xem toàn bộ chi tiết' : 'Lọc chỉ xem dòng âm kho'}
          </button>
        </div>
      )}

      {/* Price Variance Alert Banner */}
      {settings?.enableSalePriceVarianceAlert && orderPriceVarianceMap.size > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-start sm:items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong>
                Cảnh báo biến động giá bán lớn (&gt; ±{settings.salePriceVarianceThresholdPercent ?? 20}% | Áp dụng {formatPriceVarianceWindowLabel(getNormalizedPriceVarianceConfig(settings))}):
              </strong>{' '}
              Phát hiện <strong>{priceVarianceFlaggedItemCount}</strong> dòng mặt hàng thuộc <strong>{orderPriceVarianceMap.size}</strong> đơn hàng có đơn giá lệch đáng kể. Vui lòng kiểm tra lại cột Đơn giá bán sau thuế.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFilterPriceVariance((prev) => !prev)}
            className="shrink-0 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
          >
            {filterPriceVariance ? 'Xem toàn bộ chi tiết' : 'Lọc chỉ xem dòng cảnh báo giá'}
          </button>
        </div>
      )}

      {/* Main Table */}
      <div
        className={
          isEnterprise
            ? 'bg-white rounded-xl border border-[#E2E8F0] overflow-hidden'
            : 'bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden'
        }
      >
        <div className="overflow-x-auto overflow-y-auto max-h-[72vh] table-scrollbar">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800 font-bold text-xs border-b-2 border-slate-300 shadow-2xs">
              <tr>
                <th className="p-3 w-12 text-center sticky left-0 z-30 bg-slate-100">STT</th>
                <th
                  onClick={() => handleSort('orderCode')}
                  className="p-3 min-w-[140px] text-left sticky left-12 z-30 bg-slate-100 hover:bg-slate-200 cursor-pointer select-none transition-colors group"
                  title="Bấm để sắp xếp theo Mã đơn"
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Mã đơn</span>
                    {sortField === 'orderCode' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                    )}
                  </div>
                </th>
                {isColVisible('orderDate') && (
                  <th
                    onClick={() => handleSort('orderDate')}
                    className="p-3 min-w-[110px] text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                    title="Bấm để sắp xếp theo Ngày tháng"
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Ngày tháng</span>
                      {sortField === 'orderDate' ? (
                        sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                      )}
                    </div>
                  </th>
                )}
                {isColVisible('customerCode') && <th className="p-3 min-w-[110px] text-left">Mã khách hàng</th>}
                {isColVisible('customerName') && <th className="p-3 min-w-[200px] text-left">Tên khách hàng</th>}
                {isColVisible('customerTaxCode') && <th className="p-3 min-w-[110px] text-left">MST</th>}
                {isColVisible('customerIdCard') && <th className="p-3 min-w-[110px] text-left">CCCD</th>}
                {isColVisible('customerAddress') && <th className="p-3 min-w-[210px] text-left">Địa chỉ</th>}
                {isColVisible('productCode') && <th className="p-3 min-w-[110px] text-left">Mã HH</th>}
                {isColVisible('productName') && <th className="p-3 min-w-[210px] text-left">Tên HH</th>}
                {isColVisible('saleUnit') && <th className="p-3 min-w-[85px] text-center">ĐVT_Bán</th>}
                {isColVisible('quantity') && <th className="p-3 min-w-[95px] text-right">Số lượng</th>}
                {isColVisible('preTaxPrice') && <th className="p-3 min-w-[135px] text-right">Đơn giá bán trước thuế</th>}
                {isColVisible('itemSubtotal') && <th className="p-3 min-w-[130px] text-right">Thành tiền từng mặt hàng</th>}
                {isColVisible('itemDiscount') && <th className="p-3 min-w-[130px] text-right">Chiết khấu từng mặt hàng</th>}
                {isColVisible('itemVatRate') && <th className="p-3 min-w-[100px] text-center">Thuế suất GTGT</th>}
                {isColVisible('itemVatAmount') && <th className="p-3 min-w-[120px] text-right">Thuế GTGT từng mặt hàng</th>}
                {isColVisible('itemTotalAmount') && <th className="p-3 min-w-[130px] text-right">Tổng TT từng mặt hàng</th>}
                {isColVisible('orderTotalPreTax') && (
                  <th className="p-3 min-w-[135px] text-right font-bold text-slate-900 bg-slate-200/70">
                    Tổng thành tiền
                  </th>
                )}
                {isColVisible('orderDiscount') && <th className="p-3 min-w-[135px] text-right">Chiết khấu giảm giá tổng đơn</th>}
                {isColVisible('orderTotalVat') && (
                  <th className="p-3 min-w-[125px] text-right font-bold text-amber-950 bg-amber-100/70">
                    Tổng thuế GTGT
                  </th>
                )}
                {isColVisible('orderTotalPayment') && (
                  <th className="p-3 min-w-[145px] text-right font-bold text-blue-950 bg-blue-100/80">
                    Tổng tiền thanh toán
                  </th>
                )}
                {isColVisible('postTaxPrice') && (
                  <th className="p-3 min-w-[155px] text-right bg-amber-100/60 border-x border-amber-200 text-amber-950">
                    Đơn giá bán sau thuế
                  </th>
                )}
                {isColVisible('paymentMethod') && <th className="p-3 min-w-[140px] text-center">Phương thức thanh toán</th>}
                {isColVisible('subtotalByVat') && (
                  <th className="p-3 min-w-[185px] text-right font-bold text-sky-950 bg-sky-100/70">
                    Tổng thành tiền theo từng thuế suất
                  </th>
                )}
                {isColVisible('vatByVat') && (
                  <th className="p-3 min-w-[175px] text-right font-bold text-amber-950 bg-amber-100/50">
                    Tổng thuế theo từng thuế suất
                  </th>
                )}
                {isColVisible('actions') && <th className="p-3 w-20 text-center">Thao tác</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {flattenedRows.length === 0 ? (
                <tr>
                  <td colSpan={visibleColCount} className="p-12 text-center text-slate-400">
                    Không tìm thấy dữ liệu mặt hàng nào phù hợp với bộ lọc.
                  </td>
                </tr>
              ) : (
                flattenedRows.map((row, idx) => {
                  const { order, item, itemIndex, isFirstRow } = row;
                  const rowKey = `${order.id}_${item.id}`;
                  const isEditing = editingKey === rowKey;

                  // Post-tax unit price
                  const currentPostTaxPrice =
                    item.postTaxPrice ||
                    Number((item.preTaxPrice * (1 + (item.vatRate || 0) / 100)).toFixed(2));

                  // Apply visual border separating different orders
                  const orderBorderClass = isFirstRow && idx > 0 ? 'border-t-2 border-slate-300' : '';

                  const isCancelled = order.deliveryStatus === 'cancelled';
                  const isUndeliverable = order.deliveryStatus === 'undeliverable';
                  const normalizedCode = String(order.orderCode || '').trim().toUpperCase();
                  const isDupOrderCode = Boolean(normalizedCode && duplicateOrderCodes.has(normalizedCode));
                  const itemVariance = settings?.enableSalePriceVarianceAlert
                    ? orderPriceVarianceMap.get(order.id)?.itemResults.get(item.id || `idx_${itemIndex}`)
                    : undefined;
                  const hasItemPriceWarning = Boolean(itemVariance?.hasWarning);
                  const orderNegSummary = orderNegativeStockMap.get(order.id);
                  const itemNegInfo = orderNegSummary?.itemResults.get(item.id || `idx_${itemIndex}`);
                  const hasItemNegativeStock = Boolean(itemNegInfo?.isNegativeStock);

                  return (
                    <tr
                      key={row.rowId}
                      className={`transition-colors ${orderBorderClass} ${
                        isUndeliverable
                          ? 'bg-yellow-50/90 hover:bg-yellow-100/80 border-l-4 border-l-yellow-500'
                          : isCancelled
                          ? 'bg-slate-50/80 opacity-75 border-l-4 border-l-rose-400 hover:bg-slate-100/80'
                          : isDupOrderCode || hasItemNegativeStock
                          ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-600'
                          : hasItemPriceWarning
                          ? 'bg-amber-50/75 hover:bg-amber-100/70 border-l-4 border-l-amber-500'
                          : isFirstRow
                          ? 'bg-white hover:bg-blue-50/40'
                          : 'bg-slate-50/20 hover:bg-blue-50/40'
                      }`}
                    >
                      {/* STT */}
                      <td className="p-3 text-center text-slate-400 font-mono sticky left-0 bg-inherit z-10">
                        {idx + 1}
                      </td>

                      {/* 1. Mã đơn */}
                      <td className="p-3 font-mono font-bold text-blue-700 sticky left-12 bg-inherit z-10 whitespace-nowrap">
                        {isFirstRow ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onViewOrder(order)}
                              className={`hover:underline cursor-pointer ${
                                isUndeliverable
                                  ? 'line-through text-yellow-800 hover:text-yellow-950'
                                  : isCancelled
                                  ? 'line-through text-slate-500 hover:text-slate-700'
                                  : isDupOrderCode || Boolean(orderNegSummary)
                                  ? 'text-rose-700 hover:text-rose-900'
                                  : 'hover:text-blue-900'
                              }`}
                              title="Bấm để xem chi tiết đơn hàng"
                            >
                              {order.orderCode}
                            </button>
                            {isDupOrderCode && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold shadow-2xs"
                                title={`Cảnh báo: Mã đơn "${order.orderCode}" đang bị trùng với đơn hàng khác`}
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Trùng mã đơn
                              </span>
                            )}
                            {orderNegSummary && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold shadow-2xs"
                                title={`Cảnh báo đỏ: Đơn hàng có mặt hàng bị âm kho đến ${formatDate(orderNegSummary.cutoffDate)}:\n${orderNegSummary.summaryLines.join('\n')}`}
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Âm kho ({orderNegSummary.negativeProductCount} món)
                              </span>
                            )}
                            {isUndeliverable && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-200 text-yellow-950 border border-yellow-400 font-bold shadow-2xs">
                                KHÔNG GIAO ĐƯỢC
                              </span>
                            )}
                            {isCancelled && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold shadow-2xs">
                                ĐÃ HỦY
                              </span>
                            )}
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-normal">
                              {order.items.length} món
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`font-normal ${
                              isUndeliverable
                                ? 'line-through text-yellow-700/70'
                                : isCancelled
                                ? 'line-through text-slate-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {order.orderCode}
                          </span>
                        )}
                      </td>

                      {/* 2. Ngày tháng */}
                      {isColVisible('orderDate') && (
                        <td className="p-3 text-slate-600 whitespace-nowrap">
                          {isFirstRow ? formatDate(order.orderDate) : <span className="text-slate-300">—</span>}
                        </td>
                      )}

                      {/* Mã khách hàng */}
                      {isColVisible('customerCode') && (
                        <td className="p-3 font-mono whitespace-nowrap">
                          {isFirstRow ? (
                            <span className="font-bold text-slate-800">
                              {order.customerCode || '—'}
                            </span>
                          ) : (
                            <span className="text-slate-300 italic select-none">〃</span>
                          )}
                        </td>
                      )}

                      {/* 3. Tên khách hàng */}
                      {isColVisible('customerName') && (
                        <td className="p-3">
                          {isFirstRow ? (
                            <div className="font-semibold text-slate-900 leading-snug">
                              {order.customerName}
                            </div>
                          ) : (
                            <span className="text-slate-300 italic select-none">〃</span>
                          )}
                        </td>
                      )}

                      {/* 4. MST */}
                      {isColVisible('customerTaxCode') && (
                        <td className="p-3 font-mono">
                          {isFirstRow ? (
                            <span className="text-slate-700 font-medium">
                              {order.customerTaxCode || '—'}
                            </span>
                          ) : (
                            <span className="text-slate-300 italic select-none">〃</span>
                          )}
                        </td>
                      )}

                      {/* 5. CCCD */}
                      {isColVisible('customerIdCard') && (
                        <td className="p-3 font-mono">
                          {isFirstRow ? (
                            <span className="text-slate-700 font-medium">
                              {order.customerIdCard || '—'}
                            </span>
                          ) : (
                            <span className="text-slate-300 italic select-none">〃</span>
                          )}
                        </td>
                      )}

                      {/* 6. Địa chỉ */}
                      {isColVisible('customerAddress') && (
                        <td className="p-3 text-slate-600">
                          {isFirstRow ? (
                            <span className="line-clamp-2" title={order.customerAddress}>
                              {order.customerAddress || '—'}
                            </span>
                          ) : (
                            <span className="text-slate-300 italic select-none">〃</span>
                          )}
                        </td>
                      )}

                      {/* 7. Mã HH */}
                      {isColVisible('productCode') && (
                        <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">
                          {item.productCode}
                        </td>
                      )}

                      {/* 8. Tên HH */}
                      {isColVisible('productName') && (
                        <td className="p-3 font-medium text-slate-900">
                          <div>{item.productName}</div>
                          <div className="flex flex-wrap items-center gap-1">
                            {hasItemNegativeStock && itemNegInfo && (
                              <span
                                className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px] shadow-2xs"
                                title={itemNegInfo.summaryText}
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Âm kho hiện tại: {itemNegInfo.formattedInStock}
                                {item.saleUnit ? ` ${item.saleUnit}` : ''}
                              </span>
                            )}
                            {hasItemPriceWarning && itemVariance && (
                              <span
                                className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px]"
                                title={itemVariance.summaryText}
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                Cảnh báo giá (±{itemVariance.maxAbsDiffPercent.toFixed(1)}%)
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {/* 9. ĐVT_Bán */}
                      {isColVisible('saleUnit') && (
                        <td className="p-3 text-center">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                            {item.saleUnit}
                          </span>
                        </td>
                      )}

                      {/* 10. Số lượng */}
                      {isColVisible('quantity') && (
                        <td className={`p-3 text-right font-bold ${hasItemNegativeStock ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatQuantity(item.quantity, quantityDecimals)}
                        </td>
                      )}

                      {/* 11. Đơn giá bán trước thuế */}
                      {isColVisible('preTaxPrice') && (
                        <td className="p-3 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {formatNumber(item.preTaxPrice, 2)} ₫
                        </td>
                      )}

                      {/* 12. Thành tiền từng mặt hàng */}
                      {isColVisible('itemSubtotal') && (
                        <td className="p-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrency(item.subtotal)}
                        </td>
                      )}

                      {/* 13. Chiết khấu giảm giá từng mặt hàng */}
                      {isColVisible('itemDiscount') && (
                        <td className="p-3 text-right font-mono whitespace-nowrap">
                          {item.itemDiscount && item.itemDiscount > 0 ? (
                            <span className="text-amber-700 font-semibold">
                              -{formatCurrency(item.itemDiscount)}
                            </span>
                          ) : (
                            <span className="text-slate-400">0 ₫</span>
                          )}
                        </td>
                      )}

                      {/* 14. Thuế suất GTGT từng mặt hàng */}
                      {isColVisible('itemVatRate') && (
                        <td className="p-3 text-center font-mono">
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                            {item.vatRate || 0}%
                          </span>
                        </td>
                      )}

                      {/* 15. Thuế GTGT từng mặt hàng */}
                      {isColVisible('itemVatAmount') && (
                        <td className="p-3 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatCurrency(item.vatAmount)}
                        </td>
                      )}

                      {/* 16. Tổng TT từng mặt hàng */}
                      {isColVisible('itemTotalAmount') && (
                        <td className="p-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(item.totalAmount)}
                        </td>
                      )}

                      {/* Tổng thành tiền đơn hàng */}
                      {isColVisible('orderTotalPreTax') && (
                        <td className="p-3 text-right font-mono font-bold text-slate-900 bg-slate-100/50 whitespace-nowrap">
                          {isFirstRow ? (
                            <span className={isUndeliverable ? 'line-through text-yellow-800' : isCancelled ? 'line-through text-slate-400' : ''}>
                              {formatCurrency(order.totalPreTax || order.items.reduce((s, it) => s + (it.subtotal || 0), 0))}
                            </span>
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Chiết khấu giảm giá tổng đơn hàng */}
                      {isColVisible('orderDiscount') && (
                        <td className="p-3 text-right font-mono whitespace-nowrap">
                          {isFirstRow ? (
                            order.orderDiscount > 0 ? (
                              <span className={`font-bold ${isUndeliverable ? 'line-through text-yellow-800' : isCancelled ? 'line-through text-slate-400' : 'text-amber-700'}`}>
                                -{formatCurrency(order.orderDiscount)}
                              </span>
                            ) : (
                              <span className="text-slate-400">0 ₫</span>
                            )
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Tổng thuế GTGT */}
                      {isColVisible('orderTotalVat') && (
                        <td className="p-3 text-right font-mono bg-amber-50/40 whitespace-nowrap">
                          {isFirstRow ? (
                            <span className={`font-semibold ${isUndeliverable ? 'line-through text-yellow-800' : isCancelled ? 'line-through text-slate-400' : 'text-amber-950'}`}>
                              {formatCurrency(order.totalVat)}
                            </span>
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Tổng tiền thanh toán */}
                      {isColVisible('orderTotalPayment') && (
                        <td className="p-3 text-right font-mono bg-blue-50/40 whitespace-nowrap">
                          {isFirstRow ? (
                            <span className={`font-bold ${isUndeliverable ? 'line-through text-yellow-800' : isCancelled ? 'line-through text-slate-400' : 'text-blue-950'}`}>
                              {formatCurrency(order.totalAmount)}
                            </span>
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Đơn giá bán sau thuế */}
                      {isColVisible('postTaxPrice') && (
                        <td
                          className={`p-3 text-right font-mono border-x whitespace-nowrap ${
                            hasItemPriceWarning
                              ? 'bg-amber-100/70 border-amber-300'
                              : 'bg-amber-50/40 border-amber-200'
                          }`}
                        >
                          {isEditing ? (
                            <div className="flex items-center justify-end gap-1">
                              <input
                                type="number"
                                step="0.01"
                                value={tempPostTaxPrice}
                                onChange={(e) => setTempPostTaxPrice(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSavePostTaxPrice(order, itemIndex);
                                  if (e.key === 'Escape') handleCancelEdit();
                                }}
                                className="w-28 px-2 py-1 text-right font-bold text-xs bg-white border-2 border-amber-500 rounded-lg focus:outline-hidden"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => handleSavePostTaxPrice(order, itemIndex)}
                                className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-md cursor-pointer"
                                title="Lưu đơn giá sau thuế"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelEdit}
                                className="p-1 text-rose-700 hover:bg-rose-100 rounded-md cursor-pointer"
                                title="Hủy"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : order.deliveryStatus === 'completed' && !isAdmin ? (
                            <div className="flex flex-col items-end">
                              <div
                                className="flex items-center justify-end gap-1.5 p-1 text-slate-500 cursor-not-allowed"
                                title="Đơn hàng đã hoàn thành — Chỉ tài khoản Admin mới chỉnh sửa được"
                              >
                                <span className={`font-bold ${hasItemPriceWarning ? 'text-amber-900' : 'text-slate-700'}`}>
                                  {formatNumber(currentPostTaxPrice, 2)} ₫
                                </span>
                                <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                              </div>
                              {hasItemPriceWarning && itemVariance && (
                                <div
                                  className="mt-1 inline-flex flex-col items-end gap-0.5 text-right whitespace-normal max-w-[230px]"
                                  title={itemVariance.summaryText}
                                >
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-950 border border-amber-400 font-bold text-[10px]">
                                    <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
                                    Lệch tối đa ±{itemVariance.maxAbsDiffPercent.toFixed(1)}%
                                  </span>
                                  <span className="text-[10px] font-sans text-amber-900 leading-tight">
                                    {itemVariance.deviations
                                      .slice(0, 2)
                                      .map(
                                        (d) =>
                                          `${d.label}: ${formatNumber(d.referencePrice)}đ (${d.diffPercent > 0 ? '+' : ''}${d.diffPercent.toFixed(1)}%)`
                                      )
                                      .join(' · ')}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col items-end">
                              <div
                                onClick={() => handleStartEditPostTax(order, item)}
                                className="group flex items-center justify-end gap-1.5 cursor-pointer hover:bg-amber-200/60 p-1 rounded-md transition-colors"
                                title={
                                  hasItemPriceWarning && itemVariance
                                    ? `${itemVariance.summaryText}\nBấm để sửa đơn giá bán sau thuế`
                                    : 'Bấm để sửa đơn giá bán sau thuế (đơn giá trước thuế sẽ tự động tính lại với 2 số thập phân)'
                                }
                              >
                                <span className={`font-bold ${hasItemPriceWarning ? 'text-amber-950 underline decoration-amber-500 decoration-wavy' : 'text-amber-950'}`}>
                                  {formatNumber(currentPostTaxPrice, 2)} ₫
                                </span>
                                <Edit className="w-3.5 h-3.5 text-amber-600 opacity-50 group-hover:opacity-100 transition-opacity" />
                              </div>
                              {hasItemPriceWarning && itemVariance && (
                                <div
                                  className="mt-1 inline-flex flex-col items-end gap-0.5 text-right whitespace-normal max-w-[230px]"
                                  title={itemVariance.summaryText}
                                >
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-950 border border-amber-400 font-bold text-[10px]">
                                    <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
                                    Lệch tối đa ±{itemVariance.maxAbsDiffPercent.toFixed(1)}%
                                  </span>
                                  <span className="text-[10px] font-sans text-amber-900 leading-tight">
                                    {itemVariance.deviations
                                      .slice(0, 2)
                                      .map(
                                        (d) =>
                                          `${d.label}: ${formatNumber(d.referencePrice)}đ (${d.diffPercent > 0 ? '+' : ''}${d.diffPercent.toFixed(1)}%)`
                                      )
                                      .join(' · ')}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Phương thức thanh toán */}
                      {isColVisible('paymentMethod') && (
                        <td className="p-3 text-center whitespace-nowrap">
                          {isFirstRow ? (
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                                order.paymentMethod === 'cash'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : order.paymentMethod === 'transfer'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : order.paymentMethod === 'debt_offset'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {formatPaymentMethod(order.paymentMethod)}
                            </span>
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Tổng thành tiền theo từng thuế suất */}
                      {isColVisible('subtotalByVat') && (
                        <td className="p-3 text-right font-mono bg-sky-50/30">
                          {isFirstRow ? (
                            (() => {
                              const subtotalMap = new Map<number, number>();
                              order.items.forEach((it) => {
                                const r = it.vatRate || 0;
                                subtotalMap.set(r, (subtotalMap.get(r) || 0) + (it.subtotal || 0));
                              });
                              const breakdown = Array.from(subtotalMap.entries()).sort((a, b) => a[0] - b[0]);
                              return (
                                <div className="flex flex-col items-end gap-1">
                                  {breakdown.map(([rate, amt]) => (
                                    <span
                                      key={rate}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-50 text-sky-900 border border-sky-200 font-semibold whitespace-nowrap text-xs"
                                    >
                                      <span className="text-sky-700 font-bold">Thuế {rate}%:</span>
                                      <span>{formatCurrency(amt)}</span>
                                    </span>
                                  ))}
                                </div>
                              );
                            })()
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Tổng thuế GTGT theo từng thuế suất */}
                      {isColVisible('vatByVat') && (
                        <td className="p-3 text-right font-mono bg-amber-50/30">
                          {isFirstRow ? (
                            (() => {
                              const taxMap = new Map<number, number>();
                              order.items.forEach((it) => {
                                const r = it.vatRate || 0;
                                taxMap.set(r, (taxMap.get(r) || 0) + (it.vatAmount || 0));
                              });
                              const breakdown = Array.from(taxMap.entries()).sort((a, b) => a[0] - b[0]);
                              return (
                                <div className="flex flex-col items-end gap-1">
                                  {breakdown.map(([rate, amt]) => (
                                    <span
                                      key={rate}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-semibold whitespace-nowrap text-xs"
                                    >
                                      <span className="text-amber-700 font-bold">Thuế {rate}%:</span>
                                      <span>{formatCurrency(amt)}</span>
                                    </span>
                                  ))}
                                </div>
                              );
                            })()
                          ) : (
                            <span className="text-slate-200 select-none">—</span>
                          )}
                        </td>
                      )}

                      {/* Thao tác */}
                      {isColVisible('actions') && (
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => onViewOrder(order)}
                              className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md cursor-pointer"
                              title="Xem phiếu đơn hàng"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {order.deliveryStatus === 'completed' && !isAdmin ? (
                              <span
                                className="p-1 text-amber-500 cursor-not-allowed inline-flex items-center"
                                title="Đơn hàng đã hoàn thành — Chỉ tài khoản Admin mới chỉnh sửa được"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onEditOrder(order)}
                                className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md cursor-pointer"
                                title="Chỉnh sửa toàn bộ đơn hàng"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {flattenedRows.length > 0 && (() => {
              const leadingKeys = [
                'stt',
                'orderCode',
                'orderDate',
                'customerCode',
                'customerName',
                'customerTaxCode',
                'customerIdCard',
                'customerAddress',
                'productCode',
                'productName',
                'saleUnit',
              ];
              const leadingVisibleCount = leadingKeys.filter((k) => isColVisible(k)).length;
              return (
                <tfoot className="sticky bottom-0 z-20 bg-slate-200/95 font-bold text-slate-900 border-t-2 border-slate-400 text-xs shadow-[0_-2px_8px_rgba(15,23,42,0.08)]">
                  <tr>
                    <td
                      colSpan={leadingVisibleCount}
                      className="p-3 text-right uppercase tracking-wider font-bold text-slate-800"
                    >
                      Tổng cộng ({kpiStats.orderCount} đơn, {kpiStats.rowCount} mặt hàng):
                    </td>
                    {isColVisible('quantity') && <td className="p-3"></td>}
                    {isColVisible('preTaxPrice') && <td className="p-3"></td>}
                    {isColVisible('itemSubtotal') && (
                      <td className="p-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalPreTaxSum)}
                      </td>
                    )}
                    {isColVisible('itemDiscount') && (
                      <td className="p-3 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalItemDiscountSum)}
                      </td>
                    )}
                    {isColVisible('itemVatRate') && <td className="p-3"></td>}
                    {isColVisible('itemVatAmount') && (
                      <td className="p-3 text-right font-mono font-bold text-amber-950 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalVatSum)}
                      </td>
                    )}
                    {isColVisible('itemTotalAmount') && (
                      <td className="p-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalItemAmountSum)}
                      </td>
                    )}
                    {isColVisible('orderTotalPreTax') && (
                      <td className="p-3 text-right font-mono font-bold text-slate-900 bg-slate-300/60 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalPreTaxSum)}
                      </td>
                    )}
                    {isColVisible('orderDiscount') && <td className="p-3"></td>}
                    {isColVisible('orderTotalVat') && (
                      <td className="p-3 text-right font-mono font-bold text-amber-950 bg-amber-100/80 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalVatSum)}
                      </td>
                    )}
                    {isColVisible('orderTotalPayment') && (
                      <td className="p-3 text-right font-mono font-bold text-blue-950 bg-blue-100/90 whitespace-nowrap">
                        {formatCurrency(kpiStats.totalPaymentSum)}
                      </td>
                    )}
                    {isColVisible('postTaxPrice') && <td className="p-3 bg-amber-100/50 border-x border-amber-200"></td>}
                    {isColVisible('paymentMethod') && <td className="p-3"></td>}
                    {isColVisible('subtotalByVat') && <td className="p-3 bg-sky-100/50"></td>}
                    {isColVisible('vatByVat') && <td className="p-3 bg-amber-100/40"></td>}
                    {isColVisible('actions') && <td className="p-3"></td>}
                  </tr>
                </tfoot>
              );
            })()}
          </table>
        </div>
      </div>
    </div>
  );
};
