import React, { useState, useEffect, useMemo } from 'react';
import { Customer, CustomerType } from '../../types';
import { X, User, Building, Save, AlertTriangle, ArrowRight } from 'lucide-react';
import { useConfirm } from '../../context/ConfirmContext';

const normalizeTaxOrId = (val?: string) => (val || '').replace(/\s+/g, '').toUpperCase();

interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (customer: Customer) => void;
  initialCustomer?: Customer | null;
  existingCustomersCount?: number;
  existingCustomers?: Customer[];
}

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialCustomer,
  existingCustomersCount = 0,
  existingCustomers = [],
}) => {
  const confirm = useConfirm();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [softwareCode, setSoftwareCode] = useState('');
  const [reconciliationName, setReconciliationName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState<CustomerType>('personal');
  const [idCard, setIdCard] = useState('');
  const [isSupplier, setIsSupplier] = useState(false);
  const [notes, setNotes] = useState('');

  // Target customer ID being edited (can switch dynamically if duplicate code detected)
  const [targetCustomerId, setTargetCustomerId] = useState<string | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<Customer | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (initialCustomer) {
      setTargetCustomerId(initialCustomer.id);
      setIsEditMode(true);
      setCode(initialCustomer.code);
      setName(initialCustomer.name.toUpperCase());
      setShortName(initialCustomer.shortName.toUpperCase());
      setSoftwareCode(initialCustomer.softwareCode || '');
      setReconciliationName(initialCustomer.reconciliationName || '');
      setTaxCode(initialCustomer.taxCode);
      setPhone(initialCustomer.phone);
      setAddress(initialCustomer.address);
      setType(initialCustomer.type);
      setIdCard(initialCustomer.idCard);
      setIsSupplier(Boolean(initialCustomer.isSupplier));
      setNotes(initialCustomer.notes);
      setDuplicateWarning(null);
    } else {
      setTargetCustomerId(null);
      setIsEditMode(false);
      const nextNum = existingCustomersCount + 1;
      setCode(`KH${String(nextNum).padStart(3, '0')}`);
      setName('');
      setShortName('');
      setSoftwareCode('');
      setReconciliationName('');
      setTaxCode('');
      setPhone('');
      setAddress('');
      setType('personal');
      setIdCard('');
      setIsSupplier(false);
      setNotes('');
      setDuplicateWarning(null);
    }
  }, [initialCustomer, existingCustomersCount, isOpen]);

  // Real-time duplicate check for MST (taxCode) and CCCD (idCard)
  const duplicateTaxOrIdInfo = useMemo(() => {
    const normTax = normalizeTaxOrId(taxCode);
    const normIdCard = type === 'personal' ? normalizeTaxOrId(idCard) : '';

    if (!normTax && !normIdCard) {
      return {
        matches: [] as Array<{ customer: Customer; reasons: string[] }>,
        hasTaxMatch: false,
        hasIdCardMatch: false,
      };
    }

    const matches: Array<{ customer: Customer; reasons: string[] }> = [];
    let hasTaxMatch = false;
    let hasIdCardMatch = false;

    existingCustomers.forEach((c) => {
      if (c.id === targetCustomerId) return;
      const cTax = normalizeTaxOrId(c.taxCode);
      const cId = normalizeTaxOrId(c.idCard);
      const reasons: string[] = [];

      const exactTaxMatch = Boolean(normTax && cTax && cTax === normTax);
      const exactIdMatch = Boolean(normIdCard && cId && cId === normIdCard);
      const crossTaxMatchesExistingId = Boolean(!exactTaxMatch && normTax && cId && cId === normTax);
      const crossIdMatchesExistingTax = Boolean(!exactIdMatch && normIdCard && cTax && cTax === normIdCard);

      if (exactTaxMatch) {
        reasons.push('Trùng Mã số thuế (MST)');
        hasTaxMatch = true;
      } else if (crossTaxMatchesExistingId) {
        reasons.push('MST đang nhập trùng Số CCCD của khách hàng này');
        hasTaxMatch = true;
      }

      if (exactIdMatch) {
        reasons.push('Trùng Số căn cước công dân (CCCD)');
        hasIdCardMatch = true;
      } else if (crossIdMatchesExistingTax) {
        reasons.push('Số CCCD đang nhập trùng MST của khách hàng này');
        hasIdCardMatch = true;
      }

      if (reasons.length > 0) {
        matches.push({ customer: c, reasons });
      }
    });

    return { matches, hasTaxMatch, hasIdCardMatch };
  }, [taxCode, idCard, type, existingCustomers, targetCustomerId]);

  // Check code uniqueness when code input changes
  const handleCodeChange = (newCode: string) => {
    setCode(newCode);
    const trimmed = newCode.trim().toUpperCase();
    if (!trimmed) {
      setDuplicateWarning(null);
      return;
    }
    const matched = existingCustomers.find(
      (c) => c.code.trim().toUpperCase() === trimmed && c.id !== targetCustomerId
    );
    setDuplicateWarning(matched || null);
  };

  // Switch to editing the existing customer
  const handleSwitchToEditExisting = (existing: Customer) => {
    setTargetCustomerId(existing.id);
    setIsEditMode(true);
    setCode(existing.code);
    setName(existing.name.toUpperCase());
    setShortName((existing.shortName || existing.name).toUpperCase());
    setSoftwareCode(existing.softwareCode || '');
    setReconciliationName(existing.reconciliationName || '');
    setTaxCode(existing.taxCode || '');
    setPhone(existing.phone || '');
    setAddress(existing.address || '');
    setType(existing.type);
    setIdCard(existing.idCard || '');
    setIsSupplier(Boolean(existing.isSupplier));
    setNotes(existing.notes || '');
    setDuplicateWarning(null);
  };

  // Keep taxCode independent from CCCD even when type is 'personal'
  const handleTaxCodeChange = (val: string) => {
    setTaxCode(val);
  };

  const handleTypeChange = (newType: CustomerType) => {
    setType(newType);
    if (newType === 'organization') {
      setIdCard('');
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const trimmedCode = code.trim().toUpperCase() || `KH${Date.now().toString().slice(-4)}`;

    // If duplicate code detected and not already confirmed/switched
    const existing = existingCustomers.find(
      (c) => c.code.trim().toUpperCase() === trimmedCode && c.id !== targetCustomerId
    );

    if (existing) {
      const confirmSwitch = await confirm({
        title: 'Trùng mã khách hàng',
        message: `Mã khách hàng "${trimmedCode}" đã tồn tại trong hệ thống (Tên: ${existing.name}).\nBạn có muốn chuyển sang cập nhật thông tin cho khách hàng này không?`,
        confirmText: 'Chuyển sang cập nhật',
        cancelText: 'Quay lại',
        type: 'warning',
      });
      if (confirmSwitch) {
        handleSwitchToEditExisting(existing);
        return;
      }
      return;
    }

    // Warn if duplicate MST or CCCD is detected
    if (duplicateTaxOrIdInfo.matches.length > 0) {
      const summaryLines = duplicateTaxOrIdInfo.matches
        .slice(0, 3)
        .map(
          ({ customer, reasons }) =>
            `• ${customer.code} - ${customer.name} (${reasons.join(', ')})`
        )
        .join('\n');
      const moreLine =
        duplicateTaxOrIdInfo.matches.length > 3
          ? `\n...và ${duplicateTaxOrIdInfo.matches.length - 3} khách hàng khác.`
          : '';
      const proceedSave = await confirm({
        title: 'Phát hiện trùng Mã số thuế / Số CCCD',
        message: `Đã có thông tin khách hàng trùng MST hoặc CCCD trong danh sách:\n${summaryLines}${moreLine}\n\nBạn có chắc chắn vẫn muốn lưu khách hàng này không?`,
        confirmText: 'Vẫn lưu thông tin',
        cancelText: 'Quay lại kiểm tra',
        type: 'warning',
      });
      if (!proceedSave) {
        return;
      }
    }

    // Default Name in Customer list is UPPERCASE per user requirement
    const upperName = name.trim().toUpperCase();
    const upperShortName = shortName.trim() ? shortName.trim().toUpperCase() : upperName;

    const matchedTarget = targetCustomerId
      ? existingCustomers.find((c) => c.id === targetCustomerId)
      : undefined;

    const savedCustomer: Customer = {
      id: targetCustomerId || `cust-${Date.now()}`,
      code: trimmedCode,
      name: upperName,
      shortName: upperShortName,
      softwareCode: softwareCode.trim(),
      reconciliationName: reconciliationName.trim(),
      taxCode: taxCode.trim(),
      phone: phone.trim(),
      address: address.trim(),
      type,
      idCard: type === 'personal' ? idCard.trim() : '',
      isSupplier,
      notes: notes.trim(),
      createdAt:
        matchedTarget?.createdAt ||
        initialCustomer?.createdAt ||
        new Date().toISOString().slice(0, 10),
    };

    onSave(savedCustomer);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center p-0 sm:p-4 bg-slate-900/80 backdrop-blur-xs overflow-hidden sm:overflow-y-auto">
      <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] max-w-full sm:max-w-xl bg-white rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 overflow-hidden my-0 sm:my-6 flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-700 to-indigo-700 px-3.5 py-3 sm:p-5 text-white flex items-center justify-between shrink-0 rounded-none sm:rounded-t-2xl z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 pr-2">
            <div className="p-2 sm:p-2.5 rounded-xl bg-white/20 shrink-0">
              <User className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">
                {isEditMode ? 'Cập nhật thông tin Khách hàng' : 'Thêm mới Khách hàng'}
              </h2>
              <p className="text-blue-100 text-[11px] sm:text-xs truncate">
                Quản lý thông tin định danh, MST, CCCD và liên hệ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="p-2 -mr-1 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Duplicate Code Alert Banner */}
        {duplicateWarning && (
          <div className="p-3.5 bg-rose-50 border-b border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-rose-800">Cảnh báo trùng mã: </span>
                Mã <strong>{duplicateWarning.code}</strong> đã thuộc về khách hàng{' '}
                <strong>"{duplicateWarning.name}"</strong>.
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSwitchToEditExisting(duplicateWarning)}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg shrink-0 cursor-pointer transition-colors shadow-xs"
            >
              <span>Chuyển sang Cập nhật thông tin</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 overscroll-contain">
          {/* Customer Type Choice */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
              Loại khách hàng:
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleTypeChange('personal')}
                className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  type === 'personal'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-500/20'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Cá nhân (Default)</span>
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('organization')}
                className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  type === 'organization'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-500/20'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Building className="w-4 h-4" />
                <span>Tổ chức / Doanh nghiệp</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mã khách hàng <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="VD: KH001"
                className={`w-full px-3 py-2 border rounded-xl text-sm focus:ring-2 font-mono ${
                  duplicateWarning
                    ? 'border-rose-400 bg-rose-50/50 text-rose-900 focus:ring-rose-500'
                    : 'border-slate-300 focus:ring-blue-500'
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tên khách hàng (Mặc định viết hoa) <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                placeholder="VD: CÔNG TY TNHH PHÁT TRIỂN ÁNH SÁNG..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mã số thuế (MST)
              </label>
              <input
                type="text"
                value={taxCode}
                onChange={(e) => handleTaxCodeChange(e.target.value)}
                placeholder="Mã số thuế doanh nghiệp hoặc cá nhân"
                className={`w-full px-3 py-2 border rounded-xl text-sm focus:ring-2 font-mono ${
                  duplicateTaxOrIdInfo.hasTaxMatch
                    ? 'border-amber-500 bg-amber-50/70 text-amber-950 focus:ring-amber-500'
                    : 'border-slate-300 focus:ring-blue-500'
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Số căn cước công dân (CCCD)
              </label>
              <input
                type="text"
                value={idCard}
                onChange={(e) => setIdCard(e.target.value)}
                placeholder="Số CCCD 12 số"
                disabled={type === 'organization'}
                className={`w-full px-3 py-2 border rounded-xl text-sm focus:ring-2 font-mono ${
                  type === 'organization'
                    ? 'border-slate-300 bg-slate-100 text-slate-400'
                    : duplicateTaxOrIdInfo.hasIdCardMatch
                    ? 'border-amber-500 bg-amber-50/70 text-amber-950 focus:ring-amber-500'
                    : 'border-slate-300 focus:ring-blue-500'
                }`}
              />
            </div>
          </div>

          {/* Duplicate MST / CCCD Warning with Matched Customer Details */}
          {duplicateTaxOrIdInfo.matches.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 space-y-2.5 text-xs text-amber-950 shadow-2xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="font-bold text-amber-900 leading-snug">
                  Cảnh báo trùng: Đã có thông tin khách hàng trùng{' '}
                  {duplicateTaxOrIdInfo.hasTaxMatch && duplicateTaxOrIdInfo.hasIdCardMatch
                    ? 'Mã số thuế (MST) / Số căn cước công dân (CCCD)'
                    : duplicateTaxOrIdInfo.hasTaxMatch
                    ? 'Mã số thuế (MST)'
                    : 'Số căn cước công dân (CCCD)'}{' '}
                  trong danh sách!
                </div>
              </div>
              <div className="space-y-2">
                {duplicateTaxOrIdInfo.matches.map(({ customer: dup, reasons }) => (
                  <div
                    key={dup.id}
                    className="bg-white border border-amber-200 rounded-lg p-2.5 flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono font-bold text-[11px]">
                          {dup.code}
                        </span>
                        <span className="font-bold text-slate-900 break-words">
                          {dup.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold text-[10px]">
                          {dup.type === 'organization' ? 'Tổ chức' : 'Cá nhân'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwitchToEditExisting(dup)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg shrink-0 cursor-pointer transition-colors text-[11px]"
                      >
                        <span>Chuyển sang Cập nhật thông tin</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {reasons.map((reason, rIdx) => (
                        <span
                          key={rIdx}
                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold text-[10px]"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700 pt-1 border-t border-slate-100">
                      {dup.shortName && dup.shortName !== dup.name && (
                        <div>
                          <span className="text-slate-500">Tên gợi nhớ:</span>{' '}
                          <span className="font-semibold text-slate-800">{dup.shortName}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-slate-500">MST:</span>{' '}
                        <span className="font-mono font-semibold text-slate-800">{dup.taxCode || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">CCCD:</span>{' '}
                        <span className="font-mono font-semibold text-slate-800">{dup.idCard || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">SĐT:</span>{' '}
                        <span className="font-semibold text-slate-800">{dup.phone || '—'}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500">Địa chỉ:</span>{' '}
                        <span className="text-slate-800">{dup.address || '—'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tên gợi nhớ (Mặc định viết hoa)
              </label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value.toUpperCase())}
                placeholder="VD: ÁNH SÁNG TECH"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Số điện thoại
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="VD: 0988123456"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mã Phần Mềm
              </label>
              <input
                type="text"
                value={softwareCode}
                onChange={(e) => setSoftwareCode(e.target.value)}
                placeholder="VD: PM-KH001"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tên Đối Chiếu
              </label>
              <input
                type="text"
                value={reconciliationName}
                onChange={(e) => setReconciliationName(e.target.value)}
                placeholder="Tên đối chiếu công nợ / sổ sách"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Địa chỉ
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Địa chỉ giao hàng hoặc trụ sở"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Ghi chú
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Thông tin thêm về thói quen mua hàng, thanh toán..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-teal-50/50 transition-colors cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isSupplier}
              onChange={(e) => setIsSupplier(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
            />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-slate-800">
                Là Đơn Vị Cung Cấp
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                Khi tích chọn, thông tin khách hàng sẽ tự động được thêm và đồng bộ sang Danh mục Nhà cung cấp.
              </p>
            </div>
          </label>

          {/* Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition-all cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isEditMode ? 'Cập nhật thông tin' : 'Lưu thông tin'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
