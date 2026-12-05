import { AppSettings, Order, OrderItem, Product, PurchaseBill } from '../types';
import { formatDate, formatNumber, roundPrice } from '../utils/formatters';
import { getLocalTodayYMD } from './orderCodeService';

export interface ReferenceDeviation {
  type: 'average' | 'default' | 'margin';
  label: string;
  referencePrice: number;
  diffAmount: number;
  diffPercent: number; // Signed % difference relative to referencePrice
}

export interface ItemPriceVarianceResult {
  hasWarning: boolean;
  actualPostTaxPrice: number;
  maxAbsDiffPercent: number;
  deviations: ReferenceDeviation[];
  allReferences: {
    averagePrice: number;
    defaultPrice: number;
    marginPrice: number;
  };
  summaryText: string;
}

export interface OrderPriceVarianceSummary {
  orderId: string;
  flaggedItemCount: number;
  maxAbsDiffPercent: number;
  itemResults: Map<string, ItemPriceVarianceResult>; // key: item.id or index fallback
  summaryLines: string[];
}

export interface NormalizedPriceVarianceConfig {
  enabled: boolean;
  thresholdPercent: number;
  compareAverage: boolean;
  compareDefault: boolean;
  compareMargin: boolean;
  rawStartDate: string;
  rawEndDate: string;
  effectiveStartDate: string;
  effectiveEndDate: string;
}

export function normalizePriceVarianceDateYMD(val?: string): string {
  const s = String(val || '').trim();
  if (!s) return '';
  const ymdMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch) return ymdMatch[1];
  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return s;
}

export function getNormalizedPriceVarianceConfig(
  settings?: Partial<AppSettings>
): NormalizedPriceVarianceConfig {
  const rawThreshold = Number(settings?.salePriceVarianceThresholdPercent);
  const thresholdPercent =
    !isNaN(rawThreshold) && rawThreshold >= 0 ? rawThreshold : 20;
  const modes = settings?.salePriceVarianceCompareModes;
  const todayYmd = getLocalTodayYMD();
  const rawStartDate = normalizePriceVarianceDateYMD(settings?.salePriceVarianceStartDate);
  const rawEndDate = normalizePriceVarianceDateYMD(settings?.salePriceVarianceEndDate);

  return {
    enabled: Boolean(settings?.enableSalePriceVarianceAlert),
    thresholdPercent,
    compareAverage: modes?.average ?? true,
    compareDefault: modes?.defaultPrice ?? true,
    compareMargin: modes?.profitMargin ?? true,
    rawStartDate,
    rawEndDate,
    effectiveStartDate: rawStartDate || todayYmd,
    effectiveEndDate: rawEndDate || todayYmd,
  };
}

export function isOrderDateWithinPriceVarianceWindow(
  orderDate: string | undefined,
  config: NormalizedPriceVarianceConfig
): boolean {
  const normalizedOrderDate = normalizePriceVarianceDateYMD(orderDate);
  if (!normalizedOrderDate) return false;
  return (
    normalizedOrderDate >= config.effectiveStartDate &&
    normalizedOrderDate <= config.effectiveEndDate
  );
}

export function formatPriceVarianceWindowLabel(config: NormalizedPriceVarianceConfig): string {
  const startLabel = `${formatDate(config.effectiveStartDate)}${!config.rawStartDate ? ' (hiện tại)' : ''}`;
  const endLabel = `${formatDate(config.effectiveEndDate)}${!config.rawEndDate ? ' (hiện tại)' : ''}`;
  return `từ ${startLabel} đến ${endLabel}`;
}

export function getEffectivePostTaxPrice(item: Pick<OrderItem, 'postTaxPrice' | 'preTaxPrice' | 'vatRate'>): number {
  if (
    item.postTaxPrice !== undefined &&
    item.postTaxPrice !== null &&
    !isNaN(item.postTaxPrice) &&
    item.postTaxPrice > 0
  ) {
    return Number(item.postTaxPrice);
  }
  const pre = Number(item.preTaxPrice) || 0;
  const vat = Number(item.vatRate) || 0;
  if (pre <= 0) return 0;
  return Number((pre * (1 + vat / 100)).toFixed(2));
}

const normCode = (code?: string): string => String(code || '').trim().toUpperCase();

interface ProductAvgTotals {
  sumWeighted: number;
  sumQty: number;
}

interface IndexedPurchaseLot {
  purchaseDate: string;
  createdAt: string;
  unitPrice: number;
  costPerSaleUnit: number;
  qtyInSaleUnit: number;
}

interface IndexedOrderConsumption {
  orderId: string;
  orderDate: string;
  quantity: number;
}

export interface PriceVarianceEvaluatorContext {
  config: NormalizedPriceVarianceConfig;
  postTaxDecimals: number;
  productMap: Map<string, Product>;
  avgTotalsMap: Map<string, ProductAvgTotals>;
  purchaseLotsByProduct: Map<string, IndexedPurchaseLot[]>;
  ordersByProduct: Map<string, IndexedOrderConsumption[]>;
  marginPriceCache: Map<string, number>;
}

export function createPriceVarianceContext(
  products: Product[],
  purchases: PurchaseBill[],
  orders: Order[],
  settings?: Partial<AppSettings>,
  excludeOrderId?: string
): PriceVarianceEvaluatorContext {
  const config = getNormalizedPriceVarianceConfig(settings);
  const postTaxDecimals = settings?.postTaxSalePriceDecimals ?? -2;

  const productMap = new Map<string, Product>();
  products.forEach((p) => {
    const key = normCode(p.code);
    if (key) productMap.set(key, p);
  });

  const avgTotalsMap = new Map<string, ProductAvgTotals>();
  const ordersByProduct = new Map<string, IndexedOrderConsumption[]>();

  const sortedOrdersAsc = [...orders]
    .filter(
      (o) =>
        o.deliveryStatus !== 'cancelled' &&
        o.deliveryStatus !== 'undeliverable' &&
        o.id !== excludeOrderId
    )
    .sort((a, b) => (a.orderDate || '').localeCompare(b.orderDate || ''));

  for (const ord of sortedOrdersAsc) {
    if (!Array.isArray(ord.items)) continue;
    for (const item of ord.items) {
      const codeKey = normCode(item.productCode);
      if (!codeKey) continue;

      const qty = Number(item.quantity) || 0;
      const postTax = getEffectivePostTaxPrice(item);

      if (qty > 0 && postTax > 0) {
        const prev = avgTotalsMap.get(codeKey) || { sumWeighted: 0, sumQty: 0 };
        prev.sumWeighted += postTax * qty;
        prev.sumQty += qty;
        avgTotalsMap.set(codeKey, prev);
      }

      if (qty > 0) {
        const list = ordersByProduct.get(codeKey) || [];
        list.push({
          orderId: ord.id,
          orderDate: ord.orderDate || '',
          quantity: qty,
        });
        ordersByProduct.set(codeKey, list);
      }
    }
  }

  const purchaseLotsByProduct = new Map<string, IndexedPurchaseLot[]>();
  const sortedPurchasesAsc = [...purchases].sort(
    (a, b) =>
      (a.purchaseDate || '').localeCompare(b.purchaseDate || '') ||
      (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  for (const bill of sortedPurchasesAsc) {
    if (!Array.isArray(bill.items)) continue;
    for (const item of bill.items) {
      const codeKey = normCode(item.productCode);
      if (!codeKey) continue;
      const prod = productMap.get(codeKey);
      const conversion = prod?.conversionRate || 1;
      const qtyInSaleUnit = (Number(item.quantity) || 0) * conversion;
      const unitPrice = Number(item.unitPrice) || 0;

      const list = purchaseLotsByProduct.get(codeKey) || [];
      list.push({
        purchaseDate: bill.purchaseDate || '',
        createdAt: bill.createdAt || '',
        unitPrice,
        costPerSaleUnit: conversion > 0 ? unitPrice / conversion : unitPrice,
        qtyInSaleUnit,
      });
      purchaseLotsByProduct.set(codeKey, list);
    }
  }

  return {
    config,
    postTaxDecimals,
    productMap,
    avgTotalsMap,
    purchaseLotsByProduct,
    ordersByProduct,
    marginPriceCache: new Map<string, number>(),
  };
}

function computeMarginPriceFromContext(
  ctx: PriceVarianceEvaluatorContext,
  product: Product,
  orderDate: string,
  excludeOrderId?: string
): number {
  const codeKey = normCode(product.code);
  const cacheKey = `${codeKey}__${orderDate}__${excludeOrderId || ''}`;
  const cached = ctx.marginPriceCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const allLots = ctx.purchaseLotsByProduct.get(codeKey) || [];
  if (allLots.length === 0) {
    ctx.marginPriceCache.set(cacheKey, 0);
    return 0;
  }

  const lots = allLots
    .filter((l) => l.purchaseDate <= orderDate)
    .map((l) => ({
      unitPrice: l.unitPrice,
      costPerSaleUnit: l.costPerSaleUnit,
      remainingQty: l.qtyInSaleUnit,
    }));

  const priorConsumptions = (ctx.ordersByProduct.get(codeKey) || []).filter(
    (c) => c.orderDate <= orderDate && c.orderId !== excludeOrderId
  );

  for (const c of priorConsumptions) {
    let needed = c.quantity;
    for (const lot of lots) {
      if (lot.remainingQty <= 0) continue;
      const take = Math.min(needed, lot.remainingQty);
      lot.remainingQty -= take;
      needed -= take;
      if (needed <= 0) break;
    }
  }

  let maxCostPerSaleUnit = 0;
  const availableLots = lots.filter((l) => l.remainingQty > 0);
  if (availableLots.length > 0) {
    let maxPurchase = 0;
    for (const l of availableLots) {
      if (l.unitPrice > maxPurchase) {
        maxPurchase = l.unitPrice;
        maxCostPerSaleUnit = l.costPerSaleUnit;
      }
    }
  } else if (lots.length > 0) {
    let maxPurchase = 0;
    for (const l of lots) {
      if (l.unitPrice > maxPurchase) {
        maxPurchase = l.unitPrice;
        maxCostPerSaleUnit = l.costPerSaleUnit;
      }
    }
  } else {
    let maxPurchase = 0;
    for (const l of allLots) {
      if (l.unitPrice > maxPurchase) {
        maxPurchase = l.unitPrice;
        maxCostPerSaleUnit = l.costPerSaleUnit;
      }
    }
  }

  if (maxCostPerSaleUnit <= 0) {
    ctx.marginPriceCache.set(cacheKey, 0);
    return 0;
  }

  const profitMargin = product.profitMargin ?? 0;
  const vatRate = product.vatRate ?? 10;
  const rawPostTax = maxCostPerSaleUnit * (1 + profitMargin / 100) * (1 + vatRate / 100);
  const priceByMargin = roundPrice(rawPostTax, ctx.postTaxDecimals);
  ctx.marginPriceCache.set(cacheKey, priceByMargin);
  return priceByMargin;
}

export function evaluateItemPriceVariance(
  ctx: PriceVarianceEvaluatorContext,
  item: Pick<OrderItem, 'productCode' | 'productName' | 'quantity' | 'postTaxPrice' | 'preTaxPrice' | 'vatRate'>,
  orderDate: string,
  options?: {
    excludeCurrentItemFromAverage?: boolean;
    excludeOrderIdForMargin?: string;
  }
): ItemPriceVarianceResult {
  const actualPostTaxPrice = getEffectivePostTaxPrice(item);
  const emptyResult: ItemPriceVarianceResult = {
    hasWarning: false,
    actualPostTaxPrice,
    maxAbsDiffPercent: 0,
    deviations: [],
    allReferences: {
      averagePrice: 0,
      defaultPrice: 0,
      marginPrice: 0,
    },
    summaryText: '',
  };

  if (!ctx.config.enabled) return emptyResult;
  if (!isOrderDateWithinPriceVarianceWindow(orderDate, ctx.config)) {
    return emptyResult;
  }
  if (!ctx.config.compareAverage && !ctx.config.compareDefault && !ctx.config.compareMargin) {
    return emptyResult;
  }

  const codeKey = normCode(item.productCode);
  if (!codeKey) return emptyResult;
  const product = ctx.productMap.get(codeKey);

  // 1. Average price from other active order items
  let averagePrice = 0;
  const totals = ctx.avgTotalsMap.get(codeKey);
  if (totals) {
    if (options?.excludeCurrentItemFromAverage) {
      const itemQty = Number(item.quantity) || 0;
      const otherQty = totals.sumQty - (actualPostTaxPrice > 0 ? itemQty : 0);
      const otherWeighted = totals.sumWeighted - (actualPostTaxPrice > 0 ? actualPostTaxPrice * itemQty : 0);
      if (otherQty > 0.0001) {
        averagePrice = otherWeighted / otherQty;
      }
    } else if (totals.sumQty > 0.0001) {
      averagePrice = totals.sumWeighted / totals.sumQty;
    }
  }

  // 2. Default sale price (from Product catalog)
  const defaultPrice =
    product && product.defaultSalePrice !== undefined && product.defaultSalePrice !== null && Number(product.defaultSalePrice) > 0
      ? Number(product.defaultSalePrice)
      : 0;

  // 3. Price by profit margin (TSLN)
  const marginPrice = product
    ? computeMarginPriceFromContext(ctx, product, orderDate, options?.excludeOrderIdForMargin)
    : 0;

  const deviations: ReferenceDeviation[] = [];
  const threshold = ctx.config.thresholdPercent;

  const checkRef = (
    enabled: boolean,
    type: ReferenceDeviation['type'],
    label: string,
    refPrice: number
  ) => {
    if (!enabled || refPrice <= 0) return;
    const diffAmount = actualPostTaxPrice - refPrice;
    const diffPercent = (diffAmount / refPrice) * 100;
    if (Math.abs(diffPercent) > threshold + 0.0001) {
      deviations.push({
        type,
        label,
        referencePrice: refPrice,
        diffAmount,
        diffPercent,
      });
    }
  };

  checkRef(ctx.config.compareAverage, 'average', 'Giá BQ', averagePrice);
  checkRef(ctx.config.compareDefault, 'default', 'Giá MĐ', defaultPrice);
  checkRef(ctx.config.compareMargin, 'margin', 'Giá TSLN', marginPrice);

  const hasWarning = deviations.length > 0;
  const maxAbsDiffPercent = deviations.reduce(
    (max, d) => Math.max(max, Math.abs(d.diffPercent)),
    0
  );

  const summaryText = hasWarning
    ? deviations
        .map((d) => {
          const sign = d.diffPercent >= 0 ? '+' : '';
          return `${d.label} (${formatNumber(Math.round(d.referencePrice))}₫): ${sign}${d.diffPercent.toFixed(1)}%`;
        })
        .join(' | ')
    : '';

  return {
    hasWarning,
    actualPostTaxPrice,
    maxAbsDiffPercent,
    deviations,
    allReferences: {
      averagePrice,
      defaultPrice,
      marginPrice,
    },
    summaryText,
  };
}

export function evaluateOrdersPriceVariance(
  orders: Order[],
  products: Product[],
  purchases: PurchaseBill[],
  settings?: Partial<AppSettings>
): Map<string, OrderPriceVarianceSummary> {
  const resultMap = new Map<string, OrderPriceVarianceSummary>();
  const config = getNormalizedPriceVarianceConfig(settings);
  if (!config.enabled) return resultMap;

  const ctx = createPriceVarianceContext(products, purchases, orders, settings);

  for (const order of orders) {
    if (order.deliveryStatus === 'cancelled' || order.deliveryStatus === 'undeliverable') {
      continue;
    }
    if (!isOrderDateWithinPriceVarianceWindow(order.orderDate, config)) {
      continue;
    }
    if (!Array.isArray(order.items) || order.items.length === 0) continue;

    const itemResults = new Map<string, ItemPriceVarianceResult>();
    const summaryLines: string[] = [];
    let flaggedItemCount = 0;
    let maxAbsDiffPercent = 0;

    order.items.forEach((item, idx) => {
      const res = evaluateItemPriceVariance(ctx, item, order.orderDate || '', {
        excludeCurrentItemFromAverage: true,
        excludeOrderIdForMargin: order.id,
      });
      const itemKey = item.id || `idx_${idx}`;
      itemResults.set(itemKey, res);

      if (res.hasWarning) {
        flaggedItemCount += 1;
        maxAbsDiffPercent = Math.max(maxAbsDiffPercent, res.maxAbsDiffPercent);
        summaryLines.push(
          `• ${item.productCode} (${item.productName}): ĐG bán ${formatNumber(Math.round(res.actualPostTaxPrice))}₫ [${res.summaryText}]`
        );
      }
    });

    if (flaggedItemCount > 0) {
      resultMap.set(order.id, {
        orderId: order.id,
        flaggedItemCount,
        maxAbsDiffPercent,
        itemResults,
        summaryLines,
      });
    }
  }

  return resultMap;
}
