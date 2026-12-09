import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { AppData, UiTheme } from '../../types';
import {
  generateInventoryDetailReport,
  ProductInventoryDetail,
} from '../../services/fifo';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatQuantity,
  getQuantityDecimals,
  roundQuantity,
} from '../../utils/formatters';
import {
  Search,
  Printer,
  FileSpreadsheet,
  CheckSquare,
  Square,
  Package,
  X,
  Info,
} from 'lucide-react';

interface InventoryDetailReportTabProps {
  data: AppData;
  startDate: string;
  endDate: string;
  uiTheme?: UiTheme;
  onOpenOrder?: (orderCode: string) => void;
}

type MovementFilterMode = 'all' | 'active' | 'with_movements';

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw.replace(/[/\\?*[\]:]/g, '_').trim() || 'Sheet';
  let base = cleaned.slice(0, 31);
  let candidate = base;
  let counter = 2;
  while (usedNames.has(candidate)) {
    const suffix = `_${counter++}`;
    candidate = base.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
  }
  usedNames.add(candidate);
  return candidate;
}

function escapeHtml(text: string | number | undefined | null): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printHtmlViaHiddenIframe(htmlContent: string) {
  try {
    const iframe = document.createElement('iframe');
    iframe.name = `nxt_print_frame_${Date.now()}`;
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document || iframe.contentDocument;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(htmlContent);
      frameDoc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.print();
        } finally {
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 3000);
        }
      }, 250);
    } else {
      window.print();
    }
  } catch {
    window.print();
  }
}

export const InventoryDetailReportTab: React.FC<InventoryDetailReportTabProps> = ({
  data,
  startDate,
  endDate,
  uiTheme,
  onOpenOrder,
}) => {
  const isEnterprise = uiTheme === 'enterprise_minimal';
  const quantityDecimals = getQuantityDecimals(data.settings);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<MovementFilterMode>('all');
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);

  // Print preview modal state
  const [printPreviewMode, setPrintPreviewMode] = useState<'summary' | 'detail' | null>(null);

  const allDetails = useMemo(() => {
    return generateInventoryDetailReport(startDate, endDate, data);
  }, [startDate, endDate, data]);

  // Initialize default selection once data is loaded: pick products with movements or stock (up to 15), or first 5
  useEffect(() => {
    if (hasInitializedSelection || allDetails.length === 0) return;
    const active = allDetails.filter(
      (d) =>
        d.movements.length > 0 ||
        d.beginningQty !== 0 ||
        d.endingQty !== 0
    );
    const initialList =
      active.length > 0
        ? active.slice(0, 15).map((d) => d.productCode)
        : allDetails.slice(0, 5).map((d) => d.productCode);
    setSelectedCodes(new Set(initialList));
    setHasInitializedSelection(true);
  }, [allDetails, hasInitializedSelection]);

  const filteredDetails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allDetails.filter((item) => {
      if (filterMode === 'with_movements' && item.movements.length === 0) {
        return false;
      }
      if (
        filterMode === 'active' &&
        item.movements.length === 0 &&
        item.beginningQty === 0 &&
        item.endingQty === 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.productCode.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        item.saleUnit.toLowerCase().includes(q)
      );
    });
  }, [allDetails, searchQuery, filterMode]);

  const summaryTotals = useMemo(() => {
    return filteredDetails.reduce(
      (acc, r) => {
        acc.beginningValue += r.beginningValue;
        acc.periodImportAmount += r.periodImportAmount;
        acc.periodExportAmount += r.periodExportAmount;
        acc.endingValue += r.endingValue;
        return acc;
      },
      {
        beginningValue: 0,
        periodImportAmount: 0,
        periodExportAmount: 0,
        endingValue: 0,
      }
    );
  }, [filteredDetails]);

  const selectedDetails = useMemo(() => {
    return filteredDetails.filter((d) => selectedCodes.has(d.productCode));
  }, [filteredDetails, selectedCodes]);

  const allFilteredSelected =
    filteredDetails.length > 0 &&
    filteredDetails.every((d) => selectedCodes.has(d.productCode));

  const toggleProduct = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      filteredDetails.forEach((d) => next.add(d.productCode));
      return next;
    });
  };

  const handleDeselectAllFiltered = () => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      filteredDetails.forEach((d) => next.delete(d.productCode));
      return next;
    });
  };

  const handleToggleMaster = () => {
    if (allFilteredSelected) handleDeselectAllFiltered();
    else handleSelectAllFiltered();
  };

  const handleJumpToDetail = (code: string) => {
    if (!selectedCodes.has(code)) {
      setSelectedCodes((prev) => new Set(prev).add(code));
    }
    setTimeout(() => {
      const el = document.getElementById(`nxt-detail-card-${code}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  // =====================================
  // EXCEL EXPORTS
  // =====================================
  const handleExportSummaryExcel = () => {
    const rows = filteredDetails.map((r, idx) => ({
      'STT': idx + 1,
      'Mã HH': r.productCode,
      'Tên vật tư / Hàng hóa': r.productName,
      'ĐVT': r.saleUnit,
      'SL ĐK': roundQuantity(r.beginningQty, quantityDecimals),
      'Giá trị ĐK': r.beginningValue,
      'SL Nhập': roundQuantity(r.periodImportQty, quantityDecimals),
      'Giá trị Nhập': r.periodImportAmount,
      'SL Xuất': roundQuantity(r.periodExportQty, quantityDecimals),
      'Giá trị Xuất': r.periodExportAmount,
      'SL Tồn CK': roundQuantity(r.endingQty, quantityDecimals),
      'Giá trị Tồn CK': r.endingValue,
    }));

    if (rows.length > 0) {
      rows.push({
        'STT': 'Tổng giá trị' as unknown as number,
        'Mã HH': '',
        'Tên vật tư / Hàng hóa': '',
        'ĐVT': '',
        'SL ĐK': '' as unknown as number,
        'Giá trị ĐK': summaryTotals.beginningValue,
        'SL Nhập': '' as unknown as number,
        'Giá trị Nhập': summaryTotals.periodImportAmount,
        'SL Xuất': '' as unknown as number,
        'Giá trị Xuất': summaryTotals.periodExportAmount,
        'SL Tồn CK': '' as unknown as number,
        'Giá trị Tồn CK': summaryTotals.endingValue,
      });
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TongHop_NXT');
    XLSX.writeFile(wb, `Tong_Hop_Nhap_Xuat_Ton_${startDate}_den_${endDate}.xlsx`);
  };

  const handleExportDetailMergedExcel = () => {
    if (selectedDetails.length === 0) return;

    const rows: Record<string, string | number>[] = [];
    selectedDetails.forEach((prod) => {
      rows.push({
        'Ngày CT': '',
        'Số CT': 'Tồn đầu kỳ',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': prod.productCode,
        'Tên HH': prod.productName,
        'ĐVT': prod.saleUnit,
        'Đơn giá': '',
        'SL Nhập': '',
        'TT Nhập': '',
        'SL Xuất': '',
        'TT Xuất': '',
        'SL Tồn': roundQuantity(prod.beginningQty, quantityDecimals),
        'TT Tồn': prod.beginningValue,
        'Giá bán': '',
        'Doanh thu': '',
        'Lợi nhuận': '',
      });

      prod.movements.forEach((m) => {
        rows.push({
          'Ngày CT': formatDate(m.date),
          'Số CT': m.docNo,
          'Mã KH / ĐV CC': m.partnerCode || '',
          'Tên KH / ĐV CC': m.partnerName || '',
          'Mã HH': m.productCode,
          'Tên HH': m.productName,
          'ĐVT': prod.saleUnit,
          'Đơn giá': Math.round(m.unitCost),
          'SL Nhập': roundQuantity(m.importQty || 0, quantityDecimals),
          'TT Nhập': m.importAmount || 0,
          'SL Xuất': roundQuantity(m.exportQty || 0, quantityDecimals),
          'TT Xuất': m.exportAmount || 0,
          'SL Tồn': roundQuantity(m.balanceQty, quantityDecimals),
          'TT Tồn': m.balanceAmount,
          'Giá bán': m.type === 'export' ? Math.round(m.salePrice) : '',
          'Doanh thu': m.type === 'export' ? m.revenue : '',
          'Lợi nhuận': m.type === 'export' ? m.profit : '',
        });
      });

      rows.push({
        'Ngày CT': '',
        'Số CT': 'Cộng & Tồn CK',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': prod.productCode,
        'Tên HH': prod.productName,
        'ĐVT': prod.saleUnit,
        'Đơn giá': '',
        'SL Nhập': roundQuantity(prod.periodImportQty, quantityDecimals),
        'TT Nhập': prod.periodImportAmount,
        'SL Xuất': roundQuantity(prod.periodExportQty, quantityDecimals),
        'TT Xuất': prod.periodExportAmount,
        'SL Tồn': roundQuantity(prod.endingQty, quantityDecimals),
        'TT Tồn': prod.endingValue,
        'Giá bán': '',
        'Doanh thu': prod.periodRevenue,
        'Lợi nhuận': prod.periodProfit,
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ChiTiet_NXT_Gop');
    XLSX.writeFile(wb, `So_Chi_Tiet_NXT_Gop_${startDate}_den_${endDate}.xlsx`);
  };

  const handleExportDetailSplitExcel = () => {
    if (selectedDetails.length === 0) return;
    const wb = XLSX.utils.book_new();
    const usedNames = new Set<string>();

    selectedDetails.forEach((prod) => {
      const sheetRows: Record<string, string | number>[] = [];
      sheetRows.push({
        'Ngày CT': '',
        'Số CT': 'Đầu kỳ',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': prod.productCode,
        'Tên HH': prod.productName,
        'Đơn giá': '',
        'SL Nhập': '',
        'TT Nhập': '',
        'SL Xuất': '',
        'TT Xuất': '',
        'SL Tồn': roundQuantity(prod.beginningQty, quantityDecimals),
        'TT Tồn': prod.beginningValue,
        'Giá bán': '',
        'Doanh thu': '',
        'Lợi nhuận': '',
      });

      prod.movements.forEach((m) => {
        sheetRows.push({
          'Ngày CT': formatDate(m.date),
          'Số CT': m.docNo,
          'Mã KH / ĐV CC': m.partnerCode || '',
          'Tên KH / ĐV CC': m.partnerName || '',
          'Mã HH': m.productCode,
          'Tên HH': m.productName,
          'Đơn giá': Math.round(m.unitCost),
          'SL Nhập': roundQuantity(m.importQty || 0, quantityDecimals),
          'TT Nhập': m.importAmount || 0,
          'SL Xuất': roundQuantity(m.exportQty || 0, quantityDecimals),
          'TT Xuất': m.exportAmount || 0,
          'SL Tồn': roundQuantity(m.balanceQty, quantityDecimals),
          'TT Tồn': m.balanceAmount,
          'Giá bán': m.type === 'export' ? Math.round(m.salePrice) : '',
          'Doanh thu': m.type === 'export' ? m.revenue : '',
          'Lợi nhuận': m.type === 'export' ? m.profit : '',
        });
      });

      sheetRows.push({
        'Ngày CT': '',
        'Số CT': 'Cuối kỳ',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': prod.productCode,
        'Tên HH': prod.productName,
        'Đơn giá': '',
        'SL Nhập': roundQuantity(prod.periodImportQty, quantityDecimals),
        'TT Nhập': prod.periodImportAmount,
        'SL Xuất': roundQuantity(prod.periodExportQty, quantityDecimals),
        'TT Xuất': prod.periodExportAmount,
        'SL Tồn': roundQuantity(prod.endingQty, quantityDecimals),
        'TT Tồn': prod.endingValue,
        'Giá bán': '',
        'Doanh thu': prod.periodRevenue,
        'Lợi nhuận': prod.periodProfit,
      });

      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const sheetName = sanitizeSheetName(prod.productCode, usedNames);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });

    XLSX.writeFile(wb, `So_Chi_Tiet_NXT_TachSheet_${startDate}_den_${endDate}.xlsx`);
  };

  // =====================================
  // A4 PRINT DOCUMENT BUILDERS
  // =====================================
  const buildPrintableHtml = (mode: 'summary' | 'detail'): string => {
    const companyName = data.settings?.companyName || 'Đơn vị kinh doanh';
    const companyAddress = data.settings?.address || '';
    const companyTaxCode = data.settings?.taxCode || '';

    const headerHtml = `
      <div class="doc-header">
        <div>
          <div class="company-name">${escapeHtml(companyName)}</div>
          ${companyTaxCode ? `<div class="company-meta">MST: ${escapeHtml(companyTaxCode)}</div>` : ''}
          ${companyAddress ? `<div class="company-meta">${escapeHtml(companyAddress)}</div>` : ''}
        </div>
        <div class="date-meta">
          <div>Từ ngày: <strong>${escapeHtml(formatDate(startDate))}</strong></div>
          <div>Đến ngày: <strong>${escapeHtml(formatDate(endDate))}</strong></div>
        </div>
      </div>
    `;

    let bodyHtml = '';

    if (mode === 'summary') {
      const rowsHtml = filteredDetails
        .map(
          (r, i) => `
          <tr>
            <td class="tc">${i + 1}</td>
            <td class="mono bold">${escapeHtml(r.productCode)}</td>
            <td>${escapeHtml(r.productName)}</td>
            <td class="tc">${escapeHtml(r.saleUnit)}</td>
            <td class="tr">${formatQuantity(r.beginningQty, quantityDecimals)}</td>
            <td class="tr">${r.beginningValue ? formatNumber(r.beginningValue) : '-'}</td>
            <td class="tr">${formatQuantity(r.periodImportQty, quantityDecimals)}</td>
            <td class="tr">${r.periodImportAmount ? formatNumber(r.periodImportAmount) : '-'}</td>
            <td class="tr">${formatQuantity(r.periodExportQty, quantityDecimals)}</td>
            <td class="tr">${r.periodExportAmount ? formatNumber(r.periodExportAmount) : '-'}</td>
            <td class="tr bold">${formatQuantity(r.endingQty, quantityDecimals)}</td>
            <td class="tr bold">${formatNumber(r.endingValue)}</td>
          </tr>`
        )
        .join('');

      bodyHtml = `
        <h1 class="doc-title">BẢNG TỔNG HỢP NHẬP - XUẤT - TỒN VẬT TƯ, HÀNG HÓA</h1>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Mã HH</th>
              <th>Tên vật tư / Hàng hóa</th>
              <th>ĐVT</th>
              <th class="tr">SL ĐK</th>
              <th class="tr">Giá trị ĐK</th>
              <th class="tr">SL Nhập</th>
              <th class="tr">Giá trị Nhập</th>
              <th class="tr">SL Xuất</th>
              <th class="tr">Giá trị Xuất</th>
              <th class="tr">SL Tồn CK</th>
              <th class="tr">Giá trị Tồn CK</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="5" class="tr bold">Tổng giá trị:</td>
              <td class="tr bold">${formatNumber(summaryTotals.beginningValue)}</td>
              <td></td>
              <td class="tr bold">${formatNumber(summaryTotals.periodImportAmount)}</td>
              <td></td>
              <td class="tr bold">${formatNumber(summaryTotals.periodExportAmount)}</td>
              <td></td>
              <td class="tr bold">${formatNumber(summaryTotals.endingValue)}</td>
            </tr>
          </tfoot>
        </table>
      `;
    } else {
      const blocks = selectedDetails
        .map((prod) => {
          const movRows =
            prod.movements.length === 0
              ? `<tr><td colspan="16" class="tc muted">Không có phát sinh nhập xuất trong kỳ.</td></tr>`
              : prod.movements
                  .map(
                    (m) => `
                  <tr>
                    <td class="tc nowrap">${escapeHtml(formatDate(m.date))}</td>
                    <td class="mono bold">${escapeHtml(m.docNo)}</td>
                    <td class="mono">${escapeHtml(m.partnerCode || '—')}</td>
                    <td>${escapeHtml(m.partnerName || '—')}</td>
                    <td class="mono bold">${escapeHtml(m.productCode)}</td>
                    <td>${escapeHtml(m.productName)}</td>
                    <td class="tr">${formatNumber(m.unitCost, 2)}</td>
                    <td class="tr">${m.importQty ? formatQuantity(m.importQty, quantityDecimals) : '0'}</td>
                    <td class="tr">${m.importAmount ? formatNumber(m.importAmount) : '-'}</td>
                    <td class="tr">${m.exportQty ? formatQuantity(m.exportQty, quantityDecimals) : '0'}</td>
                    <td class="tr">${m.exportAmount ? formatNumber(m.exportAmount) : '-'}</td>
                    <td class="tr bold">${formatQuantity(m.balanceQty, quantityDecimals)}</td>
                    <td class="tr bold">${formatNumber(m.balanceAmount)}</td>
                    <td class="tr">${m.type === 'export' ? formatNumber(m.salePrice, 2) : '-'}</td>
                    <td class="tr">${m.type === 'export' ? formatNumber(m.revenue) : '-'}</td>
                    <td class="tr bold">${m.type === 'export' ? formatNumber(m.profit) : '-'}</td>
                  </tr>`
                  )
                  .join('');

          return `
            <div class="product-block">
              <div class="product-head">
                <div><strong>Mặt hàng: ${escapeHtml(prod.productCode)} — ${escapeHtml(prod.productName)}</strong> (${escapeHtml(prod.saleUnit)})</div>
                <div>Tồn đầu kỳ: <strong>${formatQuantity(prod.beginningQty, quantityDecimals)}</strong> (${formatCurrency(prod.beginningValue)})</div>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Ngày CT</th>
                    <th>Số CT</th>
                    <th>Mã KH / ĐV CC</th>
                    <th>Tên KH / ĐV CC</th>
                    <th>Mã HH</th>
                    <th>Tên HH</th>
                    <th class="tr">Đơn giá</th>
                    <th class="tr">SL Nhập</th>
                    <th class="tr">TT Nhập</th>
                    <th class="tr">SL Xuất</th>
                    <th class="tr">TT Xuất</th>
                    <th class="tr">SL Tồn</th>
                    <th class="tr">TT Tồn</th>
                    <th class="tr">Giá bán</th>
                    <th class="tr">Doanh thu</th>
                    <th class="tr">Lợi nhuận</th>
                  </tr>
                </thead>
                <tbody>
                  ${movRows}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="7" class="tr bold">Cộng phát sinh &amp; Tồn cuối kỳ:</td>
                    <td class="tr bold">${formatQuantity(prod.periodImportQty, quantityDecimals)}</td>
                    <td class="tr bold">${formatNumber(prod.periodImportAmount)}</td>
                    <td class="tr bold">${formatQuantity(prod.periodExportQty, quantityDecimals)}</td>
                    <td class="tr bold">${formatNumber(prod.periodExportAmount)}</td>
                    <td class="tr bold">${formatQuantity(prod.endingQty, quantityDecimals)}</td>
                    <td class="tr bold">${formatNumber(prod.endingValue)}</td>
                    <td></td>
                    <td class="tr bold">${formatNumber(prod.periodRevenue)}</td>
                    <td class="tr bold">${formatNumber(prod.periodProfit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          `;
        })
        .join('');

      bodyHtml = `
        <h1 class="doc-title">SỔ CHI TIẾT NHẬP - XUẤT - TỒN VẬT TƯ, HÀNG HÓA</h1>
        ${blocks}
      `;
    }

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${mode === 'summary' ? 'Bảng tổng hợp NXT' : 'Sổ chi tiết NXT'}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: "Inter", "Segoe UI", Arial, sans-serif; }
    body { margin: 0; color: #0f172a; font-size: 10.5px; }
    .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 12px; }
    .company-name { font-size: 13px; font-weight: 800; color: #0f172a; }
    .company-meta { font-size: 10px; color: #475569; margin-top: 2px; }
    .date-meta { text-align: right; font-size: 10.5px; color: #334155; }
    .doc-title { text-align: center; font-size: 15px; font-weight: 800; margin: 6px 0 14px; letter-spacing: 0.02em; }
    .product-block { margin-bottom: 18px; page-break-inside: avoid; }
    .product-head { display: flex; justify-content: space-between; background: #f8fafc; border: 1px solid #cbd5e1; border-bottom: none; padding: 6px 8px; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: middle; }
    th { background: #f1f5f9; font-weight: 700; text-align: left; font-size: 10px; }
    tfoot td { background: #f8fafc; border-top: 1.5px solid #64748b; }
    .tc { text-align: center; }
    .tr { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .bold { font-weight: 700; }
    .nowrap { white-space: nowrap; }
    .muted { color: #64748b; padding: 10px; }
  </style>
</head>
<body>
  ${headerHtml}
  ${bodyHtml}
</body>
</html>`;
  };

  const handlePrintNow = (mode: 'summary' | 'detail') => {
    printHtmlViaHiddenIframe(buildPrintableHtml(mode));
  };

  return (
    <div className="space-y-5">
      {/* Toolbar & Search */}
      <div
        className={
          isEnterprise
            ? 'bg-white p-4 rounded-xl border border-[#E2E8F0] space-y-3'
            : 'bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3'
        }
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm theo Mã HH, Tên vật tư / hàng hóa..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Xóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tất cả ({allDetails.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('active')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'active'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Có phát sinh / Còn tồn
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('with_movements')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'with_movements'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Có phát sinh trong kỳ
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
            <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>
              Kỳ báo cáo: <strong className="text-slate-800">{formatDate(startDate)}</strong> –{' '}
              <strong className="text-slate-800">{formatDate(endDate)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* CARD 1: BẢNG TỔNG HỢP NHẬP - XUẤT - TỒN VẬT TƯ, HÀNG HÓA             */}
      {/* ===================================================================== */}
      <div
        className={
          isEnterprise
            ? 'bg-white rounded-xl border border-[#E2E8F0] overflow-hidden'
            : 'bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden'
        }
      >
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900">
              Bảng tổng hợp Nhập - Xuất - Tồn Vật tư, hàng hóa
            </h2>
            <span className="text-xs text-slate-500">
              ({filteredDetails.length} mã hàng hóa)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-600 font-medium mr-1">
              Đã chọn <strong className="text-slate-900">{selectedDetails.length}/{filteredDetails.length}</strong> mã HH
            </span>
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="px-2.5 py-1.5 rounded-lg font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
            >
              Chọn tất cả
            </button>
            <button
              type="button"
              onClick={handleDeselectAllFiltered}
              className="px-2.5 py-1.5 rounded-lg font-semibold text-slate-600 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              Bỏ chọn
            </button>
            <button
              type="button"
              onClick={() => setPrintPreviewMode('summary')}
              disabled={filteredDetails.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>In Tổng hợp NXT</span>
            </button>
            <button
              type="button"
              onClick={handleExportSummaryExcel}
              disabled={filteredDetails.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel NXT</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[55vh] overflow-y-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[1060px]">
            <thead className="sticky top-0 z-10 bg-slate-100/95 text-slate-700 font-bold text-[11px] border-b border-slate-200">
              <tr>
                <th className="p-2.5 w-10 text-center">
                  <button
                    type="button"
                    onClick={handleToggleMaster}
                    className="inline-flex items-center justify-center text-indigo-600 hover:text-indigo-800 cursor-pointer"
                    title={allFilteredSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="p-2.5 w-10 text-center">STT</th>
                <th className="p-2.5 whitespace-nowrap">Mã HH</th>
                <th className="p-2.5 min-w-[200px]">Tên vật tư / Hàng hóa</th>
                <th className="p-2.5 text-center whitespace-nowrap">ĐVT</th>
                <th className="p-2.5 text-right whitespace-nowrap">SL ĐK</th>
                <th className="p-2.5 text-right whitespace-nowrap">Giá trị ĐK</th>
                <th className="p-2.5 text-right whitespace-nowrap">SL Nhập</th>
                <th className="p-2.5 text-right whitespace-nowrap">Giá trị Nhập</th>
                <th className="p-2.5 text-right whitespace-nowrap">SL Xuất</th>
                <th className="p-2.5 text-right whitespace-nowrap">Giá trị Xuất</th>
                <th className="p-2.5 text-right whitespace-nowrap">SL Tồn CK</th>
                <th className="p-2.5 text-right whitespace-nowrap">Giá trị Tồn CK</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDetails.length === 0 ? (
                <tr>
                  <td colSpan={13} className="p-10 text-center text-slate-400">
                    Không tìm thấy vật tư / hàng hóa phù hợp.
                  </td>
                </tr>
              ) : (
                filteredDetails.map((row, idx) => {
                  const isChecked = selectedCodes.has(row.productCode);
                  return (
                    <tr
                      key={row.productCode}
                      onClick={() => toggleProduct(row.productCode)}
                      className={`transition-colors cursor-pointer ${
                        isChecked
                          ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td
                        className="p-2.5 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProduct(row.productCode);
                        }}
                      >
                        <button
                          type="button"
                          className="inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Chọn ${row.productCode}`}
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="p-2.5 text-center text-slate-400 font-mono">
                        {idx + 1}
                      </td>
                      <td
                        className="p-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleJumpToDetail(row.productCode);
                        }}
                      >
                        <span className="hover:underline" title="Xem thẻ sổ chi tiết bên dưới">
                          {row.productCode}
                        </span>
                      </td>
                      <td className="p-2.5 font-medium text-slate-900">
                        {row.productName}
                      </td>
                      <td className="p-2.5 text-center text-slate-600 whitespace-nowrap">
                        {row.saleUnit}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatQuantity(row.beginningQty, quantityDecimals)}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {row.beginningValue !== 0 ? formatNumber(row.beginningValue) : '-'}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatQuantity(row.periodImportQty, quantityDecimals)}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {row.periodImportAmount !== 0 ? formatNumber(row.periodImportAmount) : '-'}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatQuantity(row.periodExportQty, quantityDecimals)}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {row.periodExportAmount !== 0 ? formatNumber(row.periodExportAmount) : '-'}
                      </td>
                      <td
                        className={`p-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                          row.endingQty < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {formatQuantity(row.endingQty, quantityDecimals)}
                      </td>
                      <td className="p-2.5 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatNumber(row.endingValue)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredDetails.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 bg-slate-100/95 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={6} className="p-2.5 text-right uppercase tracking-wide text-[11px]">
                    Tổng giá trị:
                  </td>
                  <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                    {formatNumber(summaryTotals.beginningValue)}
                  </td>
                  <td className="p-2.5" />
                  <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                    {formatNumber(summaryTotals.periodImportAmount)}
                  </td>
                  <td className="p-2.5" />
                  <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                    {formatNumber(summaryTotals.periodExportAmount)}
                  </td>
                  <td className="p-2.5" />
                  <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-indigo-950">
                    {formatNumber(summaryTotals.endingValue)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SECTION 2: SỔ CHI TIẾT NHẬP - XUẤT - TỒN VẬT TƯ                       */}
      {/* ===================================================================== */}
      <div className="space-y-4">
        <div
          className={
            isEnterprise
              ? 'bg-white px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3'
              : 'bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3'
          }
        >
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-indigo-600 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900">
              Sổ chi tiết Nhập - Xuất - Tồn Vật tư ({selectedDetails.length} mã hàng đã chọn)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setPrintPreviewMode('detail')}
              disabled={selectedDetails.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Xem in (A4) chi tiết NXT</span>
            </button>
            <button
              type="button"
              onClick={handleExportDetailMergedExcel}
              disabled={selectedDetails.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Xuất Excel (Gộp 1 sheet)</span>
            </button>
            <button
              type="button"
              onClick={handleExportDetailSplitExcel}
              disabled={selectedDetails.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel (Tách mỗi sheet / HH)</span>
            </button>
          </div>
        </div>

        {selectedDetails.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-500 text-sm">
            Hãy tích chọn ít nhất 1 mã hàng hóa ở bảng tổng hợp phía trên để xem Sổ chi tiết Nhập - Xuất - Tồn.
          </div>
        ) : (
          selectedDetails.map((prod) => (
            <ProductLedgerCard
              key={prod.productCode}
              prod={prod}
              isEnterprise={isEnterprise}
              quantityDecimals={quantityDecimals}
              onOpenOrder={onOpenOrder}
            />
          ))
        )}
      </div>

      {/* ===================================================================== */}
      {/* A4 PRINT PREVIEW MODAL                                                */}
      {/* ===================================================================== */}
      {printPreviewMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {printPreviewMode === 'summary'
                      ? 'Xem trước bản in (A4) - Bảng tổng hợp Nhập - Xuất - Tồn'
                      : `Xem trước bản in (A4) - Sổ chi tiết Nhập - Xuất - Tồn (${selectedDetails.length} mã hàng)`}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Khổ giấy A4 ngang • Kỳ {formatDate(startDate)} – {formatDate(endDate)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintNow(printPreviewMode)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>In ngay (A4)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewMode(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                  title="Đóng xem trước"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-200/70 p-4 sm:p-6">
              <div className="bg-white shadow-md border border-slate-300 mx-auto max-w-[1120px] p-6 sm:p-8 space-y-5 text-slate-900">
                <div className="flex justify-between items-start border-b border-slate-300 pb-3 text-xs">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {data.settings?.companyName || 'Đơn vị kinh doanh'}
                    </div>
                    {data.settings?.taxCode && (
                      <div className="text-slate-600 mt-0.5">MST: {data.settings.taxCode}</div>
                    )}
                    {data.settings?.address && (
                      <div className="text-slate-600 mt-0.5">{data.settings.address}</div>
                    )}
                  </div>
                  <div className="text-right text-slate-700">
                    <div>
                      Từ ngày: <strong>{formatDate(startDate)}</strong>
                    </div>
                    <div>
                      Đến ngày: <strong>{formatDate(endDate)}</strong>
                    </div>
                  </div>
                </div>

                <h4 className="text-center text-base font-black tracking-wide uppercase">
                  {printPreviewMode === 'summary'
                    ? 'Bảng tổng hợp Nhập - Xuất - Tồn Vật tư, hàng hóa'
                    : 'Sổ chi tiết Nhập - Xuất - Tồn Vật tư, hàng hóa'}
                </h4>

                {printPreviewMode === 'summary' ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] border-collapse border border-slate-300">
                      <thead className="bg-slate-100 font-bold">
                        <tr>
                          <th className="border border-slate-300 p-1.5 text-center">STT</th>
                          <th className="border border-slate-300 p-1.5 text-left">Mã HH</th>
                          <th className="border border-slate-300 p-1.5 text-left">Tên vật tư / Hàng hóa</th>
                          <th className="border border-slate-300 p-1.5 text-center">ĐVT</th>
                          <th className="border border-slate-300 p-1.5 text-right">SL ĐK</th>
                          <th className="border border-slate-300 p-1.5 text-right">Giá trị ĐK</th>
                          <th className="border border-slate-300 p-1.5 text-right">SL Nhập</th>
                          <th className="border border-slate-300 p-1.5 text-right">Giá trị Nhập</th>
                          <th className="border border-slate-300 p-1.5 text-right">SL Xuất</th>
                          <th className="border border-slate-300 p-1.5 text-right">Giá trị Xuất</th>
                          <th className="border border-slate-300 p-1.5 text-right">SL Tồn CK</th>
                          <th className="border border-slate-300 p-1.5 text-right">Giá trị Tồn CK</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredDetails.map((r, i) => (
                          <tr key={r.productCode}>
                            <td className="border border-slate-300 p-1.5 text-center">{i + 1}</td>
                            <td className="border border-slate-300 p-1.5 font-mono font-bold">{r.productCode}</td>
                            <td className="border border-slate-300 p-1.5">{r.productName}</td>
                            <td className="border border-slate-300 p-1.5 text-center">{r.saleUnit}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(r.beginningQty, quantityDecimals)}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{r.beginningValue ? formatNumber(r.beginningValue) : '-'}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(r.periodImportQty, quantityDecimals)}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{r.periodImportAmount ? formatNumber(r.periodImportAmount) : '-'}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(r.periodExportQty, quantityDecimals)}</td>
                            <td className="border border-slate-300 p-1.5 text-right tabular-nums">{r.periodExportAmount ? formatNumber(r.periodExportAmount) : '-'}</td>
                            <td className="border border-slate-300 p-1.5 text-right font-bold tabular-nums">{formatQuantity(r.endingQty, quantityDecimals)}</td>
                            <td className="border border-slate-300 p-1.5 text-right font-bold tabular-nums">{formatNumber(r.endingValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-100 font-bold">
                        <tr>
                          <td colSpan={5} className="border border-slate-300 p-1.5 text-right">Tổng giá trị:</td>
                          <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(summaryTotals.beginningValue)}</td>
                          <td className="border border-slate-300 p-1.5" />
                          <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(summaryTotals.periodImportAmount)}</td>
                          <td className="border border-slate-300 p-1.5" />
                          <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(summaryTotals.periodExportAmount)}</td>
                          <td className="border border-slate-300 p-1.5" />
                          <td className="border border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(summaryTotals.endingValue)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {selectedDetails.map((prod) => (
                      <div key={prod.productCode} className="border border-slate-300">
                        <div className="flex justify-between items-center px-3 py-2 bg-slate-50 border-b border-slate-300 text-xs">
                          <div>
                            <strong>Mặt hàng: {prod.productCode} — {prod.productName}</strong> ({prod.saleUnit})
                          </div>
                          <div>
                            Tồn đầu kỳ: <strong>{formatQuantity(prod.beginningQty, quantityDecimals)}</strong> ({formatCurrency(prod.beginningValue)})
                          </div>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px] border-collapse">
                            <thead className="bg-slate-100 font-bold">
                              <tr>
                                <th className="border-b border-r border-slate-300 p-1.5 text-center">Ngày CT</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-left">Số CT</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-left">Mã KH / ĐV CC</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-left">Tên KH / ĐV CC</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-left">Mã HH</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-left">Tên HH</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">Đơn giá</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">SL Nhập</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">TT Nhập</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">SL Xuất</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">TT Xuất</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">SL Tồn</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">TT Tồn</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">Giá bán</th>
                                <th className="border-b border-r border-slate-300 p-1.5 text-right">Doanh thu</th>
                                <th className="border-b border-slate-300 p-1.5 text-right">Lợi nhuận</th>
                              </tr>
                            </thead>
                            <tbody>
                              {prod.movements.length === 0 ? (
                                <tr>
                                  <td colSpan={16} className="p-4 text-center text-slate-400">
                                    Không có phát sinh nhập xuất trong kỳ.
                                  </td>
                                </tr>
                              ) : (
                                prod.movements.map((m) => (
                                  <tr key={m.id}>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-center whitespace-nowrap">{formatDate(m.date)}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 font-mono font-bold whitespace-nowrap">{m.docNo}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 font-mono whitespace-nowrap">{m.partnerCode || '—'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5">{m.partnerName || '—'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 font-mono font-semibold whitespace-nowrap">{m.productCode}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5">{m.productName}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{formatNumber(m.unitCost, 2)}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.importQty ? formatQuantity(m.importQty, quantityDecimals) : '0'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.importAmount ? formatNumber(m.importAmount) : '-'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.exportQty ? formatQuantity(m.exportQty, quantityDecimals) : '0'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.exportAmount ? formatNumber(m.exportAmount) : '-'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right font-bold tabular-nums">{formatQuantity(m.balanceQty, quantityDecimals)}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right font-bold tabular-nums">{formatNumber(m.balanceAmount)}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.type === 'export' ? formatNumber(m.salePrice, 2) : '-'}</td>
                                    <td className="border-b border-r border-slate-200 p-1.5 text-right tabular-nums">{m.type === 'export' ? formatNumber(m.revenue) : '-'}</td>
                                    <td className={`border-b border-slate-200 p-1.5 text-right font-bold tabular-nums ${m.type === 'export' ? (m.profit < 0 ? 'text-rose-600' : 'text-emerald-700') : ''}`}>{m.type === 'export' ? formatNumber(m.profit) : '-'}</td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                            <tfoot className="bg-slate-50 font-bold">
                              <tr>
                                <td colSpan={7} className="border-t border-r border-slate-300 p-1.5 text-right">Cộng phát sinh &amp; Tồn cuối kỳ:</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(prod.periodImportQty, quantityDecimals)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(prod.periodImportAmount)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(prod.periodExportQty, quantityDecimals)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(prod.periodExportAmount)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatQuantity(prod.endingQty, quantityDecimals)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(prod.endingValue)}</td>
                                <td className="border-t border-r border-slate-300 p-1.5" />
                                <td className="border-t border-r border-slate-300 p-1.5 text-right tabular-nums">{formatNumber(prod.periodRevenue)}</td>
                                <td className={`border-t border-slate-300 p-1.5 text-right tabular-nums ${prod.periodProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{formatNumber(prod.periodProfit)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ProductLedgerCardProps {
  prod: ProductInventoryDetail;
  isEnterprise: boolean;
  quantityDecimals: number;
  onOpenOrder?: (orderCode: string) => void;
}

const ProductLedgerCard: React.FC<ProductLedgerCardProps> = ({
  prod,
  isEnterprise,
  quantityDecimals,
  onOpenOrder,
}) => {
  return (
    <div
      id={`nxt-detail-card-${prod.productCode}`}
      className={
        isEnterprise
          ? 'bg-white rounded-xl border border-[#E2E8F0] overflow-hidden'
          : 'bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden'
      }
    >
      {/* Card Header */}
      <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="text-xs sm:text-sm font-bold text-slate-900">
          Mặt hàng: <span className="font-mono text-indigo-700">{prod.productCode}</span> — {prod.productName}{' '}
          <span className="font-normal text-slate-500">({prod.saleUnit})</span>
        </div>
        <div className="text-xs text-slate-600 whitespace-nowrap">
          Tồn đầu kỳ:{' '}
          <strong className="text-slate-900 tabular-nums">{formatQuantity(prod.beginningQty, quantityDecimals)}</strong>{' '}
          <span className="text-slate-500 tabular-nums">({formatCurrency(prod.beginningValue)})</span>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse min-w-[1320px]">
          <thead className="bg-slate-100/70 text-slate-700 font-bold text-[11px] border-b border-slate-200">
            <tr>
              <th className="p-2.5 whitespace-nowrap">Ngày CT</th>
              <th className="p-2.5 whitespace-nowrap">Số CT</th>
              <th className="p-2.5 whitespace-nowrap">Mã KH / ĐV CC</th>
              <th className="p-2.5 min-w-[160px]">Tên KH / ĐV CC</th>
              <th className="p-2.5 whitespace-nowrap">Mã HH</th>
              <th className="p-2.5 min-w-[180px]">Tên HH</th>
              <th className="p-2.5 text-right whitespace-nowrap">Đơn giá</th>
              <th className="p-2.5 text-right whitespace-nowrap">SL Nhập</th>
              <th className="p-2.5 text-right whitespace-nowrap">TT Nhập</th>
              <th className="p-2.5 text-right whitespace-nowrap">SL Xuất</th>
              <th className="p-2.5 text-right whitespace-nowrap">TT Xuất</th>
              <th className="p-2.5 text-right whitespace-nowrap">SL Tồn</th>
              <th className="p-2.5 text-right whitespace-nowrap">TT Tồn</th>
              <th className="p-2.5 text-right whitespace-nowrap">Giá bán</th>
              <th className="p-2.5 text-right whitespace-nowrap">Doanh thu</th>
              <th className="p-2.5 text-right whitespace-nowrap">Lợi nhuận</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {prod.movements.length === 0 ? (
              <tr>
                <td colSpan={16} className="p-6 text-center text-slate-400">
                  Không có phát sinh nhập xuất trong khoảng thời gian đã chọn.
                </td>
              </tr>
            ) : (
              prod.movements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="p-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                    {formatDate(m.date)}
                  </td>
                  <td className="p-2.5 font-mono font-bold whitespace-nowrap">
                    {m.type === 'export' && onOpenOrder ? (
                      <button
                        type="button"
                        onClick={() => onOpenOrder(m.docNo)}
                        className="text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                        title="Xem chi tiết đơn hàng"
                      >
                        {m.docNo}
                      </button>
                    ) : (
                      <span className={m.type === 'import' ? 'text-indigo-700' : 'text-blue-700'}>
                        {m.docNo}
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 font-mono text-slate-700 whitespace-nowrap">
                    {m.partnerCode || '—'}
                  </td>
                  <td className="p-2.5 text-slate-800 font-medium">
                    {m.partnerName || '—'}
                  </td>
                  <td className="p-2.5 font-mono font-semibold text-indigo-700 whitespace-nowrap">
                    {m.productCode}
                  </td>
                  <td className="p-2.5 text-slate-800 font-medium">
                    {m.productName}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap">
                    {formatNumber(m.unitCost, 2)}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                    {m.importQty > 0 ? formatQuantity(m.importQty, quantityDecimals) : '0'}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap">
                    {m.importAmount > 0 ? formatNumber(m.importAmount) : '-'}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                    {m.exportQty > 0 ? formatQuantity(m.exportQty, quantityDecimals) : '0'}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap">
                    {m.exportAmount > 0 ? formatNumber(m.exportAmount) : '-'}
                  </td>
                  <td
                    className={`p-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                      m.balanceQty < 0 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {formatQuantity(m.balanceQty, quantityDecimals)}
                  </td>
                  <td className="p-2.5 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {formatNumber(m.balanceAmount)}
                  </td>
                  <td className="p-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap">
                    {m.type === 'export' ? formatNumber(m.salePrice, 2) : '-'}
                  </td>
                  <td className="p-2.5 text-right tabular-nums font-medium text-blue-900 whitespace-nowrap">
                    {m.type === 'export' ? formatNumber(m.revenue) : '-'}
                  </td>
                  <td
                    className={`p-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                      m.type === 'export'
                        ? m.profit < 0
                          ? 'text-rose-600'
                          : 'text-emerald-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {m.type === 'export' ? formatNumber(m.profit) : '-'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot className="bg-slate-50/90 border-t-2 border-slate-200 font-bold text-slate-900">
            <tr>
              <td colSpan={7} className="p-2.5 text-right">
                Cộng phát sinh &amp; Tồn cuối kỳ:
              </td>
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                {formatQuantity(prod.periodImportQty, quantityDecimals)}
              </td>
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                {formatNumber(prod.periodImportAmount)}
              </td>
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                {formatQuantity(prod.periodExportQty, quantityDecimals)}
              </td>
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                {formatNumber(prod.periodExportAmount)}
              </td>
              <td
                className={`p-2.5 text-right tabular-nums whitespace-nowrap ${
                  prod.endingQty < 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {formatQuantity(prod.endingQty, quantityDecimals)}
              </td>
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-indigo-950">
                {formatNumber(prod.endingValue)}
              </td>
              <td className="p-2.5" />
              <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-blue-900">
                {formatNumber(prod.periodRevenue)}
              </td>
              <td
                className={`p-2.5 text-right tabular-nums whitespace-nowrap ${
                  prod.periodProfit < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatNumber(prod.periodProfit)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
