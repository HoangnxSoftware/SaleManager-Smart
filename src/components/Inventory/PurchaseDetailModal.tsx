import React from 'react';
import { PurchaseBill, AppSettings } from '../../types';
import { formatCurrency, formatDate, formatPrecise, formatQuantity, getQuantityDecimals } from '../../utils/formatters';
import {
  X,
  Edit,
  Building2,
  Calendar,
  FileText,
  CreditCard,
  Package,
  AlertTriangle,
} from 'lucide-react';

interface PurchaseDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  bill: PurchaseBill | null;
  settings: AppSettings;
  isDuplicateBillNo?: boolean;
  onEdit: (bill: PurchaseBill) => void;
}

export const PurchaseDetailModal: React.FC<PurchaseDetailModalProps> = ({
  isOpen,
  onClose,
  bill,
  settings,
  isDuplicateBillNo = false,
  onEdit,
}) => {
  if (!isOpen || !bill) return null;

  const purchaseDecimals = settings.purchasePriceDecimals ?? 10;
  const quantityDecimals = getQuantityDecimals(settings);
  const remaining = Math.max(0, (bill.totalAmount || 0) - (bill.paidAmount || 0));

  const getPaymentStatusBadge = () => {
    if (bill.paymentStatus === 'paid' || remaining === 0) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
          Đã thanh toán đủ
        </span>
      );
    }
    if (bill.paymentStatus === 'partial' || (bill.paidAmount || 0) > 0) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
          Thanh toán một phần
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
        Chưa thanh toán (Công nợ)
      </span>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Xem phiếu nhập kho ${bill.billNo}`}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  Phiếu nhập kho: <span className="font-mono text-teal-700">{bill.billNo}</span>
                </h2>
                {getPaymentStatusBadge()}
                {isDuplicateBillNo && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold">
                    <AlertTriangle className="w-3 h-3" />
                    Trùng mã phiếu
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Ngày nhập: <strong className="text-slate-700">{formatDate(bill.purchaseDate)}</strong>
                {bill.createdByName ? ` · Người lập: ${bill.createdByName}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
            title="Đóng cửa sổ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 table-scrollbar">
          {/* Supplier & Payment Info Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                <Building2 className="w-4 h-4 text-teal-600" />
                <span>Thông tin Đơn vị cung cấp</span>
              </div>
              <div className="text-xs space-y-1.5 text-slate-700">
                <div>
                  <span className="text-slate-500">Tên ĐVCC: </span>
                  <span className="font-bold text-slate-900">{bill.supplierName || '—'}</span>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-1">
                  <div>
                    <span className="text-slate-500">Mã ĐVCC: </span>
                    <span className="font-mono font-bold text-teal-800">{bill.supplierCode || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Mã số thuế: </span>
                    <span className="font-mono font-semibold text-slate-800">{bill.supplierTaxCode || '—'}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-teal-50/50 border border-teal-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-900 uppercase tracking-wider">
                <CreditCard className="w-4 h-4 text-teal-700" />
                <span>Tổng hợp giá trị & Thanh toán</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block">Giá trị trước thuế</span>
                  <span className="font-mono font-bold text-slate-900">{formatCurrency(bill.subtotal || 0)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Thuế GTGT</span>
                  <span className="font-mono font-bold text-amber-800">{formatCurrency(bill.totalVat || 0)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Tổng tiền thanh toán</span>
                  <span className="font-mono font-black text-teal-800">{formatCurrency(bill.totalAmount || 0)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Đã trả / Còn nợ</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {formatCurrency(bill.paidAmount || 0)} /{' '}
                    <span className={remaining > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                      {formatCurrency(remaining)}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Items Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Package className="w-4 h-4 text-teal-600" />
                <span>Chi tiết mặt hàng nhập kho ({bill.items?.length || 0} dòng)</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                <span>Ngày nhập: {formatDate(bill.purchaseDate)}</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 w-10 text-center">STT</th>
                    <th className="p-2.5">Mã HH</th>
                    <th className="p-2.5">Tên hàng hóa</th>
                    <th className="p-2.5 text-center">ĐVT_Mua</th>
                    <th className="p-2.5 text-right">Số lượng</th>
                    <th className="p-2.5 text-right bg-amber-50/70">Đơn giá nhập</th>
                    <th className="p-2.5 text-right">Thành tiền trước thuế</th>
                    <th className="p-2.5 text-center">Thuế %</th>
                    <th className="p-2.5 text-right">Tiền thuế GTGT</th>
                    <th className="p-2.5 text-right">Tổng tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(!bill.items || bill.items.length === 0) ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        Phiếu nhập này chưa có mặt hàng nào.
                      </td>
                    </tr>
                  ) : (
                    bill.items.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50/80">
                        <td className="p-2.5 text-center text-slate-400 font-mono">{idx + 1}</td>
                        <td className="p-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap">
                          {item.productCode || '—'}
                        </td>
                        <td className="p-2.5 font-medium text-slate-900">{item.productName}</td>
                        <td className="p-2.5 text-center text-slate-600">{item.purchaseUnit}</td>
                        <td className="p-2.5 text-right font-bold text-slate-900">{formatQuantity(item.quantity, quantityDecimals)}</td>
                        <td className="p-2.5 text-right font-mono font-semibold text-amber-900 bg-amber-50/40 whitespace-nowrap">
                          {formatPrecise(item.unitPrice, purchaseDecimals)}
                        </td>
                        <td className="p-2.5 text-right font-mono text-slate-800 whitespace-nowrap">
                          {formatCurrency(item.amount)}
                        </td>
                        <td className="p-2.5 text-center text-slate-600">{item.vatRate}%</td>
                        <td className="p-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatCurrency(item.vatAmount)}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold text-teal-900 whitespace-nowrap">
                          {formatCurrency(item.totalAmount || (item.amount + item.vatAmount))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {bill.items && bill.items.length > 0 && (
                  <tfoot className="bg-slate-100 font-bold text-slate-800 border-t-2 border-slate-300 text-xs">
                    <tr>
                      <td colSpan={6} className="p-2.5 text-right uppercase tracking-wider text-slate-700">
                        Tổng cộng phiếu nhập:
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(bill.subtotal || 0)}
                      </td>
                      <td className="p-2.5"></td>
                      <td className="p-2.5 text-right font-mono font-bold text-amber-900 whitespace-nowrap">
                        {formatCurrency(bill.totalVat || 0)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-teal-900 bg-teal-50 whitespace-nowrap">
                        {formatCurrency(bill.totalAmount || 0)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(bill);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer shadow-xs"
          >
            <Edit className="w-3.5 h-3.5" />
            <span>Chỉnh sửa phiếu</span>
          </button>
        </div>
      </div>
    </div>
  );
};
