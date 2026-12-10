import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  RefreshCw,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import { Customer, Supplier } from '../../types';
import {
  applyCustomerFieldsToSupplier,
  compareSupplierWithCustomers,
  SupplierCustomerComparison,
  SupplierSyncFieldKey,
} from '../../services/supplierCustomerSyncService';

interface SupplierCustomerSyncModalProps {
  isOpen: boolean;
  suppliers: Supplier[];
  customers: Customer[];
  initialFilter?: 'all' | 'diff' | 'matched_same' | 'unmatched';
  onClose: () => void;
  onApplySync: (updatedSuppliers: Supplier[]) => void;
}

type SyncFilterMode = 'all' | 'diff' | 'matched_same' | 'unmatched';

export const SupplierCustomerSyncModal: React.FC<SupplierCustomerSyncModalProps> = ({
  isOpen,
  suppliers,
  customers,
  initialFilter,
  onClose,
  onApplySync,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<SyncFilterMode>('diff');
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<Set<string>>(new Set());
  const [selectedFieldsBySupplier, setSelectedFieldsBySupplier] = useState<
    Record<string, Set<SupplierSyncFieldKey>>
  >({});

  const comparisons = useMemo<SupplierCustomerComparison[]>(() => {
    return suppliers.map((s) => compareSupplierWithCustomers(s, customers));
  }, [suppliers, customers]);

  const counts = useMemo(() => {
    let diff = 0;
    let matchedSame = 0;
    let unmatched = 0;
    comparisons.forEach((c) => {
      if (!c.matchedCustomer) unmatched += 1;
      else if (c.hasDiff) diff += 1;
      else matchedSame += 1;
    });
    return {
      total: comparisons.length,
      diff,
      matchedSame,
      unmatched,
    };
  }, [comparisons]);

  // Initialize selection & filter when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSearchTerm('');

    const hasAnyDiff = comparisons.some((c) => c.hasDiff);
    if (initialFilter) {
      setFilterMode(initialFilter);
    } else {
      setFilterMode(hasAnyDiff ? 'diff' : 'all');
    }

    const initialSelected = new Set<string>();
    const initialFields: Record<string, Set<SupplierSyncFieldKey>> = {};

    comparisons.forEach((c) => {
      if (c.matchedCustomer && c.hasDiff) {
        initialSelected.add(c.supplier.id);
        initialFields[c.supplier.id] = new Set(c.diffs.map((d) => d.field));
      } else if (c.matchedCustomer && c.codeDiff) {
        // Not auto-checked, only allow manual toggle if user wants code rename
        initialFields[c.supplier.id] = new Set<SupplierSyncFieldKey>();
      }
    });

    setSelectedSupplierIds(initialSelected);
    setSelectedFieldsBySupplier(initialFields);
  }, [isOpen, comparisons, initialFilter]);

  const filteredComparisons = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    return comparisons.filter((c) => {
      if (filterMode === 'diff' && !c.hasDiff) return false;
      if (filterMode === 'matched_same' && (!c.matchedCustomer || c.hasDiff)) return false;
      if (filterMode === 'unmatched' && c.matchedCustomer) return false;

      if (!kw) return true;
      const supMatch =
        c.supplier.code.toLowerCase().includes(kw) ||
        c.supplier.name.toLowerCase().includes(kw) ||
        (c.supplier.taxCode || '').toLowerCase().includes(kw) ||
        (c.supplier.shortName || '').toLowerCase().includes(kw);
      const custMatch =
        c.matchedCustomer &&
        (c.matchedCustomer.code.toLowerCase().includes(kw) ||
          c.matchedCustomer.name.toLowerCase().includes(kw) ||
          (c.matchedCustomer.taxCode || '').toLowerCase().includes(kw));
      return Boolean(supMatch || custMatch);
    });
  }, [comparisons, filterMode, searchTerm]);

  if (!isOpen) return null;

  const syncableComparisons = comparisons.filter(
    (c) => c.matchedCustomer && (c.hasDiff || c.codeDiff)
  );

  const toggleSupplierChecked = (supplierId: string) => {
    setSelectedSupplierIds((prev) => {
      const next = new Set(prev);
      if (next.has(supplierId)) {
        next.delete(supplierId);
      } else {
        next.add(supplierId);
        // Ensure at least differing fields are selected if empty
        const comp = comparisons.find((c) => c.supplier.id === supplierId);
        if (comp) {
          setSelectedFieldsBySupplier((fieldMap) => {
            const currentSet = fieldMap[supplierId];
            if (!currentSet || currentSet.size === 0) {
              const fallback = new Set<SupplierSyncFieldKey>(comp.diffs.map((d) => d.field));
              if (fallback.size === 0 && comp.codeDiff) {
                fallback.add('code');
              }
              return { ...fieldMap, [supplierId]: fallback };
            }
            return fieldMap;
          });
        }
      }
      return next;
    });
  };

  const toggleFieldChecked = (supplierId: string, field: SupplierSyncFieldKey) => {
    setSelectedFieldsBySupplier((prev) => {
      const current = new Set(prev[supplierId] || []);
      if (current.has(field)) {
        current.delete(field);
      } else {
        current.add(field);
      }
      setSelectedSupplierIds((selPrev) => {
        const nextSel = new Set(selPrev);
        if (current.size > 0) nextSel.add(supplierId);
        else nextSel.delete(supplierId);
        return nextSel;
      });
      return { ...prev, [supplierId]: current };
    });
  };

  const handleSelectAllDiff = () => {
    const nextSel = new Set<string>();
    const nextFields: Record<string, Set<SupplierSyncFieldKey>> = { ...selectedFieldsBySupplier };
    comparisons.forEach((c) => {
      if (c.matchedCustomer && c.hasDiff) {
        nextSel.add(c.supplier.id);
        nextFields[c.supplier.id] = new Set(c.diffs.map((d) => d.field));
      }
    });
    setSelectedSupplierIds(nextSel);
    setSelectedFieldsBySupplier(nextFields);
  };

  const handleDeselectAll = () => {
    setSelectedSupplierIds(new Set());
  };

  const readyToSyncList = comparisons.filter((c) => {
    if (!c.matchedCustomer || !selectedSupplierIds.has(c.supplier.id)) return false;
    const fields = selectedFieldsBySupplier[c.supplier.id];
    return Boolean(fields && fields.size > 0);
  });

  const handleSubmitSync = () => {
    if (readyToSyncList.length === 0) return;
    const updatedSuppliers = readyToSyncList.map((c) => {
      const fields = selectedFieldsBySupplier[c.supplier.id] || new Set<SupplierSyncFieldKey>();
      return applyCustomerFieldsToSupplier(c.supplier, c.matchedCustomer!, fields);
    });
    onApplySync(updatedSuppliers);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-50 via-white to-indigo-50 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
              <RefreshCw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Đối chiếu & Đồng bộ Đơn vị cung cấp từ Danh sách Khách hàng
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động đối chiếu qua <span className="font-semibold text-slate-700">Mã ĐVCC / Mã KH</span> và{' '}
                <span className="font-semibold text-slate-700">Mã số thuế (MST)</span>. Cảnh báo vàng các đơn vị có thông tin khác biệt.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`text-left px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
              filterMode === 'all'
                ? 'bg-white border-indigo-400 ring-2 ring-indigo-500/15 shadow-xs'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Tổng ĐVCC đối chiếu
            </p>
            <p className="text-xl font-bold text-slate-900 mt-0.5">{counts.total}</p>
          </button>

          <button
            type="button"
            onClick={() => setFilterMode('diff')}
            className={`text-left px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
              filterMode === 'diff'
                ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/20 shadow-xs'
                : 'bg-amber-50/50 border-amber-200 hover:border-amber-300'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              Thông tin khác biệt
            </p>
            <p className="text-xl font-bold text-amber-700 mt-0.5">{counts.diff}</p>
          </button>

          <button
            type="button"
            onClick={() => setFilterMode('matched_same')}
            className={`text-left px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
              filterMode === 'matched_same'
                ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/20 shadow-xs'
                : 'bg-emerald-50/40 border-emerald-200 hover:border-emerald-300'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Đã khớp giống nhau
            </p>
            <p className="text-xl font-bold text-emerald-700 mt-0.5">{counts.matchedSame}</p>
          </button>

          <button
            type="button"
            onClick={() => setFilterMode('unmatched')}
            className={`text-left px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
              filterMode === 'unmatched'
                ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-400/20 shadow-xs'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Unlink className="w-3.5 h-3.5 text-slate-400" />
              Chưa có trong DS KH
            </p>
            <p className="text-xl font-bold text-slate-700 mt-0.5">{counts.unmatched}</p>
          </button>
        </div>

        {/* Search & Bulk Select Bar */}
        <div className="px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm mã ĐVCC, mã KH, tên đơn vị, MST..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleSelectAllDiff}
              disabled={counts.diff === 0}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              Chọn tất cả lệch ({counts.diff})
            </button>
            <button
              type="button"
              onClick={handleDeselectAll}
              disabled={selectedSupplierIds.size === 0}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              Bỏ chọn tất cả
            </button>
          </div>
        </div>

        {/* Comparison List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/50">
          {filteredComparisons.length === 0 ? (
            <div className="py-12 text-center bg-white rounded-xl border border-slate-200">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-800">
                {filterMode === 'diff'
                  ? 'Không có đơn vị cung cấp nào bị sai lệch thông tin với Danh sách Khách hàng!'
                  : 'Không tìm thấy đơn vị cung cấp nào phù hợp bộ lọc.'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {filterMode === 'diff' && counts.total > 0
                  ? 'Bạn có thể chuyển sang tab "Tất cả" để xem chi tiết trạng thái đối chiếu từng đơn vị.'
                  : 'Thử thay đổi từ khóa tìm kiếm hoặc chọn bộ lọc khác.'}
              </p>
            </div>
          ) : (
            filteredComparisons.map((comp) => {
              const { supplier, matchedCustomer, diffs, codeDiff, hasDiff, matchLabel } = comp;
              const isSyncable = Boolean(matchedCustomer && (hasDiff || codeDiff));
              const isChecked = selectedSupplierIds.has(supplier.id);
              const checkedFields = selectedFieldsBySupplier[supplier.id] || new Set<SupplierSyncFieldKey>();

              return (
                <div
                  key={supplier.id}
                  className={`rounded-xl border transition-all overflow-hidden bg-white ${
                    hasDiff
                      ? 'border-amber-300 shadow-xs'
                      : matchedCustomer
                      ? 'border-emerald-200'
                      : 'border-slate-200 opacity-85'
                  }`}
                >
                  {/* Card Top Bar */}
                  <div
                    className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${
                      hasDiff
                        ? 'bg-amber-50/80 border-amber-200'
                        : matchedCustomer
                        ? 'bg-emerald-50/50 border-emerald-100'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {isSyncable ? (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSupplierChecked(supplier.id)}
                          className="mt-1 w-4 h-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                        />
                      ) : (
                        <div className="mt-1 w-4 h-4 flex items-center justify-center">
                          {matchedCustomer ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Unlink className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      )}

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                            {supplier.code}
                          </span>
                          <span className="font-bold text-sm text-slate-900 uppercase">
                            {supplier.name}
                          </span>
                          {supplier.taxCode && (
                            <span className="font-mono text-xs text-slate-600 bg-white/80 px-2 py-0.5 rounded border border-slate-200">
                              MST: {supplier.taxCode}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              matchedCustomer ? 'text-indigo-700' : 'text-slate-500'
                            }`}
                          >
                            {matchLabel}
                          </span>
                          {matchedCustomer && (
                            <span className="text-slate-500">
                              • KH đối chiếu:{' '}
                              <span className="font-semibold text-slate-700">
                                {matchedCustomer.code} — {matchedCustomer.name}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {hasDiff ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          Khác {diffs.length} thông tin
                        </span>
                      ) : matchedCustomer ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold">
                          <Check className="w-3.5 h-3.5" />
                          Thông tin đồng nhất
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 text-xs font-medium">
                          Không có bản ghi KH khớp
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Field Diff Table */}
                  {matchedCustomer && (diffs.length > 0 || codeDiff) && (
                    <div className="divide-y divide-slate-100">
                      <div className="grid grid-cols-12 gap-2 px-4 py-2 bg-slate-50/70 text-[11px] font-bold uppercase text-slate-500">
                        <div className="col-span-3 sm:col-span-3">Trường thông tin</div>
                        <div className="col-span-4 sm:col-span-4">ĐVCC hiện tại</div>
                        <div className="col-span-1 text-center"></div>
                        <div className="col-span-4 sm:col-span-4">Danh sách Khách hàng (Nguồn chuẩn)</div>
                      </div>

                      {diffs.map((diff) => {
                        const fieldChecked = checkedFields.has(diff.field);
                        return (
                          <label
                            key={diff.field}
                            className={`grid grid-cols-12 gap-2 px-4 py-2.5 items-center text-xs cursor-pointer transition-colors ${
                              fieldChecked ? 'bg-amber-50/35 hover:bg-amber-50/60' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="col-span-3 flex items-center gap-2 font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={fieldChecked}
                                onChange={() => toggleFieldChecked(supplier.id, diff.field)}
                                className="w-3.5 h-3.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                              />
                              <span>{diff.label}</span>
                            </div>
                            <div className="col-span-4 text-slate-500 break-words">
                              {diff.supplierValue ? (
                                <span className="line-through decoration-amber-400/70">
                                  {diff.supplierValue}
                                </span>
                              ) : (
                                <span className="italic text-slate-400">(Trống)</span>
                              )}
                            </div>
                            <div className="col-span-1 flex justify-center">
                              <ArrowRight className="w-3.5 h-3.5 text-amber-600" />
                            </div>
                            <div className="col-span-4 font-semibold text-slate-900 break-words">
                              {diff.customerValue || <span className="italic text-slate-400 font-normal">(Trống)</span>}
                            </div>
                          </label>
                        );
                      })}

                      {codeDiff && (
                        <label
                          className={`grid grid-cols-12 gap-2 px-4 py-2.5 items-center text-xs cursor-pointer transition-colors ${
                            checkedFields.has('code') ? 'bg-indigo-50/40 hover:bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="col-span-3 flex items-center gap-2 font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={checkedFields.has('code')}
                              onChange={() => toggleFieldChecked(supplier.id, 'code')}
                              className="w-3.5 h-3.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                            <div>
                              <span>{codeDiff.label}</span>
                              <span className="block text-[10px] text-indigo-600 font-normal">
                                Tùy chọn đổi Mã ĐVCC theo Mã KH
                              </span>
                            </div>
                          </div>
                          <div className="col-span-4 font-mono text-slate-600">
                            {codeDiff.supplierValue}
                          </div>
                          <div className="col-span-1 flex justify-center">
                            <ArrowRight className="w-3.5 h-3.5 text-indigo-500" />
                          </div>
                          <div className="col-span-4 font-mono font-bold text-indigo-700">
                            {codeDiff.customerValue}
                          </div>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            Đã chọn đồng bộ{' '}
            <span className="font-bold text-amber-700">{readyToSyncList.length}</span> /{' '}
            <span className="font-semibold">{syncableComparisons.length}</span> ĐVCC có dữ liệu đối chiếu từ DS Khách hàng.
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 cursor-pointer transition-colors"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={readyToSyncList.length === 0}
              onClick={handleSubmitSync}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Đồng bộ ĐVCC từ DS Khách hàng ({readyToSyncList.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
