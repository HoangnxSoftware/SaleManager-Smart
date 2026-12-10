import React, { useEffect, useMemo, useState } from 'react';
import { Supplier } from '../../types';
import {
  X,
  Edit,
  Save,
  CheckCircle2,
  Layers,
  Table as TableIcon,
} from 'lucide-react';

interface BatchUpdateSuppliersModalProps {
  isOpen: boolean;
  suppliers: Supplier[];
  onClose: () => void;
  onApply: (updatedSuppliers: Supplier[]) => void;
}

type BatchEditMode = 'common_fields' | 'grid_edit';

export const BatchUpdateSuppliersModal: React.FC<BatchUpdateSuppliersModalProps> = ({
  isOpen,
  suppliers,
  onClose,
  onApply,
}) => {
  const [mode, setMode] = useState<BatchEditMode>('grid_edit');

  // Common fields mode state
  const [applyShortName, setApplyShortName] = useState(false);
  const [commonShortName, setCommonShortName] = useState('');

  const [applySoftwareCode, setApplySoftwareCode] = useState(false);
  const [commonSoftwareCode, setCommonSoftwareCode] = useState('');

  const [applyReconciliationName, setApplyReconciliationName] = useState(false);
  const [commonReconciliationName, setCommonReconciliationName] = useState('');

  const [applyTaxCode, setApplyTaxCode] = useState(false);
  const [commonTaxCode, setCommonTaxCode] = useState('');

  const [applyPhone, setApplyPhone] = useState(false);
  const [commonPhone, setCommonPhone] = useState('');

  const [applyAddress, setApplyAddress] = useState(false);
  const [commonAddress, setCommonAddress] = useState('');

  const [applyNotes, setApplyNotes] = useState(false);
  const [commonNotes, setCommonNotes] = useState('');

  // Grid edit mode state
  const [draftSuppliers, setDraftSuppliers] = useState<Supplier[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setDraftSuppliers(suppliers.map((s) => ({ ...s })));
    setMode(suppliers.length <= 15 ? 'grid_edit' : 'common_fields');
    setApplyShortName(false);
    setCommonShortName('');
    setApplySoftwareCode(false);
    setCommonSoftwareCode('');
    setApplyReconciliationName(false);
    setCommonReconciliationName('');
    setApplyTaxCode(false);
    setCommonTaxCode('');
    setApplyPhone(false);
    setCommonPhone('');
    setApplyAddress(false);
    setCommonAddress('');
    setApplyNotes(false);
    setCommonNotes('');
  }, [isOpen, suppliers]);

  const commonFieldChangeCount = useMemo(() => {
    let count = 0;
    if (applyShortName) count++;
    if (applySoftwareCode) count++;
    if (applyReconciliationName) count++;
    if (applyTaxCode) count++;
    if (applyPhone) count++;
    if (applyAddress) count++;
    if (applyNotes) count++;
    return count;
  }, [
    applyShortName,
    applySoftwareCode,
    applyReconciliationName,
    applyTaxCode,
    applyPhone,
    applyAddress,
    applyNotes,
  ]);

  const gridChangedCount = useMemo(() => {
    const origMap = new Map<string, Supplier>();
    suppliers.forEach((s) => origMap.set(s.id, s));
    let changed = 0;
    draftSuppliers.forEach((d) => {
      const o = origMap.get(d.id);
      if (!o) return;
      if (
        d.code.trim().toUpperCase() !== o.code.trim().toUpperCase() ||
        d.name.trim().toUpperCase() !== o.name.trim().toUpperCase() ||
        d.shortName.trim().toUpperCase() !== o.shortName.trim().toUpperCase() ||
        (d.softwareCode || '').trim() !== (o.softwareCode || '').trim() ||
        (d.reconciliationName || '').trim() !== (o.reconciliationName || '').trim() ||
        (d.taxCode || '').trim() !== (o.taxCode || '').trim() ||
        (d.phone || '').trim() !== (o.phone || '').trim() ||
        (d.address || '').trim() !== (o.address || '').trim() ||
        (d.notes || '').trim() !== (o.notes || '').trim()
      ) {
        changed++;
      }
    });
    return changed;
  }, [draftSuppliers, suppliers]);

  if (!isOpen) return null;

  const handleUpdateDraftField = (
    id: string,
    field: keyof Supplier,
    value: string
  ) => {
    setDraftSuppliers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleConfirm = () => {
    if (mode === 'common_fields') {
      if (commonFieldChangeCount === 0) return;
      const updated = suppliers.map((s) => ({
        ...s,
        shortName: applyShortName ? commonShortName.trim().toUpperCase() : s.shortName,
        softwareCode: applySoftwareCode ? commonSoftwareCode.trim() : s.softwareCode || '',
        reconciliationName: applyReconciliationName
          ? commonReconciliationName.trim()
          : s.reconciliationName || '',
        taxCode: applyTaxCode ? commonTaxCode.trim() : s.taxCode,
        phone: applyPhone ? commonPhone.trim() : s.phone,
        address: applyAddress ? commonAddress.trim() : s.address,
        notes: applyNotes ? commonNotes.trim() : s.notes,
      }));
      onApply(updated);
      onClose();
      return;
    }

    const sanitized = draftSuppliers.map((d) => {
      const upperName = d.name.trim().toUpperCase() || 'NHÀ CUNG CẤP';
      return {
        ...d,
        code: d.code.trim().toUpperCase() || d.code,
        name: upperName,
        shortName: d.shortName.trim() ? d.shortName.trim().toUpperCase() : upperName,
        softwareCode: (d.softwareCode || '').trim(),
        reconciliationName: (d.reconciliationName || '').trim(),
        taxCode: (d.taxCode || '').trim(),
        phone: (d.phone || '').trim(),
        address: (d.address || '').trim(),
        notes: (d.notes || '').trim(),
      };
    });
    onApply(sanitized);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center p-0 sm:p-4 bg-slate-900/80 backdrop-blur-xs overflow-hidden">
      <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] max-w-full sm:max-w-6xl bg-white rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-700 to-emerald-700 px-4 py-3.5 sm:px-6 sm:py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-white/20 shrink-0">
              <Edit className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">
                Cập nhật thông tin hàng loạt ({suppliers.length} Đơn vị cung cấp)
              </h2>
              <p className="text-teal-100 text-xs truncate">
                Chỉnh sửa nhanh từng dòng hoặc áp dụng cùng lúc cho tất cả ĐVCC đã chọn
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-teal-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex bg-slate-200/70 p-1 rounded-xl border border-slate-300/60">
            <button
              type="button"
              onClick={() => setMode('grid_edit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mode === 'grid_edit'
                  ? 'bg-white text-teal-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Chỉnh sửa từng dòng ({suppliers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('common_fields')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mode === 'common_fields'
                  ? 'bg-white text-teal-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Áp dụng giá trị chung hàng loạt</span>
            </button>
          </div>

          <div className="text-xs text-slate-600">
            {mode === 'grid_edit' ? (
              <span>
                Đã chỉnh sửa:{' '}
                <strong className="text-teal-700">{gridChangedCount}</strong> / {suppliers.length} ĐVCC
              </span>
            ) : (
              <span>
                Đang chọn ghi đè:{' '}
                <strong className="text-teal-700">{commonFieldChangeCount}</strong> trường thông tin
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5 space-y-4">
          {mode === 'grid_edit' ? (
            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[1050px]">
                <thead className="bg-slate-100 text-slate-700 uppercase font-bold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 w-10 text-center">STT</th>
                    <th className="p-2.5 min-w-28">Mã ĐVCC</th>
                    <th className="p-2.5 min-w-52">Tên đơn vị cung cấp</th>
                    <th className="p-2.5 min-w-36">Tên gợi nhớ</th>
                    <th className="p-2.5 min-w-28">Mã Phần Mềm</th>
                    <th className="p-2.5 min-w-36">Tên Đối Chiếu</th>
                    <th className="p-2.5 min-w-32">Mã số thuế</th>
                    <th className="p-2.5 min-w-28">Số điện thoại</th>
                    <th className="p-2.5 min-w-48">Địa chỉ</th>
                    <th className="p-2.5 min-w-36">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftSuppliers.map((sup, idx) => (
                    <tr key={sup.id} className="hover:bg-teal-50/30">
                      <td className="p-2 text-center text-slate-400 font-mono">{idx + 1}</td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.code}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'code', e.target.value.toUpperCase())
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-teal-800 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.name}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'name', e.target.value.toUpperCase())
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-900 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.shortName}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'shortName', e.target.value.toUpperCase())
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.softwareCode || ''}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'softwareCode', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono text-indigo-700 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.reconciliationName || ''}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'reconciliationName', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.taxCode}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'taxCode', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono text-slate-800 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.phone}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'phone', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.address}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'address', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-700 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sup.notes}
                          onChange={(e) =>
                            handleUpdateDraftField(sup.id, 'notes', e.target.value)
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-slate-600 text-xs focus:ring-1 focus:ring-teal-500"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
                Tích chọn những trường muốn ghi đè hàng loạt cho <strong>{suppliers.length}</strong> đơn vị cung cấp đã chọn. Các trường không tích chọn sẽ giữ nguyên giá trị hiện tại của từng đơn vị.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyShortName}
                      onChange={(e) => setApplyShortName(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Tên gợi nhớ (Viết hoa)</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyShortName}
                    value={commonShortName}
                    onChange={(e) => setCommonShortName(e.target.value.toUpperCase())}
                    placeholder="Nhập tên gợi nhớ chung..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyTaxCode}
                      onChange={(e) => setApplyTaxCode(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Mã số thuế (MST)</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyTaxCode}
                    value={commonTaxCode}
                    onChange={(e) => setCommonTaxCode(e.target.value)}
                    placeholder="Nhập MST chung..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applySoftwareCode}
                      onChange={(e) => setApplySoftwareCode(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Mã Phần Mềm</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applySoftwareCode}
                    value={commonSoftwareCode}
                    onChange={(e) => setCommonSoftwareCode(e.target.value)}
                    placeholder="Nhập Mã Phần Mềm..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyReconciliationName}
                      onChange={(e) => setApplyReconciliationName(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Tên Đối Chiếu</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyReconciliationName}
                    value={commonReconciliationName}
                    onChange={(e) => setCommonReconciliationName(e.target.value)}
                    placeholder="Nhập Tên Đối Chiếu..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyPhone}
                      onChange={(e) => setApplyPhone(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Số điện thoại</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyPhone}
                    value={commonPhone}
                    onChange={(e) => setCommonPhone(e.target.value)}
                    placeholder="Nhập SĐT..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyAddress}
                      onChange={(e) => setApplyAddress(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Địa chỉ</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyAddress}
                    value={commonAddress}
                    onChange={(e) => setCommonAddress(e.target.value)}
                    placeholder="Nhập địa chỉ..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 cursor-pointer md:col-span-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={applyNotes}
                      onChange={(e) => setApplyNotes(e.target.checked)}
                      className="rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>Cập nhật Ghi chú</span>
                  </div>
                  <input
                    type="text"
                    disabled={!applyNotes}
                    value={commonNotes}
                    onChange={(e) => setCommonNotes(e.target.value)}
                    placeholder="Nhập ghi chú..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3.5 sm:px-6 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={mode === 'common_fields' && commonFieldChangeCount === 0}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>
              {mode === 'common_fields' ? (
                <>Lưu cập nhật hàng loạt ({suppliers.length} ĐVCC)</>
              ) : (
                <>
                  Lưu tất cả thay đổi ({gridChangedCount > 0 ? `${gridChangedCount} ĐVCC sửa` : `${suppliers.length} ĐVCC`})
                </>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
