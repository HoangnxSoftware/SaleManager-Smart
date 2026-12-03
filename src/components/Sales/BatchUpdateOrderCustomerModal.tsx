import React, { useMemo, useState } from 'react';
import { AppUser, Customer, Order } from '../../types';
import { formatDate } from '../../utils/formatters';
import {
  X,
  UserCheck,
  Search,
  RefreshCw,
  Users,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from 'lucide-react';

interface BatchUpdateOrderCustomerModalProps {
  isOpen: boolean;
  orders: Order[]; // Selected orders
  customers: Customer[];
  currentUser: AppUser;
  onClose: () => void;
  onApply: (updatedOrders: Order[]) => void;
}

type UpdateMode = 'sync_catalog' | 'assign_customer';

interface CustomerMatchResult {
  order: Order;
  locked: boolean;
  matchedCustomer: Customer | null;
  matchReason: string;
  nextCustomerId: string;
  nextCustomerCode: string;
  nextCustomerName: string;
  nextCustomerTaxCode: string;
  nextCustomerIdCard: string;
  nextCustomerAddress: string;
  changed: boolean;
  changedFields: string[];
}

const normalizeStr = (val?: string): string => (val || '').trim().toLowerCase();

export const BatchUpdateOrderCustomerModal: React.FC<BatchUpdateOrderCustomerModalProps> = ({
  isOpen,
  orders,
  customers,
  currentUser,
  onClose,
  onApply,
}) => {
  const isAdmin = currentUser.role === 'admin';

  const [mode, setMode] = useState<UpdateMode>('sync_catalog');
  const [matchByNameFallback, setMatchByNameFallback] = useState<boolean>(true);
  const [customerSearch, setCustomerSearch] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(() => customers[0]?.id || '');

  // Editable target customer fields for assign_customer mode
  const initialSelectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || customers[0] || null,
    [customers, selectedCustomerId]
  );

  const [manualCode, setManualCode] = useState<string>(() => initialSelectedCustomer?.code || '');
  const [manualName, setManualName] = useState<string>(() => initialSelectedCustomer?.name || '');
  const [manualTaxCode, setManualTaxCode] = useState<string>(() => initialSelectedCustomer?.taxCode || '');
  const [manualIdCard, setManualIdCard] = useState<string>(() => initialSelectedCustomer?.idCard || '');
  const [manualAddress, setManualAddress] = useState<string>(() => initialSelectedCustomer?.address || '');

  const handleSelectTargetCustomer = (cust: Customer) => {
    setSelectedCustomerId(cust.id);
    setManualCode(cust.code || '');
    setManualName(cust.name || '');
    setManualTaxCode(cust.taxCode || '');
    setManualIdCard(cust.idCard || '');
    setManualAddress(cust.address || '');
  };

  const filteredCatalogCustomers = useMemo(() => {
    const q = normalizeStr(customerSearch);
    if (!q) return customers;
    return customers.filter(
      (c) =>
        normalizeStr(c.code).includes(q) ||
        normalizeStr(c.name).includes(q) ||
        normalizeStr(c.shortName).includes(q) ||
        normalizeStr(c.taxCode).includes(q) ||
        normalizeStr(c.idCard).includes(q) ||
        normalizeStr(c.phone).includes(q)
    );
  }, [customers, customerSearch]);

  const previewRows = useMemo<CustomerMatchResult[]>(() => {
    return orders.map((order) => {
      const locked = !isAdmin && order.deliveryStatus === 'completed';

      if (locked) {
        return {
          order,
          locked: true,
          matchedCustomer: null,
          matchReason: 'Đơn đã hoàn thành (Chỉ Admin sửa)',
          nextCustomerId: order.customerId,
          nextCustomerCode: order.customerCode,
          nextCustomerName: order.customerName,
          nextCustomerTaxCode: order.customerTaxCode || '',
          nextCustomerIdCard: order.customerIdCard || '',
          nextCustomerAddress: order.customerAddress || '',
          changed: false,
          changedFields: [],
        };
      }

      if (mode === 'sync_catalog') {
        let matched: Customer | undefined;
        let reason = '';

        if (order.customerId) {
          matched = customers.find((c) => c.id === order.customerId);
          if (matched) reason = 'Khớp ID khách hàng';
        }
        if (!matched && order.customerCode) {
          const normCode = normalizeStr(order.customerCode);
          matched = customers.find((c) => normalizeStr(c.code) === normCode);
          if (matched) reason = 'Khớp Mã KH';
        }
        if (!matched && order.customerTaxCode && order.customerTaxCode.trim()) {
          const normTax = order.customerTaxCode.trim();
          matched = customers.find((c) => (c.taxCode || '').trim() === normTax);
          if (matched) reason = 'Khớp MST';
        }
        if (!matched && matchByNameFallback && order.customerName) {
          const normName = normalizeStr(order.customerName);
          matched = customers.find((c) => normalizeStr(c.name) === normName);
          if (matched) reason = 'Khớp Tên KH';
        }

        if (!matched) {
          return {
            order,
            locked: false,
            matchedCustomer: null,
            matchReason: 'Không tìm thấy trong danh mục KH',
            nextCustomerId: order.customerId,
            nextCustomerCode: order.customerCode,
            nextCustomerName: order.customerName,
            nextCustomerTaxCode: order.customerTaxCode || '',
            nextCustomerIdCard: order.customerIdCard || '',
            nextCustomerAddress: order.customerAddress || '',
            changed: false,
            changedFields: [],
          };
        }

        const nextCustomerId = matched.id;
        const nextCustomerCode = matched.code || order.customerCode;
        const nextCustomerName = matched.name || order.customerName;
        const nextCustomerTaxCode = matched.taxCode || '';
        const nextCustomerIdCard = matched.idCard || '';
        const nextCustomerAddress = matched.address || '';

        const changedFields: string[] = [];
        if ((order.customerId || '') !== nextCustomerId) changedFields.push('ID KH');
        if ((order.customerCode || '') !== nextCustomerCode) changedFields.push('Mã KH');
        if ((order.customerName || '') !== nextCustomerName) changedFields.push('Tên KH');
        if ((order.customerTaxCode || '') !== nextCustomerTaxCode) changedFields.push('MST');
        if ((order.customerIdCard || '') !== nextCustomerIdCard) changedFields.push('CCCD');
        if ((order.customerAddress || '') !== nextCustomerAddress) changedFields.push('Địa chỉ');

        return {
          order,
          locked: false,
          matchedCustomer: matched,
          matchReason: reason,
          nextCustomerId,
          nextCustomerCode,
          nextCustomerName,
          nextCustomerTaxCode,
          nextCustomerIdCard,
          nextCustomerAddress,
          changed: changedFields.length > 0,
          changedFields,
        };
      }

      // assign_customer mode
      const targetCustomer =
        customers.find((c) => c.id === selectedCustomerId) ||
        customers.find((c) => normalizeStr(c.code) === normalizeStr(manualCode)) ||
        null;

      const nextCustomerId = targetCustomer ? targetCustomer.id : order.customerId;
      const nextCustomerCode = manualCode.trim() || order.customerCode;
      const nextCustomerName = manualName.trim() || order.customerName;
      const nextCustomerTaxCode = manualTaxCode.trim();
      const nextCustomerIdCard = manualIdCard.trim();
      const nextCustomerAddress = manualAddress.trim();

      const changedFields: string[] = [];
      if ((order.customerId || '') !== nextCustomerId) changedFields.push('ID KH');
      if ((order.customerCode || '') !== nextCustomerCode) changedFields.push('Mã KH');
      if ((order.customerName || '') !== nextCustomerName) changedFields.push('Tên KH');
      if ((order.customerTaxCode || '') !== nextCustomerTaxCode) changedFields.push('MST');
      if ((order.customerIdCard || '') !== nextCustomerIdCard) changedFields.push('CCCD');
      if ((order.customerAddress || '') !== nextCustomerAddress) changedFields.push('Địa chỉ');

      return {
        order,
        locked: false,
        matchedCustomer: targetCustomer,
        matchReason: targetCustomer ? `Gán sang ${targetCustomer.code}` : 'Cập nhật thủ công',
        nextCustomerId,
        nextCustomerCode,
        nextCustomerName,
        nextCustomerTaxCode,
        nextCustomerIdCard,
        nextCustomerAddress,
        changed: changedFields.length > 0,
        changedFields,
      };
    });
  }, [
    orders,
    customers,
    isAdmin,
    mode,
    matchByNameFallback,
    selectedCustomerId,
    manualCode,
    manualName,
    manualTaxCode,
    manualIdCard,
    manualAddress,
  ]);

  const lockedCount = useMemo(() => previewRows.filter((r) => r.locked).length, [previewRows]);
  const unmatchedCount = useMemo(
    () => previewRows.filter((r) => !r.locked && mode === 'sync_catalog' && !r.matchedCustomer).length,
    [previewRows, mode]
  );
  const changedRows = useMemo(() => previewRows.filter((r) => !r.locked && r.changed), [previewRows]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (mode === 'assign_customer' && !manualName.trim()) {
      alert('Vui lòng chọn khách hàng hoặc nhập Tên khách hàng cần cập nhật.');
      return;
    }
    if (changedRows.length === 0) {
      alert('Không có đơn hàng nào có thay đổi thông tin khách hàng để cập nhật.');
      return;
    }

    const baseTime = Date.now();
    const updatedOrders: Order[] = changedRows.map((row, idx) => ({
      ...row.order,
      customerId: row.nextCustomerId,
      customerCode: row.nextCustomerCode,
      customerName: row.nextCustomerName,
      customerTaxCode: row.nextCustomerTaxCode,
      customerIdCard: row.nextCustomerIdCard,
      customerAddress: row.nextCustomerAddress,
      updatedById: currentUser.id,
      updatedByName: currentUser.fullName,
      updatedAt: new Date(baseTime + idx).toISOString(),
    }));

    onApply(updatedOrders);
    onClose();
    alert(`Đã cập nhật thông tin khách hàng cho ${updatedOrders.length} đơn hàng đã chọn!`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/75 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-700 via-emerald-700 to-cyan-700 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-white/15">
              <UserCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                Cập nhật thông tin Khách hàng hàng loạt ({orders.length} đơn đã chọn)
              </h2>
              <p className="text-xs text-emerald-100">
                Đồng bộ thông tin mới nhất từ Danh mục Khách hàng hoặc gán khách hàng cho các đơn hàng được chọn
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Selection & Config */}
        <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 space-y-4 shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode('sync_catalog')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                mode === 'sync_catalog'
                  ? 'border-emerald-600 bg-emerald-50/70 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  mode === 'sync_catalog' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-bold text-slate-900">
                  1. Đồng bộ thông tin mới nhất từ Danh mục Khách hàng
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Tự động đối chiếu Mã KH / ID / MST / Tên KH của từng đơn với Danh mục Khách hàng hiện tại để cập nhật Tên, Mã, MST, CCCD, Địa chỉ mới nhất.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('assign_customer')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                mode === 'assign_customer'
                  ? 'border-blue-600 bg-blue-50/70 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  mode === 'assign_customer' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <Users className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-bold text-slate-900">
                  2. Chọn / Nhập thông tin 1 Khách hàng cho tất cả đơn đã chọn
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Chọn một khách hàng trong danh mục (hoặc chỉnh sửa trực tiếp các trường bên dưới) để áp dụng đồng loạt cho toàn bộ đơn đang chọn.
                </p>
              </div>
            </button>
          </div>

          {mode === 'sync_catalog' && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3.5 py-2.5 rounded-xl border border-slate-200">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={matchByNameFallback}
                  onChange={(e) => setMatchByNameFallback(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span>Cho phép đối chiếu theo Tên khách hàng nếu đơn chưa khớp ID / Mã KH / MST</span>
              </label>
              <span className="text-[11px] text-slate-500">
                Tổng danh mục hiện có: <strong className="text-slate-800">{customers.length}</strong> khách hàng
              </span>
            </div>
          )}

          {mode === 'assign_customer' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
              {/* Customer quick picker */}
              <div className="lg:col-span-5 flex flex-col gap-2 border-b lg:border-b-0 lg:border-r border-slate-200 pb-3 lg:pb-0 lg:pr-3">
                <label className="text-[11px] font-bold text-slate-700 uppercase">
                  Chọn nhanh từ Danh mục Khách hàng
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Tìm Mã KH, Tên, MST, SĐT..."
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-hidden focus:border-blue-500"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {filteredCatalogCustomers.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-400">
                      Không tìm thấy khách hàng phù hợp
                    </div>
                  ) : (
                    filteredCatalogCustomers.map((c) => {
                      const active = c.id === selectedCustomerId;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectTargetCustomer(c)}
                          className={`w-full text-left px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                            active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[11px] text-blue-700">{c.code}</span>
                            {c.taxCode && (
                              <span className="font-mono text-[10px] text-slate-500">MST: {c.taxCode}</span>
                            )}
                          </div>
                          <div className="font-medium truncate">{c.name}</div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Editable Customer Fields */}
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Mã khách hàng</label>
                  <input
                    type="text"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="VD: KH001"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                    Tên khách hàng <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Nhập tên khách hàng / công ty"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Mã số thuế (MST)</label>
                  <input
                    type="text"
                    value={manualTaxCode}
                    onChange={(e) => setManualTaxCode(e.target.value)}
                    placeholder="MST (nếu có)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Số CCCD / CMND</label>
                  <input
                    type="text"
                    value={manualIdCard}
                    onChange={(e) => setManualIdCard(e.target.value)}
                    placeholder="Số CCCD (nếu có)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Địa chỉ khách hàng</label>
                  <input
                    type="text"
                    value={manualAddress}
                    onChange={(e) => setManualAddress(e.target.value)}
                    placeholder="Nhập địa chỉ giao hàng / xuất hóa đơn"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>
          )}

          {lockedCount > 0 && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-800">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Có <strong>{lockedCount}</strong> đơn hàng đã ở trạng thái <strong>Hoàn thành</strong> sẽ được giữ nguyên vì chỉ tài khoản Admin mới được phép chỉnh sửa đơn đã hoàn thành.
              </span>
            </div>
          )}
        </div>

        {/* Preview Table */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-xs sm:text-sm font-bold text-slate-800">
              Xem trước thay đổi thông tin khách hàng ({previewRows.length} đơn)
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                Sẽ cập nhật: {changedRows.length} đơn
              </span>
              {unmatchedCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  Chưa khớp DM: {unmatchedCount} đơn
                </span>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  <th className="p-2.5 font-bold w-10 text-center">STT</th>
                  <th className="p-2.5 font-bold whitespace-nowrap">Mã đơn / Ngày</th>
                  <th className="p-2.5 font-bold min-w-[220px]">Thông tin KH hiện tại trên đơn</th>
                  <th className="p-2.5 w-8 text-center"></th>
                  <th className="p-2.5 font-bold min-w-[220px]">Thông tin KH sau cập nhật</th>
                  <th className="p-2.5 font-bold whitespace-nowrap">Trạng thái đối chiếu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((row, idx) => (
                  <tr
                    key={row.order.id}
                    className={
                      row.locked
                        ? 'bg-slate-50/80 opacity-75'
                        : row.changed
                        ? 'bg-emerald-50/35 hover:bg-emerald-50/60'
                        : 'hover:bg-slate-50'
                    }
                  >
                    <td className="p-2.5 text-center text-slate-500 font-medium">{idx + 1}</td>
                    <td className="p-2.5 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{row.order.orderCode}</div>
                      <div className="text-[11px] text-slate-500">{formatDate(row.order.orderDate)}</div>
                    </td>
                    <td className="p-2.5">
                      <div className="font-semibold text-slate-800">
                        <span className="font-mono text-slate-500 mr-1.5">[{row.order.customerCode || '—'}]</span>
                        {row.order.customerName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 space-x-2">
                        {row.order.customerTaxCode && <span>MST: {row.order.customerTaxCode}</span>}
                        {row.order.customerIdCard && <span>CCCD: {row.order.customerIdCard}</span>}
                      </div>
                      {row.order.customerAddress && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[260px]" title={row.order.customerAddress}>
                          ĐC: {row.order.customerAddress}
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      <ArrowRight className={`w-4 h-4 mx-auto ${row.changed ? 'text-emerald-600' : 'text-slate-300'}`} />
                    </td>
                    <td className="p-2.5">
                      {row.locked ? (
                        <span className="text-[11px] text-slate-400 italic">Giữ nguyên (Đã hoàn thành)</span>
                      ) : (
                        <>
                          <div className={`font-semibold ${row.changed ? 'text-emerald-900' : 'text-slate-700'}`}>
                            <span className="font-mono text-emerald-700 mr-1.5">
                              [{row.nextCustomerCode || '—'}]
                            </span>
                            {row.nextCustomerName}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 space-x-2">
                            {row.nextCustomerTaxCode && <span>MST: {row.nextCustomerTaxCode}</span>}
                            {row.nextCustomerIdCard && <span>CCCD: {row.nextCustomerIdCard}</span>}
                          </div>
                          {row.nextCustomerAddress && (
                            <div className="text-[11px] text-slate-600 truncate max-w-[260px]" title={row.nextCustomerAddress}>
                              ĐC: {row.nextCustomerAddress}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="p-2.5 whitespace-nowrap">
                      {row.locked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                          <Lock className="w-3 h-3" />
                          Khóa (Đã HT)
                        </span>
                      ) : row.changed ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            Sẽ cập nhật
                          </span>
                          <div className="text-[10px] text-emerald-700">
                            {row.changedFields.join(', ')}
                          </div>
                        </div>
                      ) : mode === 'sync_catalog' && !row.matchedCustomer ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                          <AlertTriangle className="w-3 h-3" />
                          Chưa có trong DM
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                          Đã mới nhất
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">
            Lưu ý: Chỉ các đơn có thay đổi thông tin khách hàng mới được ghi nhận cập nhật.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={changedRows.length === 0}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Cập nhật thông tin KH ({changedRows.length} đơn)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
