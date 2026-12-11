import React, { useMemo } from 'react';
import { Order, AppSettings, AppUser, Product, PurchaseBill } from '../../types';
import { formatCurrency, formatDate, formatPaymentMethod, formatQuantity, getQuantityDecimals } from '../../utils/formatters';
import { evaluateOrdersNegativeStock } from '../../services/negativeStockService';
import { X, Printer, Copy, Edit, FileText, CheckCircle, Clock, Truck, AlertCircle, Ban, RotateCcw, Lock, AlertTriangle } from 'lucide-react';

interface OrderDetailModalProps {
  order: Order | null;
  allOrders?: Order[];
  products?: Product[];
  purchases?: PurchaseBill[];
  settings: AppSettings;
  currentUser?: AppUser;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (order: Order) => void;
  onCopy: (order: Order) => void;
  onPrint: (order: Order) => void;
  onToggleCancel?: (order: Order) => void;
  onToggleUndeliverable?: (order: Order) => void;
}

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  order,
  allOrders = [],
  products = [],
  purchases = [],
  settings,
  currentUser,
  isOpen,
  onClose,
  onEdit,
  onCopy,
  onPrint,
  onToggleCancel,
  onToggleUndeliverable,
}) => {
  const negativeStockSummary = useMemo(() => {
    if (!isOpen || !order) return undefined;
    if (order.deliveryStatus === 'cancelled' || order.deliveryStatus === 'undeliverable') {
      return undefined;
    }
    const ordersToEvaluate = allOrders.length > 0 ? allOrders : [order];
    const { orderMap } = evaluateOrdersNegativeStock(
      ordersToEvaluate,
      products,
      purchases,
      settings
    );
    return orderMap.get(order.id);
  }, [isOpen, order, allOrders, products, purchases, settings]);

  if (!isOpen || !order) return null;

  const isAdmin = !currentUser || currentUser.role === 'admin';
  const isLockedCompleted = order.deliveryStatus === 'completed' && !isAdmin;
  const quantityDecimals = getQuantityDecimals(settings);

  return (
    <div className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center p-0 sm:p-4 bg-slate-900/80 backdrop-blur-xs overflow-hidden sm:overflow-y-auto">
      <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] max-w-full sm:max-w-5xl xl:max-w-6xl bg-white rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 overflow-hidden my-0 sm:my-4 flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 px-3.5 py-3 sm:p-5 text-white flex items-center justify-between shrink-0 rounded-none sm:rounded-t-2xl z-20">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-white/10">
              <FileText className="w-6 h-6 text-blue-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  className={`text-lg sm:text-xl font-bold font-mono ${
                    order.deliveryStatus === 'undeliverable'
                      ? 'line-through text-yellow-300'
                      : order.deliveryStatus === 'cancelled'
                      ? 'line-through text-rose-300'
                      : 'text-white'
                  }`}
                >
                  {order.orderCode}
                </h2>
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                    order.deliveryStatus === 'pending'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : order.deliveryStatus === 'delivering'
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                      : order.deliveryStatus === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : order.deliveryStatus === 'undeliverable'
                      ? 'bg-yellow-400/25 text-yellow-200 border-yellow-400/60'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {order.deliveryStatus === 'pending'
                    ? 'Chờ giao'
                    : order.deliveryStatus === 'delivering'
                    ? 'Đang giao'
                    : order.deliveryStatus === 'completed'
                    ? 'Hoàn thành'
                    : order.deliveryStatus === 'undeliverable'
                    ? 'Không giao được'
                    : 'Đã hủy'}
                </span>
              </div>
              <p className="text-slate-300 text-xs mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span>Ngày: {formatDate(order.orderDate)}</span>
                <span>•</span>
                <span>Người tạo: <strong className="text-white">{order.createdByName || '—'}</strong></span>
                {order.rootCode && (
                  <>
                    <span>•</span>
                    <span className="bg-white/20 text-white font-mono px-1.5 py-0.5 rounded text-[11px]" title="Mã gốc quy chiếu bất biến để đồng bộ đa thiết bị">
                      Mã gốc: {order.rootCode}
                    </span>
                  </>
                )}
                {order.updatedByName && (
                  <>
                    <span>•</span>
                    <span className="text-amber-200">
                      Sửa gần nhất: {order.updatedByName}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onPrint(order)}
              className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="In phiếu này"
            >
              <Printer className="w-5 h-5" />
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Cancelled / Undeliverable Order Notice Banner */}
        {order.deliveryStatus === 'cancelled' && (
          <div className="bg-rose-50 border-b border-rose-200 px-4 py-2.5 text-rose-800 text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0">
            <Ban className="w-4 h-4 text-rose-600 shrink-0" />
            <span>ĐƠN HÀNG ĐÃ BỊ HỦY: Đơn hàng này không trừ tồn kho hàng hóa và không tính vào công nợ khách hàng.</span>
          </div>
        )}
        {order.deliveryStatus === 'undeliverable' && (
          <div className="bg-yellow-50 border-b border-yellow-300 px-4 py-2.5 text-yellow-900 text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 text-yellow-600 shrink-0" />
            <span>ĐƠN HÀNG KHÔNG GIAO ĐƯỢC: Đơn hàng này không trừ tồn kho hàng hóa và không tính vào công nợ khách hàng.</span>
          </div>
        )}

        {/* Completed Order Lock Banner for Non-Admin */}
        {isLockedCompleted && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-amber-900 text-xs sm:text-sm font-semibold flex items-center gap-2 shrink-0">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Đơn hàng đã Hoàn thành — Chỉ tài khoản Admin mới được phép chỉnh sửa hoặc thay đổi trạng thái đơn hàng này.</span>
          </div>
        )}

        {/* Negative Stock Red Alert Banner */}
        {negativeStockSummary && (
          <div className="bg-rose-50 border-b border-rose-300 px-4 py-2.5 text-rose-900 text-xs sm:text-sm flex items-start gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">
                CẢNH BÁO ĐỎ ÂM KHO (đến ngày {formatDate(negativeStockSummary.cutoffDate)}): Đơn hàng có{' '}
                {negativeStockSummary.negativeProductCount} mặt hàng đang âm tồn kho hiện tại.
              </div>
              <div className="text-xs text-rose-800 flex flex-wrap gap-1.5">
                {negativeStockSummary.negativeProducts.map((neg, nIdx) => (
                  <span
                    key={nIdx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 border border-rose-300 font-semibold"
                    title={neg.summaryText}
                  >
                    <span className="font-mono font-bold">{neg.productCode}</span>
                    <span>({neg.formattedInStock}{neg.saleUnit ? ` ${neg.saleUnit}` : ''})</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6">
          {/* Customer & Order Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm">
              <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
                Thông tin khách hàng
              </h4>
              <p>
                <span className="font-semibold text-slate-900">Tên KH:</span> {order.customerName}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Mã KH:</span>{' '}
                <span className="font-mono text-blue-600 font-bold">{order.customerCode}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-900">MST:</span> {order.customerTaxCode || 'Không có'}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Số CCCD:</span> {order.customerIdCard || 'Không có'}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Địa chỉ:</span> {order.customerAddress || 'Chưa cập nhật'}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm">
              <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
                Thanh toán & Giao nhận
              </h4>
              <p>
                <span className="font-semibold text-slate-900">Phương thức TT:</span>{' '}
                {formatPaymentMethod(order.paymentMethod)}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Đã thanh toán:</span>{' '}
                <span className="font-bold text-emerald-600">{formatCurrency(order.paidAmount)}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-900">Công nợ đơn hàng:</span>{' '}
                <span className={order.debtAmount > 0 ? 'font-bold text-rose-600' : 'font-semibold text-slate-700'}>
                  {formatCurrency(order.debtAmount)}
                </span>
              </p>
              <p>
                <span className="font-semibold text-slate-900">Ghi chú:</span> {order.notes || 'Không có ghi chú'}
              </p>
            </div>
          </div>

          {/* Items Detail Table */}
          <div>
            <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 mb-2">
              Chi tiết các mặt hàng ({order.items.length} mặt hàng)
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase font-semibold border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 text-center w-10 whitespace-nowrap">STT</th>
                    <th className="p-2.5 text-left whitespace-nowrap">Mã HH</th>
                    <th className="p-2.5 text-left min-w-[160px]">Tên HH</th>
                    <th className="p-2.5 text-center whitespace-nowrap">ĐVT_Bán</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Số lượng</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Đơn giá bán (Sau thuế)</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Đơn giá trước thuế</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Thành tiền</th>
                    <th className="p-2.5 text-center whitespace-nowrap">thuế %</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Thuế GTGT</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Chiết Khấu</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Tổng tiền thanh toán</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((item, idx) => {
                    const itemNeg = negativeStockSummary?.itemResults.get(item.id || `idx_${idx}`);
                    const isNeg = Boolean(itemNeg?.isNegativeStock);
                    return (
                      <tr
                        key={item.id}
                        className={
                          isNeg
                            ? 'bg-rose-50/75 hover:bg-rose-100/70 border-l-4 border-l-rose-600'
                            : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="p-2.5 text-center text-slate-500 font-medium whitespace-nowrap">{idx + 1}</td>
                        <td className={`p-2.5 font-mono font-medium whitespace-nowrap ${isNeg ? 'text-rose-800 font-bold' : 'text-slate-700'}`}>
                          {item.productCode}
                        </td>
                        <td className="p-2.5 font-semibold text-slate-900">
                          <div>{item.productName}</div>
                          {isNeg && itemNeg && (
                            <span
                              className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold shadow-2xs"
                              title={itemNeg.summaryText}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Âm kho hiện tại: {itemNeg.formattedInStock}
                              {item.saleUnit ? ` ${item.saleUnit}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-center text-slate-600 whitespace-nowrap">{item.saleUnit}</td>
                        <td className={`p-2.5 text-right font-bold whitespace-nowrap ${isNeg ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatQuantity(item.quantity, quantityDecimals)}
                        </td>
                        <td className="p-2.5 text-right font-semibold text-blue-700 whitespace-nowrap">{formatCurrency(item.postTaxPrice)}</td>
                        <td className="p-2.5 text-right text-slate-700 whitespace-nowrap">{formatCurrency(item.preTaxPrice)}</td>
                        <td className="p-2.5 text-right font-medium text-slate-800 whitespace-nowrap">{formatCurrency(item.subtotal)}</td>
                        <td className="p-2.5 text-center text-slate-700 whitespace-nowrap">{item.vatRate}%</td>
                        <td className="p-2.5 text-right text-slate-700 whitespace-nowrap">{formatCurrency(item.vatAmount)}</td>
                        <td className="p-2.5 text-right text-slate-600 whitespace-nowrap">
                          {item.itemDiscount > 0 ? formatCurrency(item.itemDiscount) : '0'}
                        </td>
                        <td className="p-2.5 text-right font-bold text-slate-900 whitespace-nowrap">{formatCurrency(item.totalAmount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals Summary */}
          <div className="flex flex-col sm:flex-row justify-end">
            <div className="w-full sm:w-96 bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2 text-xs sm:text-sm">
              {/* 1. Tổng tiền hàng (Trước thuế): */}
              <div className="flex justify-between text-slate-600">
                <span>Tổng tiền hàng (Trước thuế):</span>
                <span className="font-semibold text-slate-800">{formatCurrency(order.totalPreTax)}</span>
              </div>
              {(() => {
                const subtotalMap = new Map<number, number>();
                order.items.forEach((it) => {
                  const r = it.vatRate || 0;
                  subtotalMap.set(r, (subtotalMap.get(r) || 0) + (it.subtotal || 0));
                });
                if (subtotalMap.size <= 0) return null;
                return (
                  <div className="pl-2.5 py-1 space-y-0.5 border-l-2 border-blue-300 text-[11px] text-slate-600 bg-blue-50/40 rounded-r-md">
                    <div className="font-semibold text-blue-900 text-[10px] uppercase">Thành tiền theo từng thuế suất:</div>
                    {Array.from(subtotalMap.entries()).sort((a, b) => a[0] - b[0]).map(([rate, amt]) => (
                      <div key={rate} className="flex justify-between pr-1">
                        <span>• Thuế {rate}%:</span>
                        <span className="font-semibold text-blue-800">{formatCurrency(amt)}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* 2. Tổng thuế GTGT: */}
              <div className="flex justify-between text-slate-600">
                <span>Tổng thuế GTGT:</span>
                <span className="font-semibold text-slate-800">{formatCurrency(order.totalVat)}</span>
              </div>
              {(() => {
                const taxMap = new Map<number, number>();
                order.items.forEach((it) => {
                  const r = it.vatRate || 0;
                  taxMap.set(r, (taxMap.get(r) || 0) + (it.vatAmount || 0));
                });
                if (taxMap.size <= 0) return null;
                return (
                  <div className="pl-2.5 py-1 space-y-0.5 border-l-2 border-amber-300 text-[11px] text-slate-600 bg-amber-50/40 rounded-r-md">
                    <div className="font-semibold text-amber-900 text-[10px] uppercase">Thuế GTGT theo từng thuế suất:</div>
                    {Array.from(taxMap.entries()).sort((a, b) => a[0] - b[0]).map(([rate, amt]) => (
                      <div key={rate} className="flex justify-between pr-1">
                        <span>• Thuế {rate}%:</span>
                        <span className="font-semibold text-amber-800">{formatCurrency(amt)}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* 3. Chiết khấu mặt hàng: */}
              {(() => {
                const itemDiscountTotal = (order.itemDiscountTotal !== undefined && order.itemDiscountTotal !== null)
                  ? order.itemDiscountTotal
                  : (order.items || []).reduce((sum, it) => sum + (it.itemDiscount || 0), 0);
                return (
                  <div className="flex justify-between text-slate-600">
                    <span>Chiết khấu mặt hàng:</span>
                    <span className={itemDiscountTotal > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-700'}>
                      {itemDiscountTotal > 0 ? `-${formatCurrency(itemDiscountTotal)}` : '0 ₫'}
                    </span>
                  </div>
                );
              })()}

              {/* 4. Chiết khấu tổng đơn: */}
              <div className="flex justify-between text-slate-600">
                <span>Chiết khấu tổng đơn:</span>
                <span className={order.orderDiscount > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-700'}>
                  {order.orderDiscount > 0 ? `-${formatCurrency(order.orderDiscount)}` : '0 ₫'}
                </span>
              </div>

              {/* 5. Tổng tiền thanh toán: */}
              <div className="flex justify-between text-base font-black text-blue-900 border-t border-slate-300 pt-2">
                <span>Tổng tiền thanh toán:</span>
                <span className="text-blue-700 text-lg">{formatCurrency(order.totalAmount)}</span>
              </div>

              {/* 6. Đã Thanh toán: */}
              <div className="flex justify-between text-emerald-600 font-semibold pt-1">
                <span>Đã Thanh toán:</span>
                <span>{formatCurrency(order.paidAmount)}</span>
              </div>

              {/* 7. Công nợ còn lại: */}
              <div className="flex justify-between text-rose-600 font-bold border-t border-slate-200 pt-1">
                <span>Công nợ còn lại:</span>
                <span>{formatCurrency(order.debtAmount)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-200 rounded-xl border border-slate-300 transition-colors cursor-pointer"
          >
            Đóng
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {onToggleUndeliverable && !isLockedCompleted && (
              <button
                type="button"
                onClick={() => {
                  onToggleUndeliverable(order);
                  onClose();
                }}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer ${
                  order.deliveryStatus === 'undeliverable'
                    ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                    : 'bg-yellow-50 text-yellow-900 border-yellow-300 hover:bg-yellow-100'
                }`}
                title={order.deliveryStatus === 'undeliverable' ? 'Khôi phục đơn hàng' : 'Đánh dấu đơn không giao được'}
              >
                {order.deliveryStatus === 'undeliverable' ? (
                  <>
                    <RotateCcw className="w-4 h-4 text-amber-600" />
                    <span>Khôi phục đơn KGD</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-yellow-700" />
                    <span>Không giao được</span>
                  </>
                )}
              </button>
            )}
            {onToggleCancel && !isLockedCompleted && (
              <button
                type="button"
                onClick={() => {
                  onToggleCancel(order);
                  onClose();
                }}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer ${
                  order.deliveryStatus === 'cancelled'
                    ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                    : 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100'
                }`}
                title={order.deliveryStatus === 'cancelled' ? 'Khôi phục đơn hàng' : 'Đánh dấu hủy đơn hàng'}
              >
                {order.deliveryStatus === 'cancelled' ? (
                  <>
                    <RotateCcw className="w-4 h-4 text-amber-600" />
                    <span>Khôi phục đơn hủy</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-4 h-4 text-rose-600" />
                    <span>Đánh dấu Hủy đơn</span>
                  </>
                )}
              </button>
            )}
            <button
              onClick={() => {
                onCopy(order);
                onClose();
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4 text-slate-500" />
              <span>Copy đơn hàng này</span>
            </button>
            {isLockedCompleted ? (
              <button
                type="button"
                disabled
                className="flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded-xl cursor-not-allowed opacity-85"
                title="Đơn hàng đã hoàn thành — Chỉ tài khoản Admin mới chỉnh sửa được"
              >
                <Lock className="w-4 h-4" />
                <span>Đã hoàn thành (Chỉ Admin sửa)</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  onEdit(order);
                  onClose();
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                <Edit className="w-4 h-4" />
                <span>Chỉnh sửa đơn hàng</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
