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

function safeCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return s.length > 45000 ? s.substring(0, 45000) : s;
}

function norm(h: string): string {
  return String(h || '').trim().toLowerCase();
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

/**
 * Primary transport: sends ONE delta record operation to Google Apps Script (LockService-safe).
 */
async function executeViaAppsScript(
  op: SyncQueueOperation,
  url: string,
  secret: string | undefined,
  spreadsheetId: string | undefined
): Promise<DeltaExecuteResult> {
  try {
    const res = await fetch(url.trim(), {
      method: 'POST',
      // Use text/plain to skip CORS OPTIONS preflight against Google Apps Script Web Apps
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
      return { ok: false, busy: true, error: `Server bận (HTTP ${res.status})` };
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

/**
 * Fallback transport: Direct Google Sheets API v4 single-row delta upsert/delete.
 * STRICT RULE: NEVER calls batchClear and NEVER overwrites full tables!
 */
async function executeViaSheetsApiDelta(
  op: SyncQueueOperation,
  accessToken: string,
  spreadsheetId: string
): Promise<DeltaExecuteResult> {
  const tabName = ENTITY_TAB_MAP[op.entity];
  const requiredHeaders = ENTITY_HEADERS_MAP[op.entity];
  const escapedTab = `'${tabName.replace(/'/g, "''")}'`;

  try {
    // 1. Fetch spreadsheet tab metadata to locate sheetId and verify tab exists
    const metaRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (metaRes.status === 429 || metaRes.status === 503) {
      return { ok: false, busy: true, error: 'Google Sheets API đang giới hạn tần suất' };
    }
    if (!metaRes.ok) {
      return { ok: false, error: `Lỗi đọc cấu trúc Google Sheets (${metaRes.status})` };
    }
    const metaJson = await metaRes.json();
    const sheets = (metaJson.sheets || []) as Array<{
      properties: { sheetId: number; title: string; gridProperties?: { rowCount: number; columnCount: number } };
    }>;

    let sheetInfo = sheets.find((s) => s.properties.title === tabName)?.properties;

    // Create missing tab non-destructively (never touch other tabs)
    if (!sheetInfo) {
      const addRes = await googleApiFetch(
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
                    gridProperties: { rowCount: 1000, columnCount: Math.max(26, requiredHeaders.length) },
                  },
                },
              },
            ],
          }),
        }
      );
      if (!addRes.ok) {
        return { ok: false, error: `Không thể tạo sheet '${tabName}'` };
      }
      const addJson = await addRes.json();
      sheetInfo = addJson.replies?.[0]?.addSheet?.properties;
    }

    // 2. Read existing tab rows to find header & matching row by clientId (or fallback keys)
    const maxCol = Math.max(sheetInfo?.gridProperties?.columnCount || 26, requiredHeaders.length);
    const readRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${escapedTab}!A1:${getColumnLetter(maxCol)}`
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (readRes.status === 429 || readRes.status === 503) {
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    const readJson = readRes.ok ? await readRes.json() : { values: [] };
    const existingRows = (readJson.values || []) as string[][];

    // 3. Ensure header row exists & non-destructively append missing delta columns
    let headers: string[];
    if (existingRows.length === 0 || existingRows[0].length === 0) {
      headers = [...requiredHeaders];
      const hdrRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
      await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          hdrRange
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [headers] }),
        }
      );
    } else {
      headers = existingRows[0].map((v) => String(v || ''));
      const missingHeaders = requiredHeaders.filter((reqH) => findHeaderIdx(headers, [reqH]) === -1);
      if (missingHeaders.length > 0) {
        const startColIdx = headers.length + 1;
        const endColIdx = headers.length + missingHeaders.length;
        const appendHdrRange = `${escapedTab}!${getColumnLetter(startColIdx)}1:${getColumnLetter(endColIdx)}1`;
        await googleApiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
            appendHdrRange
          )}?valueInputOption=RAW`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ values: [missingHeaders] }),
          }
        );
        headers = [...headers, ...missingHeaders];
      }
    }

    // 4. Find existing row index (1-based sheet row number) for idempotent upsert
    const idxClientId = findHeaderIdx(headers, ['clientid']);
    const idxRecordId = findHeaderIdx(headers, ['recordid']);
    const idxRootCode = findHeaderIdx(headers, ['mã gốc quy chiếu', 'rootcode']);
    const idxLegacyCode = findHeaderIdx(headers, LEGACY_KEY_HEADERS[op.entity]);
    const idxUpdatedAt = findHeaderIdx(headers, ['updatedat']);

    const targetClientId = String(op.clientId || '').trim();
    const targetRecordId = String(op.recordId || '').trim();
    const targetRootCode = String(op.payload?.rootCode || '').trim().toUpperCase();
    const targetLegacyCode = getLegacyCode(op.entity, op.payload).toLowerCase();

    let matchRowIdx = -1; // 1-based sheet row (>= 2)
    let matchedRow: string[] | null = null;

    for (let i = 1; i < existingRows.length; i++) {
      const row = existingRows[i] || [];
      const rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
      if (targetClientId && rowCid && rowCid === targetClientId) {
        matchRowIdx = i + 1;
        matchedRow = row;
        break;
      }
    }
    if (matchRowIdx === -1 && targetRecordId && idxRecordId !== -1) {
      for (let i = 1; i < existingRows.length; i++) {
        const row = existingRows[i] || [];
        if (String(row[idxRecordId] || '').trim() === targetRecordId) {
          matchRowIdx = i + 1;
          matchedRow = row;
          break;
        }
      }
    }
    if (matchRowIdx === -1 && targetRootCode && idxRootCode !== -1) {
      for (let i = 1; i < existingRows.length; i++) {
        const row = existingRows[i] || [];
        if (String(row[idxRootCode] || '').trim().toUpperCase() === targetRootCode) {
          matchRowIdx = i + 1;
          matchedRow = row;
          break;
        }
      }
    }
    if (matchRowIdx === -1 && targetLegacyCode && idxLegacyCode !== -1) {
      for (let i = 1; i < existingRows.length; i++) {
        const row = existingRows[i] || [];
        const rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
        if (!rowCid && String(row[idxLegacyCode] || '').trim().toLowerCase() === targetLegacyCode) {
          matchRowIdx = i + 1;
          matchedRow = row;
          break;
        }
      }
    }

    const serverNow = new Date().toISOString();

    // 5. Execute single-row DELETE
    if (op.action === 'delete') {
      if (matchRowIdx >= 2 && sheetInfo?.sheetId !== undefined) {
        const delRes = await googleApiFetch(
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
                  deleteDimension: {
                    range: {
                      sheetId: sheetInfo.sheetId,
                      dimension: 'ROWS',
                      startIndex: matchRowIdx - 1,
                      endIndex: matchRowIdx,
                    },
                  },
                },
              ],
            }),
          }
        );
        if (!delRes.ok) {
          return { ok: false, error: `Không thể xóa dòng ${matchRowIdx} trên '${tabName}'` };
        }
      }
      if (op.entity === 'order') {
        const detailRes = await syncOrderDetailsDeltaOnSheet(accessToken, spreadsheetId, op, sheets);
        if (!detailRes.ok) {
          return detailRes;
        }
        await appendOrderTombstoneOnSheet(accessToken, spreadsheetId, {
          id: op.recordId || op.clientId,
          rootCode: op.payload?.rootCode,
          orderCode: op.payload?.orderCode,
          deletedAt: op.updatedAt || serverNow,
          deletedByName: op.createdBy,
        });
      }
      if (op.entity === 'purchase') {
        const pdRes = await syncPurchaseDetailsDeltaOnSheet(accessToken, spreadsheetId, op, sheets);
        if (!pdRes.ok) {
          return pdRes;
        }
      }
      await touchMetadataTimestamp(accessToken, spreadsheetId, serverNow);
      return { ok: true, serverUpdatedAt: serverNow };
    }

    // 6. Execute single-row UPDATE or APPEND (idempotent upsert!)
    const rowValues = buildRowForHeaders(op.entity, headers, op);

    if (matchRowIdx >= 2) {
      // LWW protection: do not overwrite if server already has strictly newer timestamp
      if (idxUpdatedAt !== -1 && matchedRow && matchedRow[idxUpdatedAt]) {
        const existingMs = new Date(String(matchedRow[idxUpdatedAt])).getTime();
        const incomingMs = new Date(op.updatedAt).getTime();
        if (!isNaN(existingMs) && !isNaN(incomingMs) && existingMs > incomingMs) {
          return { ok: true, serverUpdatedAt: String(matchedRow[idxUpdatedAt]) };
        }
      }

      const updateRange = `${escapedTab}!A${matchRowIdx}:${getColumnLetter(rowValues.length)}${matchRowIdx}`;
      const putRes = await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          updateRange
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [rowValues] }),
        }
      );
      if (putRes.status === 429 || putRes.status === 503) {
        return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
      }
      if (!putRes.ok) {
        return { ok: false, error: `Lỗi cập nhật dòng ${matchRowIdx} trên '${tabName}'` };
      }
    } else {
      const appendRange = `${escapedTab}!A1:${getColumnLetter(rowValues.length)}1`;
      const appRes = await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          appendRange
        )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [rowValues] }),
        }
      );
      if (appRes.status === 429 || appRes.status === 503) {
        return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
      }
      if (!appRes.ok) {
        return { ok: false, error: `Lỗi thêm dòng mới vào '${tabName}'` };
      }
    }

    if (op.entity === 'order') {
      const detailRes = await syncOrderDetailsDeltaOnSheet(accessToken, spreadsheetId, op, sheets);
      if (!detailRes.ok) {
        return detailRes;
      }
    }
    if (op.entity === 'purchase') {
      const pdRes = await syncPurchaseDetailsDeltaOnSheet(accessToken, spreadsheetId, op, sheets);
      if (!pdRes.ok) {
        return pdRes;
      }
    }

    await touchMetadataTimestamp(accessToken, spreadsheetId, serverNow);
    return { ok: true, serverUpdatedAt: serverNow };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Lỗi khi ghi delta lên Google Sheets' };
  }
}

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

/**
 * Converts a sorted list of 1-based row numbers into descending contiguous { startIndex, endIndex }
 * ranges (0-based, end-exclusive) for Google Sheets deleteDimension batchUpdate.
 */
function buildDescendingRowRanges(rowNumbers: number[]): Array<{ startIndex: number; endIndex: number }> {
  const uniqueSortedDesc = Array.from(new Set(rowNumbers.filter((r) => r >= 2))).sort((a, b) => b - a);
  if (uniqueSortedDesc.length === 0) return [];
  const ranges: Array<{ startIndex: number; endIndex: number }> = [];
  let rangeEnd = uniqueSortedDesc[0]; // 1-based inclusive
  let rangeStart = uniqueSortedDesc[0]; // 1-based inclusive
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

/**
 * Delta-syncs a single order's line items in the OrderDetails tab:
 * - Never clears the whole tab (preserves all other orders' rows).
 * - Matches old rows by clientId -> recordId -> Mã gốc quy chiếu -> legacy Mã đơn (grouping blank continuation rows).
 * - Deletes only matched rows in descending order, then appends the updated line items (RAW to preserve numbers).
 */
async function syncOrderDetailsDeltaOnSheet(
  accessToken: string,
  spreadsheetId: string,
  op: SyncQueueOperation,
  sheets: Array<{
    properties: { sheetId: number; title: string; gridProperties?: { rowCount: number; columnCount: number } };
  }>
): Promise<DeltaExecuteResult> {
  const escapedTab = `'${ORDER_DETAILS_TAB}'`;
  const rec = op.payload || null;
  const hasItems = op.action !== 'delete' && rec && Array.isArray(rec.items) && rec.items.length > 0;
  const detailMatrix = hasItems ? buildOrderDetailsMatrix([rec]) : [];
  const detailHeaders = detailMatrix.length > 0 ? (detailMatrix[0] as string[]) : ORDER_DETAILS_BASE_HEADERS;
  const requiredHeaders = [...detailHeaders];
  for (const mh of ORDER_DETAILS_META_HEADERS) {
    if (findHeaderIdx(requiredHeaders, [mh]) === -1) {
      requiredHeaders.push(mh);
    }
  }

  let sheetInfo = sheets.find((s) => s.properties.title === ORDER_DETAILS_TAB)?.properties;

  // Create OrderDetails tab if missing (never touch other tabs)
  if (!sheetInfo) {
    if (!hasItems) {
      return { ok: true };
    }
    const initCols = Math.max(32, requiredHeaders.length);
    const addRes = await googleApiFetch(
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
                  title: ORDER_DETAILS_TAB,
                  gridProperties: { rowCount: 1000, columnCount: initCols },
                },
              },
            },
          ],
        }),
      }
    );
    if (addRes.status === 429 || addRes.status === 503) {
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!addRes.ok) {
      return { ok: false, error: `Không thể tạo sheet '${ORDER_DETAILS_TAB}'` };
    }
    const addJson = await addRes.json();
    sheetInfo = addJson.replies?.[0]?.addSheet?.properties;
    if (sheetInfo) {
      sheets.push({ properties: sheetInfo });
    }
  }

  let currentColCount = sheetInfo?.gridProperties?.columnCount || 26;
  const readMaxCol = Math.max(currentColCount, requiredHeaders.length);

  // Read existing OrderDetails rows
  const readRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${escapedTab}!A1:${getColumnLetter(readMaxCol)}`
    )}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (readRes.status === 429 || readRes.status === 503) {
    return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
  }
  if (!readRes.ok) {
    return { ok: false, error: `Lỗi đọc sheet '${ORDER_DETAILS_TAB}' (${readRes.status})` };
  }
  const readJson = await readRes.json();
  const existingRows = (readJson.values || []) as string[][];

  // Ensure headers exist and expand grid columns non-destructively when needed
  let headers: string[];
  const ensureColumnCapacity = async (neededCols: number): Promise<boolean> => {
    if (sheetInfo?.sheetId === undefined || neededCols <= currentColCount) return true;
    const expandRes = await googleApiFetch(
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
                length: neededCols - currentColCount,
              },
            },
          ],
        }),
      }
    );
    if (!expandRes.ok) return false;
    currentColCount = neededCols;
    if (sheetInfo.gridProperties) {
      sheetInfo.gridProperties.columnCount = neededCols;
    }
    return true;
  };

  if (existingRows.length === 0 || existingRows[0].length === 0) {
    if (!hasItems) return { ok: true };
    headers = [...requiredHeaders];
    if (!(await ensureColumnCapacity(headers.length))) {
      return { ok: false, error: `Không thể mở rộng cột cho '${ORDER_DETAILS_TAB}'` };
    }
    const hdrRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
    const hdrRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        hdrRange
      )}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [headers] }),
      }
    );
    if (!hdrRes.ok) {
      return { ok: false, error: `Lỗi ghi tiêu đề cho '${ORDER_DETAILS_TAB}'` };
    }
  } else {
    headers = existingRows[0].map((v) => String(v || ''));
    const missingHeaders = requiredHeaders.filter((reqH) => findHeaderIdx(headers, [reqH]) === -1);
    if (missingHeaders.length > 0 && hasItems) {
      const neededCols = headers.length + missingHeaders.length;
      if (!(await ensureColumnCapacity(neededCols))) {
        return { ok: false, error: `Không thể mở rộng cột cho '${ORDER_DETAILS_TAB}'` };
      }
      const startColIdx = headers.length + 1;
      const endColIdx = headers.length + missingHeaders.length;
      const appendHdrRange = `${escapedTab}!${getColumnLetter(startColIdx)}1:${getColumnLetter(endColIdx)}1`;
      const hdrRes = await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          appendHdrRange
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [missingHeaders] }),
        }
      );
      if (!hdrRes.ok) {
        return { ok: false, error: `Lỗi bổ sung cột cho '${ORDER_DETAILS_TAB}'` };
      }
      headers = [...headers, ...missingHeaders];
    }
  }

  // Locate ALL existing rows belonging to this order
  const idxStt = findHeaderIdx(headers, ['stt']);
  const idxOrderCode = findHeaderIdx(headers, ['mã đơn', 'mã đơn hàng', 'ordercode']);
  const idxProductCode = findHeaderIdx(headers, ['mã hh', 'mã hàng hóa']);
  const idxProductName = findHeaderIdx(headers, ['tên hh', 'tên hàng hóa']);
  const idxRootCode = findHeaderIdx(headers, ['mã gốc quy chiếu', 'rootcode']);
  const idxClientId = findHeaderIdx(headers, ['clientid']);
  const idxRecordId = findHeaderIdx(headers, ['recordid']);

  const targetClientId = String(op.clientId || '').trim();
  const targetRecordId = String(op.recordId || '').trim();
  const targetRootCode = String(rec?.rootCode || '').trim().toUpperCase();
  const targetOrderCode = String(rec?.orderCode || '').trim().toLowerCase();

  const matchedRowNumbers = new Set<number>();
  let firstMatchedStt: number | null = null;
  let maxStt = 0;

  for (let i = 1; i < existingRows.length; i++) {
    const row = existingRows[i] || [];
    const rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
    const rowRid = idxRecordId !== -1 ? String(row[idxRecordId] || '').trim() : '';
    const rowRoot = idxRootCode !== -1 ? String(row[idxRootCode] || '').trim().toUpperCase() : '';
    const rowOrderCode = idxOrderCode !== -1 ? String(row[idxOrderCode] || '').trim().toLowerCase() : '';

    const isDirectMatch =
      (targetClientId && rowCid && rowCid === targetClientId) ||
      (targetRecordId && rowRid && rowRid === targetRecordId) ||
      (targetRootCode && rowRoot && rowRoot === targetRootCode);

    if (isDirectMatch) {
      matchedRowNumbers.add(i + 1);
      if (firstMatchedStt === null && idxStt !== -1) {
        const parsedStt = Number(row[idxStt]);
        if (!isNaN(parsedStt) && parsedStt > 0) firstMatchedStt = parsedStt;
      }
      continue;
    }

    // Legacy match (for rows created before tracking columns existed)
    const hasNoIdentity = !rowCid && !rowRid && !rowRoot;
    if (hasNoIdentity && targetOrderCode && rowOrderCode && rowOrderCode === targetOrderCode) {
      matchedRowNumbers.add(i + 1);
      if (firstMatchedStt === null && idxStt !== -1) {
        const parsedStt = Number(row[idxStt]);
        if (!isNaN(parsedStt) && parsedStt > 0) firstMatchedStt = parsedStt;
      }
      // Include consecutive blank continuation rows belonging to this same legacy multi-item order
      let j = i + 1;
      while (j < existingRows.length) {
        const nextRow = existingRows[j] || [];
        const nextCid = idxClientId !== -1 ? String(nextRow[idxClientId] || '').trim() : '';
        const nextRid = idxRecordId !== -1 ? String(nextRow[idxRecordId] || '').trim() : '';
        const nextRoot = idxRootCode !== -1 ? String(nextRow[idxRootCode] || '').trim() : '';
        const nextCode = idxOrderCode !== -1 ? String(nextRow[idxOrderCode] || '').trim() : '';
        const nextProdCode = idxProductCode !== -1 ? String(nextRow[idxProductCode] || '').trim() : '';
        const nextProdName = idxProductName !== -1 ? String(nextRow[idxProductName] || '').trim() : '';
        if (nextCid || nextRid || nextRoot || nextCode) break;
        if (!nextProdCode && !nextProdName) break;
        matchedRowNumbers.add(j + 1);
        j++;
      }
      i = j - 1;
      continue;
    }

    if (idxStt !== -1) {
      const parsedStt = Number(row[idxStt]);
      if (!isNaN(parsedStt) && parsedStt > maxStt) {
        maxStt = parsedStt;
      }
    }
  }

  // Delete ONLY the matched rows in descending contiguous ranges
  if (matchedRowNumbers.size > 0 && sheetInfo?.sheetId !== undefined) {
    const deleteRanges = buildDescendingRowRanges(Array.from(matchedRowNumbers));
    const delRes = await googleApiFetch(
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
                sheetId: sheetInfo!.sheetId,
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
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!delRes.ok) {
      return { ok: false, error: `Lỗi xóa dòng cũ của đơn trên '${ORDER_DETAILS_TAB}'` };
    }
  }

  // For delete or empty-item orders, we are done
  if (!hasItems) {
    return { ok: true };
  }

  // Build new line-item rows mapped dynamically to sheet headers (preserving numbers with RAW)
  const headerIndexMap = new Map<string, number>();
  detailHeaders.forEach((h, idx) => {
    headerIndexMap.set(norm(h), idx);
  });

  const startStt = firstMatchedStt !== null ? firstMatchedStt : maxStt + 1;
  const rowsToAppend: (string | number)[][] = [];

  for (let rIdx = 1; rIdx < detailMatrix.length; rIdx++) {
    const srcRow = detailMatrix[rIdx];
    const mappedRow: (string | number)[] = headers.map((h) => {
      const key = norm(h);
      if (key === 'stt') return startStt + (rIdx - 1);
      if (key === 'mã gốc quy chiếu') return safeCell(rec?.rootCode);
      if (key === 'clientid') return safeCell(op.clientId);
      if (key === 'recordid') return safeCell(op.recordId);
      if (key === 'updatedat') return safeCell(op.updatedAt);
      const srcCol = headerIndexMap.get(key);
      if (srcCol !== undefined && srcCol < srcRow.length) {
        return srcRow[srcCol];
      }
      return '';
    });
    rowsToAppend.push(mappedRow);
  }

  if (rowsToAppend.length > 0) {
    const appendRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
    const appRes = await googleApiFetch(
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
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!appRes.ok) {
      return { ok: false, error: `Lỗi thêm chi tiết đơn hàng vào '${ORDER_DETAILS_TAB}'` };
    }
  }

  return { ok: true };
}

const PURCHASE_DETAILS_TAB = 'PurchaseDetails';
const PURCHASE_DETAILS_META_HEADERS = ['clientId', 'recordId', 'updatedAt'];

/**
 * Delta-syncs a single purchase bill's line items in the PurchaseDetails tab:
 * - Never clears the whole tab (preserves all other bills' rows).
 * - Matches old rows by clientId -> recordId -> legacy Mã phiếu (Bill No) (grouping blank continuation rows).
 * - Deletes only matched rows in descending contiguous ranges, then appends the updated rows (RAW).
 */
async function syncPurchaseDetailsDeltaOnSheet(
  accessToken: string,
  spreadsheetId: string,
  op: SyncQueueOperation,
  sheets: Array<{
    properties: { sheetId: number; title: string; gridProperties?: { rowCount: number; columnCount: number } };
  }>
): Promise<DeltaExecuteResult> {
  const escapedTab = `'${PURCHASE_DETAILS_TAB}'`;
  const rec = op.payload || null;
  const shouldWrite = op.action !== 'delete' && rec !== null;
  const detailMatrix = shouldWrite ? buildPurchaseDetailsMatrix([rec]) : [];
  const detailHeaders = detailMatrix.length > 0 ? (detailMatrix[0] as string[]) : [
    'STT', 'Mã phiếu (Bill No)', 'Ngày nhập', 'MST', 'Đơn vị CC', 'Tên Đơn vị CC',
    'Mã HH', 'Tên Hàng Hóa', 'ĐVT_Mua', 'Số lượng', 'Đơn giá nhập', 'Thành tiền',
    'Thuế %', 'Tiền thuế GTGT', 'Thành tiền tổng Bill', 'Tổng thuế GTGT', 'TT thanh toán', 'SL nhập lũy kế',
  ];
  const requiredHeaders = [...detailHeaders];
  for (const mh of PURCHASE_DETAILS_META_HEADERS) {
    if (findHeaderIdx(requiredHeaders, [mh]) === -1) {
      requiredHeaders.push(mh);
    }
  }

  let sheetInfo = sheets.find((s) => s.properties.title === PURCHASE_DETAILS_TAB)?.properties;

  if (!sheetInfo) {
    if (!shouldWrite) return { ok: true };
    const addRes = await googleApiFetch(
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
                  title: PURCHASE_DETAILS_TAB,
                  gridProperties: { rowCount: 1000, columnCount: Math.max(26, requiredHeaders.length) },
                },
              },
            },
          ],
        }),
      }
    );
    if (addRes.status === 429 || addRes.status === 503) {
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!addRes.ok) {
      return { ok: false, error: `Không thể tạo sheet '${PURCHASE_DETAILS_TAB}'` };
    }
    const addJson = await addRes.json();
    sheetInfo = addJson.replies?.[0]?.addSheet?.properties;
    if (sheetInfo) {
      sheets.push({ properties: sheetInfo });
    }
  }

  let currentColCount = sheetInfo?.gridProperties?.columnCount || 26;
  const readMaxCol = Math.max(currentColCount, requiredHeaders.length);

  const readRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${escapedTab}!A1:${getColumnLetter(readMaxCol)}`
    )}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (readRes.status === 429 || readRes.status === 503) {
    return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
  }
  if (!readRes.ok) {
    return { ok: false, error: `Lỗi đọc sheet '${PURCHASE_DETAILS_TAB}' (${readRes.status})` };
  }
  const readJson = await readRes.json();
  const existingRows = (readJson.values || []) as string[][];

  const ensureColumnCapacity = async (neededCols: number): Promise<boolean> => {
    if (sheetInfo?.sheetId === undefined || neededCols <= currentColCount) return true;
    const expandRes = await googleApiFetch(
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
                length: neededCols - currentColCount,
              },
            },
          ],
        }),
      }
    );
    if (!expandRes.ok) return false;
    currentColCount = neededCols;
    if (sheetInfo.gridProperties) {
      sheetInfo.gridProperties.columnCount = neededCols;
    }
    return true;
  };

  let headers: string[];
  if (existingRows.length === 0 || existingRows[0].length === 0) {
    if (!shouldWrite) return { ok: true };
    headers = [...requiredHeaders];
    if (!(await ensureColumnCapacity(headers.length))) {
      return { ok: false, error: `Không thể mở rộng cột cho '${PURCHASE_DETAILS_TAB}'` };
    }
    const hdrRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
    const hdrRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        hdrRange
      )}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [headers] }),
      }
    );
    if (!hdrRes.ok) {
      return { ok: false, error: `Lỗi ghi tiêu đề cho '${PURCHASE_DETAILS_TAB}'` };
    }
  } else {
    headers = existingRows[0].map((v) => String(v || ''));
    const missingHeaders = requiredHeaders.filter((reqH) => findHeaderIdx(headers, [reqH]) === -1);
    if (missingHeaders.length > 0 && shouldWrite) {
      const neededCols = headers.length + missingHeaders.length;
      if (!(await ensureColumnCapacity(neededCols))) {
        return { ok: false, error: `Không thể mở rộng cột cho '${PURCHASE_DETAILS_TAB}'` };
      }
      const startColIdx = headers.length + 1;
      const endColIdx = headers.length + missingHeaders.length;
      const appendHdrRange = `${escapedTab}!${getColumnLetter(startColIdx)}1:${getColumnLetter(endColIdx)}1`;
      const hdrRes = await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          appendHdrRange
        )}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ values: [missingHeaders] }),
        }
      );
      if (!hdrRes.ok) {
        return { ok: false, error: `Lỗi bổ sung cột cho '${PURCHASE_DETAILS_TAB}'` };
      }
      headers = [...headers, ...missingHeaders];
    }
  }

  const idxStt = findHeaderIdx(headers, ['stt']);
  const idxBillNo = findHeaderIdx(headers, ['mã phiếu (bill no)', 'mã phiếu', 'bill no', 'billno']);
  const idxProdCode = findHeaderIdx(headers, ['mã hh', 'mã hàng hóa']);
  const idxProdName = findHeaderIdx(headers, ['tên hàng hóa', 'tên hh']);
  const idxClientId = findHeaderIdx(headers, ['clientid']);
  const idxRecordId = findHeaderIdx(headers, ['recordid']);

  const targetClientId = String(op.clientId || '').trim();
  const targetRecordId = String(op.recordId || '').trim();
  const targetBillNo = String(rec?.billNo || '').trim().toLowerCase();

  const matchedRowNumbers = new Set<number>();
  let firstMatchedStt: number | null = null;
  let maxStt = 0;

  for (let i = 1; i < existingRows.length; i++) {
    const row = existingRows[i] || [];
    const rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
    const rowRid = idxRecordId !== -1 ? String(row[idxRecordId] || '').trim() : '';
    const rowBillNo = idxBillNo !== -1 ? String(row[idxBillNo] || '').trim().toLowerCase() : '';

    const isDirectMatch =
      (targetClientId && rowCid && rowCid === targetClientId) ||
      (targetRecordId && rowRid && rowRid === targetRecordId);

    if (isDirectMatch) {
      matchedRowNumbers.add(i + 1);
      if (firstMatchedStt === null && idxStt !== -1) {
        const parsedStt = Number(row[idxStt]);
        if (!isNaN(parsedStt) && parsedStt > 0) firstMatchedStt = parsedStt;
      }
      continue;
    }

    if (!rowCid && !rowRid && targetBillNo && rowBillNo && rowBillNo === targetBillNo) {
      matchedRowNumbers.add(i + 1);
      if (firstMatchedStt === null && idxStt !== -1) {
        const parsedStt = Number(row[idxStt]);
        if (!isNaN(parsedStt) && parsedStt > 0) firstMatchedStt = parsedStt;
      }
      let j = i + 1;
      while (j < existingRows.length) {
        const nextRow = existingRows[j] || [];
        const nextCid = idxClientId !== -1 ? String(nextRow[idxClientId] || '').trim() : '';
        const nextRid = idxRecordId !== -1 ? String(nextRow[idxRecordId] || '').trim() : '';
        const nextBill = idxBillNo !== -1 ? String(nextRow[idxBillNo] || '').trim() : '';
        const nextProdCode = idxProdCode !== -1 ? String(nextRow[idxProdCode] || '').trim() : '';
        const nextProdName = idxProdName !== -1 ? String(nextRow[idxProdName] || '').trim() : '';
        if (nextCid || nextRid || nextBill) break;
        if (!nextProdCode && !nextProdName) break;
        matchedRowNumbers.add(j + 1);
        j++;
      }
      i = j - 1;
      continue;
    }

    if (idxStt !== -1) {
      const parsedStt = Number(row[idxStt]);
      if (!isNaN(parsedStt) && parsedStt > maxStt) {
        maxStt = parsedStt;
      }
    }
  }

  if (matchedRowNumbers.size > 0 && sheetInfo?.sheetId !== undefined) {
    const deleteRanges = buildDescendingRowRanges(Array.from(matchedRowNumbers));
    const delRes = await googleApiFetch(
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
                sheetId: sheetInfo!.sheetId,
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
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!delRes.ok) {
      return { ok: false, error: `Lỗi xóa dòng cũ của phiếu nhập trên '${PURCHASE_DETAILS_TAB}'` };
    }
  }

  if (!shouldWrite || detailMatrix.length <= 1) {
    return { ok: true };
  }

  const headerIndexMap = new Map<string, number>();
  detailHeaders.forEach((h, idx) => {
    headerIndexMap.set(norm(h), idx);
  });

  const startStt = firstMatchedStt !== null ? firstMatchedStt : maxStt + 1;
  const rowsToAppend: (string | number)[][] = [];

  for (let rIdx = 1; rIdx < detailMatrix.length; rIdx++) {
    const srcRow = detailMatrix[rIdx];
    const mappedRow: (string | number)[] = headers.map((h) => {
      const key = norm(h);
      if (key === 'stt') return startStt + (rIdx - 1);
      if (key === 'clientid') return safeCell(op.clientId);
      if (key === 'recordid') return safeCell(op.recordId);
      if (key === 'updatedat') return safeCell(op.updatedAt);
      const srcCol = headerIndexMap.get(key);
      if (srcCol !== undefined && srcCol < srcRow.length) {
        return srcRow[srcCol];
      }
      return '';
    });
    rowsToAppend.push(mappedRow);
  }

  if (rowsToAppend.length > 0) {
    const appendRange = `${escapedTab}!A1:${getColumnLetter(headers.length)}1`;
    const appRes = await googleApiFetch(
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
      return { ok: false, busy: true, error: 'Google Sheets API đang bận' };
    }
    if (!appRes.ok) {
      return { ok: false, error: `Lỗi thêm chi tiết phiếu nhập vào '${PURCHASE_DETAILS_TAB}'` };
    }
  }

  return { ok: true };
}

async function touchMetadataTimestamp(
  accessToken: string,
  spreadsheetId: string,
  isoTime: string
): Promise<void> {
  try {
    const readRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        "'Metadata'!A1:B200"
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!readRes.ok) return;
    const json = await readRes.json();
    const rows = (json.values || []) as string[][];
    const idx = rows.findIndex((r) => String(r?.[0] || '').trim() === 'lastSyncedAt');
    if (idx >= 0) {
      await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `'Metadata'!B${idx + 1}`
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
    } else {
      await googleApiFetch(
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
    }
  } catch {
    // Non-fatal metadata update
  }
}

async function appendOrderTombstoneOnSheet(
  accessToken: string,
  spreadsheetId: string,
  tombstone: { id: string; rootCode?: string; orderCode?: string; deletedAt: string; deletedByName?: string }
): Promise<void> {
  try {
    const readRes = await googleApiFetch(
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
    list.unshift(tombstone);
    let compact = JSON.stringify(list.slice(0, 400));
    if (compact.length > 40000) compact = JSON.stringify(list.slice(0, 150));

    if (idx >= 0) {
      await googleApiFetch(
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
      await googleApiFetch(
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
    }
  } catch {
    // Non-fatal tombstone update
  }
}

/**
 * Executes a single delta operation (`create` | `update` | `delete`) safely:
 * 1. If `settings.appsScriptUrl` is configured -> posts to LockService-protected Apps Script Web App.
 * 2. Otherwise -> performs direct single-row Google Sheets API v4 delta upsert/delete (NO full overwrite).
 */
export async function executeDeltaOperation(
  op: SyncQueueOperation,
  settings: AppSettings | undefined,
  accessToken: string | null,
  fallbackSpreadsheetId?: string
): Promise<DeltaExecuteResult> {
  const spreadsheetId = op.spreadsheetId || fallbackSpreadsheetId;

  if (settings?.appsScriptUrl && settings.appsScriptUrl.trim()) {
    return executeViaAppsScript(
      op,
      settings.appsScriptUrl,
      settings.appsScriptSecret,
      spreadsheetId
    );
  }

  if (!accessToken) {
    return { ok: false, error: 'Chưa kết nối Google Drive (hoặc chưa cấu hình Apps Script URL)' };
  }
  if (!spreadsheetId) {
    return { ok: false, error: 'Chưa liên kết file Google Sheets' };
  }

  return executeViaSheetsApiDelta(op, accessToken, spreadsheetId);
}
