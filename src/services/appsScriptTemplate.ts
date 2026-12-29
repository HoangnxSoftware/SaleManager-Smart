/**
 * Ready-to-deploy Google Apps Script (Code.gs) for safe multi-user delta syncing.
 *
 * Deployment steps:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Replace Code.gs with this script and save.
 * 3. (Optional) Project Settings -> Script properties -> add SYNC_SECRET if desired.
 * 4. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone (or Anyone within your org)
 * 5. Copy the Web app URL into Settings -> Google Drive / Sheets -> Apps Script URL.
 */
export const GOOGLE_APPS_SCRIPT_CODE_GS = `/**
 * SaleManager-Smart Multi-User Safe Delta Sync Endpoint (v2.2)
 * - ZERO full-sheet overwrite (no sheet.clear()).
 * - Concurrency safe with LockService.getScriptLock().
 * - Idempotent upsert by clientId (UUID v4), fallback to recordId / rootCode / code.
 * - Syncs OrderDetails and PurchaseDetails line items per record on create / update / delete.
 * - Supports action: "create" | "update" | "delete" | "ping".
 */

var ENTITY_TABS = {
  order: 'Orders',
  purchase: 'Purchases',
  customer: 'Customers',
  supplier: 'Suppliers',
  product: 'Products',
  debtPayment: 'DebtPayments'
};

var ENTITY_SCHEMAS = {
  order: {
    codeHeader: 'Mã đơn',
    headers: [
      'Mã đơn', 'Mã gốc quy chiếu', 'Ngày', 'Mã KH', 'Tên KH', 'MST', 'CCCD', 'Địa chỉ',
      'Tổng trước thuế', 'Chiết khấu đơn', 'Thuế GTGT', 'Tổng thanh toán', 'Đã trả', 'Còn nợ',
      'PT thanh toán', 'Trạng thái giao', 'Người tạo đơn / Bán hàng', 'Mã người tạo',
      'Người sửa gần nhất', 'Ghi chú', 'Chi tiết mặt hàng (JSON)',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã đơn', 'mã đơn hàng', 'ordercode']
  },
  purchase: {
    codeHeader: 'Mã phiếu (Bill No)',
    headers: [
      'Mã phiếu (Bill No)', 'Ngày nhập', 'Mã NCC', 'MST NCC', 'Tên NCC',
      'Thành tiền', 'Tổng thuế', 'Tổng thanh toán', 'Đã trả', 'Trạng thái TT',
      'Chi tiết mặt hàng (JSON)',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã phiếu (bill no)', 'mã phiếu', 'billno']
  },
  customer: {
    codeHeader: 'Mã KH',
    headers: [
      'Mã KH', 'Tên khách hàng', 'Tên gợi nhớ', 'Mã số thuế', 'Số điện thoại', 'Địa chỉ',
      'Loại KH', 'Số CCCD', 'Ghi chú', 'Ngày tạo', 'Mã Phần Mềm', 'Tên Đối Chiếu', 'Là ĐVCC',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã kh', 'mã khách hàng', 'code']
  },
  supplier: {
    codeHeader: 'Mã NCC',
    headers: [
      'Mã NCC', 'Tên nhà cung cấp', 'Tên gợi nhớ', 'Mã số thuế', 'Số điện thoại', 'Địa chỉ',
      'Ghi chú', 'Ngày tạo', 'Mã Phần Mềm', 'Tên Đối Chiếu',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã ncc', 'mã đơn vị cc', 'code']
  },
  product: {
    codeHeader: 'Mã HH',
    headers: [
      'Mã HH', 'Tên hàng hóa', 'ĐVT Mua', 'Thuế suất (%)', 'SL quy đổi', 'ĐVT Bán',
      'Nhóm hàng', 'Tỷ suất lợi nhuận (%)', 'Ghi chú', 'Mã đối chiếu',
      'Giá bán mặc định', 'Biên độ (+/-)',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã hh', 'mã hàng hóa', 'code']
  },
  debtPayment: {
    codeHeader: 'Mã phiếu',
    headers: [
      'Mã phiếu', 'Loại', 'Mã đối tượng', 'Tên đối tượng', 'Ngày trả nợ',
      'Số tiền', 'PT thanh toán', 'Ghi chú',
      'clientId', 'updatedAt', 'createdBy', 'recordId'
    ],
    legacyKeyHeaders: ['mã phiếu', 'code']
  }
};

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    return jsonResponse({
      status: 'ok',
      version: '2.2-delta',
      spreadsheetId: ss.getId(),
      sheets: ss.getSheets().map(function(s) { return s.getName(); }),
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse({ status: 'error', error: String(err && err.message || err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(15000);
    if (!hasLock) {
      return jsonResponse({
        status: 'busy',
        error: 'Hệ thống đang bận xử lý yêu cầu từ thiết bị khác. Vui lòng thử lại.'
      });
    }

    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var body = JSON.parse(raw);

    // Optional secret verification (set SYNC_SECRET in Script Properties)
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
    if (expectedSecret && body.secret !== expectedSecret) {
      return jsonResponse({ status: 'error', error: 'Sai mã bảo mật (SYNC_SECRET).' });
    }

    var ss = body.spreadsheetId
      ? SpreadsheetApp.openById(body.spreadsheetId)
      : SpreadsheetApp.getActiveSpreadsheet();

    if (body.action === 'ping') {
      return jsonResponse({
        status: 'ok',
        version: '2.2-delta',
        spreadsheetId: ss.getId(),
        serverTime: new Date().toISOString()
      });
    }

    var action = body.action; // 'create' | 'update' | 'delete'
    var entity = body.entity;
    var tabName = ENTITY_TABS[entity];
    var schema = ENTITY_SCHEMAS[entity];

    if (!tabName || !schema) {
      return jsonResponse({ status: 'error', error: 'Loại dữ liệu không hợp lệ: ' + entity });
    }

    if (action !== 'create' && action !== 'update' && action !== 'delete') {
      return jsonResponse({ status: 'error', error: 'Hành động không hợp lệ: ' + action });
    }

    var sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      sheet.getRange(1, 1, 1, schema.headers.length).setValues([schema.headers]);
    }

    var headers = ensureHeaders(sheet, schema.headers);
    var clientId = String(body.clientId || (body.record && body.record.clientId) || '').trim();
    var recordId = String(body.recordId || (body.record && body.record.id) || '').trim();
    var rootCode = body.record && body.record.rootCode ? String(body.record.rootCode).trim() : '';
    var legacyCode = getLegacyCode(entity, body.record);
    var incomingUpdatedAt = String(body.updatedAt || (body.record && body.record.updatedAt) || new Date().toISOString());
    var createdBy = String(body.createdBy || (body.record && body.record.createdBy) || '');

    var found = findMatchingRow(sheet, headers, schema, {
      clientId: clientId,
      recordId: recordId,
      rootCode: rootCode,
      legacyCode: legacyCode
    });

    var serverNow = new Date().toISOString();

    if (action === 'delete') {
      if (found.rowIndex > 1) {
        sheet.deleteRow(found.rowIndex);
      }
      if (entity === 'order') {
        syncOrderDetailsDelta(ss, 'delete', body.record || null, clientId, recordId, rootCode, legacyCode, incomingUpdatedAt);
        recordOrderTombstone(ss, {
          id: recordId || clientId,
          rootCode: rootCode || undefined,
          orderCode: legacyCode || undefined,
          deletedAt: incomingUpdatedAt || serverNow,
          deletedByName: createdBy
        });
      }
      if (entity === 'purchase') {
        syncPurchaseDetailsDelta(ss, 'delete', body.record || null, clientId, recordId, legacyCode, incomingUpdatedAt);
      }
      updateMetadataTimestamp(ss, serverNow);
      return jsonResponse({
        status: 'ok',
        action: 'delete',
        entity: entity,
        opId: body.opId || null,
        clientId: clientId,
        deleted: found.rowIndex > 1,
        serverUpdatedAt: serverNow
      });
    }

    // create or update -> idempotent upsert!
    var record = body.record || {};
    var rowValues = buildRowArray(entity, headers, record, clientId, recordId, incomingUpdatedAt, createdBy);

    if (found.rowIndex > 1) {
      // LWW check: skip if existing row has strictly newer updatedAt
      var existingUpdatedIdx = findHeaderIndex(headers, ['updatedat']);
      if (existingUpdatedIdx !== -1 && found.rowValues && found.rowValues[existingUpdatedIdx]) {
        var existingMs = new Date(String(found.rowValues[existingUpdatedIdx])).getTime();
        var incomingMs = new Date(incomingUpdatedAt).getTime();
        if (!isNaN(existingMs) && !isNaN(incomingMs) && existingMs > incomingMs) {
          return jsonResponse({
            status: 'ok',
            action: action,
            entity: entity,
            opId: body.opId || null,
            clientId: clientId,
            skipped: true,
            reason: 'stale',
            serverUpdatedAt: String(found.rowValues[existingUpdatedIdx])
          });
        }
      }
      sheet.getRange(found.rowIndex, 1, 1, rowValues.length).setValues([rowValues]);
      if (entity === 'order') {
        syncOrderDetailsDelta(ss, 'update', record, clientId, recordId, rootCode, legacyCode, incomingUpdatedAt);
      }
      if (entity === 'purchase') {
        syncPurchaseDetailsDelta(ss, 'update', record, clientId, recordId, legacyCode, incomingUpdatedAt);
      }
      updateMetadataTimestamp(ss, serverNow);
      return jsonResponse({
        status: 'ok',
        action: 'upsert_update',
        entity: entity,
        opId: body.opId || null,
        clientId: clientId,
        rowIndex: found.rowIndex,
        serverUpdatedAt: serverNow
      });
    } else {
      sheet.appendRow(rowValues);
      if (entity === 'order') {
        syncOrderDetailsDelta(ss, 'create', record, clientId, recordId, rootCode, legacyCode, incomingUpdatedAt);
      }
      if (entity === 'purchase') {
        syncPurchaseDetailsDelta(ss, 'create', record, clientId, recordId, legacyCode, incomingUpdatedAt);
      }
      updateMetadataTimestamp(ss, serverNow);
      return jsonResponse({
        status: 'ok',
        action: 'upsert_create',
        entity: entity,
        opId: body.opId || null,
        clientId: clientId,
        rowIndex: sheet.getLastRow(),
        serverUpdatedAt: serverNow
      });
    }
  } catch (err) {
    return jsonResponse({
      status: 'error',
      error: String(err && err.message || err)
    });
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function normalizeHeader(h) {
  return String(h || '').trim().toLowerCase();
}

function findHeaderIndex(headers, aliases) {
  for (var a = 0; a < aliases.length; a++) {
    var target = aliases[a].toLowerCase();
    for (var i = 0; i < headers.length; i++) {
      if (normalizeHeader(headers[i]) === target) return i;
    }
  }
  return -1;
}

function ensureColumnCapacity(sheet, neededCols) {
  var maxCols = sheet.getMaxColumns();
  if (neededCols > maxCols) {
    sheet.insertColumnsAfter(maxCols, neededCols - maxCols);
  }
}

function ensureHeaders(sheet, requiredHeaders) {
  var lastCol = sheet.getLastColumn();
  if (lastCol === 0 || sheet.getLastRow() === 0) {
    ensureColumnCapacity(sheet, requiredHeaders.length);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    return requiredHeaders.slice();
  }
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(v) { return String(v || ''); });
  var missing = [];
  for (var i = 0; i < requiredHeaders.length; i++) {
    if (findHeaderIndex(headers, [requiredHeaders[i]]) === -1) {
      missing.push(requiredHeaders[i]);
    }
  }
  if (missing.length > 0) {
    ensureColumnCapacity(sheet, headers.length + missing.length);
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    headers = headers.concat(missing);
  }
  return headers;
}

function getLegacyCode(entity, record) {
  if (!record) return '';
  if (entity === 'order') return String(record.orderCode || '').trim();
  if (entity === 'purchase') return String(record.billNo || '').trim();
  return String(record.code || '').trim();
}

function findMatchingRow(sheet, headers, schema, keys) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { rowIndex: -1, rowValues: null };

  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var idxClientId = findHeaderIndex(headers, ['clientid']);
  var idxRecordId = findHeaderIndex(headers, ['recordid']);
  var idxRootCode = findHeaderIndex(headers, ['mã gốc quy chiếu', 'rootcode']);
  var idxLegacyCode = findHeaderIndex(headers, schema.legacyKeyHeaders);

  // 1. Primary idempotency match: clientId (UUID v4)
  if (keys.clientId && idxClientId !== -1) {
    for (var i = 0; i < values.length; i++) {
      if (String(values[i][idxClientId] || '').trim() === keys.clientId) {
        return { rowIndex: i + 2, rowValues: values[i] };
      }
    }
  }
  // 2. Fallback: recordId
  if (keys.recordId && idxRecordId !== -1) {
    for (var j = 0; j < values.length; j++) {
      if (String(values[j][idxRecordId] || '').trim() === keys.recordId) {
        return { rowIndex: j + 2, rowValues: values[j] };
      }
    }
  }
  // 3. Fallback: rootCode (orders)
  if (keys.rootCode && idxRootCode !== -1) {
    var rootUpper = keys.rootCode.toUpperCase();
    for (var k = 0; k < values.length; k++) {
      if (String(values[k][idxRootCode] || '').trim().toUpperCase() === rootUpper) {
        return { rowIndex: k + 2, rowValues: values[k] };
      }
    }
  }
  // 4. Fallback: legacy business code (only when row has no clientId yet)
  if (keys.legacyCode && idxLegacyCode !== -1) {
    var codeLower = keys.legacyCode.toLowerCase();
    for (var m = 0; m < values.length; m++) {
      var existingClientId = idxClientId !== -1 ? String(values[m][idxClientId] || '').trim() : '';
      if (!existingClientId && String(values[m][idxLegacyCode] || '').trim().toLowerCase() === codeLower) {
        return { rowIndex: m + 2, rowValues: values[m] };
      }
    }
  }
  return { rowIndex: -1, rowValues: null };
}

function safeCell(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  return s.length > 45000 ? s.substring(0, 45000) : s;
}

function buildRowArray(entity, headers, rec, clientId, recordId, updatedAt, createdBy) {
  var map = {};
  if (entity === 'order') {
    map = {
      'mã đơn': safeCell(rec.orderCode),
      'mã gốc quy chiếu': safeCell(rec.rootCode),
      'ngày': safeCell(rec.orderDate),
      'mã kh': safeCell(rec.customerCode),
      'tên kh': safeCell(rec.customerName),
      'mst': safeCell(rec.customerTaxCode),
      'cccd': safeCell(rec.customerIdCard),
      'địa chỉ': safeCell(rec.customerAddress),
      'tổng trước thuế': safeCell(rec.totalPreTax),
      'chiết khấu đơn': safeCell(rec.orderDiscount),
      'thuế gtgt': safeCell(rec.totalVat),
      'tổng thanh toán': safeCell(rec.totalAmount),
      'đã trả': safeCell(rec.paidAmount),
      'còn nợ': safeCell(rec.debtAmount),
      'pt thanh toán': safeCell(rec.paymentMethod),
      'trạng thái giao': safeCell(rec.deliveryStatus),
      'người tạo đơn / bán hàng': safeCell(rec.createdByName),
      'mã người tạo': safeCell(rec.createdById),
      'người sửa gần nhất': safeCell(rec.updatedByName),
      'ghi chú': safeCell(rec.notes),
      'chi tiết mặt hàng (json)': safeCell(JSON.stringify(rec.items || []))
    };
  } else if (entity === 'purchase') {
    map = {
      'mã phiếu (bill no)': safeCell(rec.billNo),
      'ngày nhập': safeCell(rec.purchaseDate),
      'mã ncc': safeCell(rec.supplierCode),
      'mst ncc': safeCell(rec.supplierTaxCode),
      'tên ncc': safeCell(rec.supplierName),
      'thành tiền': safeCell(rec.subtotal),
      'tổng thuế': safeCell(rec.totalVat),
      'tổng thanh toán': safeCell(rec.totalAmount),
      'đã trả': safeCell(rec.paidAmount),
      'trạng thái tt': safeCell(rec.paymentStatus),
      'chi tiết mặt hàng (json)': (function() {
        var s = JSON.stringify(rec.items || []);
        return s.length > 48000 ? '' : s;
      })()
    };
  } else if (entity === 'customer') {
    map = {
      'mã kh': safeCell(rec.code),
      'tên khách hàng': safeCell(rec.name),
      'tên gợi nhớ': safeCell(rec.shortName),
      'mã số thuế': safeCell(rec.taxCode),
      'số điện thoại': safeCell(rec.phone),
      'địa chỉ': safeCell(rec.address),
      'loại kh': safeCell(rec.type),
      'số cccd': safeCell(rec.idCard),
      'ghi chú': safeCell(rec.notes),
      'ngày tạo': safeCell(rec.createdAt),
      'mã phần mềm': safeCell(rec.softwareCode),
      'tên đối chiếu': safeCell(rec.reconciliationName),
      'là đvcc': rec.isSupplier ? '1' : '0'
    };
  } else if (entity === 'supplier') {
    map = {
      'mã ncc': safeCell(rec.code),
      'tên nhà cung cấp': safeCell(rec.name),
      'tên gợi nhớ': safeCell(rec.shortName),
      'mã số thuế': safeCell(rec.taxCode),
      'số điện thoại': safeCell(rec.phone),
      'địa chỉ': safeCell(rec.address),
      'ghi chú': safeCell(rec.notes),
      'ngày tạo': safeCell(rec.createdAt),
      'mã phần mềm': safeCell(rec.softwareCode),
      'tên đối chiếu': safeCell(rec.reconciliationName)
    };
  } else if (entity === 'product') {
    map = {
      'mã hh': safeCell(rec.code),
      'tên hàng hóa': safeCell(rec.name),
      'đvt mua': safeCell(rec.purchaseUnit),
      'thuế suất (%)': safeCell(rec.vatRate),
      'sl quy đổi': safeCell(rec.conversionRate),
      'đvt bán': safeCell(rec.saleUnit),
      'nhóm hàng': safeCell(rec.category),
      'tỷ suất lợi nhuận (%)': safeCell(rec.profitMargin),
      'ghi chú': safeCell(rec.notes),
      'mã đối chiếu': safeCell(rec.reconciliationCode),
      'giá bán mặc định': rec.defaultSalePrice !== undefined && rec.defaultSalePrice !== null ? safeCell(rec.defaultSalePrice) : '',
      'biên độ (+/-)': rec.priceVariance !== undefined && rec.priceVariance !== null ? safeCell(rec.priceVariance) : ''
    };
  } else if (entity === 'debtPayment') {
    map = {
      'mã phiếu': safeCell(rec.code),
      'loại': safeCell(rec.type),
      'mã đối tượng': safeCell(rec.entityCode),
      'tên đối tượng': safeCell(rec.entityName),
      'ngày trả nợ': safeCell(rec.date),
      'số tiền': safeCell(rec.amount),
      'pt thanh toán': safeCell(rec.paymentMethod),
      'ghi chú': safeCell(rec.notes)
    };
  }
  map['clientid'] = safeCell(clientId);
  map['updatedat'] = safeCell(updatedAt);
  map['createdby'] = safeCell(createdBy);
  map['recordid'] = safeCell(recordId);

  return headers.map(function(h) {
    var key = normalizeHeader(h);
    return map.hasOwnProperty(key) ? map[key] : '';
  });
}

function updateMetadataTimestamp(ss, isoTime) {
  var meta = ss.getSheetByName('Metadata');
  if (!meta) {
    meta = ss.insertSheet('Metadata');
    meta.getRange(1, 1, 1, 3).setValues([['Key', 'Value', 'Description']]);
  }
  var lastRow = meta.getLastRow();
  if (lastRow >= 2) {
    var keys = meta.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === 'lastSyncedAt') {
        meta.getRange(i + 2, 2).setValue(isoTime);
        return;
      }
    }
  }
  meta.appendRow(['lastSyncedAt', isoTime, 'Thời gian đồng bộ']);
}

function recordOrderTombstone(ss, tombstone) {
  var meta = ss.getSheetByName('Metadata');
  if (!meta) return;
  var lastRow = meta.getLastRow();
  var targetRow = -1;
  var list = [];
  if (lastRow >= 2) {
    var rows = meta.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0] || '').trim() === 'deletedOrdersJson') {
        targetRow = i + 2;
        try {
          var parsed = JSON.parse(String(rows[i][1] || '[]'));
          if (Array.isArray(parsed)) list = parsed;
        } catch (e) {}
        break;
      }
    }
  }
  list.unshift(tombstone);
  var compact = JSON.stringify(list.slice(0, 400));
  if (compact.length > 40000) compact = JSON.stringify(list.slice(0, 150));
  if (targetRow > 1) {
    meta.getRange(targetRow, 2).setValue(compact);
  } else {
    meta.appendRow(['deletedOrdersJson', compact, 'Danh sách đơn hàng đã xóa']);
  }
}

var ORDER_DETAILS_BASE_HEADERS = [
  'STT', 'Mã đơn', 'Ngày tháng', 'Mã khách hàng', 'Tên khách hàng', 'MST', 'CCCD', 'Địa chỉ',
  'Mã HH', 'Tên HH', 'ĐVT_Bán', 'Số lượng', 'Đơn giá bán trước thuế', 'Thành tiền từng mặt hàng',
  'Chiết khấu giảm giá từng mặt hàng', 'Thuế suất GTGT từng mặt hàng (%)', 'Thuế GTGT từng mặt hàng',
  'Tổng TT từng mặt hàng', 'Tổng thành tiền đơn hàng', 'Chiết khấu giảm giá tổng đơn hàng',
  'Tổng thuế GTGT', 'Tổng tiền thanh toán', 'Đơn giá bán sau thuế', 'Phương thức thanh toán'
];
var ORDER_DETAILS_META_HEADERS = ['Mã gốc quy chiếu', 'clientId', 'recordId', 'updatedAt'];

function formatPaymentMethodJS(method) {
  if (method === 'cash') return 'Tiền mặt';
  if (method === 'transfer') return 'Chuyển khoản';
  if (method === 'card') return 'Thẻ';
  if (method === 'debt_offset') return 'Cấn trừ công nợ';
  return method ? String(method) : 'Tiền mặt';
}

function buildOrderDetailMatrixForOneOrder(order) {
  var items = order && Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return { headers: ORDER_DETAILS_BASE_HEADERS.slice(), rows: [] };

  var vatMap = {};
  var taxMap = {};
  var subtotalMap = {};
  var orderSubtotalCalc = 0;

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var rate = Number(it.vatRate) || 0;
    vatMap[rate] = true;
    taxMap[rate] = (taxMap[rate] || 0) + (Number(it.vatAmount) || 0);
    subtotalMap[rate] = (subtotalMap[rate] || 0) + (Number(it.subtotal) || 0);
    orderSubtotalCalc += (Number(it.subtotal) || 0);
  }

  var sortedVatRates = Object.keys(vatMap).map(Number).sort(function(a, b) { return b - a; });
  var headers = ORDER_DETAILS_BASE_HEADERS.slice();
  for (var v = 0; v < sortedVatRates.length; v++) {
    headers.push('Tổng thành tiền - Thuế ' + sortedVatRates[v] + '%');
    headers.push('Tổng thuế GTGT - Thuế ' + sortedVatRates[v] + '%');
  }

  var orderSubtotal = order.totalPreTax || orderSubtotalCalc;
  var paymentLabel = formatPaymentMethodJS(order.paymentMethod);
  var rows = [];

  for (var idx = 0; idx < items.length; idx++) {
    var item = items[idx] || {};
    var isFirst = idx === 0;
    var preTaxPrice = Number(item.preTaxPrice) || 0;
    var vatRate = Number(item.vatRate) || 0;
    var postTaxPrice = item.postTaxPrice !== undefined && item.postTaxPrice !== null && item.postTaxPrice !== ''
      ? Number(item.postTaxPrice)
      : Number((preTaxPrice * (1 + vatRate / 100)).toFixed(2));

    var row = [
      idx + 1,
      isFirst ? (order.orderCode || '') : '',
      isFirst ? (order.orderDate || '') : '',
      isFirst ? (order.customerCode || '') : '',
      isFirst ? (order.customerName || '') : '',
      isFirst ? (order.customerTaxCode || '') : '',
      isFirst ? (order.customerIdCard || '') : '',
      isFirst ? (order.customerAddress || '') : '',
      item.productCode || '',
      item.productName || '',
      item.saleUnit || '',
      Number(item.quantity) || 0,
      Number(preTaxPrice.toFixed(2)),
      Number(item.subtotal) || 0,
      Number(item.itemDiscount) || 0,
      vatRate,
      Number(item.vatAmount) || 0,
      Number(item.totalAmount) || 0,
      isFirst ? orderSubtotal : '',
      isFirst ? (Number(order.orderDiscount) || 0) : '',
      isFirst ? (Number(order.totalVat) || 0) : '',
      isFirst ? (Number(order.totalAmount) || 0) : '',
      postTaxPrice,
      isFirst ? paymentLabel : ''
    ];

    for (var sv = 0; sv < sortedVatRates.length; sv++) {
      var r = sortedVatRates[sv];
      row.push(isFirst ? (subtotalMap[r] || 0) : '');
      row.push(isFirst ? (taxMap[r] || 0) : '');
    }
    rows.push(row);
  }
  return { headers: headers, rows: rows };
}

function syncOrderDetailsDelta(ss, action, record, clientId, recordId, rootCode, legacyOrderCode, updatedAt) {
  var hasItems = action !== 'delete' && record && Array.isArray(record.items) && record.items.length > 0;
  var built = hasItems ? buildOrderDetailMatrixForOneOrder(record) : { headers: ORDER_DETAILS_BASE_HEADERS.slice(), rows: [] };
  var requiredHeaders = built.headers.slice();
  for (var m = 0; m < ORDER_DETAILS_META_HEADERS.length; m++) {
    if (findHeaderIndex(requiredHeaders, [ORDER_DETAILS_META_HEADERS[m]]) === -1) {
      requiredHeaders.push(ORDER_DETAILS_META_HEADERS[m]);
    }
  }

  var sheet = ss.getSheetByName('OrderDetails');
  if (!sheet) {
    if (!hasItems) return;
    sheet = ss.insertSheet('OrderDetails');
    ensureColumnCapacity(sheet, requiredHeaders.length);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
  }

  var headers = hasItems ? ensureHeaders(sheet, requiredHeaders) : (
    sheet.getLastColumn() > 0 && sheet.getLastRow() > 0
      ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(v) { return String(v || ''); })
      : []
  );

  var lastRow = sheet.getLastRow();
  var matchedRows = [];
  var firstMatchedStt = null;
  var maxStt = 0;

  if (lastRow >= 2 && headers.length > 0) {
    var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    var idxStt = findHeaderIndex(headers, ['stt']);
    var idxOrderCode = findHeaderIndex(headers, ['mã đơn', 'mã đơn hàng', 'ordercode']);
    var idxProdCode = findHeaderIndex(headers, ['mã hh', 'mã hàng hóa']);
    var idxProdName = findHeaderIndex(headers, ['tên hh', 'tên hàng hóa']);
    var idxRootCode = findHeaderIndex(headers, ['mã gốc quy chiếu', 'rootcode']);
    var idxClientId = findHeaderIndex(headers, ['clientid']);
    var idxRecordId = findHeaderIndex(headers, ['recordid']);

    var targetRoot = String(rootCode || '').trim().toUpperCase();
    var targetCode = String(legacyOrderCode || '').trim().toLowerCase();

    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      var rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
      var rowRid = idxRecordId !== -1 ? String(row[idxRecordId] || '').trim() : '';
      var rowRoot = idxRootCode !== -1 ? String(row[idxRootCode] || '').trim().toUpperCase() : '';
      var rowCode = idxOrderCode !== -1 ? String(row[idxOrderCode] || '').trim().toLowerCase() : '';

      var isDirect =
        (clientId && rowCid && rowCid === clientId) ||
        (recordId && rowRid && rowRid === recordId) ||
        (targetRoot && rowRoot && rowRoot === targetRoot);

      if (isDirect) {
        matchedRows.push(i + 2);
        if (firstMatchedStt === null && idxStt !== -1) {
          var sttNum = Number(row[idxStt]);
          if (!isNaN(sttNum) && sttNum > 0) firstMatchedStt = sttNum;
        }
        continue;
      }

      if (!rowCid && !rowRid && !rowRoot && targetCode && rowCode && rowCode === targetCode) {
        matchedRows.push(i + 2);
        if (firstMatchedStt === null && idxStt !== -1) {
          var legStt = Number(row[idxStt]);
          if (!isNaN(legStt) && legStt > 0) firstMatchedStt = legStt;
        }
        var j = i + 1;
        while (j < values.length) {
          var nr = values[j];
          var nCid = idxClientId !== -1 ? String(nr[idxClientId] || '').trim() : '';
          var nRid = idxRecordId !== -1 ? String(nr[idxRecordId] || '').trim() : '';
          var nRoot = idxRootCode !== -1 ? String(nr[idxRootCode] || '').trim() : '';
          var nCode = idxOrderCode !== -1 ? String(nr[idxOrderCode] || '').trim() : '';
          var nProd = idxProdCode !== -1 ? String(nr[idxProdCode] || '').trim() : '';
          var nName = idxProdName !== -1 ? String(nr[idxProdName] || '').trim() : '';
          if (nCid || nRid || nRoot || nCode) break;
          if (!nProd && !nName) break;
          matchedRows.push(j + 2);
          j++;
        }
        i = j - 1;
        continue;
      }

      if (idxStt !== -1) {
        var curStt = Number(row[idxStt]);
        if (!isNaN(curStt) && curStt > maxStt) maxStt = curStt;
      }
    }
  }

  // Delete ONLY matched rows in descending contiguous blocks
  if (matchedRows.length > 0) {
    matchedRows.sort(function(a, b) { return b - a; });
    var blockEnd = matchedRows[0];
    var blockStart = matchedRows[0];
    for (var d = 1; d < matchedRows.length; d++) {
      if (matchedRows[d] === blockStart - 1) {
        blockStart = matchedRows[d];
      } else {
        sheet.deleteRows(blockStart, blockEnd - blockStart + 1);
        blockStart = matchedRows[d];
        blockEnd = matchedRows[d];
      }
    }
    sheet.deleteRows(blockStart, blockEnd - blockStart + 1);
  }

  if (!hasItems || built.rows.length === 0) return;

  var headerMap = {};
  for (var h = 0; h < built.headers.length; h++) {
    headerMap[normalizeHeader(built.headers[h])] = h;
  }

  var startStt = firstMatchedStt !== null ? firstMatchedStt : (maxStt + 1);
  var rowsToAppend = [];
  for (var rIdx = 0; rIdx < built.rows.length; rIdx++) {
    var srcRow = built.rows[rIdx];
    var outRow = headers.map(function(hdr) {
      var key = normalizeHeader(hdr);
      if (key === 'stt') return startStt + rIdx;
      if (key === 'mã gốc quy chiếu') return safeCell(rootCode);
      if (key === 'clientid') return safeCell(clientId);
      if (key === 'recordid') return safeCell(recordId);
      if (key === 'updatedat') return safeCell(updatedAt);
      var colIdx = headerMap[key];
      return colIdx !== undefined && colIdx < srcRow.length ? srcRow[colIdx] : '';
    });
    rowsToAppend.push(outRow);
  }

  var insertAt = Math.max(2, sheet.getLastRow() + 1);
  var maxRows = sheet.getMaxRows();
  if (insertAt + rowsToAppend.length - 1 > maxRows) {
    sheet.insertRowsAfter(maxRows, insertAt + rowsToAppend.length - 1 - maxRows);
  }
  ensureColumnCapacity(sheet, headers.length);
  sheet.getRange(insertAt, 1, rowsToAppend.length, headers.length).setValues(rowsToAppend);
}

var PURCHASE_DETAILS_BASE_HEADERS = [
  'STT', 'Mã phiếu (Bill No)', 'Ngày nhập', 'MST', 'Đơn vị CC', 'Tên Đơn vị CC',
  'Mã HH', 'Tên Hàng Hóa', 'ĐVT_Mua', 'Số lượng', 'Đơn giá nhập', 'Thành tiền',
  'Thuế %', 'Tiền thuế GTGT', 'Thành tiền tổng Bill', 'Tổng thuế GTGT', 'TT thanh toán', 'SL nhập lũy kế'
];
var PURCHASE_DETAILS_META_HEADERS = ['clientId', 'recordId', 'updatedAt'];

function buildPurchaseDetailMatrixForOneBill(bill) {
  var items = bill && Array.isArray(bill.items) ? bill.items : [];
  if (items.length === 0) {
    return {
      headers: PURCHASE_DETAILS_BASE_HEADERS.slice(),
      rows: [[
        1,
        bill.billNo || '',
        bill.purchaseDate || '',
        bill.supplierTaxCode || '',
        bill.supplierCode || '',
        bill.supplierName || '',
        '',
        '(Phiếu chưa có mặt hàng nào)',
        '—',
        0, 0, 0, 0, 0,
        Number(bill.subtotal) || 0,
        Number(bill.totalVat) || 0,
        Number(bill.totalAmount) || 0,
        0
      ]]
    };
  }
  var rows = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var isFirst = i === 0;
    var qty = Number(it.quantity) || 0;
    var unitPrice = Number(it.unitPrice) || 0;
    rows.push([
      i + 1,
      isFirst ? (bill.billNo || '') : '',
      isFirst ? (bill.purchaseDate || '') : '',
      isFirst ? (bill.supplierTaxCode || '') : '',
      isFirst ? (bill.supplierCode || '') : '',
      isFirst ? (bill.supplierName || '') : '',
      it.productCode || '',
      it.productName || '',
      it.purchaseUnit || '',
      qty,
      unitPrice,
      Number(it.amount) || 0,
      Number(it.vatRate) || 0,
      Number(it.vatAmount) || 0,
      isFirst ? (Number(bill.subtotal) || 0) : '',
      isFirst ? (Number(bill.totalVat) || 0) : '',
      isFirst ? (Number(bill.totalAmount) || 0) : '',
      Number(it.cumulativeQuantity) || qty
    ]);
  }
  return { headers: PURCHASE_DETAILS_BASE_HEADERS.slice(), rows: rows };
}

function syncPurchaseDetailsDelta(ss, action, record, clientId, recordId, legacyBillNo, updatedAt) {
  var shouldWrite = action !== 'delete' && record !== null && record !== undefined;
  var built = shouldWrite ? buildPurchaseDetailMatrixForOneBill(record) : { headers: PURCHASE_DETAILS_BASE_HEADERS.slice(), rows: [] };
  var requiredHeaders = built.headers.slice();
  for (var m = 0; m < PURCHASE_DETAILS_META_HEADERS.length; m++) {
    if (findHeaderIndex(requiredHeaders, [PURCHASE_DETAILS_META_HEADERS[m]]) === -1) {
      requiredHeaders.push(PURCHASE_DETAILS_META_HEADERS[m]);
    }
  }

  var sheet = ss.getSheetByName('PurchaseDetails');
  if (!sheet) {
    if (!shouldWrite) return;
    sheet = ss.insertSheet('PurchaseDetails');
    ensureColumnCapacity(sheet, requiredHeaders.length);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
  }

  var headers = shouldWrite ? ensureHeaders(sheet, requiredHeaders) : (
    sheet.getLastColumn() > 0 && sheet.getLastRow() > 0
      ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(v) { return String(v || ''); })
      : []
  );

  var lastRow = sheet.getLastRow();
  var matchedRows = [];
  var firstMatchedStt = null;
  var maxStt = 0;

  if (lastRow >= 2 && headers.length > 0) {
    var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    var idxStt = findHeaderIndex(headers, ['stt']);
    var idxBillNo = findHeaderIndex(headers, ['mã phiếu (bill no)', 'mã phiếu', 'bill no', 'billno']);
    var idxProdCode = findHeaderIndex(headers, ['mã hh', 'mã hàng hóa']);
    var idxProdName = findHeaderIndex(headers, ['tên hàng hóa', 'tên hh']);
    var idxClientId = findHeaderIndex(headers, ['clientid']);
    var idxRecordId = findHeaderIndex(headers, ['recordid']);
    var targetCode = String(legacyBillNo || '').trim().toLowerCase();

    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      var rowCid = idxClientId !== -1 ? String(row[idxClientId] || '').trim() : '';
      var rowRid = idxRecordId !== -1 ? String(row[idxRecordId] || '').trim() : '';
      var rowCode = idxBillNo !== -1 ? String(row[idxBillNo] || '').trim().toLowerCase() : '';

      var isDirect =
        (clientId && rowCid && rowCid === clientId) ||
        (recordId && rowRid && rowRid === recordId);

      if (isDirect) {
        matchedRows.push(i + 2);
        if (firstMatchedStt === null && idxStt !== -1) {
          var sttNum = Number(row[idxStt]);
          if (!isNaN(sttNum) && sttNum > 0) firstMatchedStt = sttNum;
        }
        continue;
      }

      if (!rowCid && !rowRid && targetCode && rowCode && rowCode === targetCode) {
        matchedRows.push(i + 2);
        if (firstMatchedStt === null && idxStt !== -1) {
          var legStt = Number(row[idxStt]);
          if (!isNaN(legStt) && legStt > 0) firstMatchedStt = legStt;
        }
        var j = i + 1;
        while (j < values.length) {
          var nr = values[j];
          var nCid = idxClientId !== -1 ? String(nr[idxClientId] || '').trim() : '';
          var nRid = idxRecordId !== -1 ? String(nr[idxRecordId] || '').trim() : '';
          var nCode = idxBillNo !== -1 ? String(nr[idxBillNo] || '').trim() : '';
          var nProd = idxProdCode !== -1 ? String(nr[idxProdCode] || '').trim() : '';
          var nName = idxProdName !== -1 ? String(nr[idxProdName] || '').trim() : '';
          if (nCid || nRid || nCode) break;
          if (!nProd && !nName) break;
          matchedRows.push(j + 2);
          j++;
        }
        i = j - 1;
        continue;
      }

      if (idxStt !== -1) {
        var curStt = Number(row[idxStt]);
        if (!isNaN(curStt) && curStt > maxStt) maxStt = curStt;
      }
    }
  }

  if (matchedRows.length > 0) {
    matchedRows.sort(function(a, b) { return b - a; });
    var blockEnd = matchedRows[0];
    var blockStart = matchedRows[0];
    for (var d = 1; d < matchedRows.length; d++) {
      if (matchedRows[d] === blockStart - 1) {
        blockStart = matchedRows[d];
      } else {
        sheet.deleteRows(blockStart, blockEnd - blockStart + 1);
        blockStart = matchedRows[d];
        blockEnd = matchedRows[d];
      }
    }
    sheet.deleteRows(blockStart, blockEnd - blockStart + 1);
  }

  if (!shouldWrite || built.rows.length === 0) return;

  var headerMap = {};
  for (var h = 0; h < built.headers.length; h++) {
    headerMap[normalizeHeader(built.headers[h])] = h;
  }

  var startStt = firstMatchedStt !== null ? firstMatchedStt : (maxStt + 1);
  var rowsToAppend = [];
  for (var rIdx = 0; rIdx < built.rows.length; rIdx++) {
    var srcRow = built.rows[rIdx];
    var outRow = headers.map(function(hdr) {
      var key = normalizeHeader(hdr);
      if (key === 'stt') return startStt + rIdx;
      if (key === 'clientid') return safeCell(clientId);
      if (key === 'recordid') return safeCell(recordId);
      if (key === 'updatedat') return safeCell(updatedAt);
      var colIdx = headerMap[key];
      return colIdx !== undefined && colIdx < srcRow.length ? srcRow[colIdx] : '';
    });
    rowsToAppend.push(outRow);
  }

  var insertAt = Math.max(2, sheet.getLastRow() + 1);
  var maxRows = sheet.getMaxRows();
  if (insertAt + rowsToAppend.length - 1 > maxRows) {
    sheet.insertRowsAfter(maxRows, insertAt + rowsToAppend.length - 1 - maxRows);
  }
  ensureColumnCapacity(sheet, headers.length);
  sheet.getRange(insertAt, 1, rowsToAppend.length, headers.length).setValues(rowsToAppend);
}
`;
