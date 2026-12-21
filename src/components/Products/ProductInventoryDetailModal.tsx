import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { AppData, AppSettings, Order, Product, PurchaseBill } from '../../types';
import { generateInventoryDetailReport } from '../../services/fifo';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatQuantity,
  getQuantityDecimals,
  roundQuantity,
} from '../../utils/formatters';
import {
  X,
  Calendar,
  FileSpreadsheet,
  Printer,
  Package,
  ArrowDownLeft,
  ArrowUpRight,
  Layers,
  Maximize2,
  Minimize2,
} from 'lucide-react';

interface ProductInventoryDetailModalProps {
  isOpen: boolean;
  product: Product | null;
  products: Product[];
  purchases: PurchaseBill[];
  orders: Order[];
  settings?: AppSettings;
  onClose: () => void;
}

type QuickPreset = 'all' | 'today' | '30days' | 'this_month' | 'this_year' | 'custom';

function getTodayYMD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function escapeHtml(text: string | number | undefined | null): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const ProductInventoryDetailModal: React.FC<ProductInventoryDetailModalProps> = ({
  isOpen,
  product,
  products,
  purchases,
  orders,
  settings,
  onClose,
}) => {
  const quantityDecimals = getQuantityDecimals(settings);
  const [preset, setPreset] = useState<QuickPreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'import' | 'export'>('all');
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  const applyPreset = (p: QuickPreset) => {
    setPreset(p);
    const today = getTodayYMD();
    if (p === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (p === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (p === '30days') {
      const d = new Date(Date.now() - 30 * 86400000);
      setStartDate(d.toISOString().slice(0, 10));
      setEndDate(today);
    } else if (p === 'this_month') {
      setStartDate(`${today.slice(0, 7)}-01`);
      setEndDate(today);
    } else if (p === 'this_year') {
      setStartDate(`${today.slice(0, 4)}-01-01`);
      setEndDate(today);
    }
  };

  const detail = useMemo(() => {
    if (!product) return null;
    const mockAppData = {
      products,
      purchases,
      orders,
    } as AppData;
    const list = generateInventoryDetailReport(startDate, endDate, mockAppData, product.code);
    return list[0] || null;
  }, [product, products, purchases, orders, startDate, endDate]);

  const visibleMovements = useMemo(() => {
    if (!detail) return [];
    if (typeFilter === 'all') return detail.movements;
    return detail.movements.filter((m) => m.type === typeFilter);
  }, [detail, typeFilter]);

  if (!isOpen || !product || !detail) return null;

  const handleExportExcel = () => {
    const rows: Record<string, string | number>[] = [
      {
        'Ngày CT': '',
        'Số CT': 'Đầu kỳ',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': detail.productCode,
        'Tên HH': detail.productName,
        'Đơn giá': '',
        'SL Nhập': '',
        'TT Nhập': '',
        'SL Xuất': '',
        'TT Xuất': '',
        'SL Tồn': roundQuantity(detail.beginningQty, quantityDecimals),
        'TT Tồn': detail.beginningValue,
        'Giá bán': '',
        'Doanh thu': '',
        'Lợi nhuận': '',
      },
      ...visibleMovements.map((m) => ({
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
      })),
      {
        'Ngày CT': '',
        'Số CT': 'Cuối kỳ',
        'Mã KH / ĐV CC': '',
        'Tên KH / ĐV CC': '',
        'Mã HH': detail.productCode,
        'Tên HH': detail.productName,
        'Đơn giá': '',
        'SL Nhập': roundQuantity(detail.periodImportQty, quantityDecimals),
        'TT Nhập': detail.periodImportAmount,
        'SL Xuất': roundQuantity(detail.periodExportQty, quantityDecimals),
        'TT Xuất': detail.periodExportAmount,
        'SL Tồn': roundQuantity(detail.endingQty, quantityDecimals),
        'TT Tồn': detail.endingValue,
        'Giá bán': '',
        'Doanh thu': detail.periodRevenue,
        'Lợi nhuận': detail.periodProfit,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    const safeName = detail.productCode.replace(/[/\\?*[\]:]/g, '_').slice(0, 31) || 'ChiTiet_NXT';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
    const rangeLabel = startDate || endDate ? `${startDate || 'dau'}_den_${endDate || 'nay'}` : 'TatCa';
    XLSX.writeFile(wb, `Chi_Tiet_NXT_${safeName}_${rangeLabel}.xlsx`);
  };

  const handlePrintA4 = () => {
    const movRows =
      visibleMovements.length === 0
        ? `<tr><td colspan="16" style="text-align:center;padding:12px;color:#64748b;">Không có phát sinh nhập xuất trong khoảng thời gian đã chọn.</td></tr>`
        : visibleMovements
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

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Chi tiết NXT - ${escapeHtml(detail.productCode)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: "Inter", "Segoe UI", Arial, sans-serif; }
    body { margin: 0; color: #0f172a; font-size: 10.5px; }
    h1 { text-align: center; font-size: 15px; font-weight: 800; margin: 0 0 6px; }
    .sub { text-align: center; font-size: 11px; color: #475569; margin-bottom: 12px; }
    .head { display: flex; justify-content: space-between; background: #f8fafc; border: 1px solid #cbd5e1; border-bottom: none; padding: 6px 8px; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: middle; }
    th { background: #f1f5f9; font-weight: 700; text-align: left; font-size: 10px; }
    tfoot td { background: #f8fafc; border-top: 1.5px solid #64748b; }
    .tc { text-align: center; }
    .tr { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .bold { font-weight: 700; }
    .nowrap { white-space: nowrap; }
  </style>
</head>
<body>
  <h1>SỔ CHI TIẾT XUẤT - NHẬP - TỒN VẬT TƯ, HÀNG HÓA</h1>
  <div class="sub">Kỳ: ${startDate ? escapeHtml(formatDate(startDate)) : 'Từ đầu'} đến ${endDate ? escapeHtml(formatDate(endDate)) : 'Hiện tại'}</div>
  <div class="head">
    <div><strong>Mặt hàng: ${escapeHtml(detail.productCode)} — ${escapeHtml(detail.productName)}</strong> (${escapeHtml(detail.saleUnit)})</div>
    <div>Tồn đầu kỳ: <strong>${formatQuantity(detail.beginningQty, quantityDecimals)}</strong> (${formatCurrency(detail.beginningValue)})</div>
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
    <tbody>${movRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="7" class="tr bold">Cộng phát sinh &amp; Tồn cuối kỳ:</td>
        <td class="tr bold">${formatQuantity(detail.periodImportQty, quantityDecimals)}</td>
        <td class="tr bold">${formatNumber(detail.periodImportAmount)}</td>
        <td class="tr bold">${formatQuantity(detail.periodExportQty, quantityDecimals)}</td>
        <td class="tr bold">${formatNumber(detail.periodExportAmount)}</td>
        <td class="tr bold">${formatQuantity(detail.endingQty, quantityDecimals)}</td>
        <td class="tr bold">${formatNumber(detail.endingValue)}</td>
        <td></td>
        <td class="tr bold">${formatNumber(detail.periodRevenue)}</td>
        <td class="tr bold">${formatNumber(detail.periodProfit)}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;

    try {
      const iframe = document.createElement('iframe');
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
        frameDoc.write(html);
        frameDoc.close();
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            window.print();
          } finally {
            setTimeout(() => {
              if (document.body.contains(iframe)) document.body.removeChild(iframe);
            }, 3000);
          }
        }, 250);
      } else {
        window.print();
      }
    } catch {
      window.print();
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs transition-all duration-150 ${
        isMaximized ? 'p-0' : 'p-3 sm:p-5'
      }`}
      onClick={onClose}
    >
      <div
        className={`bg-white shadow-2xl flex flex-col overflow-hidden transition-all duration-150 ${
          isMaximized
            ? 'w-full h-full max-w-none max-h-none rounded-none border-0'
            : 'rounded-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  Chi tiết Xuất - Nhập - Tồn: <span className="font-mono text-indigo-700">{product.code}</span>
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 text-[11px] font-semibold">
                  1 {product.purchaseUnit} = {formatNumber(product.conversionRate || 1, 2)} {product.saleUnit}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 font-medium">
                {product.name} • ĐVT chuẩn: <strong>{product.saleUnit}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={handlePrintA4}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In (A4)</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMaximized((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              title={isMaximized ? 'Thu nhỏ cửa sổ' : 'Phóng to toàn màn hình'}
              aria-label={isMaximized ? 'Thu nhỏ cửa sổ' : 'Phóng to toàn màn hình'}
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Thu nhỏ</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Phóng to</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              title="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Date Filter & Type Filter */}
        <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
              <Calendar className="w-3.5 h-3.5 text-indigo-600" />
              <span>Từ ngày:</span>
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPreset('custom');
                setStartDate(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-medium tabular-nums focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
            />
            <span className="font-semibold text-slate-600">Đến ngày:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPreset('custom');
                setEndDate(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-medium tabular-nums focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
            />

            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 ml-1">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'today', label: 'Hôm nay' },
                  { id: '30days', label: '30 ngày' },
                  { id: 'this_month', label: 'Tháng này' },
                  { id: 'this_year', label: 'Năm nay' },
                ] as Array<{ id: QuickPreset; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => applyPreset(item.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                    preset === item.id
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                typeFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Tất cả ({detail.movements.length})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('import')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                typeFilter === 'import' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Chỉ phiếu nhập
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('export')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                typeFilter === 'export' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Chỉ đơn xuất
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-5 py-3 bg-slate-50/60 border-b border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-3 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>Tồn đầu kỳ</span>
              <Layers className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="mt-1 text-sm font-black text-slate-900 tabular-nums">
              {formatQuantity(detail.beginningQty, quantityDecimals)} {detail.saleUnit}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
              {formatCurrency(detail.beginningValue)}
            </div>
          </div>

          <div className="bg-white p-3 rounded-xl border border-indigo-200/80">
            <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-700">
              <span>Nhập trong kỳ</span>
              <ArrowDownLeft className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <div className="mt-1 text-sm font-black text-indigo-900 tabular-nums">
              +{formatQuantity(detail.periodImportQty, quantityDecimals)} {detail.saleUnit}
            </div>
            <div className="text-[11px] text-indigo-600 tabular-nums mt-0.5">
              {formatCurrency(detail.periodImportAmount)}
            </div>
          </div>

          <div className="bg-white p-3 rounded-xl border border-amber-200/80">
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-700">
              <span>Xuất trong kỳ</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <div className="mt-1 text-sm font-black text-amber-900 tabular-nums">
              -{formatQuantity(detail.periodExportQty, quantityDecimals)} {detail.saleUnit}
            </div>
            <div className="text-[11px] text-amber-700 tabular-nums mt-0.5">
              {formatCurrency(detail.periodExportAmount)}
            </div>
          </div>

          <div
            className={`p-3 rounded-xl border ${
              detail.endingQty < 0
                ? 'bg-rose-50/70 border-rose-200'
                : 'bg-emerald-50/70 border-emerald-200'
            }`}
          >
            <div
              className={`flex items-center justify-between text-[11px] font-semibold ${
                detail.endingQty < 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              <span>Tồn cuối kỳ</span>
              <Package className="w-3.5 h-3.5" />
            </div>
            <div
              className={`mt-1 text-sm font-black tabular-nums ${
                detail.endingQty < 0 ? 'text-rose-900' : 'text-emerald-950'
              }`}
            >
              {formatQuantity(detail.endingQty, quantityDecimals)} {detail.saleUnit}
            </div>
            <div
              className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                detail.endingQty < 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {formatCurrency(detail.endingValue)}
            </div>
          </div>
        </div>

        {/* Ledger Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[1320px]">
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 font-bold text-[11px] border-b border-slate-200">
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
              {visibleMovements.length === 0 ? (
                <tr>
                  <td colSpan={16} className="p-10 text-center text-slate-400">
                    Không có phát sinh xuất nhập tồn nào cho mặt hàng này trong khoảng thời gian đã chọn.
                  </td>
                </tr>
              ) : (
                visibleMovements.map((m) => (
                  <tr
                    key={m.id}
                    className={`hover:bg-slate-50/90 transition-colors ${
                      m.type === 'import' ? 'bg-indigo-50/15' : ''
                    }`}
                  >
                    <td className="p-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDate(m.date)}
                    </td>
                    <td
                      className={`p-2.5 font-mono font-bold whitespace-nowrap ${
                        m.type === 'import' ? 'text-indigo-700' : 'text-blue-700'
                      }`}
                    >
                      {m.docNo}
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
                    <td className="p-2.5 text-right tabular-nums text-indigo-800 font-semibold whitespace-nowrap">
                      {m.importQty > 0 ? formatQuantity(m.importQty, quantityDecimals) : '0'}
                    </td>
                    <td className="p-2.5 text-right tabular-nums text-slate-800 whitespace-nowrap">
                      {m.importAmount > 0 ? formatNumber(m.importAmount) : '-'}
                    </td>
                    <td className="p-2.5 text-right tabular-nums text-amber-800 font-semibold whitespace-nowrap">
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
            <tfoot className="sticky bottom-0 z-10 bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
              <tr>
                <td colSpan={7} className="p-2.5 text-right">
                  Cộng phát sinh &amp; Tồn cuối kỳ:
                </td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-indigo-900">
                  {formatQuantity(detail.periodImportQty, quantityDecimals)}
                </td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                  {formatNumber(detail.periodImportAmount)}
                </td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-amber-900">
                  {formatQuantity(detail.periodExportQty, quantityDecimals)}
                </td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap">
                  {formatNumber(detail.periodExportAmount)}
                </td>
                <td
                  className={`p-2.5 text-right tabular-nums whitespace-nowrap ${
                    detail.endingQty < 0 ? 'text-rose-600' : 'text-emerald-900'
                  }`}
                >
                  {formatQuantity(detail.endingQty, quantityDecimals)}
                </td>
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-emerald-950">
                  {formatNumber(detail.endingValue)}
                </td>
                <td className="p-2.5" />
                <td className="p-2.5 text-right tabular-nums whitespace-nowrap text-blue-900">
                  {formatNumber(detail.periodRevenue)}
                </td>
                <td
                  className={`p-2.5 text-right tabular-nums whitespace-nowrap ${
                    detail.periodProfit < 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {formatNumber(detail.periodProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
