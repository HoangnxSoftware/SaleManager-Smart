import React, { useEffect, useMemo, useState } from 'react';
import { Customer, CustomerType, Supplier } from '../../types';
import { findMatchingCustomerForSupplier } from '../../services/supplierCustomerSyncService';
import {
  X,
  UserPlus,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Save,
} from 'lucide-react';

interface AddSuppliersToCustomersModalProps {
  isOpen: boolean;
  suppliers: Supplier[];
  existingCustomers: Customer[];
  onClose: () => void;
  onApply: (customersToSave: Customer[]) => void;
}

interface DraftCustomerTransferRow {
  supplierId: string;
  selected: boolean;
  matchedCustomer: Customer | null;
  matchReason: string;
  code: string;
  name: string;
  shortName: string;
  softwareCode: string;
  reconciliationName: string;
  taxCode: string;
  phone: string;
  address: string;
  type: CustomerType;
  idCard: string;
  notes: string;
}

export const AddSuppliersToCustomersModal: React.FC<AddSuppliersToCustomersModalProps> = ({
  isOpen,
  suppliers,
  existingCustomers,
  onClose,
  onApply,
}) => {
  const [rows, setRows] = useState<DraftCustomerTransferRow[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const initial: DraftCustomerTransferRow[] = suppliers.map((sup) => {
      const { customer: matchedCustomer, reason } = findMatchingCustomerForSupplier(
        sup,
        existingCustomers
      );
      return {
        supplierId: sup.id,
        // By default select new ones; if single item was already matched, select so user sees action clearly, or select new items automatically
        selected: !matchedCustomer || suppliers.length === 1,
        matchedCustomer,
        matchReason: reason,
        code: (matchedCustomer?.code || sup.code || '').trim().toUpperCase(),
        name: (sup.name || '').trim().toUpperCase(),
        shortName: (sup.shortName || sup.name || '').trim().toUpperCase(),
        softwareCode: (sup.softwareCode || '').trim(),
        reconciliationName: (sup.reconciliationName || '').trim(),
        taxCode: (sup.taxCode || '').trim(),
        phone: (sup.phone || '').trim(),
        address: (sup.address || '').trim(),
        // Default CustomerType is ALWAYS 'organization' (Tổ chức) per requirement
        type: 'organization',
        idCard: '',
        notes: (sup.notes || '').trim(),
      };
    });
    setRows(initial);
  }, [isOpen, suppliers, existingCustomers]);

  const stats = useMemo(() => {
    let selectedNew = 0;
    let selectedOverwrite = 0;
    let totalNew = 0;
    let totalMatched = 0;
    rows.forEach((r) => {
      if (r.matchedCustomer) totalMatched++;
      else totalNew++;
      if (r.selected) {
        if (r.matchedCustomer) selectedOverwrite++;
        else selectedNew++;
      }
    });
    return {
      selectedNew,
      selectedOverwrite,
      totalSelected: selectedNew + selectedOverwrite,
      totalNew,
      totalMatched,
    };
  }, [rows]);

  if (!isOpen) return null;

  const updateRow = (
    supplierId: string,
    patch: Partial<DraftCustomerTransferRow>
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.supplierId === supplierId ? { ...r, ...patch } : r))
    );
  };

  const handleToggleAll = () => {
    const allSelected = rows.length > 0 && rows.every((r) => r.selected);
    setRows((prev) => prev.map((r) => ({ ...r, selected: !allSelected })));
  };

  const handleConfirm = () => {
    const selectedRows = rows.filter((r) => r.selected);
    if (selectedRows.length === 0) return;

    const today = new Date().toISOString().slice(0, 10);
    const ts = Date.now();

    const result: Customer[] = selectedRows.map((r, idx) => {
      const upperName = r.name.trim().toUpperCase() || 'KHÁCH HÀNG MỚI';
      const upperShort = r.shortName.trim()
        ? r.shortName.trim().toUpperCase()
        : upperName;

      // Also guard code match if user edited code
      const directCodeMatch = existingCustomers.find(
        (c) => c.code.trim().toUpperCase() === r.code.trim().toUpperCase()
      );
      const targetExisting = r.matchedCustomer || directCodeMatch || null;

      return {
        id: targetExisting ? targetExisting.id : `cust-from-sup-${ts}-${idx}`,
        code: r.code.trim().toUpperCase() || `KH-${ts}-${idx}`,
        name: upperName,
        shortName: upperShort,
        softwareCode: r.softwareCode.trim(),
        reconciliationName: r.reconciliationName.trim(),
        taxCode: r.taxCode.trim(),
        phone: r.phone.trim(),
        address: r.address.trim(),
        type: r.type,
        idCard: r.type === 'personal' ? r.idCard.trim() : '',
        isSupplier: true,
        notes: r.notes.trim(),
        createdAt: targetExisting ? targetExisting.createdAt : today,
      };
    });

    onApply(result);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center p-0 sm:p-4 bg-slate-900/80 backdrop-blur-xs overflow-hidden">
      <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] max-w-full sm:max-w-6xl bg-white rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-700 to-indigo-700 px-4 py-3.5 sm:px-6 sm:py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-white/20 shrink-0">
              <UserPlus className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">
                Thêm Đơn vị cung cấp sang Danh sách Khách hàng
              </h2>
              <p className="text-blue-100 text-xs truncate">
                Mặc định loại khách hàng là <strong>Tổ chức</strong>; tự động kiểm tra trùng Mã KH hoặc MST
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-blue-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Banner */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Chưa có trong DS KH: {stats.totalNew}
            </span>
            {stats.totalMatched > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                Đã tồn tại trong DS KH: {stats.totalMatched} (tích chọn nếu muốn ghi đè sang thông tin ĐVCC)
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-bold">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            Loại KH mặc định: Tổ chức
          </span>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[1000px]">
              <thead className="bg-slate-100 text-slate-700 uppercase font-bold text-[11px] border-b border-slate-200">
                <tr>
                  <th className="p-2.5 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={rows.length > 0 && rows.every((r) => r.selected)}
                      onChange={handleToggleAll}
                      className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                      title="Chọn / bỏ chọn tất cả"
                    />
                  </th>
                  <th className="p-2.5 min-w-44">Trạng thái trong DS KH</th>
                  <th className="p-2.5 min-w-28">Mã KH mới</th>
                  <th className="p-2.5 min-w-52">Tên khách hàng</th>
                  <th className="p-2.5 min-w-32">Loại KH</th>
                  <th className="p-2.5 min-w-32">Mã số thuế</th>
                  <th className="p-2.5 min-w-28">Số điện thoại</th>
                  <th className="p-2.5 min-w-48">Địa chỉ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr
                    key={r.supplierId}
                    className={`transition-colors ${
                      r.matchedCustomer
                        ? 'bg-amber-50/40 hover:bg-amber-50/80'
                        : r.selected
                        ? 'bg-blue-50/20 hover:bg-blue-50/40'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="p-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={r.selected}
                        onChange={(e) =>
                          updateRow(r.supplierId, { selected: e.target.checked })
                        }
                        className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </td>
                    <td className="p-2">
                      {r.matchedCustomer ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px]">
                            <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                            Đã có: {r.matchedCustomer.code}
                          </span>
                          <div className="text-[10px] text-amber-800 leading-tight">
                            {r.matchReason} — {r.matchedCustomer.name}
                          </div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[10px]">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                          Thêm mới vào DS KH
                        </span>
                      )}
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.code}
                        onChange={(e) =>
                          updateRow(r.supplierId, {
                            code: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-blue-800 text-xs focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.name}
                        onChange={(e) =>
                          updateRow(r.supplierId, {
                            name: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={r.type}
                        onChange={(e) =>
                          updateRow(r.supplierId, {
                            type: e.target.value as CustomerType,
                          })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800 text-xs focus:ring-1 focus:ring-blue-500 cursor-pointer"
                      >
                        <option value="organization">Tổ chức</option>
                        <option value="personal">Cá nhân</option>
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.taxCode}
                        onChange={(e) =>
                          updateRow(r.supplierId, { taxCode: e.target.value })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono text-slate-800 text-xs focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.phone}
                        onChange={(e) =>
                          updateRow(r.supplierId, { phone: e.target.value })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.address}
                        onChange={(e) =>
                          updateRow(r.supplierId, { address: e.target.value })
                        }
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3.5 sm:px-6 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            Sẽ thêm mới <strong>{stats.selectedNew}</strong> khách hàng
            {stats.selectedOverwrite > 0 && (
              <>
                {' '}
                và cập nhật <strong>{stats.selectedOverwrite}</strong> khách hàng đã có
              </>
            )}
            .
          </div>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={stats.totalSelected === 0}
              onClick={handleConfirm}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Xác nhận thêm sang DS Khách hàng ({stats.totalSelected})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
