import { AppSettings, SyncEntityType, SyncQueueOperation } from '../types';
import { googleApiFetch, getColumnLetter } from './googleDriveSheets';
import { buildOrderDetailsMatrix, buildPurchaseDetailsMatrix } from './excelService';

const ENTITY_TAB_MAP: Record<SyncEntityType, string> = {
  order: 'Orders',
  purchase: 'Purchases',
  customer: 'Customers',
  supplier: 'Suppliers',
  product: 'Products',
  debtPayment: 'DebtPayments',
};

const ENTITY_HEADERS_MAP: Record<SyncEntityType, string[]> = {
  order: [
    'Mã đơn',
    'Mã gốc quy chiếu',
    'Ngày',
    'Mã KH',
    'Tên KH',
    'MST',
    'CCCD',
    'Địa chỉ',
    'Tổng trước thuế',
    'Chiết khấu đơn',
    'Thuế GTGT',
    'Tổng thanh toán',
    'Đã trả',
    'Còn nợ',
    'PT thanh toán',
    'Trạng thái giao',
    'Người tạo đơn / Bán hàng',
    'Mã người tạo',
    'Người sửa gần nhất',
    'Ghi chú',
    'Chi tiết mặt hàng (JSON)',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
  purchase: [
    'Mã phiếu (Bill No)',
    'Ngày nhập',
    'Mã NCC',
    'MST NCC',
    'Tên NCC',
    'Thành tiền',
    'Tổng thuế',
    'Tổng thanh toán',
    'Đã trả',
    'Trạng thái TT',
    'Chi tiết mặt hàng (JSON)',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
  customer: [
    'Mã KH',
    'Tên khách hàng',
    'Tên gợi nhớ',
    'Mã số thuế',
    'Số điện thoại',
    'Địa chỉ',
    'Loại KH',
    'Số CCCD',
    'Ghi chú',
    'Ngày tạo',
    'Mã Phần Mềm',
    'Tên Đối Chiếu',
    'Là ĐVCC',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
  supplier: [
    'Mã NCC',
    'Tên nhà cung cấp',
    'Tên gợi nhớ',
    'Mã số thuế',
    'Số điện thoại',
    'Địa chỉ',
    'Ghi chú',
    'Ngày tạo',
    'Mã Phần Mềm',
    'Tên Đối Chiếu',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
  product: [
    'Mã HH',
    'Tên hàng hóa',
    'ĐVT Mua',
    'Thuế suất (%)',
    'SL quy đổi',
    'ĐVT Bán',
    'Nhóm hàng',
    'Tỷ suất lợi nhuận (%)',
    'Ghi chú',
    'Mã đối chiếu',
    'Giá bán mặc định',
    'Biên độ (+/-)',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
  debtPayment: [
    'Mã phiếu',
    'Loại',
    'Mã đối tượng',
    'Tên đối tượng',
    'Ngày trả nợ',
    'Số tiền',
    'PT thanh toán',
    'Ghi chú',
    'clientId',
    'updatedAt',
    'createdBy',
    'recordId',
  ],
};

const LEGACY_KEY_HEADERS: Record<SyncEntityType, string[]> = {
  order: ['mã đơn', 'mã đơn hàng', 'ordercode'],
  purchase: ['mã phiếu (bill no)', 'mã phiếu', 'billno'],
  customer: ['mã kh', 'mã khách hàng', 'code'],
  supplier: ['mã ncc', 'mã đơn vị cc', 'code'],
  product: ['mã hh', 'mã hàng hóa', 'code'],
  debtPayment: ['mã phiếu', 'code'],
};

const ORDER_DETAILS_TAB = 'OrderDetails';
const ORDER_DETAILS_BASE_HEADERS = [
  'STT',
  'Mã đơn',
  'Ngày tháng',
  'Mã khách hàng',
  'Tên khách hàng',
  'MST',
  'CCCD',
  'Địa chỉ',
  'Mã HH',
  'Tên HH',
  'ĐVT_Bán',
  'Số lượng',
  'Đơn giá bán trước thuế',
  'Thành tiền từng mặt hàng',
  'Chiết khấu giảm giá từng mặt hàng',
  'Thuế suất GTGT từng mặt hàng (%)',
  'Thuế GTGT từng mặt hàng',
  'Tổng TT từng mặt hàng',
  'Tổng thành tiền đơn hàng',
  'Chiết khấu giảm giá tổng đơn hàng',
  'Tổng thuế GTGT',
  'Tổng tiền thanh toán',
  'Đơn giá bán sau thuế',
  'Phương thức thanh toán',
];
const ORDER_DETAILS_META_HEADERS = ['Mã gốc quy chiếu', 'clientId', 'recordId', 'updatedAt'];

const PURCHASE_DETAILS_TAB = 'PurchaseDetails';
const PURCHASE_DETAILS_BASE_HEADERS = [
  'STT',
  'Mã phiếu (Bill No)',
  'Ngày nhập',
  'MST',
  'Đơn vị CC',
  'Tên Đơn vị CC',
  'Mã HH',
  'Tên Hàng Hóa',
  'ĐVT_Mua',
  'Số lượng',
  'Đơn giá nhập',
  'Thành tiền',
  'Thuế %',
  'Tiền thuế GTGT',
  'Thành tiền tổng Bill',
  'Tổng thuế GTGT',
  'TT thanh toán',
  'SL nhập lũy kế',
];
const PURCHASE_DETAILS_META_HEADERS = ['clientId', 'recordId', 'updatedAt'];

interface SheetPropertiesInfo {
  sheetId: number;
  title: string;
  gridProperties?: { rowCount: number; columnCount: number };
}

interface SpreadsheetDeltaCache {
  fetchedAt: number;
  sheets: SheetPropertiesInfo[];
  headersByTab: Map<string, string[]>;
  metaLastSyncedAtRow: number | null; // 1-based
  metaDeletedOrdersRow: number | null; // 1-based
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const METADATA_TOUCH_THROTTLE_MS = 15 * 1000;
const MIN_REQUEST_GAP_MS = 220;
const RATE_LIMIT_BACKOFF_STEPS_MS = [12000, 25000, 45000, 60000];

const spreadsheetCacheMap = new Map<string, SpreadsheetDeltaCache>();
const lastMetadataWriteAtMap = new Map<string, number>();

let rateLimitUntilMs = 0;
let consecutiveRateLimits = 0;
let nextRequestSlotMs = 0;

export function getRateLimitRemainingMs(): number {
  return Math.max(0, rateLimitUntilMs - Date.now());
}

export function isSheetsRateLimited(): boolean {
  return getRateLimitRemainingMs() > 0;
}

function parseRetryAfterMs(res?: Response): number | null {
  if (!res) return null;
  const raw = res.headers?.get?.('Retry-After');
  if (!raw) return null;
  const seconds = Number(raw);
  if (!isNaN(seconds) && seconds > 0) {
    return Math.min(120000, Math.max(5000, Math.ceil(seconds * 1000)));
  }
  const dateMs = new Date(raw).getTime();
  if (!isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(120000, Math.max(5000, delta));
  }
  return null;
}

function noteRateLimitResponse(res?: Response): number {
  consecutiveRateLimits = Math.min(consecutiveRateLimits + 1, RATE_LIMIT_BACKOFF_STEPS_MS.length);
  const stepDelay = RATE_LIMIT_BACKOFF_STEPS_MS[consecutiveRateLimits - 1];
  const headerDelay = parseRetryAfterMs(res);
  const jitter = Math.floor(Math.random() * 1500);
  const waitMs = (headerDelay ?? stepDelay) + jitter;
  rateLimitUntilMs = Math.max(rateLimitUntilMs, Date.now() + waitMs);
  return waitMs;
}

function clearRateLimitBackoff(): void {
  if (Date.now() >= rateLimitUntilMs) {
    consecutiveRateLimits = 0;
  }
}

function buildRateLimitResult(res?: Response): DeltaExecuteResult {
  const retryAfterMs = noteRateLimitResponse(res);
  return {
    ok: false,
    busy: true,
    retryAfterMs,
    error: 'Tạm giãn nhịp đồng bộ để tránh giới hạn tần suất Google Sheets API',
  };
}

async function pacedSheetsFetch(url: string, init?: RequestInit): Promise<Response> {
  const now = Date.now();
  const scheduled = Math.max(now, nextRequestSlotMs);
  nextRequestSlotMs = scheduled + MIN_REQUEST_GAP_MS;
  const waitMs = scheduled - now;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const res = await googleApiFetch(url, init);
  if (res.status === 429 || res.status === 503) {
    noteRateLimitResponse(res);
  } else if (res.ok) {
    clearRateLimitBackoff();
  }
  return res;
}

export function invalidateDeltaCache(spreadsheetId?: string): void {
  if (spreadsheetId) {
    spreadsheetCacheMap.delete(spreadsheetId);
    lastMetadataWriteAtMap.delete(spreadsheetId);
  } else {
    spreadsheetCacheMap.clear();
    lastMetadataWriteAtMap.clear();
  }
}

function getCache(spreadsheetId: string): SpreadsheetDeltaCache | null {
  const entry = spreadsheetCacheMap.get(spreadsheetId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    spreadsheetCacheMap.delete(spreadsheetId);
    return null;
  }
  return entry;
}

function safeCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return s.length > 45000 ? s.substring(0, 45000) : s;
}

function norm(h: string): string {
  return String(h || '').trim().toLowerCase();
}

function escapeTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

function findHeaderIdx(headers: string[], aliases: string[]): number {
  for (const a of aliases) {
    const t = a.toLowerCase();
    for (let i = 0; i < headers.length; i++) {
      if (norm(headers[i]) === t) return i;
    }
  }
  return -1;
}

function getLegacyCode(entity: SyncEntityType, record: any): string {
  if (!record) return '';
  if (entity === 'order') return String(record.orderCode || '').trim();
  if (entity === 'purchase') return String(record.billNo || '').trim();
  return String(record.code || '').trim();
}

function buildDescendingRowRanges(rowNumbers: number[]): Array<{ startIndex: number; endIndex: number }> {
  const uniqueSortedDesc = Array.from(new Set(rowNumbers.filter((r) => r >= 2))).sort((a, b) => b - a);
  if (uniqueSortedDesc.length === 0) return [];
  const ranges: Array<{ startIndex: number; endIndex: number }> = [];
  let rangeEnd = uniqueSortedDesc[0];
  let rangeStart = uniqueSortedDesc[0];
  for (let i = 1; i < uniqueSortedDesc.length; i++) {
    const r = uniqueSortedDesc[i];
    if (r === rangeStart - 1) {
      rangeStart = r;
    } else {
      ranges.push({ startIndex: rangeStart - 1, endIndex: rangeEnd });
      rangeStart = r;
      rangeEnd = r;
    }
  }
  ranges.push({ startIndex: rangeStart - 1, endIndex: rangeEnd });
  return ranges;
}

function buildRowForHeaders(
  entity: SyncEntityType,
  headers: string[],
  op: SyncQueueOperation
): string[] {
  const rec = op.payload || {};
  const map: Record<string, string> = {};

  if (entity === 'order') {
    map['mã đơn'] = safeCell(rec.orderCode);
    map['mã gốc quy chiếu'] = safeCell(rec.rootCode);
    map['ngày'] = safeCell(rec.orderDate);
    map['mã kh'] = safeCell(rec.customerCode);
    map['tên kh'] = safeCell(rec.customerName);
    map['mst'] = safeCell(rec.customerTaxCode);
    map['cccd'] = safeCell(rec.customerIdCard);
    map['địa chỉ'] = safeCell(rec.customerAddress);
    map['tổng trước thuế'] = safeCell(rec.totalPreTax);
    map['chiết khấu đơn'] = safeCell(rec.orderDiscount);
    map['thuế gtgt'] = safeCell(rec.totalVat);
    map['tổng thanh toán'] = safeCell(rec.totalAmount);
    map['đã trả'] = safeCell(rec.paidAmount);
    map['còn nợ'] = safeCell(rec.debtAmount);
    map['pt thanh toán'] = safeCell(rec.paymentMethod);
    map['trạng thái giao'] = safeCell(rec.deliveryStatus);
    map['người tạo đơn / bán hàng'] = safeCell(rec.createdByName);
    map['mã người tạo'] = safeCell(rec.createdById);
    map['người sửa gần nhất'] = safeCell(rec.updatedByName);
    map['ghi chú'] = safeCell(rec.notes);
    map['chi tiết mặt hàng (json)'] = safeCell(JSON.stringify(rec.items || []));
  } else if (entity === 'purchase') {
    map['mã phiếu (bill no)'] = safeCell(rec.billNo);
    map['ngày nhập'] = safeCell(rec.purchaseDate);
    map['mã ncc'] = safeCell(rec.supplierCode);
    map['mst ncc'] = safeCell(rec.supplierTaxCode);
    map['tên ncc'] = safeCell(rec.supplierName);
    map['thành tiền'] = safeCell(rec.subtotal);
    map['tổng thuế'] = safeCell(rec.totalVat);
    map['tổng thanh toán'] = safeCell(rec.totalAmount);
    map['đã trả'] = safeCell(rec.paidAmount);
    map['trạng thái tt'] = safeCell(rec.paymentStatus);
    const rawPurJson = JSON.stringify(rec.items || []);
    map['chi tiết mặt hàng (json)'] = rawPurJson.length > 48000 ? '' : rawPurJson;
  } else if (entity === 'customer') {
    map['mã kh'] = safeCell(rec.code);
    map['tên khách hàng'] = safeCell(rec.name);
    map['tên gợi nhớ'] = safeCell(rec.shortName);
    map['mã số thuế'] = safeCell(rec.taxCode);
    map['số điện thoại'] = safeCell(rec.phone);
    map['địa chỉ'] = safeCell(rec.address);
    map['loại kh'] = safeCell(rec.type);
    map['số cccd'] = safeCell(rec.idCard);
    map['ghi chú'] = safeCell(rec.notes);
    map['ngày tạo'] = safeCell(rec.createdAt);
    map['mã phần mềm'] = safeCell(rec.softwareCode);
    map['tên đối chiếu'] = safeCell(rec.reconciliationName);
    map['là đvcc'] = rec.isSupplier ? '1' : '0';
  } else if (entity === 'supplier') {
    map['mã ncc'] = safeCell(rec.code);
    map['tên nhà cung cấp'] = safeCell(rec.name);
    map['tên gợi nhớ'] = safeCell(rec.shortName);
    map['mã số thuế'] = safeCell(rec.taxCode);
    map['số điện thoại'] = safeCell(rec.phone);
    map['địa chỉ'] = safeCell(rec.address);
    map['ghi chú'] = safeCell(rec.notes);
    map['ngày tạo'] = safeCell(rec.createdAt);
    map['mã phần mềm'] = safeCell(rec.softwareCode);
    map['tên đối chiếu'] = safeCell(rec.reconciliationName);
  } else if (entity === 'product') {
    map['mã hh'] = safeCell(rec.code);
    map['tên hàng hóa'] = safeCell(rec.name);
    map['đvt mua'] = safeCell(rec.purchaseUnit);
    map['thuế suất (%)'] = safeCell(rec.vatRate);
    map['sl quy đổi'] = safeCell(rec.conversionRate);
    map['đvt bán'] = safeCell(rec.saleUnit);
    map['nhóm hàng'] = safeCell(rec.category);
    map['tỷ suất lợi nhuận (%)'] = safeCell(rec.profitMargin);
    map['ghi chú'] = safeCell(rec.notes);
    map['mã đối chiếu'] = safeCell(rec.reconciliationCode);
    map['giá bán mặc định'] =
      rec.defaultSalePrice !== undefined && rec.defaultSalePrice !== null && !isNaN(rec.defaultSalePrice)
        ? safeCell(rec.defaultSalePrice)
        : '';
    map['biên độ (+/-)'] =
      rec.priceVariance !== undefined && rec.priceVariance !== null && !isNaN(rec.priceVariance)
        ? safeCell(rec.priceVariance)
        : '';
  } else if (entity === 'debtPayment') {
    map['mã phiếu'] = safeCell(rec.code);
    map['loại'] = safeCell(rec.type);
    map['mã đối tượng'] = safeCell(rec.entityCode);
    map['tên đối tượng'] = safeCell(rec.entityName);
    map['ngày trả nợ'] = safeCell(rec.date);
    map['số tiền'] = safeCell(rec.amount);
    map['pt thanh toán'] = safeCell(rec.paymentMethod);
    map['ghi chú'] = safeCell(rec.notes);
  }

  map['clientid'] = safeCell(op.clientId);
  map['updatedat'] = safeCell(op.updatedAt);
  map['createdby'] = safeCell(op.createdBy);
  map['recordid'] = safeCell(op.recordId);

  return headers.map((h) => {
    const key = norm(h);
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : '';
  });
}

export interface DeltaExecuteResult {
  ok: boolean;
  busy?: boolean;
  paused?: boolean;
  retryAfterMs?: number;
  error?: string;
  serverUpdatedAt?: string;
}

/**
 * Tests connectivity to a deployed Google Apps Script Web App URL.
 */
export async function pingAppsScriptUrl(
  url: string,
  secret?: string,
  spreadsheetId?: string
): Promise<{ ok: boolean; message: string; version?: string }> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    return { ok: false, message: 'URL phải bắt đầu bằng https://script.google.com/...' };
  }
  try {
    const res = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'ping',
        spreadsheetId: spreadsheetId || undefined,
        secret: secret || undefined,
      }),
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        message: 'Endpoint không trả về JSON hợp lệ. Kiểm tra quyền triển khai "Anyone" trên Apps Script.',
      };
    }
    if (json.status === 'ok') {
      return {
        ok: true,
        version: json.version,
        message: `Kết nối thành công tới Apps Script (${json.version || 'OK'})!`,
      };
    }
    return { ok: false, message: json.error || 'Apps Script báo lỗi.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Không thể kết nối tới Apps Script URL.' };
  }
}

async function executeViaAppsScript(
  op: SyncQueueOperation,
  url: string,
  secret: string | undefined,
  spreadsheetId: string | undefined
): Promise<DeltaExecuteResult> {
  try {
    const res = await fetch(url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: op.action,
        entity: op.entity,
        opId: op.opId,
        spreadsheetId: op.spreadsheetId || spreadsheetId || undefined,
        clientId: op.clientId,
        recordId: op.recordId,
        updatedAt: op.updatedAt,
        createdBy: op.createdBy,
        deviceId: op.deviceId,
        deviceName: op.deviceName,
        record: op.payload || null,
        secret: secret || undefined,
      }),
    });

    if (res.status === 429 || res.status === 503) {
      return buildRateLimitResult(res);
    }
    if (!res.ok) {
      return { ok: false, error: `Apps Script HTTP ${res.status}` };
    }

    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: 'Phản hồi không hợp lệ từ Apps Script' };
    }

    if (json.status === 'busy') {
      return { ok: false, busy: true, error: json.error || 'Khóa đồng thời đang bận' };
    }
    if (json.status === 'ok') {
      return { ok: true, serverUpdatedAt: json.serverUpdatedAt || new Date().toISOString() };
    }
    return { ok: false, error: json.error || 'Apps Script từ chối thao tác' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Lỗi mạng khi gửi lên Apps Script' };
  }
}

async function ensureSpreadsheetCache(
  accessToken: string,
  spreadsheetId: string
): Promise<{ cache?: SpreadsheetDeltaCache; error?: DeltaExecuteResult }> {
  const existing = getCache(spreadsheetId);
  if (existing) return { cache: existing };

  const metaRes = await pacedSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (metaRes.status === 429 || metaRes.status === 503) {
    return { error: buildRateLimitResult(metaRes) };
  }
  if (!metaRes.ok) {
    return { error: { ok: false, error: `Lỗi đọc cấu trúc Google Sheets (${metaRes.status})` } };
  }
  const metaJson = await metaRes.json();
  const sheets = ((metaJson.sheets || []) as Array<{ properties: SheetPropertiesInfo }>).map(
    (s) => s.properties
  );
  const cache: SpreadsheetDeltaCache = {
    fetchedAt: Date.now(),
    sheets,
    headersByTab: new Map(),
    metaLastSyncedAtRow: null,
    metaDeletedOrdersRow: null,
  };
  spreadsheetCacheMap.set(spreadsheetId, cache);
  return { cache };
}

async function ensureTabExists(
  accessToken: string,
  spreadsheetId: string,
  cache: SpreadsheetDeltaCache,
  tabName: string,
  minCols: number
): Promise<{ sheet?: SheetPropertiesInfo; error?: DeltaExecuteResult }> {
  const found = cache.sheets.find((s) => s.title === tabName);
  if (found) return { sheet: found };

  const addRes = await pacedSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabName,
                gridProperties: { rowCount: 1000, columnCount: Math.max(26, minCols) },
              },
            },
          },
        ],
      }),
    }
  );
  if (addRes.status === 429 || addRes.status === 503) {
    return { error: buildRateLimitResult(addRes) };
  }
  if (!addRes.ok) {
    return { error: { ok: false, error: `Không thể tạo sheet '${tabName}'` } };
  }
  const addJson = await addRes.json();
  const props = addJson.replies?.[0]?.addSheet?.properties as SheetPropertiesInfo | undefined;
  if (props) {
    cache.sheets.push(props);
  }
  return { sheet: props };
}

async function ensureColumnCapacity(
  accessToken: string,
  spreadsheetId: string,
  sheetInfo: SheetPropertiesInfo,
  neededCols: number
): Promise<boolean> {
  const current = sheetInfo.gridProperties?.columnCount || 26;
  if (neededCols <= current) return true;
  const expandRes = await pacedSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            appendDimension: {
              sheetId: sheetInfo.sheetId,
              dimension: 'COLUMNS',
              length: neededCols - current,
            },
          },
        ],
      }),
    }
  );
  if (!expandRes.ok) return false;
  if (!sheetInfo.gridProperties) {
    sheetInfo.gridProperties = { rowCount: 1000, columnCount: neededCols };
  } else {
    sheetInfo.gridProperties.columnCount = neededCols;
  }
  return true;
}

async function ensureTabHeaders(
  accessToken: string,
  spreadsheetId: string,
  cache: SpreadsheetDeltaCache,
  sheetInfo: SheetPropertiesInfo,
  requiredHeaders: string[],
  allowWriteMissing: boolean
): Promise<{ headers?: string[]; error?: DeltaExecuteResult }> {
  const tabName = sheetInfo.title;
  const escaped = escapeTab(tabName);
  let headers = cache.headersByTab.get(tabName);

  if (!headers) {
    const maxCol = Math.max(sheetInfo.gridProperties?.columnCount || 26, requiredHeaders.length);
    const hdrRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${escaped}!A1:${getColumnLetter(maxCol)}1`
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (hdrRes.status === 429 || hdrRes.status === 503) {
      return { error: buildRateLimitResult(hdrRes) };
    }
    if (!hdrRes.ok) {
      return { error: { ok: false, error: `Lỗi đọc tiêu đề '${tabName}' (${hdrRes.status})` } };
    }
    const hdrJson = await hdrRes.json();
    headers = ((hdrJson.values?.[0] || []) as string[]).map((v) => String(v || ''));
    cache.headersByTab.set(tabName, headers);
  }

  if (headers.length === 0) {
    if (!allowWriteMissing) return { headers: [] };
    const nextHeaders = [...requiredHeaders];
    if (!(await ensureColumnCapacity(accessToken, spreadsheetId, sheetInfo, nextHeaders.length))) {
      return { error: { ok: false, error: `Không thể mở rộng cột cho '${tabName}'` } };
    }
    const putRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${escaped}!A1:${getColumnLetter(nextHeaders.length)}1`
      )}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [nextHeaders] }),
      }
    );
    if (putRes.status === 429 || putRes.status === 503) {
      return { error: buildRateLimitResult(putRes) };
    }
    if (!putRes.ok) {
      return { error: { ok: false, error: `Lỗi ghi tiêu đề '${tabName}'` } };
    }
    cache.headersByTab.set(tabName, nextHeaders);
    return { headers: nextHeaders };
  }

  if (allowWriteMissing) {
    const missing = requiredHeaders.filter((reqH) => findHeaderIdx(headers!, [reqH]) === -1);
    if (missing.length > 0) {
      const neededCols = headers.length + missing.length;
      if (!(await ensureColumnCapacity(accessToken, spreadsheetId, sheetInfo, neededCols))) {
        return { error: { ok: false, error: `Không thể mở rộng cột cho '${tabName}'` } };
      }
      const startCol = headers.length + 1;
      const endCol = headers.length + missing.length;
      const putRes = await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${escaped}!${getColumnLetter(startCol)}1:${getColumnLetter(endCol)}1`
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [missing] }),
        }
      );
      if (putRes.status === 429 || putRes.status === 503) {
        return { error: buildRateLimitResult(putRes) };
      }
      if (!putRes.ok) {
        return { error: { ok: false, error: `Lỗi bổ sung cột cho '${tabName}'` } };
      }
      headers = [...headers, ...missing];
      cache.headersByTab.set(tabName, headers);
    }
  }

  return { headers };
}

interface ColumnFetchSpec {
  key: string;
  tabName: string;
  colIndex: number; // 0-based
  expectedHeader: string;
}

/**
 * Fetches ONLY specified key columns via ONE single `values:batchGet` (`majorDimension=COLUMNS`).
 * Avoids downloading massive JSON columns or unused data columns!
 * Returns null if a header mismatch is detected (signals caller to invalidate header cache & retry).
 */
async function fetchKeyColumnsBatch(
  accessToken: string,
  spreadsheetId: string,
  specs: ColumnFetchSpec[]
): Promise<{
  columns?: Map<string, string[]>;
  headerMismatch?: boolean;
  error?: DeltaExecuteResult;
}> {
  const columns = new Map<string, string[]>();
  const activeSpecs = specs.filter((s) => s.colIndex >= 0);
  if (activeSpecs.length === 0) return { columns };

  const query = activeSpecs
    .map((s) => {
      const col = getColumnLetter(s.colIndex + 1);
      return `ranges=${encodeURIComponent(`${escapeTab(s.tabName)}!${col}:${col}`)}`;
    })
    .join('&');

  const res = await pacedSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?majorDimension=COLUMNS&${query}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (res.status === 429 || res.status === 503) {
    return { error: buildRateLimitResult(res) };
  }
  if (!res.ok) {
    return { error: { ok: false, error: `Lỗi đọc cột khóa Google Sheets (${res.status})` } };
  }

  const json = await res.json();
  const valueRanges = (json.valueRanges || []) as Array<{ values?: string[][] }>;

  for (let i = 0; i < activeSpecs.length; i++) {
    const spec = activeSpecs[i];
    const colArr = ((valueRanges[i]?.values?.[0] || []) as string[]).map((v) => String(v ?? ''));
    if (
      colArr.length > 0 &&
      spec.expectedHeader &&
      norm(colArr[0]) !== norm(spec.expectedHeader)
    ) {
      return { headerMismatch: true };
    }
    columns.set(spec.key, colArr);
  }

  return { columns };
}

/**
 * High-speed batched direct Google Sheets API v4 delta executor:
 * - Caches spreadsheet tab metadata, headers, and Metadata row indices (TTL 5 min).
 * - Fetches ONLY tiny key columns (skipping multi-MB JSON columns!) in ONE values:batchGet call.
 * - Batches ALL creates, updates, deletes, OrderDetails, and PurchaseDetails in ONE flush per entity.
 * - NEVER clears full sheets and remains 100% idempotent by clientId.
 */
async function executeViaSheetsApiDeltaBatch(
  ops: SyncQueueOperation[],
  accessToken: string,
  spreadsheetId: string,
  isRetryAfterCacheReset = false
): Promise<Map<string, DeltaExecuteResult>> {
  const results = new Map<string, DeltaExecuteResult>();
  const failAll = (res: DeltaExecuteResult) => {
    for (const op of ops) results.set(op.opId, res);
    return results;
  };
  if (ops.length === 0) return results;

  const remainingCooldown = getRateLimitRemainingMs();
  if (remainingCooldown > 0) {
    return failAll({
      ok: false,
      busy: true,
      retryAfterMs: remainingCooldown,
      error: 'Đang tạm giãn nhịp đồng bộ để tránh giới hạn tần suất Google Sheets API',
    });
  }

  const entity = ops[0].entity;
  const tabName = ENTITY_TAB_MAP[entity];
  const requiredHeaders = ENTITY_HEADERS_MAP[entity];
  const escapedTab = escapeTab(tabName);

  try {
    // 1. Coalesce duplicate ops for the same clientId within this batch (keep latest op)
    const dedupMap = new Map<string, SyncQueueOperation>();
    const supersededOps: SyncQueueOperation[] = [];
    for (const op of ops) {
      const key = op.clientId || op.recordId || op.opId;
      const prev = dedupMap.get(key);
      if (prev) supersededOps.push(prev);
      dedupMap.set(key, op);
    }
    const effectiveOps = Array.from(dedupMap.values());
    const hasWrites = effectiveOps.some((o) => o.action !== 'delete');

    // 2. Load cached spreadsheet structure + ensure primary (and detail) tabs & headers exist
    const cacheRes = await ensureSpreadsheetCache(accessToken, spreadsheetId);
    if (cacheRes.error || !cacheRes.cache) {
      return failAll(cacheRes.error || { ok: false, error: 'Không đọc được cấu trúc Google Sheets' });
    }
    const cache = cacheRes.cache;

    const mainTabRes = await ensureTabExists(accessToken, spreadsheetId, cache, tabName, requiredHeaders.length);
    if (mainTabRes.error || !mainTabRes.sheet) {
      return failAll(mainTabRes.error || { ok: false, error: `Không thể truy cập sheet '${tabName}'` });
    }
    const mainSheet = mainTabRes.sheet;

    const mainHdrRes = await ensureTabHeaders(
      accessToken,
      spreadsheetId,
      cache,
      mainSheet,
      requiredHeaders,
      hasWrites
    );
    if (mainHdrRes.error || !mainHdrRes.headers) {
      return failAll(mainHdrRes.error || { ok: false, error: `Không đọc được tiêu đề '${tabName}'` });
    }
    const headers = mainHdrRes.headers;

    // Prepare detail tab metadata & headers in parallel when entity is order or purchase
    let detailSheet: SheetPropertiesInfo | undefined;
    let detailHeaders: string[] = [];
    let detailRequiredHeaders: string[] = [];
    const orderDetailMatrices = new Map<string, (string | number)[][]>();
    const purchaseDetailMatrices = new Map<string, (string | number)[][]>();

    if (entity === 'order') {
      const allVatHeaders = new Set<string>(ORDER_DETAILS_BASE_HEADERS);
      for (const op of effectiveOps) {
        if (op.action !== 'delete' && op.payload && Array.isArray(op.payload.items) && op.payload.items.length > 0) {
          const mat = buildOrderDetailsMatrix([op.payload]);
          orderDetailMatrices.set(op.opId, mat);
          (mat[0] as string[]).forEach((h) => allVatHeaders.add(h));
        }
      }
      detailRequiredHeaders = [...Array.from(allVatHeaders)];
      for (const mh of ORDER_DETAILS_META_HEADERS) {
        if (findHeaderIdx(detailRequiredHeaders, [mh]) === -1) detailRequiredHeaders.push(mh);
      }
      const needDetailTab = orderDetailMatrices.size > 0;
      const existingDetailTab = cache.sheets.find((s) => s.title === ORDER_DETAILS_TAB);
      if (existingDetailTab || needDetailTab) {
        const dtRes = await ensureTabExists(
          accessToken,
          spreadsheetId,
          cache,
          ORDER_DETAILS_TAB,
          Math.max(32, detailRequiredHeaders.length)
        );
        if (dtRes.error) return failAll(dtRes.error);
        detailSheet = dtRes.sheet;
        if (detailSheet) {
          const dhRes = await ensureTabHeaders(
            accessToken,
            spreadsheetId,
            cache,
            detailSheet,
            detailRequiredHeaders,
            needDetailTab
          );
          if (dhRes.error) return failAll(dhRes.error);
          detailHeaders = dhRes.headers || [];
        }
      }
    } else if (entity === 'purchase') {
      for (const op of effectiveOps) {
        if (op.action !== 'delete' && op.payload) {
          purchaseDetailMatrices.set(op.opId, buildPurchaseDetailsMatrix([op.payload]));
        }
      }
      detailRequiredHeaders = [...PURCHASE_DETAILS_BASE_HEADERS, ...PURCHASE_DETAILS_META_HEADERS];
      const needDetailTab = purchaseDetailMatrices.size > 0;
      const existingDetailTab = cache.sheets.find((s) => s.title === PURCHASE_DETAILS_TAB);
      if (existingDetailTab || needDetailTab) {
        const dtRes = await ensureTabExists(
          accessToken,
          spreadsheetId,
          cache,
          PURCHASE_DETAILS_TAB,
          Math.max(26, detailRequiredHeaders.length)
        );
        if (dtRes.error) return failAll(dtRes.error);
        detailSheet = dtRes.sheet;
        if (detailSheet) {
          const dhRes = await ensureTabHeaders(
            accessToken,
            spreadsheetId,
            cache,
            detailSheet,
            detailRequiredHeaders,
            needDetailTab
          );
          if (dhRes.error) return failAll(dhRes.error);
          detailHeaders = dhRes.headers || [];
        }
      }
    }

    // 3. ONE SINGLE values:batchGet for ONLY key columns of primary tab + detail tab!
    const idxClientId = findHeaderIdx(headers, ['clientid']);
    const idxRecordId = findHeaderIdx(headers, ['recordid']);
    const idxRootCode = findHeaderIdx(headers, ['mã gốc quy chiếu', 'rootcode']);
    const idxLegacyCode = findHeaderIdx(headers, LEGACY_KEY_HEADERS[entity]);
    const idxUpdatedAt = findHeaderIdx(headers, ['updatedat']);

    const specs: ColumnFetchSpec[] = [
      { key: 'm:cid', tabName, colIndex: idxClientId, expectedHeader: headers[idxClientId] || '' },
      { key: 'm:rid', tabName, colIndex: idxRecordId, expectedHeader: headers[idxRecordId] || '' },
      { key: 'm:root', tabName, colIndex: idxRootCode, expectedHeader: headers[idxRootCode] || '' },
      { key: 'm:code', tabName, colIndex: idxLegacyCode, expectedHeader: headers[idxLegacyCode] || '' },
      { key: 'm:upd', tabName, colIndex: idxUpdatedAt, expectedHeader: headers[idxUpdatedAt] || '' },
    ];

    let dIdxStt = -1;
    let dIdxCode = -1;
    let dIdxProdCode = -1;
    let dIdxProdName = -1;
    let dIdxRoot = -1;
    let dIdxCid = -1;
    let dIdxRid = -1;
    const detailTabName = entity === 'order' ? ORDER_DETAILS_TAB : PURCHASE_DETAILS_TAB;

    if (detailSheet && detailHeaders.length > 0) {
      dIdxStt = findHeaderIdx(detailHeaders, ['stt']);
      dIdxCode =
        entity === 'order'
          ? findHeaderIdx(detailHeaders, ['mã đơn', 'mã đơn hàng', 'ordercode'])
          : findHeaderIdx(detailHeaders, ['mã phiếu (bill no)', 'mã phiếu', 'bill no', 'billno']);
      dIdxProdCode = findHeaderIdx(detailHeaders, ['mã hh', 'mã hàng hóa']);
      dIdxProdName =
        entity === 'order'
          ? findHeaderIdx(detailHeaders, ['tên hh', 'tên hàng hóa'])
          : findHeaderIdx(detailHeaders, ['tên hàng hóa', 'tên hh']);
      dIdxRoot = entity === 'order' ? findHeaderIdx(detailHeaders, ['mã gốc quy chiếu', 'rootcode']) : -1;
      dIdxCid = findHeaderIdx(detailHeaders, ['clientid']);
      dIdxRid = findHeaderIdx(detailHeaders, ['recordid']);

      specs.push(
        { key: 'd:stt', tabName: detailTabName, colIndex: dIdxStt, expectedHeader: detailHeaders[dIdxStt] || '' },
        { key: 'd:code', tabName: detailTabName, colIndex: dIdxCode, expectedHeader: detailHeaders[dIdxCode] || '' },
        { key: 'd:pcode', tabName: detailTabName, colIndex: dIdxProdCode, expectedHeader: detailHeaders[dIdxProdCode] || '' },
        { key: 'd:pname', tabName: detailTabName, colIndex: dIdxProdName, expectedHeader: detailHeaders[dIdxProdName] || '' },
        { key: 'd:root', tabName: detailTabName, colIndex: dIdxRoot, expectedHeader: detailHeaders[dIdxRoot] || '' },
        { key: 'd:cid', tabName: detailTabName, colIndex: dIdxCid, expectedHeader: detailHeaders[dIdxCid] || '' },
        { key: 'd:rid', tabName: detailTabName, colIndex: dIdxRid, expectedHeader: detailHeaders[dIdxRid] || '' }
      );
    }

    const colFetch = await fetchKeyColumnsBatch(accessToken, spreadsheetId, specs);
    if (colFetch.headerMismatch) {
      invalidateDeltaCache(spreadsheetId);
      if (!isRetryAfterCacheReset) {
        return executeViaSheetsApiDeltaBatch(ops, accessToken, spreadsheetId, true);
      }
      return failAll({ ok: false, error: `Cấu trúc cột sheet '${tabName}' thay đổi đột ngột` });
    }
    if (colFetch.error || !colFetch.columns) {
      return failAll(colFetch.error || { ok: false, error: `Lỗi đọc dữ liệu '${tabName}'` });
    }

    const cols = colFetch.columns;
    const mCidCol = cols.get('m:cid') || [];
    const mRidCol = cols.get('m:rid') || [];
    const mRootCol = cols.get('m:root') || [];
    const mCodeCol = cols.get('m:code') || [];
    const mUpdCol = cols.get('m:upd') || [];
    const mainRowCount = Math.max(mCidCol.length, mRidCol.length, mRootCol.length, mCodeCol.length, 1);

    // Build fast O(1) lookup maps for primary tab matching
    const cidToRow = new Map<string, number>();
    const ridToRow = new Map<string, number>();
    const rootToRow = new Map<string, number>();
    const legacyCodeToRow = new Map<string, number>();

    for (let i = 1; i < mainRowCount; i++) {
      const sheetRow = i + 1;
      const cid = (mCidCol[i] || '').trim();
      const rid = (mRidCol[i] || '').trim();
      const root = (mRootCol[i] || '').trim().toUpperCase();
      const code = (mCodeCol[i] || '').trim().toLowerCase();
      if (cid && !cidToRow.has(cid)) cidToRow.set(cid, sheetRow);
      if (rid && !ridToRow.has(rid)) ridToRow.set(rid, sheetRow);
      if (root && !rootToRow.has(root)) rootToRow.set(root, sheetRow);
      if (!cid && code && !legacyCodeToRow.has(code)) legacyCodeToRow.set(code, sheetRow);
    }

    // 4. Plan primary tab updates, appends, deletes, tombstones, and active detail ops
    const serverNow = new Date().toISOString();
    const updateData: Array<{ range: string; values: string[][] }> = [];
    const appendValues: string[][] = [];
    const deleteRowNumbers: number[] = [];
    const detailActiveOps: SyncQueueOperation[] = [];
    const orderTombstones: Array<{
      id: string;
      rootCode?: string;
      orderCode?: string;
      deletedAt: string;
      deletedByName?: string;
    }> = [];
    const opServerTimes = new Map<string, string>();

    for (const op of effectiveOps) {
      const targetCid = String(op.clientId || '').trim();
      const targetRid = String(op.recordId || '').trim();
      const targetRoot = String(op.payload?.rootCode || '').trim().toUpperCase();
      const targetCode = getLegacyCode(entity, op.payload).toLowerCase();

      const matchRowIdx =
        (targetCid ? cidToRow.get(targetCid) : undefined) ??
        (targetRid ? ridToRow.get(targetRid) : undefined) ??
        (targetRoot ? rootToRow.get(targetRoot) : undefined) ??
        (targetCode ? legacyCodeToRow.get(targetCode) : undefined) ??
        -1;

      if (op.action === 'delete') {
        if (matchRowIdx >= 2) {
          deleteRowNumbers.push(matchRowIdx);
        }
        if (entity === 'order') {
          detailActiveOps.push(op);
          orderTombstones.push({
            id: op.recordId || op.clientId,
            rootCode: op.payload?.rootCode,
            orderCode: op.payload?.orderCode,
            deletedAt: op.updatedAt || serverNow,
            deletedByName: op.createdBy,
          });
        } else if (entity === 'purchase') {
          detailActiveOps.push(op);
        }
        opServerTimes.set(op.opId, serverNow);
        continue;
      }

      // create or update
      if (matchRowIdx >= 2) {
        const existingUpd = (mUpdCol[matchRowIdx - 1] || '').trim();
        if (existingUpd) {
          const existingMs = new Date(existingUpd).getTime();
          const incomingMs = new Date(op.updatedAt).getTime();
          if (!isNaN(existingMs) && !isNaN(incomingMs) && existingMs > incomingMs) {
            opServerTimes.set(op.opId, existingUpd);
            continue;
          }
        }
        const rowValues = buildRowForHeaders(entity, headers, op);
        updateData.push({
          range: `${escapedTab}!A${matchRowIdx}:${getColumnLetter(rowValues.length)}${matchRowIdx}`,
          values: [rowValues],
        });
      } else {
        const rowValues = buildRowForHeaders(entity, headers, op);
        appendValues.push(rowValues);
      }
      if (entity === 'order' || entity === 'purchase') {
        detailActiveOps.push(op);
      }
      opServerTimes.set(op.opId, serverNow);
    }

    // 5. Execute primary tab writes (updates & appends BEFORE deletes to preserve row indices!)
    const mainWriteTasks: Promise<Response>[] = [];
    if (updateData.length > 0) {
      mainWriteTasks.push(
        pacedSheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              valueInputOption: 'RAW',
              data: updateData,
            }),
          }
        )
      );
    }
    if (appendValues.length > 0) {
      const appendRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
      mainWriteTasks.push(
        pacedSheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
            appendRange
          )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ values: appendValues }),
          }
        )
      );
    }

    // Prepare detail tab batch task in parallel with primary tab writes!
    const detailPromise =
      (entity === 'order' || entity === 'purchase') &&
      detailSheet &&
      detailHeaders.length > 0 &&
      detailActiveOps.length > 0
        ? applyDetailsBatchWrites({
            accessToken,
            spreadsheetId,
            entity,
            detailSheet,
            detailHeaders,
            activeOps: detailActiveOps,
            orderDetailMatrices,
            purchaseDetailMatrices,
            cols,
          })
        : Promise.resolve<DeltaExecuteResult>({ ok: true });

    // Update Metadata lastSyncedAt (cached row -> 1 single PUT!) in parallel
    const metaTask = touchMetadataTimestampCached(accessToken, spreadsheetId, cache, serverNow);
    const tombstoneTask =
      orderTombstones.length > 0
        ? appendOrderTombstonesCached(accessToken, spreadsheetId, cache, orderTombstones)
        : Promise.resolve();

    const [mainResponses, detailRes] = await Promise.all([
      Promise.all(mainWriteTasks),
      detailPromise,
      metaTask,
      tombstoneTask,
    ]);

    for (const res of mainResponses) {
      if (res.status === 429 || res.status === 503) {
        return failAll(buildRateLimitResult(res));
      }
      if (!res.ok) {
        if (res.status === 400 || res.status === 404) invalidateDeltaCache(spreadsheetId);
        return failAll({ ok: false, error: `Lỗi ghi dữ liệu lên '${tabName}' (${res.status})` });
      }
    }

    if (!detailRes.ok) {
      return failAll(detailRes);
    }

    // Run primary tab deletes AFTER updates/appends so row indices remain exact
    if (deleteRowNumbers.length > 0) {
      const ranges = buildDescendingRowRanges(deleteRowNumbers);
      const delRes = await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            requests: ranges.map((range) => ({
              deleteDimension: {
                range: {
                  sheetId: mainSheet.sheetId,
                  dimension: 'ROWS',
                  startIndex: range.startIndex,
                  endIndex: range.endIndex,
                },
              },
            })),
          }),
        }
      );
      if (delRes.status === 429 || delRes.status === 503) {
        return failAll(buildRateLimitResult(delRes));
      }
      if (!delRes.ok) {
        return failAll({ ok: false, error: `Lỗi xóa dòng trên '${tabName}'` });
      }
    }

    // Mark all effective and superseded ops succeeded
    for (const op of effectiveOps) {
      results.set(op.opId, { ok: true, serverUpdatedAt: opServerTimes.get(op.opId) || serverNow });
    }
    for (const dup of supersededOps) {
      results.set(dup.opId, { ok: true, serverUpdatedAt: serverNow });
    }
    return results;
  } catch (err: any) {
    invalidateDeltaCache(spreadsheetId);
    return failAll({ ok: false, error: err?.message || 'Lỗi khi ghi delta lên Google Sheets' });
  }
}

async function applyDetailsBatchWrites(params: {
  accessToken: string;
  spreadsheetId: string;
  entity: 'order' | 'purchase';
  detailSheet: SheetPropertiesInfo;
  detailHeaders: string[];
  activeOps: SyncQueueOperation[];
  orderDetailMatrices: Map<string, (string | number)[][]>;
  purchaseDetailMatrices: Map<string, (string | number)[][]>;
  cols: Map<string, string[]>;
}): Promise<DeltaExecuteResult> {
  const {
    accessToken,
    spreadsheetId,
    entity,
    detailSheet,
    detailHeaders,
    activeOps,
    orderDetailMatrices,
    purchaseDetailMatrices,
    cols,
  } = params;

  const escapedTab = escapeTab(detailSheet.title);
  const dSttCol = cols.get('d:stt') || [];
  const dCodeCol = cols.get('d:code') || [];
  const dPcodeCol = cols.get('d:pcode') || [];
  const dPnameCol = cols.get('d:pname') || [];
  const dRootCol = cols.get('d:root') || [];
  const dCidCol = cols.get('d:cid') || [];
  const dRidCol = cols.get('d:rid') || [];
  const rowCount = Math.max(
    dSttCol.length,
    dCodeCol.length,
    dPcodeCol.length,
    dPnameCol.length,
    dRootCol.length,
    dCidCol.length,
    dRidCol.length,
    1
  );

  const targetCids = new Set<string>();
  const targetRids = new Set<string>();
  const targetRoots = new Set<string>();
  const targetCodes = new Set<string>();
  const opFirstStt = new Map<string, number>();

  for (const op of activeOps) {
    const cid = String(op.clientId || '').trim();
    const rid = String(op.recordId || '').trim();
    const root = entity === 'order' ? String(op.payload?.rootCode || '').trim().toUpperCase() : '';
    const code = getLegacyCode(entity, op.payload).toLowerCase();
    if (cid) targetCids.add(cid);
    if (rid) targetRids.add(rid);
    if (root) targetRoots.add(root);
    if (code) targetCodes.add(code);
  }

  // Single O(N) pass over detail key columns to collect ALL matched rows for ALL ops in batch!
  const matchedRowNumbers = new Set<number>();
  let maxStt = 0;

  for (let i = 1; i < rowCount; i++) {
    const rowCid = (dCidCol[i] || '').trim();
    const rowRid = (dRidCol[i] || '').trim();
    const rowRoot = (dRootCol[i] || '').trim().toUpperCase();
    const rowCode = (dCodeCol[i] || '').trim().toLowerCase();
    const parsedStt = Number(dSttCol[i] || 0);

    const directHit =
      (rowCid && targetCids.has(rowCid)) ||
      (rowRid && targetRids.has(rowRid)) ||
      (rowRoot && targetRoots.has(rowRoot));

    if (directHit) {
      matchedRowNumbers.add(i + 1);
      if (!isNaN(parsedStt) && parsedStt > 0) {
        const key = rowCid || rowRid || rowRoot;
        if (!opFirstStt.has(key)) opFirstStt.set(key, parsedStt);
      }
      continue;
    }

    const noIdentity = !rowCid && !rowRid && !rowRoot;
    if (noIdentity && rowCode && targetCodes.has(rowCode)) {
      matchedRowNumbers.add(i + 1);
      if (!isNaN(parsedStt) && parsedStt > 0 && !opFirstStt.has(rowCode)) {
        opFirstStt.set(rowCode, parsedStt);
      }
      // Include consecutive blank continuation rows for legacy multi-item orders/bills
      let j = i + 1;
      while (j < rowCount) {
        const nCid = (dCidCol[j] || '').trim();
        const nRid = (dRidCol[j] || '').trim();
        const nRoot = (dRootCol[j] || '').trim();
        const nCode = (dCodeCol[j] || '').trim();
        const nPcode = (dPcodeCol[j] || '').trim();
        const nPname = (dPnameCol[j] || '').trim();
        if (nCid || nRid || nRoot || nCode) break;
        if (!nPcode && !nPname) break;
        matchedRowNumbers.add(j + 1);
        j++;
      }
      i = j - 1;
      continue;
    }

    if (!isNaN(parsedStt) && parsedStt > maxStt) maxStt = parsedStt;
  }

  // Delete ALL matched old detail rows in ONE batchUpdate call (descending contiguous ranges)
  if (matchedRowNumbers.size > 0) {
    const deleteRanges = buildDescendingRowRanges(Array.from(matchedRowNumbers));
    const delRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: deleteRanges.map((range) => ({
            deleteDimension: {
              range: {
                sheetId: detailSheet.sheetId,
                dimension: 'ROWS',
                startIndex: range.startIndex,
                endIndex: range.endIndex,
              },
            },
          })),
        }),
      }
    );
    if (delRes.status === 429 || delRes.status === 503) {
      return buildRateLimitResult(delRes);
    }
    if (!delRes.ok) {
      return { ok: false, error: `Lỗi xóa dòng cũ trên '${detailSheet.title}'` };
    }
  }

  // Build ALL appended rows for ALL modified orders/bills in this batch
  const rowsToAppend: (string | number)[][] = [];
  let runningStt = maxStt + 1;

  for (const op of activeOps) {
    if (op.action === 'delete') continue;
    const mat =
      entity === 'order' ? orderDetailMatrices.get(op.opId) : purchaseDetailMatrices.get(op.opId);
    if (!mat || mat.length <= 1) continue;

    const srcHeaders = mat[0] as string[];
    const headerIndexMap = new Map<string, number>();
    srcHeaders.forEach((h, idx) => headerIndexMap.set(norm(h), idx));

    const cid = String(op.clientId || '').trim();
    const rid = String(op.recordId || '').trim();
    const root = entity === 'order' ? String(op.payload?.rootCode || '').trim().toUpperCase() : '';
    const code = getLegacyCode(entity, op.payload).toLowerCase();
    const reusedStt =
      opFirstStt.get(cid) ?? opFirstStt.get(rid) ?? opFirstStt.get(root) ?? opFirstStt.get(code);
    const startStt = reusedStt !== undefined ? reusedStt : runningStt;
    if (reusedStt === undefined) {
      runningStt += mat.length - 1;
    }

    for (let rIdx = 1; rIdx < mat.length; rIdx++) {
      const srcRow = mat[rIdx];
      const outRow: (string | number)[] = detailHeaders.map((h) => {
        const key = norm(h);
        if (key === 'stt') return startStt + (rIdx - 1);
        if (entity === 'order' && key === 'mã gốc quy chiếu') return safeCell(op.payload?.rootCode);
        if (key === 'clientid') return safeCell(op.clientId);
        if (key === 'recordid') return safeCell(op.recordId);
        if (key === 'updatedat') return safeCell(op.updatedAt);
        const srcCol = headerIndexMap.get(key);
        return srcCol !== undefined && srcCol < srcRow.length ? srcRow[srcCol] : '';
      });
      rowsToAppend.push(outRow);
    }
  }

  // Append ALL detail rows in ONE single HTTP request!
  if (rowsToAppend.length > 0) {
    const appendRange = `${escapedTab}!A1:${getColumnLetter(detailHeaders.length)}1`;
    const appRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        appendRange
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: rowsToAppend }),
      }
    );
    if (appRes.status === 429 || appRes.status === 503) {
      return buildRateLimitResult(appRes);
    }
    if (!appRes.ok) {
      return { ok: false, error: `Lỗi thêm chi tiết vào '${detailSheet.title}'` };
    }
  }

  return { ok: true };
}

async function touchMetadataTimestampCached(
  accessToken: string,
  spreadsheetId: string,
  cache: SpreadsheetDeltaCache,
  isoTime: string
): Promise<void> {
  const lastWritten = lastMetadataWriteAtMap.get(spreadsheetId) || 0;
  if (Date.now() - lastWritten < METADATA_TOUCH_THROTTLE_MS) {
    return;
  }
  try {
    if (cache.metaLastSyncedAtRow && cache.metaLastSyncedAtRow >= 1) {
      const putRes = await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `'Metadata'!B${cache.metaLastSyncedAtRow}`
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [[isoTime]] }),
        }
      );
      if (putRes.ok) {
        lastMetadataWriteAtMap.set(spreadsheetId, Date.now());
        return;
      }
      if (putRes.status === 429 || putRes.status === 503) return;
      cache.metaLastSyncedAtRow = null;
    }

    const readRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        "'Metadata'!A1:A200"
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!readRes.ok) return;
    const json = await readRes.json();
    const rows = (json.values || []) as string[][];
    const lastIdx = rows.findIndex((r) => String(r?.[0] || '').trim() === 'lastSyncedAt');
    const delIdx = rows.findIndex((r) => String(r?.[0] || '').trim() === 'deletedOrdersJson');
    cache.metaDeletedOrdersRow = delIdx >= 0 ? delIdx + 1 : null;

    if (lastIdx >= 0) {
      cache.metaLastSyncedAtRow = lastIdx + 1;
      const putRes = await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `'Metadata'!B${lastIdx + 1}`
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [[isoTime]] }),
        }
      );
      if (putRes.ok) {
        lastMetadataWriteAtMap.set(spreadsheetId, Date.now());
      }
    } else {
      const appRes = await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          "'Metadata'!A1:C1"
        )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [['lastSyncedAt', isoTime, 'Thời gian đồng bộ']] }),
        }
      );
      if (appRes.ok) {
        cache.metaLastSyncedAtRow = rows.length + 1;
        lastMetadataWriteAtMap.set(spreadsheetId, Date.now());
      }
    }
  } catch {
    // Non-fatal metadata update
  }
}

async function appendOrderTombstonesCached(
  accessToken: string,
  spreadsheetId: string,
  cache: SpreadsheetDeltaCache,
  tombstones: Array<{
    id: string;
    rootCode?: string;
    orderCode?: string;
    deletedAt: string;
    deletedByName?: string;
  }>
): Promise<void> {
  try {
    const readRes = await pacedSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        "'Metadata'!A1:B200"
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!readRes.ok) return;
    const json = await readRes.json();
    const rows = (json.values || []) as string[][];
    const idx = rows.findIndex((r) => String(r?.[0] || '').trim() === 'deletedOrdersJson');
    let list: any[] = [];
    if (idx >= 0 && rows[idx]?.[1]) {
      try {
        const parsed = JSON.parse(String(rows[idx][1]));
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        // ignore
      }
    }
    list.unshift(...tombstones);
    let compact = JSON.stringify(list.slice(0, 400));
    if (compact.length > 40000) compact = JSON.stringify(list.slice(0, 150));

    if (idx >= 0) {
      cache.metaDeletedOrdersRow = idx + 1;
      await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `'Metadata'!B${idx + 1}`
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [[compact]] }),
        }
      );
    } else {
      await pacedSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          "'Metadata'!A1:C1"
        )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [['deletedOrdersJson', compact, 'Danh sách đơn hàng đã xóa']] }),
        }
      );
      cache.metaDeletedOrdersRow = rows.length + 1;
    }
  } catch {
    // Non-fatal tombstone update
  }
}

/**
 * Executes a single delta operation (`create` | `update` | `delete`) safely.
 */
export async function executeDeltaOperation(
  op: SyncQueueOperation,
  settings: AppSettings | undefined,
  accessToken: string | null,
  fallbackSpreadsheetId?: string
): Promise<DeltaExecuteResult> {
  const map = await executeDeltaBatch([op], settings, accessToken, fallbackSpreadsheetId);
  return map.get(op.opId) || { ok: false, error: 'Không nhận được kết quả đồng bộ' };
}

/**
 * High-speed batched delta executor for ops sharing the same (spreadsheetId, entity).
 * Falls back to Apps Script sequentially only if `settings.appsScriptUrl` is configured.
 */
export async function executeDeltaBatch(
  ops: SyncQueueOperation[],
  settings: AppSettings | undefined,
  accessToken: string | null,
  fallbackSpreadsheetId?: string
): Promise<Map<string, DeltaExecuteResult>> {
  const results = new Map<string, DeltaExecuteResult>();
  if (ops.length === 0) return results;

  const spreadsheetId = ops[0].spreadsheetId || fallbackSpreadsheetId;

  if (settings?.appsScriptUrl && settings.appsScriptUrl.trim()) {
    for (const op of ops) {
      const r = await executeViaAppsScript(
        op,
        settings.appsScriptUrl,
        settings.appsScriptSecret,
        spreadsheetId
      );
      results.set(op.opId, r);
      if (r.busy) break;
    }
    return results;
  }

  if (!accessToken) {
    const err: DeltaExecuteResult = {
      ok: false,
      busy: true,
      paused: true,
      error: 'Đang chờ kết nối Google Drive để tự động đồng bộ tiếp',
    };
    ops.forEach((op) => results.set(op.opId, err));
    return results;
  }
  if (!spreadsheetId) {
    const err: DeltaExecuteResult = {
      ok: false,
      error: 'Chưa liên kết file Google Sheets',
    };
    ops.forEach((op) => results.set(op.opId, err));
    return results;
  }

  return executeViaSheetsApiDeltaBatch(ops, accessToken, spreadsheetId);
}
