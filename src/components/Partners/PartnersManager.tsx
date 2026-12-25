import React, { useState, useMemo, useEffect } from 'react';
import { Customer, Supplier, AppUser, AppSettings } from '../../types';
import {
  parseExcelFile,
  parseExcelSheetByName,
  CUSTOMER_IMPORT_SHEET_NAME,
  exportCustomersToExcel,
  downloadCustomerTemplate,
  exportSuppliersToExcel,
  downloadSupplierTemplate,
  EXCEL_IMPORT_ACCEPT,
} from '../../services/excelService';
import {
  compareSupplierWithCustomers,
  SupplierCustomerComparison,
} from '../../services/supplierCustomerSyncService';
import { CustomerModal } from '../Sales/CustomerModal';
import { SupplierModal } from '../Inventory/SupplierModal';
import { BatchUpdateSuppliersModal } from '../Inventory/BatchUpdateSuppliersModal';
import { AddSuppliersToCustomersModal } from '../Inventory/AddSuppliersToCustomersModal';
import { SupplierCustomerSyncModal } from '../Inventory/SupplierCustomerSyncModal';
import {
  CatalogExcelImportModal,
  CatalogImportCheckItem,
  CatalogImportFieldDiff,
} from '../Common/CatalogExcelImportModal';
import { useConfirm } from '../../context/ConfirmContext';
import {
  Users,
  Building2,
  Search,
  Plus,
  Download,
  Upload,
  FileSpreadsheet,
  Edit,
  Trash2,
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  CheckSquare,
  Square,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  X,
} from 'lucide-react';

interface PartnersManagerProps {
  customers: Customer[];
  suppliers: Supplier[];
  currentUser: AppUser;
  settings: AppSettings;
  onSaveCustomer: (customer: Customer) => void;
  onDeleteCustomer: (customerId: string) => void;
  onBatchUpdateCustomers?: (customers: Customer[]) => void;
  onSaveSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplierId: string) => void;
  onBatchDeleteSuppliers?: (supplierIds: string[]) => void;
  onBatchUpdateSuppliers?: (suppliers: Supplier[]) => void;
}

const parseExcelBoolean = (raw: string): boolean => {
  const norm = raw.trim().toLowerCase();
  return ['1', 'true', 'có', 'co', 'yes', 'x', 'đúng', 'dung'].includes(norm);
};

export const PartnersManager: React.FC<PartnersManagerProps> = ({
  customers,
  suppliers,
  currentUser,
  settings,
  onSaveCustomer,
  onDeleteCustomer,
  onBatchUpdateCustomers,
  onSaveSupplier,
  onDeleteSupplier,
  onBatchDeleteSuppliers,
  onBatchUpdateSuppliers,
}) => {
  const confirm = useConfirm();
  const isEnterprise = settings.uiTheme === 'enterprise_minimal';
  const isSalesperson = currentUser.role === 'salesperson';

  const [activeSubTab, setActiveSubTab] = useState<'customers' | 'suppliers'>('customers');

  // If role switches to salesperson while on suppliers tab, fall back to customers
  useEffect(() => {
    if (isSalesperson && activeSubTab === 'suppliers') {
      setActiveSubTab('customers');
    }
  }, [isSalesperson, activeSubTab]);

  // Action feedback banners
  const [customerActionBanner, setCustomerActionBanner] = useState<string | null>(null);
  const [supplierActionBanner, setSupplierActionBanner] = useState<string | null>(null);

  // ==========================
  // CUSTOMERS STATE & LOGIC
  // ==========================
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerFilterDuplicateTax, setCustomerFilterDuplicateTax] = useState(false);
  const [customerSortField, setCustomerSortField] = useState<
    'default' | 'code' | 'taxCode' | 'type' | 'isSupplier'
  >('default');
  const [customerSortDirection, setCustomerSortDirection] = useState<'asc' | 'desc'>('asc');

  const [customerImportModalOpen, setCustomerImportModalOpen] = useState(false);
  const [customerImportCheckItems, setCustomerImportCheckItems] = useState<
    CatalogImportCheckItem<Customer>[]
  >([]);
  const [customerImportFileName, setCustomerImportFileName] = useState<string>('');

  const duplicateTaxCodes = useMemo(() => {
    const counts = new Map<string, number>();
    customers.forEach((c) => {
      const t = c.taxCode?.trim();
      if (t) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    });
    const dupes = new Set<string>();
    counts.forEach((count, tax) => {
      if (count > 1) dupes.add(tax);
    });
    return dupes;
  }, [customers]);

  const duplicateCustomerCount = useMemo(() => {
    return customers.filter((c) => c.taxCode && duplicateTaxCodes.has(c.taxCode.trim())).length;
  }, [customers, duplicateTaxCodes]);

  const filteredCustomers = useMemo(() => {
    let list = customers;
    if (customerSearch.trim()) {
      const q = customerSearch.trim().toLowerCase();
      const qNoSpace = q.replace(/\s+/g, '');
      list = list.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.shortName || '').toLowerCase().includes(q) ||
          (c.code || '').toLowerCase().includes(q) ||
          (c.softwareCode && c.softwareCode.toLowerCase().includes(q)) ||
          (c.reconciliationName && c.reconciliationName.toLowerCase().includes(q)) ||
          (c.taxCode || '').toLowerCase().includes(q) ||
          (c.idCard || '').toLowerCase().includes(q) ||
          (qNoSpace !== '' && (c.idCard || '').replace(/\s+/g, '').toLowerCase().includes(qNoSpace)) ||
          (c.phone || '').toLowerCase().includes(q)
      );
    }

    if (customerFilterDuplicateTax) {
      list = list.filter((c) => c.taxCode && duplicateTaxCodes.has(c.taxCode.trim()));
    }

    if (customerSortField !== 'default') {
      list = [...list].sort((a, b) => {
        if (customerSortField === 'isSupplier') {
          const valA = a.isSupplier ? 1 : 0;
          const valB = b.isSupplier ? 1 : 0;
          return customerSortDirection === 'asc' ? valB - valA : valA - valB;
        }

        let valA = '';
        let valB = '';
        if (customerSortField === 'code') {
          valA = a.code || '';
          valB = b.code || '';
        } else if (customerSortField === 'taxCode') {
          valA = a.taxCode || '';
          valB = b.taxCode || '';
        } else if (customerSortField === 'type') {
          valA = a.type === 'organization' ? 'Tổ chức' : 'Cá nhân';
          valB = b.type === 'organization' ? 'Tổ chức' : 'Cá nhân';
        }

        if (!valA && valB) return 1;
        if (valA && !valB) return -1;
        if (!valA && !valB) return 0;

        const cmp = valA.localeCompare(valB, 'vi', { numeric: true, sensitivity: 'base' });
        return customerSortDirection === 'asc' ? cmp : -cmp;
      });
    }

    return list;
  }, [
    customers,
    customerSearch,
    customerFilterDuplicateTax,
    duplicateTaxCodes,
    customerSortField,
    customerSortDirection,
  ]);

  const handleCustomerSort = (field: 'code' | 'taxCode' | 'type' | 'isSupplier') => {
    if (customerSortField === field) {
      setCustomerSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setCustomerSortField(field);
      setCustomerSortDirection('asc');
    }
  };

  const handleSaveCustomerWithBanner = (saved: Customer) => {
    onSaveCustomer(saved);
    if (saved.isSupplier) {
      setCustomerActionBanner(
        `Đã lưu khách hàng "${saved.name}" và tự động đồng bộ sang Danh mục Đơn vị cung cấp.`
      );
    }
  };

  const handleToggleCustomerIsSupplier = (cust: Customer, checked: boolean) => {
    onSaveCustomer({ ...cust, isSupplier: checked });
    if (checked) {
      setCustomerActionBanner(
        `Đã đánh dấu "${cust.name}" (${cust.code}) là Đơn vị cung cấp và tự động thêm/đồng bộ sang Danh mục NCC.`
      );
    } else {
      setCustomerActionBanner(
        `Đã bỏ tích "Là Đơn Vị Cung Cấp" cho "${cust.name}" (${cust.code}). Dữ liệu bên Danh mục NCC vẫn được giữ nguyên để bảo toàn lịch sử nhập hàng.`
      );
    }
  };

  const handleCustomerExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const sheetResult = await parseExcelSheetByName(file, CUSTOMER_IMPORT_SHEET_NAME);
      if (!sheetResult.found) {
        const availableText =
          sheetResult.availableSheets.length > 0
            ? `\n\nCác Sheet hiện có trong file: ${sheetResult.availableSheets.join(', ')}`
            : '\n\nFile Excel không có Sheet dữ liệu nào.';
        await confirm({
          title: 'Không tìm được Sheet dữ liệu Khách hàng',
          message: `Không tìm được Sheet có tên "${CUSTOMER_IMPORT_SHEET_NAME}" trong file "${file.name}".${availableText}\n\nVui lòng kiểm tra lại tên Sheet trước khi tải lên.`,
          confirmText: 'Đã hiểu',
          cancelText: 'Đóng',
          type: 'warning',
        });
        e.target.value = '';
        return;
      }

      const rows = sheetResult.rows;
      if (!rows || rows.length === 0) {
        await confirm({
          title: 'Sheet dữ liệu trống',
          message: `Sheet "${sheetResult.sheetName}" trong file "${file.name}" không có dòng dữ liệu nào.`,
          confirmText: 'Đã hiểu',
          cancelText: 'Đóng',
          type: 'warning',
        });
        e.target.value = '';
        return;
      }

      const pickExcelCol = (row: Record<string, any>, aliases: string[]): string => {
        for (const alias of aliases) {
          if (row[alias] !== undefined && row[alias] !== null) {
            const val = String(row[alias]).trim();
            if (val !== '') return val;
          }
        }
        const normalizedAliasSet = new Set(aliases.map((a) => a.trim().toLowerCase()));
        for (const key of Object.keys(row)) {
          if (
            normalizedAliasSet.has(key.trim().toLowerCase()) &&
            row[key] !== undefined &&
            row[key] !== null
          ) {
            const val = String(row[key]).trim();
            if (val !== '') return val;
          }
        }
        return '';
      };

      const existingMap = new Map<string, Customer>();
      customers.forEach((c) => existingMap.set(c.code.toUpperCase(), c));

      const importedByCode = new Map<string, Customer>();
      rows.forEach((r: any, idx: number) => {
        const cCode = (
          pickExcelCol(r, ['Mã KH', 'Mã khách hàng']) || `KH-IMP-${Date.now()}-${idx}`
        ).toUpperCase();
        const rawName = pickExcelCol(r, ['Tên khách hàng', 'Tên KH']) || 'KHÁCH HÀNG MỚI';
        const cName = rawName.toUpperCase();
        const rawShort = pickExcelCol(r, ['Tên gợi nhớ']) || cName;
        const cShort = rawShort.toUpperCase();
        const cSoftwareCode = pickExcelCol(r, ['Mã Phần Mềm', 'Mã phần mềm', 'Mã PM']);
        const cReconciliationName = pickExcelCol(r, ['Tên Đối Chiếu', 'Tên đối chiếu']);
        const cTax = pickExcelCol(r, ['Mã số thuế', 'MST']);
        const cPhone = pickExcelCol(r, ['Số điện thoại', 'SĐT']);
        const cAddr = pickExcelCol(r, ['Địa chỉ']);
        const rawType = pickExcelCol(r, ['Loại KH', 'Loại KH (Cá nhân/Tổ chức)']).toLowerCase();
        const cType = rawType.includes('tổ chức') ? 'organization' : 'personal';
        const cIdCard = pickExcelCol(r, [
          'Số CCCD',
          'CCCD',
          'Số căn cước công dân',
          'Số căn cước công dân (CCCD)',
          'CMND/CCCD',
          'Số CMND/CCCD',
        ]);
        const rawIsSupplier = pickExcelCol(r, [
          'Là ĐVCC',
          'Là Đơn Vị Cung Cấp',
          'Là đơn vị cung cấp',
          'Là ĐVCC (Có/Không)',
          'isSupplier',
        ]);
        const existing = existingMap.get(cCode);
        const cIsSupplier = rawIsSupplier
          ? parseExcelBoolean(rawIsSupplier)
          : Boolean(existing?.isSupplier);
        const cNotes = pickExcelCol(r, ['Ghi chú']);

        importedByCode.set(cCode, {
          id: `cust-imp-${Date.now()}-${idx}`,
          code: cCode,
          name: cName,
          shortName: cShort,
          softwareCode: cSoftwareCode,
          reconciliationName: cReconciliationName,
          taxCode: cTax,
          phone: cPhone,
          address: cAddr,
          type: cType,
          idCard: cIdCard,
          isSupplier: cIsSupplier,
          notes: cNotes,
          createdAt: new Date().toISOString().slice(0, 10),
        });
      });

      const checkItems: CatalogImportCheckItem<Customer>[] = Array.from(
        importedByCode.values()
      ).map((item) => {
        const existing = existingMap.get(item.code.toUpperCase());
        const previewFields = [
          { label: 'Tên gợi nhớ', value: item.shortName || '' },
          { label: 'MST', value: item.taxCode || '' },
          { label: 'Số CCCD', value: item.idCard || '' },
          { label: 'SĐT', value: item.phone || '' },
          { label: 'Địa chỉ', value: item.address || '' },
          { label: 'Loại KH', value: item.type === 'organization' ? 'Tổ chức' : 'Cá nhân' },
          { label: 'Là ĐVCC', value: item.isSupplier ? 'Có' : 'Không' },
          ...(item.softwareCode ? [{ label: 'Mã PM', value: item.softwareCode }] : []),
          ...(item.reconciliationName ? [{ label: 'Tên ĐC', value: item.reconciliationName }] : []),
        ];

        if (!existing) {
          return {
            code: item.code,
            name: item.name,
            status: 'new',
            diffs: [],
            previewFields,
            incomingItem: item,
          };
        }

        const fieldPairs: Array<{ label: string; oldVal: string; newVal: string }> = [
          {
            label: 'Tên khách hàng',
            oldVal: (existing.name || '').trim(),
            newVal: (item.name || '').trim(),
          },
          {
            label: 'Tên gợi nhớ',
            oldVal: (existing.shortName || '').trim(),
            newVal: (item.shortName || '').trim(),
          },
          {
            label: 'Mã phần mềm',
            oldVal: (existing.softwareCode || '').trim(),
            newVal: (item.softwareCode || '').trim(),
          },
          {
            label: 'Tên đối chiếu',
            oldVal: (existing.reconciliationName || '').trim(),
            newVal: (item.reconciliationName || '').trim(),
          },
          {
            label: 'MST',
            oldVal: (existing.taxCode || '').trim(),
            newVal: (item.taxCode || '').trim(),
          },
          {
            label: 'Số CCCD',
            oldVal: (existing.idCard || '').trim(),
            newVal: (item.idCard || '').trim(),
          },
          {
            label: 'SĐT',
            oldVal: (existing.phone || '').trim(),
            newVal: (item.phone || '').trim(),
          },
          {
            label: 'Địa chỉ',
            oldVal: (existing.address || '').trim(),
            newVal: (item.address || '').trim(),
          },
          {
            label: 'Loại KH',
            oldVal: existing.type === 'organization' ? 'Tổ chức' : 'Cá nhân',
            newVal: item.type === 'organization' ? 'Tổ chức' : 'Cá nhân',
          },
          {
            label: 'Là ĐVCC',
            oldVal: existing.isSupplier ? 'Có' : 'Không',
            newVal: item.isSupplier ? 'Có' : 'Không',
          },
          {
            label: 'Ghi chú',
            oldVal: (existing.notes || '').trim(),
            newVal: (item.notes || '').trim(),
          },
        ];

        const diffs: CatalogImportFieldDiff[] = fieldPairs
          .filter((fp) => fp.oldVal !== fp.newVal)
          .map((fp) => ({ label: fp.label, oldValue: fp.oldVal, newValue: fp.newVal }));

        return {
          code: item.code,
          name: item.name,
          status: diffs.length > 0 ? 'changed' : 'unchanged',
          diffs,
          previewFields,
          incomingItem: {
            ...item,
            id: existing.id,
            createdAt: existing.createdAt,
          },
          existingId: existing.id,
        };
      });

      setCustomerImportFileName(file.name);
      setCustomerImportCheckItems(checkItems);
      setCustomerImportModalOpen(true);
      e.target.value = '';
    } catch (err: any) {
      await confirm({
        title: 'Lỗi đọc file Excel',
        message: `Không thể đọc file Excel: ${err?.message || 'Định dạng không hợp lệ'}`,
        confirmText: 'Đã hiểu',
        cancelText: 'Đóng',
        type: 'danger',
      });
      e.target.value = '';
    }
  };

  const handleConfirmCustomerImport = (selectedNew: Customer[], selectedUpdates: Customer[]) => {
    const payload = [...selectedUpdates, ...selectedNew];
    if (payload.length === 0) {
      setCustomerImportModalOpen(false);
      return;
    }
    if (onBatchUpdateCustomers) {
      onBatchUpdateCustomers(payload);
    } else {
      payload.forEach(onSaveCustomer);
    }
    const syncedSuppliersCount = payload.filter((c) => c.isSupplier).length;
    setCustomerImportModalOpen(false);
    setCustomerActionBanner(
      `Đã hoàn tất nhập danh mục khách hàng từ Excel: thêm mới ${selectedNew.length} mã, cập nhật ${selectedUpdates.length} mã` +
        (syncedSuppliersCount > 0
          ? ` (tự động đồng bộ ${syncedSuppliersCount} đơn vị sang Danh mục NCC).`
          : '.')
    );
  };

  // ==========================
  // SUPPLIERS STATE & LOGIC
  // ==========================
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierFilterDuplicateTax, setSupplierFilterDuplicateTax] = useState(false);
  const [supplierFilterCustomerDiff, setSupplierFilterCustomerDiff] = useState(false);
  const [supplierSortField, setSupplierSortField] = useState<'default' | 'code' | 'taxCode'>(
    'default'
  );
  const [supplierSortDirection, setSupplierSortDirection] = useState<'asc' | 'desc'>('asc');

  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [isBatchUpdateSuppliersOpen, setIsBatchUpdateSuppliersOpen] = useState(false);
  const [suppliersToAddCustomer, setSuppliersToAddCustomer] = useState<Supplier[] | null>(null);
  const [syncModalSuppliers, setSyncModalSuppliers] = useState<Supplier[] | null>(null);
  const [syncModalInitialFilter, setSyncModalInitialFilter] = useState<
    'all' | 'diff' | 'matched_same' | 'unmatched' | undefined
  >(undefined);

  const [supplierImportModalOpen, setSupplierImportModalOpen] = useState(false);
  const [supplierImportCheckItems, setSupplierImportCheckItems] = useState<
    CatalogImportCheckItem<Supplier>[]
  >([]);
  const [supplierImportFileName, setSupplierImportFileName] = useState<string>('');

  const supplierComparisonMap = useMemo(() => {
    const map = new Map<string, SupplierCustomerComparison>();
    suppliers.forEach((s) => {
      map.set(s.id, compareSupplierWithCustomers(s, customers));
    });
    return map;
  }, [suppliers, customers]);

  const supplierCustomerDiffCount = useMemo(() => {
    let count = 0;
    suppliers.forEach((s) => {
      if (supplierComparisonMap.get(s.id)?.hasDiff) {
        count += 1;
      }
    });
    return count;
  }, [suppliers, supplierComparisonMap]);

  const duplicateSupplierTaxCodes = useMemo(() => {
    const counts = new Map<string, number>();
    suppliers.forEach((s) => {
      const t = s.taxCode?.trim();
      if (t) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    });
    const dupes = new Set<string>();
    counts.forEach((count, tax) => {
      if (count > 1) dupes.add(tax);
    });
    return dupes;
  }, [suppliers]);

  const duplicateSupplierCount = useMemo(() => {
    return suppliers.filter((s) => s.taxCode && duplicateSupplierTaxCodes.has(s.taxCode.trim()))
      .length;
  }, [suppliers, duplicateSupplierTaxCodes]);

  const filteredSuppliers = useMemo(() => {
    let list = suppliers;
    if (supplierSearch.trim()) {
      const q = supplierSearch.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          (s.softwareCode && s.softwareCode.toLowerCase().includes(q)) ||
          (s.reconciliationName && s.reconciliationName.toLowerCase().includes(q)) ||
          s.taxCode.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q)
      );
    }

    if (supplierFilterDuplicateTax) {
      list = list.filter((s) => s.taxCode && duplicateSupplierTaxCodes.has(s.taxCode.trim()));
    }

    if (supplierFilterCustomerDiff) {
      list = list.filter((s) => supplierComparisonMap.get(s.id)?.hasDiff);
    }

    if (supplierSortField !== 'default') {
      list = [...list].sort((a, b) => {
        let valA = '';
        let valB = '';
        if (supplierSortField === 'code') {
          valA = a.code || '';
          valB = b.code || '';
        } else if (supplierSortField === 'taxCode') {
          valA = a.taxCode || '';
          valB = b.taxCode || '';
        }

        if (!valA && valB) return 1;
        if (valA && !valB) return -1;
        if (!valA && !valB) return 0;

        const cmp = valA.localeCompare(valB, 'vi', { numeric: true, sensitivity: 'base' });
        return supplierSortDirection === 'asc' ? cmp : -cmp;
      });
    }

    return list;
  }, [
    suppliers,
    supplierSearch,
    supplierFilterDuplicateTax,
    supplierFilterCustomerDiff,
    duplicateSupplierTaxCodes,
    supplierComparisonMap,
    supplierSortField,
    supplierSortDirection,
  ]);

  const validSelectedSupplierIds = useMemo(() => {
    const existingIds = new Set(suppliers.map((s) => s.id));
    return selectedSupplierIds.filter((id) => existingIds.has(id));
  }, [selectedSupplierIds, suppliers]);

  const selectedSuppliersList = useMemo(() => {
    const idSet = new Set(validSelectedSupplierIds);
    return suppliers.filter((s) => idSet.has(s.id));
  }, [suppliers, validSelectedSupplierIds]);

  const allFilteredSuppliersSelected = useMemo(() => {
    if (filteredSuppliers.length === 0) return false;
    const idSet = new Set(validSelectedSupplierIds);
    return filteredSuppliers.every((s) => idSet.has(s.id));
  }, [filteredSuppliers, validSelectedSupplierIds]);

  const handleToggleSelectAllSuppliers = () => {
    const filteredIds = filteredSuppliers.map((s) => s.id);
    if (filteredIds.length === 0) return;
    if (allFilteredSuppliersSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedSupplierIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedSupplierIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleToggleSelectSupplier = (supplierId: string) => {
    setSelectedSupplierIds((prev) =>
      prev.includes(supplierId) ? prev.filter((id) => id !== supplierId) : [...prev, supplierId]
    );
  };

  const handleBatchDeleteSelectedSuppliers = async () => {
    if (validSelectedSupplierIds.length === 0) return;
    const ok = await confirm({
      title: 'Xác nhận xóa đơn vị cung cấp đã chọn',
      message: `Bạn có chắc chắn muốn xóa ${validSelectedSupplierIds.length} đơn vị cung cấp đã chọn khỏi danh mục không?`,
      confirmText: `Xóa ${validSelectedSupplierIds.length} ĐVCC`,
      type: 'danger',
    });
    if (!ok) return;

    if (onBatchDeleteSuppliers) {
      onBatchDeleteSuppliers(validSelectedSupplierIds);
    } else {
      validSelectedSupplierIds.forEach((id) => onDeleteSupplier(id));
    }
    setSupplierActionBanner(
      `Đã xóa ${validSelectedSupplierIds.length} đơn vị cung cấp khỏi danh mục.`
    );
    setSelectedSupplierIds([]);
  };

  const handleApplyBatchUpdateSuppliers = (updatedSuppliers: Supplier[]) => {
    if (updatedSuppliers.length === 0) return;
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(updatedSuppliers);
    } else {
      updatedSuppliers.forEach((s) => onSaveSupplier(s));
    }
    setSupplierActionBanner(
      `Đã cập nhật thông tin cho ${updatedSuppliers.length} đơn vị cung cấp.`
    );
    setSelectedSupplierIds([]);
  };

  const handleApplyAddSuppliersToCustomers = (customersToSave: Customer[]) => {
    if (customersToSave.length === 0) return;
    if (onBatchUpdateCustomers) {
      onBatchUpdateCustomers(customersToSave);
    } else {
      customersToSave.forEach((c) => onSaveCustomer(c));
    }
    setSupplierActionBanner(
      `Đã thêm/cập nhật ${customersToSave.length} đơn vị vào Danh sách Khách hàng (Mặc định: Tổ chức, đã tích chọn Là ĐVCC).`
    );
    setSelectedSupplierIds([]);
  };

  const handleApplySyncFromCustomers = (updatedSuppliers: Supplier[]) => {
    if (updatedSuppliers.length === 0) return;
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(updatedSuppliers);
    } else {
      updatedSuppliers.forEach((s) => onSaveSupplier(s));
    }
    setSupplierActionBanner(
      `Đã đồng bộ thông tin cho ${updatedSuppliers.length} đơn vị cung cấp từ Danh sách Khách hàng.`
    );
  };

  const handleSupplierSort = (field: 'code' | 'taxCode') => {
    if (supplierSortField === field) {
      setSupplierSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupplierSortField(field);
      setSupplierSortDirection('asc');
    }
  };

  const handleSupplierExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const rows = await parseExcelFile(file);
      if (!rows || rows.length === 0) {
        await confirm({
          title: 'File Excel trống',
          message: `File "${file.name}" không có dòng dữ liệu nào.`,
          confirmText: 'Đã hiểu',
          cancelText: 'Đóng',
          type: 'warning',
        });
        e.target.value = '';
        return;
      }

      const importedByCode = new Map<string, Supplier>();
      rows.forEach((r: any, idx: number) => {
        const sCode = String(
          r['Mã đơn vị CC'] || r['Mã NCC'] || r['Đơn vị CC'] || `NCC-IMP-${Date.now()}-${idx}`
        )
          .trim()
          .toUpperCase();
        const rawName = String(
          r['Tên đơn vị cung cấp'] || r['Tên NCC'] || r['Tên ĐVCC'] || 'NHÀ CUNG CẤP MỚI'
        ).trim();
        const sName = rawName.toUpperCase();
        const rawShort = String(r['Tên gợi nhớ'] || sName).trim();
        const sShort = rawShort.toUpperCase();
        const sSoftwareCode = String(
          r['Mã Phần Mềm'] || r['Mã phần mềm'] || r['Mã PM'] || ''
        ).trim();
        const sReconciliationName = String(
          r['Tên Đối Chiếu'] || r['Tên đối chiếu'] || ''
        ).trim();
        const sTax = String(r['Mã Số Thuế'] || r['Mã số thuế'] || r['MST'] || '').trim();
        const sPhone = String(r['Số điện thoại'] || r['SĐT'] || '').trim();
        const sAddr = String(r['Địa chỉ'] || '').trim();
        const sNotes = String(r['Ghi chú'] || '').trim();

        importedByCode.set(sCode, {
          id: `sup-imp-${Date.now()}-${idx}`,
          code: sCode,
          name: sName,
          shortName: sShort,
          softwareCode: sSoftwareCode,
          reconciliationName: sReconciliationName,
          taxCode: sTax,
          phone: sPhone,
          address: sAddr,
          notes: sNotes,
          createdAt: new Date().toISOString().slice(0, 10),
        });
      });

      const existingMap = new Map<string, Supplier>();
      suppliers.forEach((s) => existingMap.set(s.code.toUpperCase(), s));

      const checkItems: CatalogImportCheckItem<Supplier>[] = Array.from(
        importedByCode.values()
      ).map((item) => {
        const existing = existingMap.get(item.code.toUpperCase());
        const previewFields = [
          { label: 'Tên gợi nhớ', value: item.shortName || '' },
          { label: 'MST', value: item.taxCode || '' },
          { label: 'SĐT', value: item.phone || '' },
          { label: 'Địa chỉ', value: item.address || '' },
          ...(item.softwareCode ? [{ label: 'Mã PM', value: item.softwareCode }] : []),
          ...(item.reconciliationName ? [{ label: 'Tên ĐC', value: item.reconciliationName }] : []),
        ];

        if (!existing) {
          return {
            code: item.code,
            name: item.name,
            status: 'new',
            diffs: [],
            previewFields,
            incomingItem: item,
          };
        }

        const fieldPairs: Array<{ label: string; oldVal: string; newVal: string }> = [
          {
            label: 'Tên nhà cung cấp',
            oldVal: (existing.name || '').trim(),
            newVal: (item.name || '').trim(),
          },
          {
            label: 'Tên gợi nhớ',
            oldVal: (existing.shortName || '').trim(),
            newVal: (item.shortName || '').trim(),
          },
          {
            label: 'Mã phần mềm',
            oldVal: (existing.softwareCode || '').trim(),
            newVal: (item.softwareCode || '').trim(),
          },
          {
            label: 'Tên đối chiếu',
            oldVal: (existing.reconciliationName || '').trim(),
            newVal: (item.reconciliationName || '').trim(),
          },
          {
            label: 'MST',
            oldVal: (existing.taxCode || '').trim(),
            newVal: (item.taxCode || '').trim(),
          },
          {
            label: 'SĐT',
            oldVal: (existing.phone || '').trim(),
            newVal: (item.phone || '').trim(),
          },
          {
            label: 'Địa chỉ',
            oldVal: (existing.address || '').trim(),
            newVal: (item.address || '').trim(),
          },
          {
            label: 'Ghi chú',
            oldVal: (existing.notes || '').trim(),
            newVal: (item.notes || '').trim(),
          },
        ];

        const diffs: CatalogImportFieldDiff[] = fieldPairs
          .filter((fp) => fp.oldVal !== fp.newVal)
          .map((fp) => ({ label: fp.label, oldValue: fp.oldVal, newValue: fp.newVal }));

        return {
          code: item.code,
          name: item.name,
          status: diffs.length > 0 ? 'changed' : 'unchanged',
          diffs,
          previewFields,
          incomingItem: {
            ...item,
            id: existing.id,
            createdAt: existing.createdAt,
          },
          existingId: existing.id,
        };
      });

      setSupplierImportFileName(file.name);
      setSupplierImportCheckItems(checkItems);
      setSupplierImportModalOpen(true);
      e.target.value = '';
    } catch (err: any) {
      await confirm({
        title: 'Lỗi đọc file Excel',
        message: `Không thể đọc file Excel: ${err?.message || 'Định dạng không hợp lệ'}`,
        confirmText: 'Đã hiểu',
        cancelText: 'Đóng',
        type: 'danger',
      });
      e.target.value = '';
    }
  };

  const handleConfirmSupplierImport = (selectedNew: Supplier[], selectedUpdates: Supplier[]) => {
    const payload = [...selectedUpdates, ...selectedNew];
    if (payload.length === 0) {
      setSupplierImportModalOpen(false);
      return;
    }
    if (onBatchUpdateSuppliers) {
      onBatchUpdateSuppliers(payload);
    } else {
      payload.forEach(onSaveSupplier);
    }
    setSupplierImportModalOpen(false);
    setSupplierActionBanner(
      `Đã hoàn tất nhập danh mục nhà cung cấp từ Excel: thêm mới ${selectedNew.length} mã, cập nhật ${selectedUpdates.length} mã!`
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Card */}
      <div
        className={
          isEnterprise
            ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-[#E2E8F0]'
            : 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs'
        }
      >
        <div>
          <div className="flex items-center gap-2">
            {!isEnterprise && <Building2 className="w-6 h-6 text-violet-600" />}
            <h1
              className={
                isEnterprise
                  ? 'text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight'
                  : 'text-xl sm:text-2xl font-black text-slate-900 tracking-tight'
              }
            >
              Danh mục Khách hàng / NCC
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Quản lý tập trung thông tin khách hàng và đơn vị cung cấp; tự động đồng bộ sang NCC khi tích chọn "Là Đơn Vị Cung Cấp"
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (activeSubTab === 'customers') {
              setEditingCustomer(null);
              setIsCustomerModalOpen(true);
            } else {
              setEditingSupplier(null);
              setIsSupplierModalOpen(true);
            }
          }}
          className={
            isEnterprise
              ? 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066CC] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer shrink-0 shadow-2xs'
              : activeSubTab === 'customers'
              ? 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-sm shadow-lg shadow-violet-500/20 transition-all cursor-pointer shrink-0'
              : 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-bold text-sm shadow-lg shadow-amber-500/20 transition-all cursor-pointer shrink-0'
          }
        >
          <Plus className="w-4 h-4" />
          <span>
            {activeSubTab === 'customers' ? 'Thêm mới Khách hàng' : 'Thêm mới Đơn vị CC'}
          </span>
        </button>
      </div>

      {/* Sub-tabs Navigation */}
      <div
        className={
          isEnterprise
            ? 'bg-white rounded-xl border border-[#E2E8F0] p-3 sm:p-4'
            : 'flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs'
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('customers')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'customers'
                ? 'bg-[#7C3AED] text-white border-2 border-[#6D28D9] font-bold shadow-xs'
                : 'bg-violet-50/70 hover:bg-violet-100/80 text-violet-800 border border-violet-300 font-semibold'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Danh mục khách hàng</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                activeSubTab === 'customers'
                  ? 'bg-white/20 text-white'
                  : 'bg-violet-200/70 text-violet-900'
              }`}
            >
              {customers.length}
            </span>
          </button>

          {!isSalesperson && (
            <button
              type="button"
              onClick={() => setActiveSubTab('suppliers')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeSubTab === 'suppliers'
                  ? 'bg-[#D97706] text-white border-2 border-[#B45309] font-bold shadow-xs'
                  : 'bg-amber-50/70 hover:bg-amber-100/80 text-amber-900 border border-amber-300 font-semibold'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Danh mục Đơn vị cung cấp</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                  activeSubTab === 'suppliers'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-200/80 text-amber-950'
                }`}
              >
                {suppliers.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* CUSTOMERS TAB */}
      {activeSubTab === 'customers' ? (
        <div className="space-y-4">
          <div
            className={
              isEnterprise
                ? 'flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-xl border border-[#E2E8F0]'
                : 'flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs'
            }
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-80">
                <input
                  type="text"
                  placeholder="Tìm khách hàng (Tên, Mã, MST, CCCD, SĐT)..."
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  className={
                    isEnterprise
                      ? 'w-full pl-9 pr-4 py-2 border border-[#E2E8F0] rounded-lg text-xs sm:text-sm focus:outline-hidden focus:border-[#0F172A]'
                      : 'w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-blue-500'
                  }
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>

              {/* Duplicate Tax Filter Toggle */}
              <button
                type="button"
                onClick={() => setCustomerFilterDuplicateTax(!customerFilterDuplicateTax)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-all cursor-pointer border ${
                  isEnterprise ? 'rounded-lg' : 'rounded-xl font-bold'
                } ${
                  customerFilterDuplicateTax
                    ? 'bg-rose-100 text-rose-800 border-rose-300 ring-2 ring-rose-400 shadow-xs'
                    : duplicateTaxCodes.size > 0
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                    : 'bg-[#F8FAFC] hover:bg-[#F1F5F9] text-slate-600 border-[#E2E8F0]'
                }`}
                title="Lọc danh sách các khách hàng có mã số thuế bị trùng nhau"
              >
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${
                    customerFilterDuplicateTax || duplicateTaxCodes.size > 0
                      ? 'text-rose-600'
                      : 'text-slate-400'
                  }`}
                />
                <span>Lọc trùng MST</span>
                {duplicateTaxCodes.size > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      customerFilterDuplicateTax
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-200 text-rose-800'
                    }`}
                  >
                    {duplicateCustomerCount} KH
                  </span>
                )}
              </button>

              {/* Sort selector */}
              <div
                className={`inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 text-xs text-slate-700 ${
                  isEnterprise ? 'rounded-lg' : 'rounded-xl'
                }`}
              >
                <span className="text-slate-500 font-medium whitespace-nowrap">Sắp xếp:</span>
                <select
                  value={customerSortField}
                  onChange={(e) => setCustomerSortField(e.target.value as any)}
                  className="bg-transparent font-semibold text-slate-800 focus:outline-hidden cursor-pointer"
                >
                  <option value="default">Mặc định</option>
                  <option value="code">Mã khách hàng</option>
                  <option value="taxCode">Mã số thuế</option>
                  <option value="type">Loại khách hàng</option>
                  <option value="isSupplier">Là Đơn Vị Cung Cấp</option>
                </select>
                {customerSortField !== 'default' && (
                  <button
                    type="button"
                    onClick={() => setCustomerSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    className="p-1 hover:bg-slate-200 rounded text-[#0F172A] font-bold cursor-pointer transition-colors"
                    title={
                      customerSortDirection === 'asc'
                        ? 'Đang tăng dần. Bấm chuyển giảm dần'
                        : 'Đang giảm dần. Bấm chuyển tăng dần'
                    }
                  >
                    {customerSortDirection === 'asc' ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↑</span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↓</span>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadCustomerTemplate}
                className={`flex items-center gap-1.5 px-3 py-2 font-medium text-xs transition-colors cursor-pointer ${
                  isEnterprise
                    ? 'rounded-lg bg-white hover:bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0]'
                    : 'rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold'
                }`}
                title="Tải file mẫu Excel nhập danh mục khách hàng"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" />
                <span>Mẫu Excel</span>
              </button>

              <button
                type="button"
                onClick={() => exportCustomersToExcel(customers)}
                className={`flex items-center gap-1.5 px-3 py-2 font-semibold text-xs transition-colors cursor-pointer ${
                  isEnterprise
                    ? 'rounded-lg bg-[#059669] hover:bg-[#047857] text-white'
                    : 'rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                }`}
                title="Xuất danh sách khách hàng ra Excel"
              >
                <FileSpreadsheet
                  className={`w-3.5 h-3.5 ${isEnterprise ? 'text-white' : 'text-emerald-600'}`}
                />
                <span>Xuất Excel</span>
              </button>

              <label
                className={`flex items-center gap-1.5 px-3 py-2 font-medium text-xs transition-colors cursor-pointer ${
                  isEnterprise
                    ? 'rounded-lg bg-white hover:bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0]'
                    : 'rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold'
                }`}
              >
                <Upload
                  className={`w-3.5 h-3.5 ${isEnterprise ? 'text-[#64748B]' : 'text-indigo-600'}`}
                />
                <span>Nhập Excel</span>
                <input
                  type="file"
                  accept={EXCEL_IMPORT_ACCEPT}
                  onChange={handleCustomerExcelImport}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  setEditingCustomer(null);
                  setIsCustomerModalOpen(true);
                }}
                className={`flex items-center gap-1.5 px-4 py-2 text-white font-semibold text-xs sm:text-sm cursor-pointer ${
                  isEnterprise
                    ? 'rounded-lg bg-[#0F172A] hover:bg-[#1E293B]'
                    : 'rounded-xl bg-blue-600 hover:bg-blue-700 shadow-sm'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Thêm mới</span>
              </button>
            </div>
          </div>

          {/* CUSTOMER ACTION SUCCESS BANNER */}
          {customerActionBanner && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-medium">{customerActionBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setCustomerActionBanner(null)}
                className="p-1 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* DUPLICATE TAX CODE ALERT BANNER */}
          {duplicateTaxCodes.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cảnh báo trùng mã số thuế:</strong> Phát hiện{' '}
                  <strong>{duplicateTaxCodes.size}</strong> mã số thuế bị trùng giữa{' '}
                  <strong>{duplicateCustomerCount}</strong> khách hàng trong danh mục (các mục được
                  bôi đỏ nổi bật bên dưới).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCustomerFilterDuplicateTax(!customerFilterDuplicateTax)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {customerFilterDuplicateTax
                  ? 'Xem toàn bộ khách hàng'
                  : 'Lọc chỉ xem KH trùng MST'}
              </button>
            </div>
          )}

          <div
            className={
              isEnterprise
                ? 'bg-white rounded-xl border border-[#E2E8F0] overflow-hidden'
                : 'bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden'
            }
          >
            <div className="overflow-x-auto overflow-y-auto max-h-[68vh] table-scrollbar">
              <table className="w-full text-xs sm:text-sm text-left border-collapse">
                <thead
                  className={
                    isEnterprise
                      ? 'sticky top-0 z-20 bg-[#F8FAFC] text-[#475569] font-semibold text-xs border-b border-[#E2E8F0]'
                      : 'sticky top-0 z-20 bg-slate-100 text-slate-700 uppercase font-bold text-[11px] sm:text-xs shadow-xs border-b border-slate-200'
                  }
                >
                  <tr>
                    <th className="p-3 w-10 text-left">STT</th>
                    <th
                      onClick={() => handleCustomerSort('code')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã khách hàng"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã KH</span>
                        {customerSortField === 'code' ? (
                          customerSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Tên khách hàng</th>
                    <th className="p-3 text-left">Tên gợi nhớ</th>
                    <th className="p-3 text-left">Mã Phần Mềm</th>
                    <th className="p-3 text-left">Tên Đối Chiếu</th>
                    <th
                      onClick={() => handleCustomerSort('taxCode')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã số thuế"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã số thuế</span>
                        {customerSortField === 'taxCode' ? (
                          customerSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Số CCCD</th>
                    <th className="p-3 text-left">Điện thoại</th>
                    <th className="p-3 text-left">Địa chỉ</th>
                    <th
                      onClick={() => handleCustomerSort('type')}
                      className="p-3 text-center cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Loại khách hàng (Tổ chức / Cá nhân)"
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <span>Loại KH</span>
                        {customerSortField === 'type' ? (
                          customerSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleCustomerSort('isSupplier')}
                      className="p-3 text-center cursor-pointer select-none hover:bg-slate-200 transition-colors group whitespace-nowrap"
                      title="Tích chọn để tự động thêm và đồng bộ sang Danh mục Nhà cung cấp"
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <span>Là ĐVCC</span>
                        {customerSortField === 'isSupplier' ? (
                          customerSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-teal-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-10 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Users className="w-8 h-8 text-slate-300" />
                          <p className="font-semibold text-slate-600">
                            {customerFilterDuplicateTax
                              ? 'Không tìm thấy khách hàng nào trùng mã số thuế.'
                              : 'Không tìm thấy khách hàng nào phù hợp.'}
                          </p>
                          {customerFilterDuplicateTax && (
                            <button
                              type="button"
                              onClick={() => setCustomerFilterDuplicateTax(false)}
                              className="text-xs text-blue-600 hover:text-blue-800 underline font-semibold mt-1 cursor-pointer"
                            >
                              Bỏ lọc trùng MST và hiển thị tất cả khách hàng
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((cust, idx) => {
                      const isDupTax =
                        cust.taxCode && duplicateTaxCodes.has(cust.taxCode.trim());
                      return (
                        <tr
                          key={cust.id}
                          className={`transition-colors ${
                            isDupTax
                              ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                          <td className="p-3 font-mono font-bold text-blue-700">{cust.code}</td>
                          <td className="p-3 font-semibold text-slate-900">{cust.name}</td>
                          <td className="p-3 text-slate-600">{cust.shortName}</td>
                          <td className="p-3 font-mono text-indigo-700">
                            {cust.softwareCode || '—'}
                          </td>
                          <td className="p-3 text-slate-700">{cust.reconciliationName || '—'}</td>
                          <td className="p-3">
                            {isDupTax ? (
                              <span className="inline-flex items-center gap-1 font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>{cust.taxCode}</span>
                                <span className="text-[10px] text-rose-800 font-semibold">
                                  (Trùng MST)
                                </span>
                              </span>
                            ) : (
                              <span className="font-mono text-slate-700">
                                {cust.taxCode || '—'}
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-700">{cust.idCard || '—'}</td>
                          <td className="p-3 text-slate-700">{cust.phone || '—'}</td>
                          <td className="p-3 text-slate-600">{cust.address || '—'}</td>
                          <td className="p-3 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                cust.type === 'organization'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {cust.type === 'organization' ? 'Tổ chức' : 'Cá nhân'}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <label
                              className="inline-flex items-center justify-center cursor-pointer"
                              title={
                                cust.isSupplier
                                  ? 'Đang là Đơn vị cung cấp (tự động đồng bộ sang Danh mục NCC)'
                                  : 'Tích chọn để tự động thêm và đồng bộ sang Danh mục NCC'
                              }
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(cust.isSupplier)}
                                onChange={(e) =>
                                  handleToggleCustomerIsSupplier(cust, e.target.checked)
                                }
                                className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                                aria-label={`Là Đơn Vị Cung Cấp cho ${cust.name}`}
                              />
                            </label>
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCustomer(cust);
                                  setIsCustomerModalOpen(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                title="Sửa khách hàng"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: 'Xác nhận xóa khách hàng',
                                    message: `Bạn có chắc muốn xóa khách hàng "${cust.name}" (Mã: ${cust.code})?`,
                                    confirmText: 'Xóa khách hàng',
                                    type: 'danger',
                                  });
                                  if (ok) {
                                    onDeleteCustomer(cust.id);
                                  }
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="Xóa khách hàng"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* SUPPLIERS TAB */
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  placeholder="Tìm NCC (Mã, Tên, MST, SĐT)..."
                  value={supplierSearch}
                  onChange={(e) => setSupplierSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-teal-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              </div>

              {/* Duplicate Tax Filter Toggle */}
              <button
                type="button"
                onClick={() => setSupplierFilterDuplicateTax(!supplierFilterDuplicateTax)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  supplierFilterDuplicateTax
                    ? 'bg-rose-100 text-rose-800 border-rose-300 ring-2 ring-rose-400 shadow-xs'
                    : duplicateSupplierTaxCodes.size > 0
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
                title="Lọc danh sách các nhà cung cấp có mã số thuế bị trùng nhau"
              >
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${
                    supplierFilterDuplicateTax || duplicateSupplierTaxCodes.size > 0
                      ? 'text-rose-600'
                      : 'text-slate-400'
                  }`}
                />
                <span>Lọc trùng MST</span>
                {duplicateSupplierTaxCodes.size > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      supplierFilterDuplicateTax
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-200 text-rose-800'
                    }`}
                  >
                    {duplicateSupplierCount} NCC
                  </span>
                )}
              </button>

              {/* Customer Mismatch Filter Toggle (Yellow Warning) */}
              <button
                type="button"
                onClick={() => setSupplierFilterCustomerDiff(!supplierFilterCustomerDiff)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  supplierFilterCustomerDiff
                    ? 'bg-amber-100 text-amber-900 border-amber-400 ring-2 ring-amber-400 shadow-xs'
                    : supplierCustomerDiffCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
                title="Lọc các đơn vị cung cấp có thông tin khác với Danh sách Khách hàng (cảnh báo vàng)"
              >
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${
                    supplierFilterCustomerDiff || supplierCustomerDiffCount > 0
                      ? 'text-amber-600'
                      : 'text-slate-400'
                  }`}
                />
                <span>Lệch DS KH</span>
                {supplierCustomerDiffCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      supplierFilterCustomerDiff
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-200 text-amber-900'
                    }`}
                  >
                    {supplierCustomerDiffCount} ĐVCC
                  </span>
                )}
              </button>

              {/* Sort selector */}
              <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700">
                <span className="text-slate-500 font-medium whitespace-nowrap">Sắp xếp:</span>
                <select
                  value={supplierSortField}
                  onChange={(e) => setSupplierSortField(e.target.value as any)}
                  className="bg-transparent font-semibold text-slate-800 focus:outline-hidden cursor-pointer"
                >
                  <option value="default">Mặc định</option>
                  <option value="code">Mã đơn vị CC</option>
                  <option value="taxCode">Mã số thuế</option>
                </select>
                {supplierSortField !== 'default' && (
                  <button
                    type="button"
                    onClick={() => setSupplierSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    className="p-1 hover:bg-slate-200 rounded text-teal-700 font-bold cursor-pointer transition-colors"
                    title={
                      supplierSortDirection === 'asc'
                        ? 'Đang tăng dần (A-Z). Bấm chuyển giảm dần (Z-A)'
                        : 'Đang giảm dần (Z-A). Bấm chuyển tăng dần (A-Z)'
                    }
                  >
                    {supplierSortDirection === 'asc' ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↑ A-Z</span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">↓ Z-A</span>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSyncModalInitialFilter(supplierCustomerDiffCount > 0 ? 'diff' : 'all');
                  setSyncModalSuppliers(suppliers);
                }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-xs transition-colors cursor-pointer border ${
                  supplierCustomerDiffCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                }`}
                title="Đối chiếu & đồng bộ thông tin Đơn vị cung cấp từ Danh sách Khách hàng qua Mã và MST"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    supplierCustomerDiffCount > 0 ? 'text-amber-600' : 'text-indigo-600'
                  }`}
                />
                <span>Đồng bộ / Kiểm tra từ DS KH</span>
                {supplierCustomerDiffCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                    {supplierCustomerDiffCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={downloadSupplierTemplate}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                title="Tải file mẫu Excel nhập danh mục nhà cung cấp"
              >
                <Download className="w-4 h-4 text-slate-600" />
                <span>Mẫu Excel</span>
              </button>

              <button
                type="button"
                onClick={() => exportSuppliersToExcel(suppliers)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-xs transition-colors cursor-pointer"
                title="Xuất danh sách nhà cung cấp ra Excel"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Xuất Excel</span>
              </button>

              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-semibold text-xs transition-colors cursor-pointer">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>Nhập Excel</span>
                <input
                  type="file"
                  accept={EXCEL_IMPORT_ACCEPT}
                  onChange={handleSupplierExcelImport}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  setEditingSupplier(null);
                  setIsSupplierModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs sm:text-sm shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm mới</span>
              </button>
            </div>
          </div>

          {/* ACTION SUCCESS BANNER */}
          {supplierActionBanner && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-medium">{supplierActionBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setSupplierActionBanner(null)}
                className="p-1 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* DUPLICATE TAX CODE ALERT BANNER */}
          {duplicateSupplierTaxCodes.size > 0 && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cảnh báo trùng mã số thuế:</strong> Phát hiện{' '}
                  <strong>{duplicateSupplierTaxCodes.size}</strong> mã số thuế bị trùng giữa{' '}
                  <strong>{duplicateSupplierCount}</strong> nhà cung cấp (các dòng được bôi đỏ nổi
                  bật bên dưới).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSupplierFilterDuplicateTax(!supplierFilterDuplicateTax)}
                className="shrink-0 px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                {supplierFilterDuplicateTax
                  ? 'Xem toàn bộ đơn vị CC'
                  : 'Lọc chỉ xem NCC trùng MST'}
              </button>
            </div>
          )}

          {/* CUSTOMER MISMATCH YELLOW ALERT BANNER */}
          {supplierCustomerDiffCount > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Cảnh báo lệch thông tin với Danh sách Khách hàng:</strong> Phát hiện{' '}
                  <strong>{supplierCustomerDiffCount}</strong> đơn vị cung cấp có thông tin khác
                  với bản ghi tương ứng trong Danh sách Khách hàng (đối chiếu qua Mã hoặc MST — các
                  dòng được cảnh báo vàng bên dưới).
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setSupplierFilterCustomerDiff(!supplierFilterCustomerDiff)}
                  className="px-3 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-400 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                >
                  {supplierFilterCustomerDiff ? 'Xem tất cả ĐVCC' : 'Lọc ĐVCC lệch DS KH'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncModalInitialFilter('diff');
                    setSyncModalSuppliers(suppliers);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Kiểm tra & Đồng bộ ngay
                </button>
              </div>
            </div>
          )}

          {/* MULTI-SELECT SUPPLIER BATCH ACTION BAR */}
          {validSelectedSupplierIds.length > 0 && (
            <div className="p-3 bg-teal-50/90 border border-teal-300 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-teal-950">
                <CheckSquare className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  Đã chọn <strong>{validSelectedSupplierIds.length}</strong> đơn vị cung cấp
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSupplierIds([])}
                  className="text-xs text-teal-700 hover:text-teal-900 underline font-medium cursor-pointer ml-1"
                >
                  Bỏ chọn
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsBatchUpdateSuppliersOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5" />
                  Cập nhật thông tin ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={() => setSuppliersToAddCustomer(selectedSuppliersList)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  title="Thêm các đơn vị cung cấp đã chọn vào Danh sách Khách hàng (mặc định: Tổ chức)"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Thêm sang DS Khách hàng ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSyncModalInitialFilter('all');
                    setSyncModalSuppliers(selectedSuppliersList);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Đồng bộ từ DS KH ({validSelectedSupplierIds.length})
                </button>

                <button
                  type="button"
                  onClick={handleBatchDeleteSelectedSuppliers}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa ĐVCC ({validSelectedSupplierIds.length})
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto overflow-y-auto max-h-[68vh] table-scrollbar">
              <table className="w-full text-xs sm:text-sm text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-100 text-slate-700 uppercase font-bold text-[11px] sm:text-xs shadow-xs border-b border-slate-200">
                  <tr>
                    <th className="p-3 w-10 text-center">
                      <button
                        type="button"
                        onClick={handleToggleSelectAllSuppliers}
                        className="p-0.5 text-slate-600 hover:text-teal-700 cursor-pointer inline-flex items-center justify-center"
                        title={
                          allFilteredSuppliersSelected
                            ? 'Bỏ chọn tất cả đang lọc'
                            : 'Chọn tất cả đang lọc'
                        }
                      >
                        {allFilteredSuppliersSelected ? (
                          <CheckSquare className="w-4 h-4 text-teal-600" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="p-3 w-10 text-left">STT</th>
                    <th
                      onClick={() => handleSupplierSort('code')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã đơn vị cung cấp"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã đơn vị CC</span>
                        {supplierSortField === 'code' ? (
                          supplierSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-teal-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Tên đơn vị cung cấp</th>
                    <th className="p-3 text-left">Tên gợi nhớ</th>
                    <th className="p-3 text-left">Mã Phần Mềm</th>
                    <th className="p-3 text-left">Tên Đối Chiếu</th>
                    <th
                      onClick={() => handleSupplierSort('taxCode')}
                      className="p-3 text-left cursor-pointer select-none hover:bg-slate-200 transition-colors group"
                      title="Bấm để sắp xếp theo Mã số thuế"
                    >
                      <div className="inline-flex items-center gap-1">
                        <span>Mã Số Thuế</span>
                        {supplierSortField === 'taxCode' ? (
                          supplierSortDirection === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 text-teal-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-left">Số điện thoại</th>
                    <th className="p-3 text-left">Địa chỉ</th>
                    <th className="p-3 text-left">Ghi chú</th>
                    <th className="p-3 text-left">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuppliers.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="p-10 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Building2 className="w-8 h-8 text-slate-300" />
                          <p className="font-semibold text-slate-600">
                            {supplierFilterDuplicateTax
                              ? 'Không tìm thấy nhà cung cấp nào trùng mã số thuế.'
                              : supplierFilterCustomerDiff
                              ? 'Không có đơn vị cung cấp nào lệch thông tin với Danh sách Khách hàng.'
                              : 'Không tìm thấy nhà cung cấp nào phù hợp.'}
                          </p>
                          {(supplierFilterDuplicateTax || supplierFilterCustomerDiff) && (
                            <button
                              type="button"
                              onClick={() => {
                                setSupplierFilterDuplicateTax(false);
                                setSupplierFilterCustomerDiff(false);
                              }}
                              className="text-xs text-teal-600 hover:text-teal-800 underline font-semibold mt-1 cursor-pointer"
                            >
                              Bỏ bộ lọc và hiển thị tất cả nhà cung cấp
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredSuppliers.map((sup, idx) => {
                      const isDupTax = Boolean(
                        sup.taxCode && duplicateSupplierTaxCodes.has(sup.taxCode.trim())
                      );
                      const comp = supplierComparisonMap.get(sup.id);
                      const hasCustomerDiff = Boolean(comp?.hasDiff);
                      const isSelected = validSelectedSupplierIds.includes(sup.id);

                      const diffTooltip =
                        hasCustomerDiff && comp
                          ? `Thông tin khác với KH "${comp.matchedCustomer?.code} - ${comp.matchedCustomer?.name}" (${comp.matchLabel}):\n` +
                            comp.diffs
                              .map(
                                (d) =>
                                  `• ${d.label}: ĐVCC "${d.supplierValue || 'Trống'}" ≠ KH "${
                                    d.customerValue || 'Trống'
                                  }"`
                              )
                              .join('\n')
                          : '';

                      return (
                        <tr
                          key={sup.id}
                          className={`transition-colors ${
                            isDupTax
                              ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                              : hasCustomerDiff
                              ? 'bg-amber-50/75 hover:bg-amber-100/75 border-l-4 border-l-amber-500'
                              : isSelected
                              ? 'bg-teal-50/60 hover:bg-teal-50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectSupplier(sup.id)}
                              className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                              aria-label={`Chọn ${sup.name}`}
                            />
                          </td>
                          <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                          <td className="p-3 font-mono font-bold text-teal-800">{sup.code}</td>
                          <td className="p-3 font-semibold text-slate-900">
                            <div>{sup.name}</div>
                            {hasCustomerDiff && comp && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSyncModalInitialFilter('diff');
                                  setSyncModalSuppliers([sup]);
                                }}
                                title={diffTooltip}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer transition-colors"
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>Lệch DS KH ({comp.diffs.length} trường)</span>
                              </button>
                            )}
                          </td>
                          <td className="p-3 text-slate-600">{sup.shortName}</td>
                          <td className="p-3 font-mono text-indigo-700">
                            {sup.softwareCode || '—'}
                          </td>
                          <td className="p-3 text-slate-700">{sup.reconciliationName || '—'}</td>
                          <td className="p-3">
                            {isDupTax ? (
                              <span className="inline-flex items-center gap-1 font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>{sup.taxCode}</span>
                                <span className="text-[10px] text-rose-800 font-semibold">
                                  (Trùng MST)
                                </span>
                              </span>
                            ) : (
                              <span className="font-mono text-slate-700">
                                {sup.taxCode || '—'}
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-slate-700">{sup.phone || '—'}</td>
                          <td className="p-3 text-slate-600">{sup.address || '—'}</td>
                          <td className="p-3 text-slate-500 text-xs">{sup.notes || '—'}</td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSuppliersToAddCustomer([sup])}
                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                title="Thêm sang Danh sách Khách hàng (Mặc định: Tổ chức)"
                              >
                                <UserPlus className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSupplier(sup);
                                  setIsSupplierModalOpen(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-teal-600 hover:bg-teal-50 rounded-lg cursor-pointer"
                                title="Sửa NCC"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: 'Xác nhận xóa nhà cung cấp',
                                    message: `Bạn có chắc muốn xóa nhà cung cấp "${sup.name}" (Mã: ${sup.code})?`,
                                    confirmText: 'Xóa NCC',
                                    type: 'danger',
                                  });
                                  if (ok) {
                                    onDeleteSupplier(sup.id);
                                  }
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="Xóa NCC"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      {isCustomerModalOpen && (
        <CustomerModal
          isOpen={isCustomerModalOpen}
          onClose={() => setIsCustomerModalOpen(false)}
          onSave={handleSaveCustomerWithBanner}
          initialCustomer={editingCustomer}
          existingCustomersCount={customers.length}
          existingCustomers={customers}
        />
      )}

      {customerImportModalOpen && (
        <CatalogExcelImportModal
          isOpen={customerImportModalOpen}
          entityTitle="Khách hàng"
          fileName={customerImportFileName}
          items={customerImportCheckItems}
          onConfirm={handleConfirmCustomerImport}
          onCancel={() => setCustomerImportModalOpen(false)}
        />
      )}

      {isSupplierModalOpen && (
        <SupplierModal
          isOpen={isSupplierModalOpen}
          onClose={() => setIsSupplierModalOpen(false)}
          onSave={onSaveSupplier}
          initialSupplier={editingSupplier}
          existingCount={suppliers.length}
          existingSuppliers={suppliers}
        />
      )}

      {supplierImportModalOpen && (
        <CatalogExcelImportModal
          isOpen={supplierImportModalOpen}
          entityTitle="Nhà cung cấp"
          fileName={supplierImportFileName}
          items={supplierImportCheckItems}
          onConfirm={handleConfirmSupplierImport}
          onCancel={() => setSupplierImportModalOpen(false)}
        />
      )}

      {isBatchUpdateSuppliersOpen && (
        <BatchUpdateSuppliersModal
          isOpen={isBatchUpdateSuppliersOpen}
          suppliers={selectedSuppliersList}
          onClose={() => setIsBatchUpdateSuppliersOpen(false)}
          onApply={handleApplyBatchUpdateSuppliers}
        />
      )}

      {suppliersToAddCustomer && (
        <AddSuppliersToCustomersModal
          isOpen={Boolean(suppliersToAddCustomer)}
          suppliers={suppliersToAddCustomer}
          existingCustomers={customers}
          onClose={() => setSuppliersToAddCustomer(null)}
          onApply={handleApplyAddSuppliersToCustomers}
        />
      )}

      {syncModalSuppliers && (
        <SupplierCustomerSyncModal
          isOpen={Boolean(syncModalSuppliers)}
          suppliers={syncModalSuppliers}
          customers={customers}
          initialFilter={syncModalInitialFilter}
          onClose={() => setSyncModalSuppliers(null)}
          onApplySync={handleApplySyncFromCustomers}
        />
      )}
    </div>
  );
};
