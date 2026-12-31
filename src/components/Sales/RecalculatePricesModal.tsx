import React, { useState, useMemo, useEffect } from 'react';
import { Order, Product, PurchaseBill, AppSettings, AppUser } from '../../types';
import { calculateSuggestedPrices } from '../../services/fifo';
import { formatCurrency, formatDate, formatQuantity, getQuantityDecimals } from '../../utils/formatters';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Filter,
  Layers,
  List,
  Package,
  Search,
  X,
} from 'lucide-react';

interface RecalculatePricesModalProps {
  orders: Order[];
  selectedOrderIds: string[];
  products: Product[];
  purchases: PurchaseBill[];
  settings: AppSettings;
  currentUser?: AppUser;
  isOpen: boolean;
  onClose: () => void;
  onApplyRecalculation: (updatedOrders: Order[]) => void;
}

interface RecalculatedItemDiff {
  productCode: string;
  productName: string;
  category: string;
  quantity: number;
  saleUnit: string;
  vatRate: number;
  oldPreTaxPrice: number;
  newPreTaxPrice: number;
  oldPostTaxPrice: number;
  newPostTaxPrice: number;
  oldTotalAmount: number;
  newTotalAmount: number;
  priceDiff: number;
  totalDiff: number;
  isMatched: boolean;
  isChanged: boolean;
}

interface RecalculatedOrderPreview {
  originalOrder: Order;
  updatedOrder: Order;
  matchedItemDiffs: RecalculatedItemDiff[];
  totalDiff: number;
  hasAnyPriceChange: boolean;
}

interface ProductPriceSummaryRow {
  productCode: string;
  productName: string;
  category: string;
  saleUnit: string;
  orderCount: number;
  totalQty: number;
  minOldPostTax: number;
  maxOldPostTax: number;
  minNewPostTax: number;
  maxNewPostTax: number;
  minOldPreTax: number;
  maxOldPreTax: number;
  minNewPreTax: number;
  maxNewPreTax: number;
  totalAmountDiff: number;
  hasChange: boolean;
}

const normCode = (code?: string): string => String(code || '').trim().toUpperCase();

export const RecalculatePricesModal: React.FC<RecalculatePricesModalProps> = ({
  orders,
  selectedOrderIds,
  products,
  purchases,
  settings,
  currentUser,
  isOpen,
  onClose,
  onApplyRecalculation,
}) => {
  const [filterMode, setFilterMode] = useState<'selected' | 'dates'>(
    selectedOrderIds.length > 0 ? 'selected' : 'dates'
  );
  const [startDate, setStartDate] = useState<string>(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  // Category & product code filters
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedProductCodes, setSelectedProductCodes] = useState<string[]>([]);
  const [productSearchTerm, setProductSearchTerm] = useState<string>('');
  const [previewTab, setPreviewTab] = useState<'orders' | 'products'>('orders');
  const [onlyShowChanged, setOnlyShowChanged] = useState<boolean>(false);
  const [hasConfirmed, setHasConfirmed] = useState(false);

  const qtyDecimals = getQuantityDecimals(settings);

  // Reset confirmation whenever filter criteria change
  useEffect(() => {
    setHasConfirmed(false);
  }, [filterMode, startDate, endDate, selectedCategory, selectedProductCodes]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      const k = normCode(p.code);
      if (k) map.set(k, p);
    });
    return map;
  }, [products]);

  // Unique categories sorted alphabetically
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      const cat = String(p.category || '').trim();
      if (cat) set.add(cat);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [products]);

  // Products available for picker based on selected category & search text
  const availableProducts = useMemo(() => {
    const q = productSearchTerm.trim().toLowerCase();
    return products
      .filter((p) => {
        if (selectedCategory !== 'all' && String(p.category || '').trim() !== selectedCategory) {
          return false;
        }
        if (!q) return true;
        return (
          String(p.code || '').toLowerCase().includes(q) ||
          String(p.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'vi'));
  }, [products, selectedCategory, productSearchTerm]);

  // Base orders filtered by scope (selected orders or date range)
  const baseOrders = useMemo(() => {
    if (filterMode === 'selected') {
      return orders.filter((o) => selectedOrderIds.includes(o.id));
    }
    return orders.filter((o) => o.orderDate >= startDate && o.orderDate <= endDate);
  }, [orders, filterMode, selectedOrderIds, startDate, endDate]);

  const hasProductFilter = selectedCategory !== 'all' || selectedProductCodes.length > 0;
  const selectedCodeSet = useMemo(
    () => new Set(selectedProductCodes.map((c) => normCode(c))),
    [selectedProductCodes]
  );

  // Check if an order item matches the selected category & product code filter
  const isItemInFilter = (productCode: string): boolean => {
    const codeKey = normCode(productCode);
    if (selectedCodeSet.size > 0) {
      return selectedCodeSet.has(codeKey);
    }
    if (selectedCategory !== 'all') {
      const prod = productMap.get(codeKey);
      return Boolean(prod && String(prod.category || '').trim() === selectedCategory);
    }
    return true;
  };

  // Toggle a single product code checkbox
  const handleToggleProductCode = (code: string) => {
    const key = normCode(code);
    setSelectedProductCodes((prev) =>
      prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key]
    );
  };

  const handleCategoryChange = (nextCategory: string) => {
    setSelectedCategory(nextCategory);
    if (nextCategory !== 'all') {
      setSelectedProductCodes((prev) =>
        prev.filter((code) => {
          const prod = productMap.get(code);
          return prod && String(prod.category || '').trim() === nextCategory;
        })
      );
    }
  };

  // Compute recalculated previews strictly scoped to related orders & matching items
  const orderPreviews = useMemo<RecalculatedOrderPreview[]>(() => {
    const decimals = settings.salePriceDecimals ?? 2;
    const factor = Math.pow(10, Math.max(0, decimals));

    const results: RecalculatedOrderPreview[] = [];

    for (const ord of baseOrders) {
      const ordItems = Array.isArray(ord.items) ? ord.items : [];
      const hasMatchingItem = ordItems.some((it) => isItemInFilter(it.productCode));
      if (!hasMatchingItem) continue;

      let updatedTotalPreTax = 0;
      let updatedTotalVat = 0;
      let updatedItemDiscountTotal = 0;
      const matchedItemDiffs: RecalculatedItemDiff[] = [];

      const newItems = ordItems.map((item) => {
        const codeKey = normCode(item.productCode);
        const prod = productMap.get(codeKey);
        const vatRate = item.vatRate ?? 10;
        const oldPreTaxPrice = Number(item.preTaxPrice) || 0;
        const oldPostTaxPrice =
          Number(item.postTaxPrice) ||
          Number((oldPreTaxPrice * (1 + vatRate / 100)).toFixed(decimals));
        const oldTotalAmount = Number(item.totalAmount) || 0;

        const matched = isItemInFilter(item.productCode);
        let newPreTaxPrice = oldPreTaxPrice;
        let newPostTaxPrice = oldPostTaxPrice;

        if (matched && prod) {
          const sp = calculateSuggestedPrices(
            prod,
            ord.orderDate,
            products,
            purchases,
            orders,
            settings.postTaxSalePriceDecimals ?? -2,
            decimals,
            ord.id
          );
          if (sp.priceByMargin > 0) {
            newPostTaxPrice = sp.priceByMargin;
            newPreTaxPrice = Number((sp.priceByMargin / (1 + vatRate / 100)).toFixed(decimals));
          } else if (sp.hasDefaultPrice) {
            newPostTaxPrice = sp.defaultPrice;
            newPreTaxPrice = Number((sp.defaultPrice / (1 + vatRate / 100)).toFixed(decimals));
          } else if (sp.hasInputCost && sp.maxCostPerSaleUnit === 0) {
            newPostTaxPrice = 0;
            newPreTaxPrice = 0;
          }
        }

        const newSubtotal = matched ? item.quantity * newPreTaxPrice : item.subtotal ?? item.quantity * oldPreTaxPrice;
        const netAfterItemDiscount = Math.max(0, newSubtotal - (item.itemDiscount || 0));
        const vatAmount = matched
          ? Math.round(((netAfterItemDiscount * vatRate) / 100) * factor) / factor
          : item.vatAmount ?? Math.round(((netAfterItemDiscount * vatRate) / 100) * factor) / factor;
        const totalAmount = matched ? netAfterItemDiscount + vatAmount : oldTotalAmount;

        updatedTotalPreTax += newSubtotal;
        updatedItemDiscountTotal += item.itemDiscount || 0;
        updatedTotalVat += vatAmount;

        if (matched) {
          const priceDiff = newPostTaxPrice - oldPostTaxPrice;
          const totalDiff = totalAmount - oldTotalAmount;
          const isChanged =
            Math.abs(newPostTaxPrice - oldPostTaxPrice) > 0.0001 ||
            Math.abs(newPreTaxPrice - oldPreTaxPrice) > 0.0001;
          matchedItemDiffs.push({
            productCode: item.productCode,
            productName: item.productName || prod?.name || item.productCode,
            category: prod?.category || 'Chưa phân loại',
            quantity: item.quantity,
            saleUnit: item.saleUnit || prod?.saleUnit || 'Cái',
            vatRate,
            oldPreTaxPrice,
            newPreTaxPrice,
            oldPostTaxPrice,
            newPostTaxPrice,
            oldTotalAmount,
            newTotalAmount: totalAmount,
            priceDiff,
            totalDiff,
            isMatched: true,
            isChanged,
          });
        }

        if (!matched) {
          return item;
        }

        return {
          ...item,
          preTaxPrice: newPreTaxPrice,
          postTaxPrice: newPostTaxPrice,
          subtotal: newSubtotal,
          vatAmount,
          totalAmount,
        };
      });

      const orderDiscount = ord.orderDiscount || 0;
      const netPreTaxOrder = Math.max(0, updatedTotalPreTax - updatedItemDiscountTotal - orderDiscount);
      const finalTotalAmount = netPreTaxOrder + updatedTotalVat;
      const isInactive = ord.deliveryStatus === 'cancelled' || ord.deliveryStatus === 'undeliverable';
      const newDebt = isInactive ? 0 : Math.max(0, finalTotalAmount - ord.paidAmount);
      const hasAnyPriceChange = matchedItemDiffs.some((d) => d.isChanged);

      results.push({
        originalOrder: ord,
        updatedOrder: {
          ...ord,
          items: newItems,
          totalPreTax: updatedTotalPreTax,
          itemDiscountTotal: updatedItemDiscountTotal,
          totalVat: updatedTotalVat,
          totalAmount: finalTotalAmount,
          debtAmount: newDebt,
          updatedAt: new Date().toISOString(),
        },
        matchedItemDiffs,
        totalDiff: finalTotalAmount - ord.totalAmount,
        hasAnyPriceChange,
      });
    }

    return results;
  }, [
    baseOrders,
    selectedCategory,
    selectedCodeSet,
    productMap,
    products,
    purchases,
    orders,
    settings.salePriceDecimals,
    settings.postTaxSalePriceDecimals,
  ]);

  // Product-level summary showing before & after unit prices per product code
  const productSummaryRows = useMemo<ProductPriceSummaryRow[]>(() => {
    const map = new Map<
      string,
      ProductPriceSummaryRow & { orderIds: Set<string> }
    >();

    for (const preview of orderPreviews) {
      for (const diff of preview.matchedItemDiffs) {
        const key = normCode(diff.productCode);
        const existing = map.get(key);
        if (!existing) {
          map.set(key, {
            productCode: diff.productCode,
            productName: diff.productName,
            category: diff.category,
            saleUnit: diff.saleUnit,
            orderCount: 1,
            totalQty: diff.quantity,
            minOldPostTax: diff.oldPostTaxPrice,
            maxOldPostTax: diff.oldPostTaxPrice,
            minNewPostTax: diff.newPostTaxPrice,
            maxNewPostTax: diff.newPostTaxPrice,
            minOldPreTax: diff.oldPreTaxPrice,
            maxOldPreTax: diff.oldPreTaxPrice,
            minNewPreTax: diff.newPreTaxPrice,
            maxNewPreTax: diff.newPreTaxPrice,
            totalAmountDiff: diff.totalDiff,
            hasChange: diff.isChanged,
            orderIds: new Set([preview.originalOrder.id]),
          });
        } else {
          if (!existing.orderIds.has(preview.originalOrder.id)) {
            existing.orderIds.add(preview.originalOrder.id);
            existing.orderCount += 1;
          }
          existing.totalQty += diff.quantity;
          existing.minOldPostTax = Math.min(existing.minOldPostTax, diff.oldPostTaxPrice);
          existing.maxOldPostTax = Math.max(existing.maxOldPostTax, diff.oldPostTaxPrice);
          existing.minNewPostTax = Math.min(existing.minNewPostTax, diff.newPostTaxPrice);
          existing.maxNewPostTax = Math.max(existing.maxNewPostTax, diff.newPostTaxPrice);
          existing.minOldPreTax = Math.min(existing.minOldPreTax, diff.oldPreTaxPrice);
          existing.maxOldPreTax = Math.max(existing.maxOldPreTax, diff.oldPreTaxPrice);
          existing.minNewPreTax = Math.min(existing.minNewPreTax, diff.newPreTaxPrice);
          existing.maxNewPreTax = Math.max(existing.maxNewPreTax, diff.newPreTaxPrice);
          existing.totalAmountDiff += diff.totalDiff;
          if (diff.isChanged) existing.hasChange = true;
        }
      }
    }

    return Array.from(map.values())
      .map(({ orderIds: _orderIds, ...rest }) => rest)
      .sort((a, b) => {
        if (a.hasChange !== b.hasChange) return a.hasChange ? -1 : 1;
        return a.productCode.localeCompare(b.productCode, 'vi');
      });
  }, [orderPreviews]);

  const changedOrderPreviews = useMemo(
    () => orderPreviews.filter((p) => p.hasAnyPriceChange),
    [orderPreviews]
  );

  const displayedOrderPreviews = onlyShowChanged ? changedOrderPreviews : orderPreviews;
  const displayedProductSummaries = onlyShowChanged
    ? productSummaryRows.filter((r) => r.hasChange)
    : productSummaryRows;

  const totalMatchedItemCount = orderPreviews.reduce(
    (sum, p) => sum + p.matchedItemDiffs.length,
    0
  );
  const netTotalDiff = orderPreviews.reduce((sum, p) => sum + p.totalDiff, 0);

  if (!isOpen || currentUser?.role === 'salesperson') return null;

  const formatRange = (min: number, max: number) =>
    Math.abs(max - min) < 0.01
      ? formatCurrency(min)
      : `${formatCurrency(min)} – ${formatCurrency(max)}`;

  const handleApply = () => {
    if (!hasConfirmed || currentUser?.role === 'salesperson') return;
    const toApply = changedOrderPreviews.length > 0
      ? changedOrderPreviews.map((p) => p.updatedOrder)
      : orderPreviews.map((p) => p.updatedOrder);
    onApplyRecalculation(toApply);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/80 backdrop-blur-xs">
      <div className="relative w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-amber-600 to-orange-600 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-white/20">
              <Calculator className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                Tùy chỉnh tính giá bán theo Giá vốn cao nhất & Tỷ suất lợi nhuận
              </h2>
              <p className="text-amber-100 text-xs">
                Quy tắc: Giá vốn cao nhất của lô còn hiệu lực x (1 + Tỷ suất lợi nhuận %) · Chọn nhóm/loại hoặc mã HH để chỉ chỉnh đúng mặt hàng liên quan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-amber-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter controls */}
        <div className="p-4 sm:p-5 space-y-3 border-b border-slate-200 bg-slate-50 shrink-0">
          {/* Order scope */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Phạm vi đơn hàng:
            </span>
            <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer">
              <input
                type="radio"
                name="filterMode"
                value="selected"
                checked={filterMode === 'selected'}
                onChange={() => setFilterMode('selected')}
                className="text-amber-600 focus:ring-amber-500"
              />
              <span>Theo đơn đã chọn ({selectedOrderIds.length} đơn)</span>
            </label>
            <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer">
              <input
                type="radio"
                name="filterMode"
                value="dates"
                checked={filterMode === 'dates'}
                onChange={() => setFilterMode('dates')}
                className="text-amber-600 focus:ring-amber-500"
              />
              <span>Theo khoảng ngày</span>
            </label>

            {filterMode === 'dates' && (
              <div className="flex flex-wrap items-center gap-2 ml-0 sm:ml-2">
                <span className="text-xs text-slate-600 font-medium">Từ:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs sm:text-sm bg-white"
                />
                <span className="text-xs text-slate-600 font-medium">Đến:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs sm:text-sm bg-white"
                />
              </div>
            )}
          </div>

          {/* Product category & product code filter */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-200">
            {/* Category selector */}
            <div className="lg:col-span-4 space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                <Filter className="w-3.5 h-3.5 text-amber-600" />
                <span>Nhóm / Loại hàng hóa</span>
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm bg-white font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
              >
                <option value="all">Tất cả nhóm/loại HH ({products.length} mã)</option>
                {categories.map((cat) => {
                  const count = products.filter((p) => String(p.category || '').trim() === cat).length;
                  return (
                    <option key={cat} value={cat}>
                      {cat} ({count} mã)
                    </option>
                  );
                })}
              </select>
              {hasProductFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setSelectedProductCodes([]);
                    setProductSearchTerm('');
                  }}
                  className="text-[11px] font-semibold text-amber-700 hover:text-amber-900 underline cursor-pointer"
                >
                  Đặt lại bộ lọc nhóm/mã HH
                </button>
              )}
            </div>

            {/* Product code multi-select */}
            <div className="lg:col-span-8 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Package className="w-3.5 h-3.5 text-amber-600" />
                  <span>Mã hàng hóa cần chỉnh giá</span>
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-semibold text-slate-600">
                    {selectedProductCodes.length === 0
                      ? selectedCategory === 'all'
                        ? 'Đang áp dụng: Tất cả mã HH'
                        : `Đang áp dụng: Tất cả mã trong "${selectedCategory}"`
                      : `Đã chọn: ${selectedProductCodes.length} mã`}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedProductCodes(availableProducts.map((p) => normCode(p.code)))
                    }
                    className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    Chọn hết
                  </button>
                  {selectedProductCodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedProductCodes([])}
                      className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-300 rounded-xl overflow-hidden">
                <div className="relative border-b border-slate-200">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={productSearchTerm}
                    onChange={(e) => setProductSearchTerm(e.target.value)}
                    placeholder="Tìm nhanh theo mã hàng hóa hoặc tên hàng hóa..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs focus:outline-hidden"
                  />
                </div>
                <div className="max-h-28 overflow-y-auto p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {availableProducts.length === 0 ? (
                    <div className="col-span-full py-3 text-center text-xs text-slate-400">
                      Không tìm thấy mã hàng hóa phù hợp.
                    </div>
                  ) : (
                    availableProducts.map((prod) => {
                      const codeKey = normCode(prod.code);
                      const checked = selectedCodeSet.has(codeKey);
                      return (
                        <label
                          key={prod.id || codeKey}
                          className={`flex items-center gap-2 px-2 py-1 rounded-lg text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'bg-amber-50 text-amber-950 border border-amber-200'
                              : 'hover:bg-slate-50 text-slate-700 border border-transparent'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleProductCode(prod.code)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer shrink-0"
                          />
                          <span className="font-mono font-bold text-slate-900 shrink-0">
                            {prod.code}
                          </span>
                          <span className="truncate text-slate-600" title={prod.name}>
                            {prod.name}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Preview toolbar */}
        <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setPreviewTab('orders')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                previewTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Theo đơn hàng ({displayedOrderPreviews.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('products')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                previewTab === 'products'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Tổng hợp mã hàng ({displayedProductSummaries.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyShowChanged}
                onChange={(e) => setOnlyShowChanged(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
              />
              <span>Chỉ hiện mục có thay đổi giá ({changedOrderPreviews.length} đơn)</span>
            </label>
            <span className="text-slate-500">
              Dòng khớp: <strong className="text-slate-800">{totalMatchedItemCount}</strong> · Chênh lệch:{' '}
              <strong
                className={
                  netTotalDiff > 0
                    ? 'text-emerald-700'
                    : netTotalDiff < 0
                    ? 'text-rose-700'
                    : 'text-slate-700'
                }
              >
                {netTotalDiff > 0 ? '+' : ''}
                {formatCurrency(netTotalDiff)}
              </strong>
            </span>
          </div>
        </div>

        {/* Preview content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40">
          {orderPreviews.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-sm bg-white rounded-xl border border-slate-200">
              Không có đơn hàng nào chứa nhóm/mã hàng hóa phù hợp trong phạm vi đã chọn.
            </div>
          ) : previewTab === 'orders' ? (
            displayedOrderPreviews.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-sm bg-white rounded-xl border border-slate-200">
                Tất cả đơn hàng khớp điều kiện đều đã có đơn giá bằng mức giá đề xuất mới.
              </div>
            ) : (
              displayedOrderPreviews.map((preview) => {
                const { originalOrder: ord, updatedOrder: updated, matchedItemDiffs, totalDiff } = preview;
                return (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs"
                  >
                    <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                      <div>
                        <div className="font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-blue-600">{ord.orderCode}</span>
                          <span className="text-slate-300">|</span>
                          <span>{ord.customerName}</span>
                          {!preview.hasAnyPriceChange && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">
                              Không đổi giá
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Ngày: {formatDate(ord.orderDate)} · Chỉnh {matchedItemDiffs.length}/{ord.items.length} mặt hàng
                        </div>
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-slate-400 line-through">
                          Tổng cũ: {formatCurrency(ord.totalAmount)}
                        </div>
                        <div className="font-bold text-amber-700">
                          Tổng mới: {formatCurrency(updated.totalAmount)}
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${
                            totalDiff > 0
                              ? 'text-emerald-600'
                              : totalDiff < 0
                              ? 'text-rose-600'
                              : 'text-slate-500'
                          }`}
                        >
                          Chênh lệch: {totalDiff > 0 ? '+' : ''}
                          {formatCurrency(totalDiff)}
                        </div>
                      </div>
                    </div>

                    {/* Per-item before & after unit price table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="text-slate-500 bg-white border-b border-slate-100">
                            <th className="py-1.5 px-3 text-left font-semibold">Mã HH / Tên hàng hóa</th>
                            <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">SL</th>
                            <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Đơn giá trước (sau thuế)</th>
                            <th className="py-1.5 px-1 text-center w-6"></th>
                            <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Đơn giá sau (sau thuế)</th>
                            <th className="py-1.5 px-3 text-right font-semibold whitespace-nowrap">Chênh lệch ĐG</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {matchedItemDiffs.map((d, dIdx) => (
                            <tr
                              key={`${ord.id}-${d.productCode}-${dIdx}`}
                              className={d.isChanged ? 'bg-amber-50/40' : ''}
                            >
                              <td className="py-1.5 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-bold text-slate-900">
                                    {d.productCode}
                                  </span>
                                  <span className="text-slate-600">{d.productName}</span>
                                </div>
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap text-slate-600 tabular-nums">
                                {formatQuantity(d.quantity, qtyDecimals)} {d.saleUnit}
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap text-slate-500 tabular-nums">
                                <div className={d.isChanged ? 'line-through' : ''}>
                                  {formatCurrency(d.oldPostTaxPrice)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Trước thuế: {formatCurrency(d.oldPreTaxPrice)}
                                </div>
                              </td>
                              <td className="py-1.5 px-1 text-center">
                                <ArrowRight
                                  className={`w-3.5 h-3.5 mx-auto ${
                                    d.isChanged ? 'text-amber-600' : 'text-slate-300'
                                  }`}
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap tabular-nums">
                                <div
                                  className={`font-bold ${
                                    d.isChanged ? 'text-amber-800' : 'text-slate-700'
                                  }`}
                                >
                                  {formatCurrency(d.newPostTaxPrice)}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  Trước thuế: {formatCurrency(d.newPreTaxPrice)}
                                </div>
                              </td>
                              <td
                                className={`py-1.5 px-3 text-right whitespace-nowrap font-semibold tabular-nums ${
                                  d.priceDiff > 0.001
                                    ? 'text-emerald-600'
                                    : d.priceDiff < -0.001
                                    ? 'text-rose-600'
                                    : 'text-slate-400'
                                }`}
                              >
                                {d.isChanged
                                  ? `${d.priceDiff > 0 ? '+' : ''}${formatCurrency(d.priceDiff)}`
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              {displayedProductSummaries.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-sm">
                  Không có mã hàng hóa nào có thay đổi đơn giá.
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                      <th className="py-2 px-3 text-left font-bold">Mã HH</th>
                      <th className="py-2 px-3 text-left font-bold">Tên hàng hóa / Nhóm</th>
                      <th className="py-2 px-2 text-right font-bold whitespace-nowrap">Số đơn / SL</th>
                      <th className="py-2 px-3 text-right font-bold whitespace-nowrap">Đơn giá trước (sau thuế)</th>
                      <th className="py-2 px-1 text-center w-6"></th>
                      <th className="py-2 px-3 text-right font-bold whitespace-nowrap">Đơn giá sau (sau thuế)</th>
                      <th className="py-2 px-3 text-right font-bold whitespace-nowrap">Chênh lệch thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedProductSummaries.map((row) => (
                      <tr key={row.productCode} className={row.hasChange ? 'bg-amber-50/35' : ''}>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {row.productCode}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-800">{row.productName}</div>
                          <div className="text-[10px] text-slate-500">{row.category}</div>
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap text-slate-600 tabular-nums">
                          {row.orderCount} đơn · {formatQuantity(row.totalQty, qtyDecimals)} {row.saleUnit}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap text-slate-500 tabular-nums">
                          <div className={row.hasChange ? 'line-through' : ''}>
                            {formatRange(row.minOldPostTax, row.maxOldPostTax)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            TT: {formatRange(row.minOldPreTax, row.maxOldPreTax)}
                          </div>
                        </td>
                        <td className="py-2 px-1 text-center">
                          <ArrowRight
                            className={`w-3.5 h-3.5 mx-auto ${
                              row.hasChange ? 'text-amber-600' : 'text-slate-300'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap tabular-nums">
                          <div
                            className={`font-bold ${
                              row.hasChange ? 'text-amber-800' : 'text-slate-700'
                            }`}
                          >
                            {formatRange(row.minNewPostTax, row.maxNewPostTax)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            TT: {formatRange(row.minNewPreTax, row.maxNewPreTax)}
                          </div>
                        </td>
                        <td
                          className={`py-2 px-3 text-right whitespace-nowrap font-bold tabular-nums ${
                            row.totalAmountDiff > 0.001
                              ? 'text-emerald-600'
                              : row.totalAmountDiff < -0.001
                              ? 'text-rose-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.totalAmountDiff > 0.001 ? '+' : ''}
                          {formatCurrency(row.totalAmountDiff)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        {/* Warning Checkbox */}
        <div className="px-4 sm:px-5 py-3 bg-amber-50 border-t border-amber-200 space-y-2.5 shrink-0">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 leading-relaxed">
              <strong>LƯU Ý:</strong> Chỉ các mặt hàng thuộc phạm vi nhóm/loại và mã hàng hóa đang chọn mới được tính lại đơn giá bán theo giá vốn cao nhất & tỷ suất lợi nhuận; các mặt hàng khác trong cùng đơn hàng được giữ nguyên.
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-amber-300 cursor-pointer shadow-2xs">
            <input
              type="checkbox"
              checked={hasConfirmed}
              onChange={(e) => setHasConfirmed(e.target.checked)}
              className="w-4 h-4 text-amber-600 rounded border-amber-400 focus:ring-amber-500 cursor-pointer"
            />
            <span className="text-xs sm:text-sm font-semibold text-slate-800">
              Tôi xác nhận áp dụng chỉnh lại đơn giá cho{' '}
              {changedOrderPreviews.length > 0 ? changedOrderPreviews.length : orderPreviews.length} đơn hàng liên quan
              {changedOrderPreviews.length === 0 && orderPreviews.length > 0
                ? ' (không có đơn nào thay đổi giá)'
                : ''}
            </span>
          </label>
        </div>

        {/* Actions */}
        <div className="px-5 py-3 bg-slate-100 flex items-center justify-end gap-3 border-t border-slate-200 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-200 rounded-xl border border-slate-300 transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            disabled={!hasConfirmed || orderPreviews.length === 0 || changedOrderPreviews.length === 0}
            onClick={handleApply}
            className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Thực hiện tính toán lại ({changedOrderPreviews.length} đơn)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
