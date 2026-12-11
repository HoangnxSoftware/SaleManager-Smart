import { AppSettings, Order, Product, PurchaseBill } from '../types';
import { formatDate, formatQuantity, getQuantityDecimals, roundQuantity } from '../utils/formatters';
import { getLocalTodayYMD } from './orderCodeService';

export interface ProductCurrentStockInfo {
  productCode: string;
  productName: string;
  saleUnit: string;
  totalImport: number;
  totalExport: number;
  inStock: number;
  isNegative: boolean;
}

export interface ItemNegativeStockInfo {
  isNegativeStock: boolean;
  productCode: string;
  productName: string;
  saleUnit: string;
  totalImport: number;
  totalExport: number;
  inStock: number;
  formattedInStock: string;
  summaryText: string;
}

export interface OrderNegativeStockSummary {
  orderId: string;
  cutoffDate: string;
  negativeProductCount: number;
  flaggedItemCount: number;
  itemResults: Map<string, ItemNegativeStockInfo>; // key: item.id or `idx_${idx}`
  negativeProducts: ItemNegativeStockInfo[]; // unique by normalized productCode
  summaryLines: string[];
}

const NEGATIVE_EPSILON = 1e-6;

const normCode = (code?: string | null): string => String(code || '').trim().toUpperCase();

export function normalizeInventoryDateYMD(val?: string | null): string {
  const s = String(val || '').trim();
  if (!s) return '';
  const ymdMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch) return ymdMatch[1];
  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return s.slice(0, 10);
}

function formatStockValue(val: number, quantityDecimals: number): string {
  const rounded = roundQuantity(val, quantityDecimals);
  if (val < -NEGATIVE_EPSILON && rounded === 0) {
    return formatQuantity(val, Math.max(quantityDecimals, 3));
  }
  return formatQuantity(val, quantityDecimals);
}

/**
 * Calculates cumulative stock per product (in saleUnit) up to the current date (or cutoffDate).
 * Excludes cancelled and undeliverable orders, matching FIFO inventory rules.
 */
export function buildCurrentStockSnapshot(
  products: Product[],
  purchases: PurchaseBill[],
  orders: Order[],
  cutoffDate?: string
): {
  cutoffYmd: string;
  stockByCode: Map<string, ProductCurrentStockInfo>;
} {
  const cutoffYmd = normalizeInventoryDateYMD(cutoffDate) || getLocalTodayYMD();

  const productByCode = new Map<string, Product>();
  const stockByCode = new Map<string, ProductCurrentStockInfo>();

  for (const p of products) {
    const code = normCode(p.code);
    if (!code) continue;
    productByCode.set(code, p);
    stockByCode.set(code, {
      productCode: p.code,
      productName: p.name,
      saleUnit: p.saleUnit || '',
      totalImport: 0,
      totalExport: 0,
      inStock: 0,
      isNegative: false,
    });
  }

  for (const bill of purchases) {
    const bDate = normalizeInventoryDateYMD(bill.purchaseDate);
    if (bDate && bDate > cutoffYmd) continue;

    for (const item of bill.items || []) {
      const code = normCode(item.productCode);
      if (!code) continue;

      const prod = productByCode.get(code);
      const conversion = prod && prod.conversionRate && prod.conversionRate > 0 ? prod.conversionRate : 1;
      const qtyInSaleUnit = Number(item.quantity || 0) * conversion;

      const entry = stockByCode.get(code) || {
        productCode: item.productCode || code,
        productName: prod?.name || item.productName || code,
        saleUnit: prod?.saleUnit || item.purchaseUnit || '',
        totalImport: 0,
        totalExport: 0,
        inStock: 0,
        isNegative: false,
      };
      entry.totalImport += qtyInSaleUnit;
      entry.inStock += qtyInSaleUnit;
      stockByCode.set(code, entry);
    }
  }

  for (const ord of orders) {
    if (ord.deliveryStatus === 'cancelled' || ord.deliveryStatus === 'undeliverable') {
      continue;
    }
    const oDate = normalizeInventoryDateYMD(ord.orderDate);
    if (oDate && oDate > cutoffYmd) continue;

    for (const item of ord.items || []) {
      const code = normCode(item.productCode);
      if (!code) continue;

      const prod = productByCode.get(code);
      const qty = Number(item.quantity || 0);

      const entry = stockByCode.get(code) || {
        productCode: item.productCode || code,
        productName: prod?.name || item.productName || code,
        saleUnit: prod?.saleUnit || item.saleUnit || '',
        totalImport: 0,
        totalExport: 0,
        inStock: 0,
        isNegative: false,
      };
      entry.totalExport += qty;
      entry.inStock -= qty;
      stockByCode.set(code, entry);
    }
  }

  stockByCode.forEach((entry) => {
    entry.isNegative = entry.inStock < -NEGATIVE_EPSILON;
  });

  return { cutoffYmd, stockByCode };
}

/**
 * Evaluates all orders against current stock snapshot up to today (or cutoffDate)
 * and returns summaries for orders that contain at least one negative-stock product.
 */
export function evaluateOrdersNegativeStock(
  orders: Order[],
  products: Product[],
  purchases: PurchaseBill[],
  settings?: Partial<AppSettings>,
  cutoffDate?: string
): {
  cutoffYmd: string;
  negativeProductCodes: Set<string>;
  orderMap: Map<string, OrderNegativeStockSummary>;
} {
  const quantityDecimals = getQuantityDecimals(settings);
  const { cutoffYmd, stockByCode } = buildCurrentStockSnapshot(
    products,
    purchases,
    orders,
    cutoffDate
  );

  const negativeProductCodes = new Set<string>();
  stockByCode.forEach((info, code) => {
    if (info.isNegative) {
      negativeProductCodes.add(code);
    }
  });

  const orderMap = new Map<string, OrderNegativeStockSummary>();
  if (negativeProductCodes.size === 0) {
    return { cutoffYmd, negativeProductCodes, orderMap };
  }

  const cutoffLabel = formatDate(cutoffYmd);

  for (const order of orders) {
    if (order.deliveryStatus === 'cancelled' || order.deliveryStatus === 'undeliverable') {
      continue;
    }
    if (!Array.isArray(order.items) || order.items.length === 0) {
      continue;
    }

    const itemResults = new Map<string, ItemNegativeStockInfo>();
    const uniqueNegProducts = new Map<string, ItemNegativeStockInfo>();
    let flaggedItemCount = 0;

    order.items.forEach((item, idx) => {
      const code = normCode(item.productCode);
      const stockInfo = code ? stockByCode.get(code) : undefined;
      if (!stockInfo || !stockInfo.isNegative) return;

      const formattedInStock = formatStockValue(stockInfo.inStock, quantityDecimals);
      const unitLabel = item.saleUnit || stockInfo.saleUnit || '';
      const formattedImport = formatStockValue(stockInfo.totalImport, quantityDecimals);
      const formattedExport = formatStockValue(stockInfo.totalExport, quantityDecimals);

      const summaryText = `Âm kho đến ${cutoffLabel}: Tồn ${formattedInStock}${unitLabel ? ` ${unitLabel}` : ''} (Tổng nhập: ${formattedImport}, Tổng xuất: ${formattedExport})`;

      const info: ItemNegativeStockInfo = {
        isNegativeStock: true,
        productCode: item.productCode || stockInfo.productCode,
        productName: item.productName || stockInfo.productName,
        saleUnit: unitLabel,
        totalImport: stockInfo.totalImport,
        totalExport: stockInfo.totalExport,
        inStock: stockInfo.inStock,
        formattedInStock,
        summaryText,
      };

      const itemKey = item.id || `idx_${idx}`;
      itemResults.set(itemKey, info);
      flaggedItemCount += 1;

      if (!uniqueNegProducts.has(code)) {
        uniqueNegProducts.set(code, info);
      }
    });

    if (flaggedItemCount > 0) {
      const negativeProducts = Array.from(uniqueNegProducts.values());
      const summaryLines = negativeProducts.map(
        (p) =>
          `• ${p.productCode} (${p.productName}): Tồn ${p.formattedInStock}${p.saleUnit ? ` ${p.saleUnit}` : ''} (Nhập ${formatStockValue(p.totalImport, quantityDecimals)} / Xuất ${formatStockValue(p.totalExport, quantityDecimals)})`
      );

      orderMap.set(order.id, {
        orderId: order.id,
        cutoffDate: cutoffYmd,
        negativeProductCount: negativeProducts.length,
        flaggedItemCount,
        itemResults,
        negativeProducts,
        summaryLines,
      });
    }
  }

  return { cutoffYmd, negativeProductCodes, orderMap };
}
