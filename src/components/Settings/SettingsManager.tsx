import React, { useState, useEffect } from 'react';
import { AppData, AppSettings, AppUser, InitialSheetLoadStatus, Order, OrderCodeRule, OrderCodePatternType, SalesInvoicePrintSettings, UiTheme } from '../../types';
import { loadDataFromGoogleSheets, getAccessToken, googleSignIn } from '../../services/googleDriveSheets';
import { pingAppsScriptUrl } from '../../services/deltaSyncTransport';
import { GOOGLE_APPS_SCRIPT_CODE_GS } from '../../services/appsScriptTemplate';
import { syncQueue, mergeAppDataWithServer } from '../../services/syncEngine';
import { DEFAULT_ORDER_CODE_RULES, formatOrderCode, getLocalTodayYMD } from '../../services/orderCodeService';
import { formatDate } from '../../utils/formatters';
import { formatPriceVarianceWindowLabel, getNormalizedPriceVarianceConfig } from '../../services/priceVarianceService';
import {
  VIETNAM_BANKS,
  DEFAULT_SALES_INVOICE_PRINT_SETTINGS,
  getEffectivePrintSettings,
  inferBankBinFromName,
  buildOrderQrDescriptor,
  generateQrDataUrl,
} from '../../utils/qrPrintUtils';
import { useConfirm } from '../../context/ConfirmContext';
import {
  Settings,
  Building,
  Hash,
  Cloud,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  Database,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Edit,
  Check,
  Star,
  Tags,
  ArrowUpDown,
  X,
  Lock,
  Unlock,
  Printer,
  QrCode,
  CheckSquare,
  Palette,
  LayoutDashboard,
  FileSpreadsheet,
  Download,
  TrendingUp,
  Calendar,
  Copy,
  Code2,
} from 'lucide-react';

interface SettingsManagerProps {
  data: AppData;
  currentUser?: AppUser | null;
  onUpdateSettings: (settings: AppSettings) => void;
  onRestoreFromSheets: (restoredData: AppData) => void;
  onResetEmptyData: () => void;
  onResetSampleData: () => void;
  onResequenceOrders?: () => void;
  onOpenSyncModal?: (mode: 'push' | 'pull') => void;
  onOpenSwitchDatabaseModal?: () => void;
  autoSyncEnabled?: boolean;
  onToggleAutoSync?: (enabled: boolean) => void;
  isAutoSyncing?: boolean;
  isPushBlocked?: boolean;
  initialSheetLoadStatus?: InitialSheetLoadStatus;
  initialSheetLoadMessage?: string | null;
  onRetryInitialPull?: () => void;
}

export const SettingsManager: React.FC<SettingsManagerProps> = ({
  data,
  currentUser,
  onUpdateSettings,
  onRestoreFromSheets,
  onResetEmptyData,
  onResetSampleData,
  onResequenceOrders,
  onOpenSyncModal,
  onOpenSwitchDatabaseModal,
  autoSyncEnabled = true,
  onToggleAutoSync,
  isAutoSyncing = false,
  isPushBlocked = false,
  initialSheetLoadStatus = 'idle',
  initialSheetLoadMessage,
  onRetryInitialPull,
}) => {
  const confirm = useConfirm();
  const isAdmin = currentUser?.role === 'admin';
  const [form, setForm] = useState<AppSettings>({ ...data.settings });
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccessMsg, setSyncSuccessMsg] = useState<string | null>(null);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);
  const [sheetsWebUrl, setSheetsWebUrl] = useState<string | null>(
    data.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit` : null
  );
  const [isTestingAppsScript, setIsTestingAppsScript] = useState(false);
  const [appsScriptTestResult, setAppsScriptTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isCodeModalOpen, setIsCodeModalOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Order Code Rules state
  const [rules, setRules] = useState<OrderCodeRule[]>(() => {
    return data.settings.orderCodeRules && data.settings.orderCodeRules.length > 0
      ? data.settings.orderCodeRules
      : DEFAULT_ORDER_CODE_RULES;
  });
  const [defaultRuleId, setDefaultRuleId] = useState<string>(() => {
    return data.settings.defaultOrderCodeRuleId || 'rule-dh';
  });

  // Modal for Add / Edit Rule
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<OrderCodeRule | null>(null);

  // Rule Form fields
  const [ruleName, setRuleName] = useState('');
  const [rulePatternType, setRulePatternType] = useState<OrderCodePatternType>('prefix_only');
  const [rulePrefix, setRulePrefix] = useState('DH');
  const [ruleSeparator, setRuleSeparator] = useState('-');
  const [ruleDateFormat, setRuleDateFormat] = useState<'YYYYMMDD' | 'YYMMDD' | 'DDMMYYYY' | 'YYYY-MM-DD'>('YYYYMMDD');
  const [ruleMinDigits, setRuleMinDigits] = useState(1);
  const [ruleIsDefault, setRuleIsDefault] = useState(false);
  const [ruleIsLocked, setRuleIsLocked] = useState(false);

  const [showConfirmResetEmpty, setShowConfirmResetEmpty] = useState(false);
  const [showConfirmResetSample, setShowConfirmResetSample] = useState(false);

  // Sync form when switching databases or restoring from Google Sheets
  useEffect(() => {
    setForm({ ...data.settings });
    if (data.settings.orderCodeRules && data.settings.orderCodeRules.length > 0) {
      setRules(data.settings.orderCodeRules);
    }
    if (data.settings.defaultOrderCodeRuleId) {
      setDefaultRuleId(data.settings.defaultOrderCodeRuleId);
    }
    setSheetsWebUrl(
      data.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit` : null
    );
  }, [data.databaseId, data.spreadsheetId, data.settings]);

  const printCfg = getEffectivePrintSettings(form);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string>('');
  const [previewQrSubLabel, setPreviewQrSubLabel] = useState<string>('');

  const updatePrintCfg = (patch: Partial<SalesInvoicePrintSettings>) => {
    setForm((prev) => ({
      ...prev,
      salesInvoicePrint: {
        ...getEffectivePrintSettings(prev),
        ...patch,
      },
    }));
  };

  useEffect(() => {
    let cancelled = false;
    const cfg = getEffectivePrintSettings(form);
    if (!cfg.showQrCode) {
      setPreviewQrDataUrl('');
      setPreviewQrSubLabel('');
      return;
    }

    const sampleOrder: Order = {
      id: 'sample-preview',
      orderCode: 'DH-001',
      orderDate: new Date().toISOString().slice(0, 10),
      customerId: 'c-sample',
      customerCode: 'KH001',
      customerName: 'Khách hàng mẫu',
      customerTaxCode: '',
      customerIdCard: '',
      customerAddress: '',
      items: [],
      itemDiscountTotal: 0,
      orderDiscount: 0,
      orderDiscountPercent: 0,
      totalPreTax: 1136364,
      totalVat: 113636,
      totalAmount: 1250000,
      paymentMethod: 'transfer',
      paidAmount: 0,
      debtAmount: 1250000,
      deliveryStatus: 'pending',
      createdById: 'u-1',
      createdByName: 'Nhân viên bán hàng',
      createdAt: '',
      updatedAt: '',
    };

    const desc = buildOrderQrDescriptor(sampleOrder, form);
    generateQrDataUrl(desc.payload, 180)
      .then((url) => {
        if (!cancelled) {
          setPreviewQrDataUrl(url);
          setPreviewQrSubLabel(desc.subLabel);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewQrDataUrl('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    form.bankAccount,
    form.bankName,
    form.companyName,
    form.salesInvoicePrint,
  ]);

  const handleOpenAddRule = () => {
    setEditingRule(null);
    setRuleName('');
    setRulePatternType('prefix_only');
    setRulePrefix('DH');
    setRuleSeparator('-');
    setRuleDateFormat('YYYYMMDD');
    setRuleMinDigits(1);
    setRuleIsDefault(rules.length === 0);
    setRuleIsLocked(false);
    setIsRuleModalOpen(true);
  };

  const handleOpenEditRule = (r: OrderCodeRule) => {
    setEditingRule(r);
    setRuleName(r.name);
    setRulePatternType(r.patternType);
    setRulePrefix(r.prefix || '');
    setRuleSeparator(r.separator ?? '-');
    setRuleDateFormat(r.dateFormat || 'YYYYMMDD');
    setRuleMinDigits(r.minDigits || 1);
    setRuleIsDefault(r.isDefault || defaultRuleId === r.id);
    setRuleIsLocked(Boolean(r.isLocked));
    setIsRuleModalOpen(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) {
      alert('Vui lòng nhập tên quy tắc');
      return;
    }

    const otherUnlockedCount = rules.filter((r) => r.id !== editingRule?.id && !r.isLocked).length;
    if (ruleIsLocked && otherUnlockedCount === 0) {
      alert('Hệ thống cần ít nhất 1 quy tắc đang mở để sử dụng khi tạo đơn hàng mới!');
      return;
    }

    const ruleId = editingRule ? editingRule.id : `rule-${Date.now()}`;
    const finalIsDefault = ruleIsLocked ? false : ruleIsDefault;
    const newRule: OrderCodeRule = {
      id: ruleId,
      name: ruleName.trim(),
      patternType: rulePatternType,
      prefix: rulePrefix.trim().toUpperCase(),
      separator: ruleSeparator,
      dateFormat: ruleDateFormat,
      minDigits: Math.max(1, ruleMinDigits || 1),
      isDefault: finalIsDefault,
      isLocked: ruleIsLocked,
      createdAt: editingRule?.createdAt || new Date().toISOString(),
    };

    let updatedRules: OrderCodeRule[];
    if (editingRule) {
      updatedRules = rules.map((r) => (r.id === editingRule.id ? newRule : r));
    } else {
      updatedRules = [...rules, newRule];
    }

    let newDefaultId = defaultRuleId;
    if (finalIsDefault || updatedRules.length === 1) {
      newDefaultId = ruleId;
      updatedRules = updatedRules.map((r) => ({
        ...r,
        isDefault: r.id === ruleId,
      }));
    } else if (!updatedRules.some((r) => r.isDefault && !r.isLocked)) {
      const firstUnlocked = updatedRules.find((r) => !r.isLocked) || updatedRules[0];
      newDefaultId = firstUnlocked.id;
      updatedRules = updatedRules.map((r) => ({
        ...r,
        isDefault: r.id === firstUnlocked.id,
      }));
    }

    setRules(updatedRules);
    setDefaultRuleId(newDefaultId);
    const updatedSettings: AppSettings = {
      ...form,
      orderCodeRules: updatedRules,
      defaultOrderCodeRuleId: newDefaultId,
    };
    setForm(updatedSettings);
    onUpdateSettings(updatedSettings);
    setIsRuleModalOpen(false);
  };

  const handleSetDefaultRule = (ruleId: string) => {
    const target = rules.find((r) => r.id === ruleId);
    if (target?.isLocked) {
      alert('Quy tắc này đang bị khóa. Vui lòng mở khóa trước khi đặt làm mặc định!');
      return;
    }
    const updatedRules = rules.map((r) => ({
      ...r,
      isDefault: r.id === ruleId,
    }));
    setRules(updatedRules);
    setDefaultRuleId(ruleId);
    const updatedSettings: AppSettings = {
      ...form,
      orderCodeRules: updatedRules,
      defaultOrderCodeRuleId: ruleId,
    };
    setForm(updatedSettings);
    onUpdateSettings(updatedSettings);
  };

  const handleToggleLockRule = (ruleId: string) => {
    const target = rules.find((r) => r.id === ruleId);
    if (!target) return;

    const willLock = !target.isLocked;
    if (willLock) {
      const unlockedCount = rules.filter((r) => !r.isLocked).length;
      if (unlockedCount <= 1) {
        alert('Hệ thống cần ít nhất 1 quy tắc đang mở để sử dụng khi tạo đơn hàng mới!');
        return;
      }
    }

    let updatedRules = rules.map((r) =>
      r.id === ruleId
        ? {
            ...r,
            isLocked: willLock,
            isDefault: willLock ? false : r.isDefault,
          }
        : r
    );

    let newDefaultId = defaultRuleId;
    if (willLock && (defaultRuleId === ruleId || target.isDefault)) {
      const firstUnlocked = updatedRules.find((r) => !r.isLocked) || updatedRules[0];
      newDefaultId = firstUnlocked.id;
      updatedRules = updatedRules.map((r) => ({
        ...r,
        isDefault: r.id === firstUnlocked.id,
      }));
    }

    setRules(updatedRules);
    setDefaultRuleId(newDefaultId);
    const updatedSettings: AppSettings = {
      ...form,
      orderCodeRules: updatedRules,
      defaultOrderCodeRuleId: newDefaultId,
    };
    setForm(updatedSettings);
    onUpdateSettings(updatedSettings);
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (rules.length <= 1) {
      alert('Hệ thống cần tối thiểu 1 quy tắc tạo mã đơn!');
      return;
    }
    const target = rules.find((r) => r.id === ruleId);
    if (!target?.isLocked && rules.filter((r) => !r.isLocked).length <= 1) {
      alert('Không thể xóa quy tắc đang mở duy nhất. Vui lòng mở khóa quy tắc khác trước!');
      return;
    }
    const ok = await confirm({
      title: 'Xác nhận xóa quy tắc',
      message: `Bạn có chắc chắn muốn xóa quy tắc tạo mã "${target?.name}" không?`,
      confirmText: 'Xác nhận xóa',
      type: 'danger',
    });
    if (!ok) return;

    let updatedRules = rules.filter((r) => r.id !== ruleId);
    let newDefaultId = defaultRuleId;
    if (defaultRuleId === ruleId) {
      const firstUnlocked = updatedRules.find((r) => !r.isLocked) || updatedRules[0];
      newDefaultId = firstUnlocked.id;
      updatedRules = updatedRules.map((r) => ({
        ...r,
        isDefault: r.id === firstUnlocked.id,
      }));
    }

    setRules(updatedRules);
    setDefaultRuleId(newDefaultId);
    const updatedSettings: AppSettings = {
      ...form,
      orderCodeRules: updatedRules,
      defaultOrderCodeRuleId: newDefaultId,
    };
    setForm(updatedSettings);
    onUpdateSettings(updatedSettings);
  };

  const handleTriggerResequence = async () => {
    const ok = await confirm({
      title: 'Xác nhận đánh số lại toàn bộ đơn hàng',
      message:
        'Hệ thống sẽ rà soát toàn bộ đơn hàng hiện có theo thứ tự ngày và thời gian tăng dần và đánh số lại liên tục theo từng quy tắc (DH-1, DH-2..., NB-1, NB-2...), tránh trùng đơn hàng. Bạn có muốn thực hiện không?',
      confirmText: 'Đồng ý đánh số lại',
      type: 'info',
    });
    if (ok && onResequenceOrders) {
      onResequenceOrders();
      alert('Đã cập nhật và đánh số lại toàn bộ mã đơn hàng theo quy tắc thành công!');
    }
  };

  const activeUiTheme: UiTheme =
    form.uiTheme === 'enterprise_minimal'
      ? 'enterprise_minimal'
      : form.uiTheme === 'modern_saas'
      ? 'modern_saas'
      : 'classic';

  const handleSelectUiTheme = (theme: UiTheme) => {
    const updated: AppSettings = {
      ...form,
      uiTheme: theme,
    };
    setForm(updated);
    onUpdateSettings(updated);
  };

  const handleToggleExportOrderDetailsOnBatchComplete = () => {
    const nextVal = !Boolean(form.exportOrderDetailsOnBatchComplete);
    const updated: AppSettings = {
      ...form,
      exportOrderDetailsOnBatchComplete: nextVal,
    };
    setForm(updated);
    onUpdateSettings(updated);
  };

  const updatePriceVarianceSettings = (patch: Partial<AppSettings>) => {
    const updated: AppSettings = {
      ...form,
      ...patch,
    };
    setForm(updated);
    onUpdateSettings(updated);
  };

  const handleSaveCompanySettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings(form);
    alert('Đã lưu cấu hình đơn vị và cài đặt số thập phân thành công!');
  };

  // Google Drive & Sheets Sync
  const handleSyncToDrive = async () => {
    if (data.isDemo) {
      setSyncErrorMsg(
        'CẢNH BÁO: Bạn đang sử dụng dữ liệu mẫu Demo! Hệ thống KHÔNG CHO PHÉP đồng bộ dữ liệu mẫu lên Google Sheets để tránh ghi đè dữ liệu kinh doanh thực tế. Vui lòng chuyển sang hoặc tạo cơ sở dữ liệu mới.'
      );
      return;
    }

    if (isPushBlocked) {
      setSyncErrorMsg(
        initialSheetLoadStatus === 'loading'
          ? 'Đang nạp dữ liệu từ Google Sheets vào phần mềm. Không thể đẩy dữ liệu lên khi chưa nạp xong!'
          : 'Chưa nạp xong dữ liệu từ Google Sheets! Hệ thống đang tạm khóa chức năng đẩy dữ liệu lên cho đến khi nạp thành công.'
      );
      return;
    }

    try {
      setIsSyncing(true);
      setSyncSuccessMsg(null);
      setSyncErrorMsg(null);

      if (!form.appsScriptUrl?.trim()) {
        let token = await getAccessToken();
        if (!token) {
          const signinRes = await googleSignIn();
          token = signinRes?.accessToken || null;
        }
        if (!token) {
          throw new Error('Vui lòng kết nối tài khoản Google (hoặc cấu hình Apps Script URL) để đẩy thay đổi.');
        }
      }

      // Multi-user safe rule: NEVER wipe & overwrite the entire spreadsheet!
      await syncQueue.retryAll(data.databaseId);
      const snap = syncQueue.getSnapshot(data.databaseId);
      const remaining = snap.pendingCount + snap.failedCount;
      if (remaining > 0) {
        setSyncErrorMsg(
          `Còn ${remaining} thao tác chưa lên Sheets (${snap.failedCount} lỗi). Vui lòng mở hàng đợi đồng bộ ở góc màn hình để kiểm tra.`
        );
      } else {
        setSyncSuccessMsg(
          '✓ Đã đẩy an toàn toàn bộ hàng đợi thay đổi (delta upsert) lên Google Sheets mà không ghi đè toàn bảng!'
        );
      }
    } catch (err: any) {
      console.error(err);
      setSyncErrorMsg(err.message || 'Lỗi khi đồng bộ Google Drive / Sheets.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleTestAppsScript = async () => {
    setIsTestingAppsScript(true);
    setAppsScriptTestResult(null);
    const res = await pingAppsScriptUrl(
      form.appsScriptUrl || '',
      form.appsScriptSecret,
      data.spreadsheetId
    );
    setAppsScriptTestResult({ ok: res.ok, message: res.message });
    setIsTestingAppsScript(false);
  };

  const handleSaveAppsScriptConfig = () => {
    onUpdateSettings(form);
    setAppsScriptTestResult({ ok: true, message: 'Đã lưu cấu hình Apps Script Web App!' });
  };

  const handleCopyCodeGs = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE_GS);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  // Restore from Google Sheets (safe multi-user merge preserving pending/syncing/failed records!)
  const handleRestoreFromSheets = async () => {
    const ok = await confirm({
      title: 'Xác nhận nhận & gộp dữ liệu từ Google Sheets',
      message: 'Hệ thống sẽ tải dữ liệu mới nhất từ Google Sheets và gộp an toàn (giữ nguyên các bản ghi đang chờ đồng bộ trên máy này). Tiếp tục?',
      confirmText: 'Nhận & gộp dữ liệu',
      type: 'warning',
    });
    if (!ok) {
      return;
    }

    try {
      setIsSyncing(true);
      setSyncSuccessMsg(null);
      setSyncErrorMsg(null);

      let token = await getAccessToken();
      if (!token) {
        const signinRes = await googleSignIn();
        token = signinRes?.accessToken || null;
      }

      if (!token) {
        throw new Error('Vui lòng kết nối tài khoản Google để tải dữ liệu.');
      }

      const restored = await loadDataFromGoogleSheets(token, data.spreadsheetId);
      if (restored) {
        const pendingOps = syncQueue.getOps(data.databaseId);
        const merged = mergeAppDataWithServer(restored, data, pendingOps);
        onRestoreFromSheets(merged);
        setSyncSuccessMsg(
          `Đã nhận và gộp dữ liệu từ Google Sheets thành công${pendingOps.length > 0 ? ` (giữ nguyên ${pendingOps.length} bản ghi đang chờ đồng bộ)` : ''}!`
        );
      } else {
        throw new Error('Không tìm thấy bản sao lưu hợp lệ trên Google Sheets trong thư mục SaleManager-Smart.');
      }
    } catch (err: any) {
      console.error(err);
      setSyncErrorMsg(err.message || 'Lỗi khi nạp dữ liệu từ Google Sheets.');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <Settings
              className={`w-6 h-6 ${
                activeUiTheme === 'enterprise_minimal'
                  ? 'text-[#007AFF]'
                  : activeUiTheme === 'modern_saas'
                  ? 'text-[#0078D7]'
                  : 'text-blue-600'
              }`}
            />
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Cài đặt Hệ thống & Thông tin chung
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Quản lý giao diện hiển thị, số thập phân, thông tin pháp nhân đơn vị, thiết lập in phiếu và đồng bộ Google Drive / Sheets
          </p>
        </div>
      </div>

      {/* Section 1: Google Drive & Google Sheets Sync Hub & Working Database Management */}
      {(() => {
        const themeStyles =
          activeUiTheme === 'enterprise_minimal'
            ? {
                outer: 'rounded-xl bg-white border border-[#D1D1D6] text-[#1D1D1F] shadow-xs overflow-hidden',
                header: 'bg-gradient-to-r from-[#0055D4] via-[#007AFF] to-[#0EA5E9] px-5 py-4 sm:px-6 sm:py-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                iconWrap: 'p-2.5 rounded-xl bg-white/20 backdrop-blur-md border border-white/30 shadow-xs',
                subtitle: 'text-xs mt-0.5 text-sky-50',
                folderBadge: 'font-mono font-bold px-1.5 py-0.5 rounded bg-amber-300 text-slate-900',
                pushBtnActive: 'bg-white hover:bg-sky-50 text-[#005BB5] border border-white shadow-sm cursor-pointer disabled:opacity-50 rounded-xl',
                pushBtnDisabled: 'bg-white/20 text-white/60 cursor-not-allowed border border-white/25 rounded-xl',
                pullBtn: 'bg-emerald-500 hover:bg-emerald-600 text-white font-bold border border-emerald-300/50 shadow-sm cursor-pointer disabled:opacity-50 rounded-xl',
                body: 'p-5 sm:p-6 bg-[#FBFBFD] space-y-4',
                demoAlert: 'p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2.5',
                demoIcon: 'w-5 h-5 shrink-0 text-rose-600',
                demoTitle: 'font-bold uppercase block text-rose-900',
                dbCard: 'p-4 sm:p-5 rounded-xl bg-white border border-[#E5E5EA] space-y-4 shadow-2xs',
                dbCardHeader: 'flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E5E5EA]',
                dbIconWrap: 'p-2 rounded-lg bg-amber-50 border border-amber-200',
                dbIcon: 'w-5 h-5 text-amber-600',
                dbTitle: 'font-bold text-sm sm:text-base text-[#1D1D1F]',
                dbSubtitle: 'text-[11px] text-[#6E6E73]',
                openSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#047857] border border-[#A7F3D0] text-xs font-bold transition-all shadow-2xs cursor-pointer',
                openSheetIcon: 'w-3.5 h-3.5 text-[#059669]',
                connectSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-semibold cursor-pointer disabled:opacity-50',
                switchDbBtn: 'px-3 py-1.5 rounded-lg bg-[#F5F5F7] hover:bg-[#E5E5EA] text-[#1D1D1F] border border-[#D1D1D6] text-xs font-semibold transition-all cursor-pointer',
                tile1: 'p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE]',
                tile1Label: 'block mb-0.5 text-[#1D4ED8] font-semibold',
                tile1Value: 'font-bold text-sm truncate block text-[#0F172A]',
                tile1Sub: 'text-[10px] font-mono mt-1 block text-[#2563EB]',
                tile2: 'p-3.5 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE]',
                tile2Label: 'block mb-0.5 text-[#6D28D9] font-semibold',
                tile2Value: 'font-bold text-xs truncate block text-[#1E1B4B]',
                tile2Mst: 'text-[11px] text-[#B45309] bg-amber-100/90 border border-amber-200 inline-block px-1.5 py-0.5 rounded font-mono mt-1 font-bold',
                tile3: 'p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0]',
                tile3Label: 'block mb-0.5 text-[#047857] font-semibold',
                tile3Id: 'font-mono text-[11px] font-semibold block truncate text-[#065F46]',
                tile3Link: 'inline-flex items-center gap-1 text-[11px] underline mt-0.5 font-bold text-[#059669] hover:text-[#047857]',
                tile3Empty: 'text-amber-700 italic font-medium',
                tile4: 'p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A]',
                tile4Label: 'block mb-0.5 text-[#B45309] font-semibold',
                tile4Value: 'font-bold text-xs block text-[#1D1D1F]',
                tile4Syncing: 'flex items-center gap-1 font-semibold animate-pulse text-[#059669]',
                tile4On: 'font-semibold text-[#047857]',
                tile4Off: 'text-[#6E6E73]',
                autoSyncBox: 'p-3.5 rounded-xl bg-[#F5F7FA] border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                autoSyncTitle: 'font-bold text-xs sm:text-sm text-[#1D1D1F]',
                autoSyncBadgeOn: 'px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC] text-[10px] font-bold',
                autoSyncBadgeOff: 'px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 border border-slate-300 text-[10px] font-bold',
                autoSyncDesc: 'text-[11px] leading-relaxed max-w-2xl text-[#4B5563]',
                autoSyncBtnOn: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs rounded-xl',
                autoSyncBtnOff: 'bg-white hover:bg-slate-100 text-[#1D1D1F] border-[#D1D1D6] rounded-xl',
                successAlert: 'p-3 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl text-[#065F46] text-xs flex items-center justify-between',
                successIcon: 'w-4 h-4 shrink-0 text-[#059669]',
                successLink: 'inline-flex items-center gap-1 font-semibold underline ml-2 text-[#047857] hover:text-[#065F46]',
                errorAlert: 'p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2',
                errorIcon: 'w-4 h-4 shrink-0 text-rose-600',
                footerGrid: 'grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs text-[#475569]',
                footerCard1: 'p-3.5 rounded-xl bg-white border border-[#DBEAFE] shadow-2xs',
                footerTitle1: 'font-bold block mb-1 text-[#0066CC]',
                footerCode: 'text-[#B45309] bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono font-bold',
                footerCard2: 'p-3.5 rounded-xl bg-white border border-[#D1FAE5] shadow-2xs',
                footerTitle2: 'font-bold block mb-1 text-[#047857]',
                footerCard3: 'p-3.5 rounded-xl bg-white border border-[#E0E7FF] shadow-2xs',
                footerTitle3: 'font-bold block mb-1 text-[#4338CA]',
              }
            : activeUiTheme === 'modern_saas'
            ? {
                outer: 'rounded-[3px] bg-white border border-[#8FA8C8] text-[#111827] shadow-sm overflow-hidden',
                header: 'bg-gradient-to-r from-[#004E8C] via-[#0078D7] to-[#106EBE] px-5 py-4 sm:px-6 sm:py-5 text-white border-b-2 border-[#004578] flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                iconWrap: 'p-2.5 rounded-[3px] bg-white/15 border border-white/30 shadow-xs',
                subtitle: 'text-xs mt-0.5 text-sky-50',
                folderBadge: 'font-mono font-bold px-1.5 py-0.5 rounded-[2px] bg-[#FFE680] text-[#111827]',
                pushBtnActive: 'bg-white hover:bg-[#E5F1FB] text-[#005A9E] border border-[#004578] shadow-xs cursor-pointer disabled:opacity-50 rounded-[3px]',
                pushBtnDisabled: 'bg-white/20 text-white/60 cursor-not-allowed border border-white/25 rounded-[3px]',
                pullBtn: 'bg-[#107C10] hover:bg-[#0E6B0E] text-white font-bold border border-[#0A4D0A] shadow-xs cursor-pointer disabled:opacity-50 rounded-[3px]',
                body: 'p-5 sm:p-6 bg-[#F0F2F5] space-y-4',
                demoAlert: 'p-3.5 bg-[#FDE7E9] border border-[#E88A92] rounded-[3px] text-[#8E1924] text-xs flex items-center gap-2.5',
                demoIcon: 'w-5 h-5 shrink-0 text-[#D13438]',
                demoTitle: 'font-bold uppercase block text-[#6E0D15]',
                dbCard: 'p-4 sm:p-5 rounded-[3px] bg-white border border-[#C5C8CE] space-y-4 shadow-2xs',
                dbCardHeader: 'flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D8DCE3]',
                dbIconWrap: 'p-2 rounded-[3px] bg-[#FFF4CE] border border-[#E5C165]',
                dbIcon: 'w-5 h-5 text-[#9D5D00]',
                dbTitle: 'font-bold text-sm sm:text-base text-[#111827]',
                dbSubtitle: 'text-[11px] text-[#4B5563]',
                openSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] bg-[#DFF6DD] hover:bg-[#C6ECC2] text-[#107C10] border border-[#8AC987] text-xs font-bold transition-all cursor-pointer',
                openSheetIcon: 'w-3.5 h-3.5 text-[#107C10]',
                connectSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] bg-[#FFF4CE] hover:bg-[#FBE7A3] text-[#8A5100] border border-[#E5C165] text-xs font-semibold cursor-pointer disabled:opacity-50',
                switchDbBtn: 'px-3 py-1.5 rounded-[3px] bg-[#F0F0F0] hover:bg-[#E1E4E8] text-[#111827] border border-[#ADADB3] text-xs font-semibold transition-all cursor-pointer',
                tile1: 'p-3.5 rounded-[3px] bg-[#EDF5FD] border border-[#99C7F5]',
                tile1Label: 'block mb-0.5 text-[#005A9E] font-semibold',
                tile1Value: 'font-bold text-sm truncate block text-[#111827]',
                tile1Sub: 'text-[10px] font-mono mt-1 block text-[#0078D7]',
                tile2: 'p-3.5 rounded-[3px] bg-[#F4F0FA] border border-[#CBB8EB]',
                tile2Label: 'block mb-0.5 text-[#5C2D91] font-semibold',
                tile2Value: 'font-bold text-xs truncate block text-[#111827]',
                tile2Mst: 'text-[11px] text-[#8A5100] bg-[#FFF4CE] border border-[#E5C165] inline-block px-1.5 py-0.5 rounded-[2px] font-mono mt-1 font-bold',
                tile3: 'p-3.5 rounded-[3px] bg-[#EBF9EB] border border-[#9FD89E]',
                tile3Label: 'block mb-0.5 text-[#107C10] font-semibold',
                tile3Id: 'font-mono text-[11px] font-semibold block truncate text-[#0B5A0B]',
                tile3Link: 'inline-flex items-center gap-1 text-[11px] underline mt-0.5 font-bold text-[#107C10] hover:text-[#0A4D0A]',
                tile3Empty: 'text-[#9D5D00] italic font-medium',
                tile4: 'p-3.5 rounded-[3px] bg-[#FFF8E6] border border-[#F0CA6D]',
                tile4Label: 'block mb-0.5 text-[#8A5100] font-semibold',
                tile4Value: 'font-bold text-xs block text-[#111827]',
                tile4Syncing: 'flex items-center gap-1 font-semibold animate-pulse text-[#107C10]',
                tile4On: 'font-semibold text-[#107C10]',
                tile4Off: 'text-[#6B7280]',
                autoSyncBox: 'p-3.5 rounded-[3px] bg-[#EDF2F7] border border-[#C5C8CE] flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                autoSyncTitle: 'font-bold text-xs sm:text-sm text-[#111827]',
                autoSyncBadgeOn: 'px-2 py-0.5 rounded-[2px] bg-[#DFF6DD] text-[#107C10] border border-[#8AC987] text-[10px] font-bold',
                autoSyncBadgeOff: 'px-2 py-0.5 rounded-[2px] bg-[#E5E7EB] text-[#4B5563] border border-[#C5C8CE] text-[10px] font-bold',
                autoSyncDesc: 'text-[11px] leading-relaxed max-w-2xl text-[#374151]',
                autoSyncBtnOn: 'bg-[#107C10] hover:bg-[#0E6B0E] text-white border-[#0A4D0A] shadow-xs rounded-[3px]',
                autoSyncBtnOff: 'bg-white hover:bg-[#E5E7EB] text-[#111827] border-[#ADADB3] rounded-[3px]',
                successAlert: 'p-3 bg-[#DFF6DD] border border-[#8AC987] rounded-[3px] text-[#0B5A0B] text-xs flex items-center justify-between',
                successIcon: 'w-4 h-4 shrink-0 text-[#107C10]',
                successLink: 'inline-flex items-center gap-1 font-semibold underline ml-2 text-[#107C10] hover:text-[#0A4D0A]',
                errorAlert: 'p-3 bg-[#FDE7E9] border border-[#E88A92] rounded-[3px] text-[#8E1924] text-xs flex items-center gap-2',
                errorIcon: 'w-4 h-4 shrink-0 text-[#D13438]',
                footerGrid: 'grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs text-[#374151]',
                footerCard1: 'p-3.5 rounded-[3px] bg-white border border-[#99C7F5]',
                footerTitle1: 'font-bold block mb-1 text-[#005A9E]',
                footerCode: 'text-[#8A5100] bg-[#FFF4CE] border border-[#E5C165] px-1.5 py-0.5 rounded-[2px] font-mono font-bold',
                footerCard2: 'p-3.5 rounded-[3px] bg-white border border-[#9FD89E]',
                footerTitle2: 'font-bold block mb-1 text-[#107C10]',
                footerCard3: 'p-3.5 rounded-[3px] bg-white border border-[#CBB8EB]',
                footerTitle3: 'font-bold block mb-1 text-[#5C2D91]',
              }
            : {
                // UI Theme 1: Cổ điển xanh dương (classic)
                outer: 'rounded-2xl bg-white border border-blue-200 text-slate-900 shadow-lg overflow-hidden',
                header: 'bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-5 py-4 sm:px-6 sm:py-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                iconWrap: 'p-2.5 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 shadow-xs',
                subtitle: 'text-xs mt-0.5 text-blue-50',
                folderBadge: 'font-mono font-bold px-1.5 py-0.5 rounded bg-amber-300 text-slate-900',
                pushBtnActive: 'bg-white hover:bg-blue-50 text-blue-700 border border-white shadow-sm cursor-pointer disabled:opacity-50 rounded-xl',
                pushBtnDisabled: 'bg-white/20 text-white/60 cursor-not-allowed border border-white/25 rounded-xl',
                pullBtn: 'bg-emerald-500 hover:bg-emerald-600 text-white font-bold border border-emerald-300/50 shadow-sm cursor-pointer disabled:opacity-50 rounded-xl',
                body: 'p-5 sm:p-6 bg-slate-50/90 space-y-4',
                demoAlert: 'p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2.5',
                demoIcon: 'w-5 h-5 shrink-0 text-rose-600',
                demoTitle: 'font-bold uppercase block text-rose-900',
                dbCard: 'p-4 sm:p-5 rounded-2xl bg-white border border-blue-200/80 space-y-4 shadow-xs',
                dbCardHeader: 'flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-100',
                dbIconWrap: 'p-2 rounded-lg bg-amber-50 border border-amber-200',
                dbIcon: 'w-5 h-5 text-amber-600',
                dbTitle: 'font-bold text-sm sm:text-base text-slate-900',
                dbSubtitle: 'text-[11px] text-slate-500',
                openSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-all shadow-2xs cursor-pointer',
                openSheetIcon: 'w-3.5 h-3.5 text-emerald-600',
                connectSheetBtn: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-semibold cursor-pointer disabled:opacity-50',
                switchDbBtn: 'px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold transition-all cursor-pointer',
                tile1: 'p-3.5 rounded-xl bg-blue-50 border border-blue-200',
                tile1Label: 'block mb-0.5 text-blue-700 font-semibold',
                tile1Value: 'font-bold text-sm truncate block text-slate-900',
                tile1Sub: 'text-[10px] font-mono mt-1 block text-blue-600',
                tile2: 'p-3.5 rounded-xl bg-indigo-50 border border-indigo-200',
                tile2Label: 'block mb-0.5 text-indigo-700 font-semibold',
                tile2Value: 'font-bold text-xs truncate block text-slate-900',
                tile2Mst: 'text-[11px] text-amber-800 bg-amber-100 border border-amber-200 inline-block px-1.5 py-0.5 rounded font-mono mt-1 font-bold',
                tile3: 'p-3.5 rounded-xl bg-emerald-50 border border-emerald-200',
                tile3Label: 'block mb-0.5 text-emerald-700 font-semibold',
                tile3Id: 'font-mono text-[11px] font-semibold block truncate text-emerald-800',
                tile3Link: 'inline-flex items-center gap-1 text-[11px] underline mt-0.5 font-bold text-emerald-700 hover:text-emerald-900',
                tile3Empty: 'text-amber-700 italic font-medium',
                tile4: 'p-3.5 rounded-xl bg-amber-50 border border-amber-200',
                tile4Label: 'block mb-0.5 text-amber-800 font-semibold',
                tile4Value: 'font-bold text-xs block text-slate-900',
                tile4Syncing: 'flex items-center gap-1 font-semibold animate-pulse text-emerald-600',
                tile4On: 'font-semibold text-emerald-700',
                tile4Off: 'text-slate-500',
                autoSyncBox: 'p-3.5 rounded-xl bg-blue-50/60 border border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                autoSyncTitle: 'font-bold text-xs sm:text-sm text-slate-900',
                autoSyncBadgeOn: 'px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold',
                autoSyncBadgeOff: 'px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 border border-slate-300 text-[10px] font-bold',
                autoSyncDesc: 'text-[11px] leading-relaxed max-w-2xl text-slate-600',
                autoSyncBtnOn: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs rounded-xl',
                autoSyncBtnOff: 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 rounded-xl',
                successAlert: 'p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center justify-between',
                successIcon: 'w-4 h-4 shrink-0 text-emerald-600',
                successLink: 'inline-flex items-center gap-1 font-semibold underline ml-2 text-emerald-700 hover:text-emerald-900',
                errorAlert: 'p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2',
                errorIcon: 'w-4 h-4 shrink-0 text-rose-600',
                footerGrid: 'grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs text-slate-600',
                footerCard1: 'p-3.5 rounded-xl bg-white border border-blue-200 shadow-2xs',
                footerTitle1: 'font-bold block mb-1 text-blue-700',
                footerCode: 'text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono font-bold',
                footerCard2: 'p-3.5 rounded-xl bg-white border border-emerald-200 shadow-2xs',
                footerTitle2: 'font-bold block mb-1 text-emerald-700',
                footerCard3: 'p-3.5 rounded-xl bg-white border border-indigo-200 shadow-2xs',
                footerTitle3: 'font-bold block mb-1 text-indigo-700',
              };

        return (
          <div className={themeStyles.outer}>
            {/* Top Header */}
            <div className={themeStyles.header}>
              <div className="flex items-center gap-3">
                <div className={themeStyles.iconWrap}>
                  <Cloud className="w-7 h-7 text-white" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Đồng bộ & Sao lưu Google Drive / Google Sheets
                  </h2>
                  <p className={themeStyles.subtitle}>
                    Thư mục tập trung:{' '}
                    <span className={themeStyles.folderBadge}>SaleManager-Smart</span> • Định dạng toàn bộ dạng Text chống mất số 0 và độ chính xác
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSyncing || data.isDemo || isPushBlocked}
                  onClick={() => (onOpenSyncModal ? onOpenSyncModal('push') : handleSyncToDrive())}
                  className={`flex items-center gap-2 px-4 py-2.5 font-bold text-xs sm:text-sm transition-all ${
                    data.isDemo || isPushBlocked ? themeStyles.pushBtnDisabled : themeStyles.pushBtnActive
                  }`}
                  title={
                    data.isDemo
                      ? 'Khóa đồng bộ vì đang dùng dữ liệu mẫu Demo'
                      : isPushBlocked
                      ? 'Tạm khóa đẩy lên vì chưa nạp xong dữ liệu từ Google Sheets'
                      : 'Chọn CSDL và Đẩy dữ liệu lên Google Sheets'
                  }
                >
                  {isPushBlocked ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  )}
                  <span>
                    {isPushBlocked ? 'Đẩy dữ liệu lên Google Sheets (Đang khóa)' : 'Đẩy dữ liệu lên Google Sheets'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => (onOpenSyncModal ? onOpenSyncModal('pull') : handleRestoreFromSheets())}
                  className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm transition-all ${themeStyles.pullBtn}`}
                  title="Chọn CSDL và Nạp dữ liệu từ Google Sheets về phần mềm"
                >
                  <Database className="w-4 h-4" />
                  <span>Nạp từ Google Sheets</span>
                </button>
              </div>
            </div>

            {/* Body Container */}
            <div className={themeStyles.body}>
              {data.isDemo && (
                <div className={themeStyles.demoAlert}>
                  <AlertTriangle className={themeStyles.demoIcon} />
                  <div>
                    <span className={themeStyles.demoTitle}>
                      CẢNH BÁO: ĐANG SỬ DỤNG DỮ LIỆU MẪU (DEMO)
                    </span>
                    Hệ thống không cho phép đồng bộ dữ liệu mẫu lên Google Sheets để tránh ghi đè dữ liệu thật. Vui lòng tạo CSDL mới hoặc kết nối CSDL thực tế ở cửa sổ đăng nhập.
                  </div>
                </div>
              )}

              {!data.isDemo && isPushBlocked && (
                <div className={themeStyles.demoAlert}>
                  <Lock className={themeStyles.demoIcon} />
                  <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className={themeStyles.demoTitle}>
                        {initialSheetLoadStatus === 'loading'
                          ? 'ĐANG NẠP DỮ LIỆU TỪ GOOGLE SHEETS'
                          : 'CHƯA NẠP XONG DỮ LIỆU TỪ GOOGLE SHEETS'}
                      </span>
                      {initialSheetLoadMessage ||
                        'Chức năng đồng bộ đẩy dữ liệu lên Google Sheets đang tạm khóa cho đến khi nạp xong dữ liệu từ Google Sheets vào phần mềm.'}
                    </div>
                    {onRetryInitialPull && initialSheetLoadStatus !== 'loading' && (
                      <button
                        type="button"
                        onClick={onRetryInitialPull}
                        className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 font-bold text-xs hover:bg-rose-50 shrink-0 cursor-pointer"
                      >
                        Nạp lại ngay
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Working Database Card */}
              <div className={themeStyles.dbCard}>
                <div className={themeStyles.dbCardHeader}>
                  <div className="flex items-center gap-2.5">
                    <div className={themeStyles.dbIconWrap}>
                      <Database className={themeStyles.dbIcon} />
                    </div>
                    <div>
                      <h3 className={themeStyles.dbTitle}>
                        Quản lý Cơ sở dữ liệu đang làm việc
                      </h3>
                      <p className={themeStyles.dbSubtitle}>
                        Thông tin kết nối & File lưu trữ Google Sheets đang sử dụng
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {data.spreadsheetId ? (
                      <a
                        href={`https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`}
                        target="_blank"
                        rel="noreferrer"
                        className={themeStyles.openSheetBtn}
                        title="Mở trực tiếp file Google Sheets để kiểm tra bảng dữ liệu"
                      >
                        <ExternalLink className={themeStyles.openSheetIcon} />
                        <span>Mở file cơ sở dữ liệu (Google Sheets) để kiểm tra</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={data.isDemo}
                        onClick={() => (onOpenSyncModal ? onOpenSyncModal('push') : handleSyncToDrive())}
                        className={themeStyles.connectSheetBtn}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Kết nối / Tạo Google Sheets</span>
                      </button>
                    )}

                    {onOpenSwitchDatabaseModal && (
                      <button
                        type="button"
                        onClick={onOpenSwitchDatabaseModal}
                        className={themeStyles.switchDbBtn}
                        title="Đổi sang cơ sở dữ liệu khác hoặc tạo mới"
                      >
                        Đổi CSDL
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className={themeStyles.tile1}>
                    <span className={themeStyles.tile1Label}>Tên cơ sở dữ liệu:</span>
                    <span className={themeStyles.tile1Value}>
                      {data.databaseName || data.settings.companyName || 'CSDL Mặc định'}
                    </span>
                    <span className={themeStyles.tile1Sub}>
                      ID: {data.databaseId || 'local'}
                    </span>
                  </div>

                  <div className={themeStyles.tile2}>
                    <span className={themeStyles.tile2Label}>Đơn vị & Mã số thuế:</span>
                    <span className={themeStyles.tile2Value} title={data.settings.companyName}>
                      {data.settings.companyName}
                    </span>
                    <span className={themeStyles.tile2Mst}>
                      MST: {data.settings.taxCode || 'Chưa cập nhật'}
                    </span>
                  </div>

                  <div className={themeStyles.tile3}>
                    <span className={themeStyles.tile3Label}>File Google Sheets:</span>
                    {data.spreadsheetId ? (
                      <div>
                        <span className={themeStyles.tile3Id}>{data.spreadsheetId}</span>
                        <a
                          href={`https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`}
                          target="_blank"
                          rel="noreferrer"
                          className={themeStyles.tile3Link}
                        >
                          <span>Xem file trên Google Sheets</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : (
                      <span className={themeStyles.tile3Empty}>
                        Chưa liên kết file Google Sheets
                      </span>
                    )}
                  </div>

                  <div className={themeStyles.tile4}>
                    <span className={themeStyles.tile4Label}>Lần đồng bộ gần nhất:</span>
                    <span className={themeStyles.tile4Value}>
                      {data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString('vi-VN') : 'Chưa đồng bộ'}
                    </span>
                    <span className="text-[10px] mt-1 block">
                      {isAutoSyncing ? (
                        <span className={themeStyles.tile4Syncing}>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          Đang tự động đồng bộ...
                        </span>
                      ) : autoSyncEnabled ? (
                        <span className={themeStyles.tile4On}>✓ Tự động 2 chiều đang bật</span>
                      ) : (
                        <span className={themeStyles.tile4Off}>Tự động đồng bộ đang tắt</span>
                      )}
                    </span>
                  </div>
                </div>

                {/* Real-time Bidirectional Auto-Sync Toggle */}
                <div className={themeStyles.autoSyncBox}>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className={themeStyles.autoSyncTitle}>
                        Tự động đồng bộ 2 chiều (Đa thiết bị: PC, Điện thoại)
                      </span>
                      {autoSyncEnabled ? (
                        <span className={themeStyles.autoSyncBadgeOn}>ĐANG BẬT</span>
                      ) : (
                        <span className={themeStyles.autoSyncBadgeOff}>ĐÃ TẮT</span>
                      )}
                    </div>
                    <p className={themeStyles.autoSyncDesc}>
                      Tự động lưu lên Google Sheets khi có bất kỳ thay đổi về đơn hàng, khách hàng, phiếu nhập, NCC, sản phẩm; và tự động nạp lại khi có thiết bị khác cập nhật trên Google Sheets, đảm bảo mọi thiết bị máy tính, điện thoại cùng lúc đều có dữ liệu mới nhất.
                    </p>
                  </div>

                  {onToggleAutoSync && (
                    <button
                      type="button"
                      onClick={() => onToggleAutoSync(!autoSyncEnabled)}
                      className={`px-4 py-2 font-bold text-xs transition-all cursor-pointer shrink-0 border ${
                        autoSyncEnabled ? themeStyles.autoSyncBtnOn : themeStyles.autoSyncBtnOff
                      }`}
                    >
                      {autoSyncEnabled ? 'Tắt tự động đồng bộ' : 'Bật tự động đồng bộ'}
                    </button>
                  )}
                </div>
              </div>

              {/* Sync Status alerts */}
              {syncSuccessMsg && (
                <div className={themeStyles.successAlert}>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={themeStyles.successIcon} />
                    <span>{syncSuccessMsg}</span>
                  </div>
                  {sheetsWebUrl && (
                    <a
                      href={sheetsWebUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={themeStyles.successLink}
                    >
                      <span>Mở Google Sheets</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              {syncErrorMsg && (
                <div className={themeStyles.errorAlert}>
                  <AlertTriangle className={themeStyles.errorIcon} />
                  <span>{syncErrorMsg}</span>
                </div>
              )}

              {/* Multi-user Safe Delta Sync: Google Apps Script (LockService) Configuration */}
              <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-indigo-950 flex items-center gap-2">
                      <Code2 className="w-4 h-4 text-indigo-600" />
                      <span>Đồng bộ Multi-user an toàn qua Google Apps Script (Khóa LockService)</span>
                    </h4>
                    <p className="text-[11px] text-indigo-900/75 mt-0.5 leading-relaxed">
                      Tùy chọn khuyến nghị khi nhiều nhân viên cùng thao tác: gửi từng bản ghi delta (create/update/delete) vào Web App có khóa đồng thời & chống trùng theo clientId UUID v4. Nếu để trống, hệ thống tự dùng chế độ ghi delta từng dòng trực tiếp qua Google Sheets API v4 (không bao giờ xóa sạch bảng).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCodeModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-300 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>Xem mã Code.gs</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Apps Script Web App URL
                    </label>
                    <input
                      type="url"
                      value={form.appsScriptUrl || ''}
                      onChange={(e) => setForm({ ...form, appsScriptUrl: e.target.value })}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Mã bảo mật (Tùy chọn)
                    </label>
                    <input
                      type="password"
                      value={form.appsScriptSecret || ''}
                      onChange={(e) => setForm({ ...form, appsScriptSecret: e.target.value })}
                      placeholder="Khớp SYNC_SECRET"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveAppsScriptConfig}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Lưu cấu hình Apps Script</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleTestAppsScript}
                    disabled={isTestingAppsScript || !form.appsScriptUrl?.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isTestingAppsScript ? 'animate-spin' : ''}`} />
                    <span>Kiểm tra kết nối</span>
                  </button>
                  {appsScriptTestResult && (
                    <span
                      className={`text-xs font-semibold ${
                        appsScriptTestResult.ok ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {appsScriptTestResult.ok ? '✓ ' : '✗ '}
                      {appsScriptTestResult.message}
                    </span>
                  )}
                </div>
              </div>

              {isCodeModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-xs">
                  <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[86vh] flex flex-col border border-slate-200 overflow-hidden">
                    <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                      <div>
                        <h3 className="font-bold text-sm">Mã Google Apps Script (Code.gs) — Multi-user Safe</h3>
                        <p className="text-[11px] text-slate-300">
                          Mở Google Sheets → Tiện ích mở rộng → Apps Script → dán toàn bộ mã → Triển khai → Ứng dụng web (Quyền truy cập: Bất kỳ ai)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsCodeModalOpen(false)}
                        className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                      <span className="text-xs font-medium text-slate-600">
                        Hỗ trợ: LockService.getScriptLock(), Idempotent upsert theo clientId, create/update/delete, không bao giờ gọi sheet.clear().
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyCodeGs}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCode ? 'Đã sao chép' : 'Sao chép Code.gs'}</span>
                      </button>
                    </div>
                    <pre className="flex-1 overflow-auto p-4 bg-slate-950 text-slate-100 text-[11px] leading-relaxed font-mono select-all">
                      {GOOGLE_APPS_SCRIPT_CODE_GS}
                    </pre>
                  </div>
                </div>
              )}

              <div className={themeStyles.footerGrid}>
                <div className={themeStyles.footerCard1}>
                  <span className={themeStyles.footerTitle1}>✓ Thư mục chuẩn:</span>
                  Tập trung đồng bộ tự động vào thư mục{' '}
                  <code className={themeStyles.footerCode}>SaleManager-Smart</code> trên Google Drive.
                </div>
                <div className={themeStyles.footerCard2}>
                  <span className={themeStyles.footerTitle2}>✓ Không ghi đè toàn bảng:</span>
                  Chỉ gửi từng bản ghi delta (create/update/delete) có UUID v4 clientId và timestamp, giữ an toàn mọi dữ liệu chờ gửi cục bộ.
                </div>
                <div className={themeStyles.footerCard3}>
                  <span className={themeStyles.footerTitle3}>✓ Kiểm tra đối chiếu thông tin:</span>
                  Tự động cảnh báo đỏ nếu phát hiện sai lệch Tên đơn vị hoặc MST giữa phần mềm và Google Sheets để bảo toàn dữ liệu.
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Section 2: Decimal Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Hash className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800 text-base">
              Quản lý Số Thập Phân (Số lượng, Đơn giá mua, Đơn giá bán trước/sau thuế, Giá vốn)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              onUpdateSettings(form);
              alert('Đã lưu cấu hình số thập phân thành công!');
            }}
            className="self-start sm:self-auto px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            Lưu số thập phân
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2">
            <label className="block text-xs font-bold text-teal-900 uppercase">
              Số lượng (Nhập, Xuất, Tồn)
            </label>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Số chữ số thập phân tối đa khi nhập liệu, làm tròn và hiển thị số lượng hàng hóa (nhập <strong>0</strong> nếu dùng số nguyên).
            </p>
            <div className="flex items-center gap-2 pt-2">
              <input
                type="number"
                min="0"
                max="6"
                value={form.quantityDecimals ?? 2}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setForm({ ...form, quantityDecimals: 0 });
                    return;
                  }
                  const parsed = parseInt(raw, 10);
                  if (!Number.isNaN(parsed)) {
                    setForm({ ...form, quantityDecimals: Math.min(6, Math.max(0, parsed)) });
                  }
                }}
                className="w-20 px-3 py-1.5 border border-teal-300 rounded-lg text-center font-black text-teal-900 bg-white focus:ring-2 focus:ring-teal-500"
              />
              <span className="text-xs text-teal-800 font-semibold">
                {(form.quantityDecimals ?? 2) === 0
                  ? '(Số nguyên)'
                  : 'chữ số thập phân'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase">
              Đơn giá mua (Đơn giá nhập)
            </label>
            <p className="text-[11px] text-slate-500">
              Quy định lấy chính xác đến 10 số thập phân để đảm bảo không bị sai lệch thành tiền và lũy kế kho.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <input
                type="number"
                min="0"
                max="10"
                value={form.purchasePriceDecimals}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setForm({ ...form, purchasePriceDecimals: 0 });
                    return;
                  }
                  const parsed = parseInt(raw, 10);
                  if (!Number.isNaN(parsed)) {
                    setForm({ ...form, purchasePriceDecimals: Math.min(10, Math.max(0, parsed)) });
                  }
                }}
                className="w-20 px-3 py-1.5 border border-slate-300 rounded-lg text-center font-bold text-slate-900 bg-white"
              />
              <span className="text-xs text-slate-600 font-medium">chữ số thập phân</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase">
              Đơn giá bán trước thuế
            </label>
            <p className="text-[11px] text-slate-500">
              Trường hợp sửa đơn giá sau thuế, đơn giá trước thuế được tự động tính lại với số chữ số thập phân này.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <input
                type="number"
                min="0"
                max="4"
                value={form.salePriceDecimals}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setForm({ ...form, salePriceDecimals: 0 });
                    return;
                  }
                  const parsed = parseInt(raw, 10);
                  if (!Number.isNaN(parsed)) {
                    setForm({ ...form, salePriceDecimals: Math.min(4, Math.max(0, parsed)) });
                  }
                }}
                className="w-20 px-3 py-1.5 border border-slate-300 rounded-lg text-center font-bold text-slate-900 bg-white"
              />
              <span className="text-xs text-slate-600 font-medium">chữ số thập phân</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-indigo-900 uppercase">
                Đơn giá bán sau thuế
              </label>
              <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-bold">
                Mới
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Nhập <strong>-2</strong> để làm tròn đến <strong>hàng chục</strong> (VD: 5.740 đ), <strong>-3</strong> hàng trăm, <strong>0</strong> hàng đơn vị, hoặc &gt; 0 số thập phân.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                min="-4"
                max="4"
                value={form.postTaxSalePriceDecimals ?? -2}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  setForm({
                    ...form,
                    postTaxSalePriceDecimals: !Number.isNaN(parsed) ? Math.min(4, Math.max(-4, parsed)) : -2,
                  });
                }}
                className="w-20 px-3 py-1.5 border border-indigo-300 rounded-lg text-center font-black text-indigo-900 bg-white focus:ring-2 focus:ring-indigo-500"
              />
              <span className="text-xs text-indigo-800 font-semibold">
                {(form.postTaxSalePriceDecimals ?? -2) === -2
                  ? '(Hàng chục: 5.740 đ)'
                  : (form.postTaxSalePriceDecimals ?? -2) === -3
                  ? '(Hàng trăm: 5.700 đ)'
                  : (form.postTaxSalePriceDecimals ?? -2) === -4
                  ? '(Hàng nghìn: 6.000 đ)'
                  : (form.postTaxSalePriceDecimals ?? -2) <= 0
                  ? '(Hàng đơn vị)'
                  : `${form.postTaxSalePriceDecimals} số thập phân`}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase">
              Giá vốn (Đơn giá xuất kho FIFO)
            </label>
            <p className="text-[11px] text-slate-500">
              Đơn giá xuất tính theo phương pháp FIFO để tính toán lợi nhuận và doanh thu thuần.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <input
                type="number"
                min="0"
                max="6"
                value={form.costPriceDecimals}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setForm({ ...form, costPriceDecimals: 0 });
                    return;
                  }
                  const parsed = parseInt(raw, 10);
                  if (!Number.isNaN(parsed)) {
                    setForm({ ...form, costPriceDecimals: Math.min(6, Math.max(0, parsed)) });
                  }
                }}
                className="w-20 px-3 py-1.5 border border-slate-300 rounded-lg text-center font-bold text-slate-900 bg-white"
              />
              <span className="text-xs text-slate-600 font-medium">chữ số thập phân</span>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2.5: Quản lý Quy tắc tạo mã đơn bán hàng */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Tags className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                Quản lý Quy tắc tạo mã đơn bán hàng
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tạo mã đơn theo ký tự, ngày tháng hoặc kết hợp; tùy biến dấu ngăn cách (-, ;, , hoặc để trống); tự động tăng thứ tự và cập nhật lại khi xóa đơn hàng.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {onResequenceOrders && (
              <button
                type="button"
                onClick={handleTriggerResequence}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                title="Đánh số lại toàn bộ đơn hàng theo đúng thứ tự ngày của từng quy tắc"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>Đánh số lại toàn bộ đơn</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenAddRule}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm quy tắc mới</span>
            </button>
          </div>
        </div>

        {/* Rules Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 text-slate-700 uppercase font-bold text-[11px] tracking-wider">
              <tr>
                <th className="p-3 w-10 text-center border-r border-slate-200">STT</th>
                <th className="p-3 border-r border-slate-200">Tên quy tắc</th>
                <th className="p-3 border-r border-slate-200">Kiểu quy tắc</th>
                <th className="p-3 border-r border-slate-200 font-mono text-center">Tiền tố</th>
                <th className="p-3 border-r border-slate-200 text-center">Dấu ngăn cách</th>
                <th className="p-3 border-r border-slate-200 font-mono text-center">Mẫu xem trước</th>
                <th className="p-3 border-r border-slate-200 text-center">Mặc định</th>
                <th className="p-3 border-r border-slate-200 text-center">Trạng thái</th>
                <th className="p-3 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.map((rule, idx) => {
                const isLocked = Boolean(rule.isLocked);
                const isDef = !isLocked && (rule.isDefault || defaultRuleId === rule.id);
                const sample1 = formatOrderCode(rule, 1, '2026-01-01');
                const sample2 = formatOrderCode(rule, 2, '2026-01-01');
                const sample3 = formatOrderCode(rule, 3, '2026-01-01');

                return (
                  <tr
                    key={rule.id}
                    className={`transition-colors ${
                      isLocked ? 'bg-slate-50/90 opacity-75 hover:bg-slate-100/80' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="p-3 text-center text-slate-400 font-medium border-r border-slate-100">
                      {idx + 1}
                    </td>
                    <td className="p-3 font-bold text-slate-900 border-r border-slate-100">
                      <div className="flex items-center gap-1.5">
                        {isLocked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        ) : (
                          isDef && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                        )}
                        <span className={isLocked ? 'line-through text-slate-500' : ''}>{rule.name}</span>
                      </div>
                    </td>
                    <td className="p-3 border-r border-slate-100">
                      {rule.patternType === 'prefix_only' && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                          Theo ký tự ({rule.prefix || '—'})
                        </span>
                      )}
                      {rule.patternType === 'prefix_and_date' && (
                        <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-medium">
                          Ký tự + Ngày ({rule.prefix || '—'} + {rule.dateFormat || 'YYYYMMDD'})
                        </span>
                      )}
                      {rule.patternType === 'date_only' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                          Theo ngày tháng ({rule.dateFormat || 'YYYYMMDD'})
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center font-mono font-bold text-indigo-700 border-r border-slate-100">
                      {rule.prefix || '—'}
                    </td>
                    <td className="p-3 text-center font-mono font-bold text-slate-800 border-r border-slate-100">
                      {rule.separator ? `"${rule.separator}"` : '(Để trống)'}
                    </td>
                    <td className="p-3 text-center font-mono text-slate-700 border-r border-slate-100 bg-slate-50/50">
                      <span className="font-bold text-blue-700">{sample1}</span>, {sample2}, {sample3}...
                    </td>
                    <td className="p-3 text-center border-r border-slate-100">
                      {isLocked ? (
                        <span className="text-[11px] text-slate-400 italic">Đang khóa</span>
                      ) : isDef ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                          <Check className="w-3 h-3" /> Mặc định
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultRule(rule.id)}
                          className="px-2 py-0.5 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 font-medium text-[11px] transition-colors cursor-pointer"
                        >
                          Chọn làm mặc định
                        </button>
                      )}
                    </td>
                    <td className="p-3 text-center border-r border-slate-100">
                      {isLocked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-bold text-[11px]">
                          <Lock className="w-3 h-3" /> Đã khóa
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[11px]">
                          Đang mở
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleLockRule(rule.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                            isLocked
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                          }`}
                          title={
                            isLocked
                              ? 'Mở khóa quy tắc (hiển thị lại khi tạo đơn hàng mới)'
                              : 'Khóa quy tắc (ẩn khỏi danh sách khi tạo mới đơn hàng)'
                          }
                        >
                          {isLocked ? (
                            <>
                              <Unlock className="w-3 h-3" />
                              <span>Mở khóa</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Khóa</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditRule(rule)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md cursor-pointer transition-colors"
                          title="Chỉnh sửa quy tắc"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          disabled={rules.length <= 1}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                          title="Xóa quy tắc"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="p-3.5 bg-amber-50/60 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed">
          <span className="font-bold">Ghi chú về quy tắc tạo mã đơn:</span> Khi tạo đơn hàng mới, chỉ các quy tắc <strong>Đang mở</strong> mới được hiển thị để lựa chọn; các quy tắc <strong>Đã khóa</strong> sẽ bị ẩn khỏi danh sách tạo mới đơn hàng (nhưng vẫn giữ nguyên cho các đơn cũ đã tạo). Khi một đơn hàng phía trước bị xóa, hệ thống tự động cập nhật lại các đơn hàng phía sau theo thứ tự tăng dần liên tục của từng quy tắc.
        </div>
      </div>

      {/* Section 2.6: Quản lý nút Hoàn thành đơn hàng hàng loạt */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                Quản lý nút Hoàn thành đơn hàng hàng loạt
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Cấu hình chức năng tự động khi nhấn nút <strong>Hoàn thành hàng loạt</strong> tại thẻ <strong>Bán hàng (Đầu ra)</strong>
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border self-start sm:self-auto ${
              form.exportOrderDetailsOnBatchComplete
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {form.exportOrderDetailsOnBatchComplete
                ? 'ĐANG BẬT TẢI CHI TIẾT ĐƠN'
                : 'ĐANG TẮT TẢI CHI TIẾT ĐƠN'}
            </span>
          </span>
        </div>

        <div
          className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            form.exportOrderDetailsOnBatchComplete
              ? 'bg-emerald-50/50 border-emerald-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet
                className={`w-4 h-4 shrink-0 ${
                  form.exportOrderDetailsOnBatchComplete ? 'text-emerald-700' : 'text-slate-500'
                }`}
              />
              <span className="text-sm font-bold text-slate-900">
                Tải toàn bộ file Chi tiết đơn hàng (.xlsx) về máy đồng thời khi Hoàn thành hàng loạt
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Khi <strong>BẬT</strong> chức năng này, mỗi khi Admin nhấn nút <strong>Hoàn thành hàng loạt</strong> ở thẻ <strong>Bán hàng (Đầu ra)</strong>, phần mềm sẽ tự động xuất và tải file Excel <strong>Chi tiết đơn hàng</strong> của toàn bộ các đơn hàng được chọn về máy, đồng thời chuyển trạng thái các đơn đó sang <strong>Hoàn thành</strong>.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(form.exportOrderDetailsOnBatchComplete)}
              onClick={handleToggleExportOrderDetailsOnBatchComplete}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-hidden ${
                form.exportOrderDetailsOnBatchComplete ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
              title={
                form.exportOrderDetailsOnBatchComplete
                  ? 'Nhấn để TẮT tự động tải file Chi tiết đơn hàng'
                  : 'Nhấn để BẬT tự động tải file Chi tiết đơn hàng'
              }
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition duration-200 ${
                  form.exportOrderDetailsOnBatchComplete ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={handleToggleExportOrderDetailsOnBatchComplete}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                form.exportOrderDetailsOnBatchComplete
                  ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                  : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-xs'
              }`}
            >
              {form.exportOrderDetailsOnBatchComplete ? 'Tắt chức năng' : 'Bật chức năng'}
            </button>
          </div>
        </div>
      </div>

      {/* Section 2.7: Quản lý Biến động Giá bán */}
      {(() => {
        const isAlertEnabled = Boolean(form.enableSalePriceVarianceAlert);
        const thresholdPercent = form.salePriceVarianceThresholdPercent ?? 20;
        const compareModes = {
          average: form.salePriceVarianceCompareModes?.average ?? true,
          defaultPrice: form.salePriceVarianceCompareModes?.defaultPrice ?? true,
          profitMargin: form.salePriceVarianceCompareModes?.profitMargin ?? true,
        };
        const varianceCfg = getNormalizedPriceVarianceConfig(form);
        const todayYmd = getLocalTodayYMD();
        const firstDayOfMonth = `${todayYmd.slice(0, 7)}-01`;
        const firstDayOfYear = `${todayYmd.slice(0, 4)}-01-01`;
        const isInvalidDateRange =
          varianceCfg.effectiveStartDate > varianceCfg.effectiveEndDate;

        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">
                    Quản lý Biến động Giá bán (Cảnh báo lệch giá)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cảnh báo khi đơn giá bán của mặt hàng vượt quá biên độ % cho phép so với giá bán bình quân, giá bán mặc định hoặc giá bán theo tỷ suất lợi nhuận
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border self-start sm:self-auto ${
                  isAlertEnabled
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {isAlertEnabled ? 'ĐANG BẬT CẢNH BÁO GIÁ' : 'ĐANG TẮT CẢNH BÁO GIÁ'}
                </span>
              </span>
            </div>

            {/* ON/OFF Toggle Box */}
            <div
              className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isAlertEnabled
                  ? 'bg-amber-50/50 border-amber-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      isAlertEnabled ? 'text-amber-600' : 'text-slate-500'
                    }`}
                  />
                  <span className="text-sm font-bold text-slate-900">
                    Cảnh báo biến động giá bán quá lớn (vượt quá biên độ % giá)
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Khi <strong>BẬT</strong>, hệ thống sẽ tự động kiểm tra và hiển thị cảnh báo tại dòng chi tiết mặt hàng bán trong <strong>Danh sách mặt hàng bán khi lập Đơn hàng</strong>, trên bảng <strong>Danh sách đơn hàng</strong> và bảng <strong>Chi tiết đơn hàng</strong> để kịp thời rà soát lại đơn giá bán.
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  role="switch"
                  aria-checked={isAlertEnabled}
                  onClick={() =>
                    updatePriceVarianceSettings({
                      enableSalePriceVarianceAlert: !isAlertEnabled,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-hidden ${
                    isAlertEnabled ? 'bg-amber-500' : 'bg-slate-300'
                  }`}
                  title={
                    isAlertEnabled
                      ? 'Nhấn để TẮT cảnh báo biến động giá bán'
                      : 'Nhấn để BẬT cảnh báo biến động giá bán'
                  }
                >
                  <span
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition duration-200 ${
                      isAlertEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updatePriceVarianceSettings({
                      enableSalePriceVarianceAlert: !isAlertEnabled,
                    })
                  }
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    isAlertEnabled
                      ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                      : 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700 shadow-xs'
                  }`}
                >
                  {isAlertEnabled ? 'Tắt cảnh báo' : 'Bật cảnh báo'}
                </button>
              </div>
            </div>

            {/* Active Date Range Config */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Calendar className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-slate-800 uppercase">
                      Thời gian áp dụng cảnh báo (Từ ngày — Đến ngày)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Chỉ kiểm tra biến động giá đối với các đơn hàng trong khoảng thời gian này.{' '}
                      <strong className="text-slate-700">
                        Nếu thời điểm nào không điền, mặc nhiên được hiểu là đến thời điểm hiện tại ({formatDate(todayYmd)}).
                      </strong>
                    </p>
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updatePriceVarianceSettings({
                        salePriceVarianceStartDate: '',
                        salePriceVarianceEndDate: '',
                      })
                    }
                    className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer"
                    title="Để trống cả hai mốc thời điểm (mặc định theo ngày hiện tại)"
                  >
                    Hiện tại → Hiện tại
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updatePriceVarianceSettings({
                        salePriceVarianceStartDate: firstDayOfMonth,
                        salePriceVarianceEndDate: '',
                      })
                    }
                    className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer"
                    title="Áp dụng từ đầu tháng hiện tại đến thời điểm hiện tại"
                  >
                    Đầu tháng → Hiện tại
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updatePriceVarianceSettings({
                        salePriceVarianceStartDate: firstDayOfYear,
                        salePriceVarianceEndDate: '',
                      })
                    }
                    className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer"
                    title="Áp dụng từ đầu năm hiện tại đến thời điểm hiện tại"
                  >
                    Đầu năm → Hiện tại
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Từ ngày */}
                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800">
                      Áp dụng từ ngày
                    </label>
                    {form.salePriceVarianceStartDate ? (
                      <button
                        type="button"
                        onClick={() =>
                          updatePriceVarianceSettings({
                            salePriceVarianceStartDate: '',
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Xóa để mặc định theo thời điểm hiện tại"
                      >
                        <X className="w-3 h-3" />
                        <span>Xóa</span>
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        Mặc định: Hiện tại
                      </span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={form.salePriceVarianceStartDate || ''}
                    onChange={(e) =>
                      updatePriceVarianceSettings({
                        salePriceVarianceStartDate: e.target.value,
                      })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-amber-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    {form.salePriceVarianceStartDate
                      ? `Bắt đầu từ ngày ${formatDate(varianceCfg.effectiveStartDate)}`
                      : `Không điền → mặc nhiên là ngày hiện tại (${formatDate(varianceCfg.effectiveStartDate)})`}
                  </p>
                </div>

                {/* Đến ngày */}
                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800">
                      Áp dụng đến ngày
                    </label>
                    {form.salePriceVarianceEndDate ? (
                      <button
                        type="button"
                        onClick={() =>
                          updatePriceVarianceSettings({
                            salePriceVarianceEndDate: '',
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Xóa để mặc định theo thời điểm hiện tại"
                      >
                        <X className="w-3 h-3" />
                        <span>Xóa</span>
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        Mặc định: Hiện tại
                      </span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={form.salePriceVarianceEndDate || ''}
                    onChange={(e) =>
                      updatePriceVarianceSettings({
                        salePriceVarianceEndDate: e.target.value,
                      })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-amber-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    {form.salePriceVarianceEndDate
                      ? `Kết thúc hết ngày ${formatDate(varianceCfg.effectiveEndDate)}`
                      : `Không điền → mặc nhiên đến thời điểm hiện tại (${formatDate(varianceCfg.effectiveEndDate)})`}
                  </p>
                </div>
              </div>

              {isInvalidDateRange ? (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Lưu ý: Thời điểm <strong>Từ ngày ({formatDate(varianceCfg.effectiveStartDate)})</strong> đang lớn hơn <strong>Đến ngày ({formatDate(varianceCfg.effectiveEndDate)})</strong> nên tạm thời chưa có đơn hàng nào thuộc khoảng áp dụng.
                  </span>
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    <strong>Phạm vi áp dụng hiệu lực:</strong> Đơn hàng có ngày đặt{' '}
                    <strong>{formatPriceVarianceWindowLabel(varianceCfg)}</strong>.
                  </span>
                </div>
              )}
            </div>

            {/* Threshold & Comparison Modes Config */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Threshold % */}
              <div className="lg:col-span-5 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <label className="block text-xs font-bold text-slate-800 uppercase">
                  Biên độ % biến động giá tối đa cho phép (±%)
                </label>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Nếu đơn giá bán chênh lệch cao hơn hoặc thấp hơn mốc giá chuẩn quá tỷ lệ này, hệ thống sẽ bật cảnh báo.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="inline-flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      step="1"
                      value={thresholdPercent}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        updatePriceVarianceSettings({
                          salePriceVarianceThresholdPercent: val,
                        });
                      }}
                      className="w-24 px-3 py-1.5 border border-amber-300 rounded-lg text-center font-black text-amber-900 bg-white focus:ring-2 focus:ring-amber-500"
                    />
                    <span className="text-xs font-bold text-slate-700">%</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {[10, 15, 20, 30, 50].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          updatePriceVarianceSettings({
                            salePriceVarianceThresholdPercent: preset,
                          })
                        }
                        className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                          thresholdPercent === preset
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                        }`}
                      >
                        ±{preset}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Comparison References */}
              <div className="lg:col-span-7 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="text-xs font-bold text-slate-800 uppercase">
                  Các mốc giá dùng để so sánh phát hiện biến động
                </div>
                <p className="text-[11px] text-slate-500">
                  Cảnh báo khi đơn giá bán sau thuế chênh lệch vượt quá <strong>±{thresholdPercent}%</strong> so với bất kỳ mốc nào được tích chọn dưới đây:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer select-none hover:border-amber-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={compareModes.average}
                      onChange={(e) =>
                        updatePriceVarianceSettings({
                          salePriceVarianceCompareModes: {
                            ...compareModes,
                            average: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-800">Giá bán bình quân</div>
                      <div className="text-[10px] text-slate-500">BQ gia quyền các đơn khác</div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer select-none hover:border-amber-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={compareModes.defaultPrice}
                      onChange={(e) =>
                        updatePriceVarianceSettings({
                          salePriceVarianceCompareModes: {
                            ...compareModes,
                            defaultPrice: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-800">Giá bán mặc định</div>
                      <div className="text-[10px] text-slate-500">Theo Danh mục sản phẩm</div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer select-none hover:border-amber-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={compareModes.profitMargin}
                      onChange={(e) =>
                        updatePriceVarianceSettings({
                          salePriceVarianceCompareModes: {
                            ...compareModes,
                            profitMargin: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-800">Giá bán theo TSLN</div>
                      <div className="text-[10px] text-slate-500">Giá vốn tồn + Tỷ suất LN%</div>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Section 3: Company Details & FIFO Method */}
      <form onSubmit={handleSaveCompanySettings} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Building className="w-5 h-5 text-blue-600" />
            <h3 className="font-bold text-slate-800 text-base">
              Thông tin chung về đơn vị kinh doanh
            </h3>
          </div>
          <div className="text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
            Phương pháp xuất kho: <span className="font-bold">Nhập trước xuất trước (FIFO)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tên công ty / Cửa hàng
            </label>
            <input
              type="text"
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mã số thuế (MST)
            </label>
            <input
              type="text"
              required
              value={form.taxCode}
              onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Địa chỉ trụ sở / Cửa hàng
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Số điện thoại liên hệ
            </label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email
            </label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Số tài khoản ngân hàng
            </label>
            <input
              type="text"
              value={form.bankAccount}
              onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tên ngân hàng & Chi nhánh
            </label>
            <input
              type="text"
              value={form.bankName}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Người đại diện pháp luật / Giám đốc
          </label>
          <input
            type="text"
            value={form.representative}
            onChange={(e) => setForm({ ...form, representative: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>

        <div className="pt-3 border-t border-slate-200 flex justify-end">
          <button
            type="submit"
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition-all cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Lưu tất cả Cài đặt</span>
          </button>
        </div>
      </form>

      {/* Section 3.5: Thiết lập in phiếu bán hàng & Mã QR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Printer className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                Thiết lập In Phiếu Bán Hàng & Mã QR
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tích chọn các thông tin, cột dữ liệu muốn hiển thị khi in phiếu bán hàng và cấu hình mã QR thanh toán / tra cứu
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => {
                const inferred = inferBankBinFromName(form.bankName) || DEFAULT_SALES_INVOICE_PRINT_SETTINGS.qrBankBin;
                updatePrintCfg({
                  ...DEFAULT_SALES_INVOICE_PRINT_SETTINGS,
                  qrBankBin: inferred,
                });
              }}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Khôi phục mặc định
            </button>
            <button
              type="button"
              onClick={() => {
                const updated: AppSettings = {
                  ...form,
                  salesInvoicePrint: printCfg,
                };
                setForm(updated);
                onUpdateSettings(updated);
                alert('Đã lưu thiết lập in phiếu bán hàng & mã QR thành công!');
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Lưu thiết lập in phiếu</span>
            </button>
          </div>
        </div>

        {/* Title & Notes Customization */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tiêu đề phiếu bán hàng
            </label>
            <input
              type="text"
              value={printCfg.invoiceTitle}
              onChange={(e) => updatePrintCfg({ invoiceTitle: e.target.value })}
              placeholder="VD: PHIẾU BÁN HÀNG / HÓA ĐƠN BÁN HÀNG"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900"
            />
            <div className="flex flex-wrap gap-1.5 mt-1.5 text-[11px]">
              {['HÓA ĐƠN BÁN HÀNG', 'PHIẾU BÁN HÀNG', 'PHIẾU GIAO HÀNG'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updatePrintCfg({ invoiceTitle: preset })}
                  className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                    printCfg.invoiceTitle === preset
                      ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Dòng mô tả dưới tiêu đề
            </label>
            <input
              type="text"
              value={printCfg.invoiceSubtitle}
              onChange={(e) => updatePrintCfg({ invoiceSubtitle: e.target.value })}
              placeholder="(Liên 1: Lưu nội bộ - Liên 2: Giao cho khách hàng)"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm text-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Lời cảm ơn cuối phiếu
            </label>
            <input
              type="text"
              value={printCfg.thankYouNote}
              onChange={(e) => updatePrintCfg({ thankYouNote: e.target.value })}
              placeholder="Cảm ơn Quý khách đã tin tưởng và ủng hộ chúng tôi!"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm text-slate-800"
            />
          </div>
        </div>

        {/* Field Selection Checkboxes Grid */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-blue-600" />
              <h4 className="text-sm font-bold text-slate-800">
                Tích chọn các thông tin muốn in trên phiếu bán hàng
              </h4>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() =>
                  updatePrintCfg({
                    showCompanyName: true,
                    showCompanyTaxCode: true,
                    showCompanyAddress: true,
                    showCompanyContact: true,
                    showCompanyBank: true,
                    showOrderCodeAndDate: true,
                    showInvoiceSubtitle: true,
                    showCustomerName: true,
                    showCustomerCode: true,
                    showCustomerTaxOrId: true,
                    showCustomerAddress: true,
                    showPaymentMethod: true,
                    showOrderNotes: true,
                    showColStt: true,
                    showColProductCode: true,
                    showColUnit: true,
                    showColPostTaxPrice: true,
                    showColPreTaxPrice: true,
                    showColSubtotal: true,
                    showColVatRate: true,
                    showColVatAmount: true,
                    showColItemDiscount: true,
                    showSummaryPreTax: true,
                    showSummaryVat: true,
                    showSummaryDiscount: true,
                    showSummaryPaidAndDebt: true,
                    showAmountInWords: true,
                    showCreatorAndStatus: true,
                    showThankYouNote: true,
                    showSignatures: true,
                  })
                }
                className="text-blue-600 hover:underline font-semibold cursor-pointer"
              >
                Chọn tất cả
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  updatePrintCfg({
                    showCompanyTaxCode: false,
                    showCompanyAddress: true,
                    showCompanyContact: true,
                    showCompanyBank: false,
                    showInvoiceSubtitle: false,
                    showCustomerCode: false,
                    showCustomerTaxOrId: false,
                    showColProductCode: false,
                    showColPreTaxPrice: false,
                    showColSubtotal: false,
                    showColVatRate: false,
                    showColVatAmount: false,
                    showColItemDiscount: false,
                    showSummaryPreTax: false,
                    showSummaryVat: false,
                    showSummaryDiscount: false,
                    showCreatorAndStatus: false,
                  })
                }
                className="text-slate-600 hover:text-slate-900 hover:underline font-medium cursor-pointer"
              >
                Mẫu phiếu rút gọn (Bán lẻ)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 pt-2">
            {/* Column 1: Đơn vị & Tiêu đề */}
            <div className="space-y-2.5 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
              <div className="text-xs font-bold text-slate-800 uppercase tracking-wide pb-1.5 border-b border-slate-200">
                1. Thông tin đơn vị bán
              </div>
              {(
                [
                  ['showCompanyName', 'Tên công ty / Cửa hàng'],
                  ['showCompanyTaxCode', 'Mã số thuế đơn vị'],
                  ['showCompanyAddress', 'Địa chỉ trụ sở / Cửa hàng'],
                  ['showCompanyContact', 'Số điện thoại & Email'],
                  ['showCompanyBank', 'Số tài khoản & Ngân hàng'],
                  ['showOrderCodeAndDate', 'Mã đơn hàng & Ngày lập'],
                  ['showInvoiceSubtitle', 'Dòng ghi chú liên dưới tiêu đề'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(printCfg[key])}
                    onChange={(e) => updatePrintCfg({ [key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {/* Column 2: Khách hàng & Đơn hàng */}
            <div className="space-y-2.5 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
              <div className="text-xs font-bold text-slate-800 uppercase tracking-wide pb-1.5 border-b border-slate-200">
                2. Thông tin khách hàng
              </div>
              {(
                [
                  ['showCustomerName', 'Tên khách hàng'],
                  ['showCustomerCode', 'Mã khách hàng'],
                  ['showCustomerTaxOrId', 'MST / CCCD khách hàng'],
                  ['showCustomerAddress', 'Địa chỉ giao hàng'],
                  ['showPaymentMethod', 'Phương thức thanh toán'],
                  ['showOrderNotes', 'Ghi chú đơn hàng'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(printCfg[key])}
                    onChange={(e) => updatePrintCfg({ [key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {/* Column 3: Cột bảng hàng hóa */}
            <div className="space-y-2.5 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
              <div className="text-xs font-bold text-slate-800 uppercase tracking-wide pb-1.5 border-b border-slate-200">
                3. Cột chi tiết hàng hóa
              </div>
              {(
                [
                  ['showColStt', 'Cột STT'],
                  ['showColProductCode', 'Mã hàng hóa (Mã HH)'],
                  ['showColUnit', 'Đơn vị tính (ĐVT_Bán)'],
                  ['showColPostTaxPrice', 'Đơn giá bán (Sau thuế)'],
                  ['showColPreTaxPrice', 'Đơn giá trước thuế'],
                  ['showColSubtotal', 'Thành tiền (Trước thuế)'],
                  ['showColVatRate', 'Thuế suất (%)'],
                  ['showColVatAmount', 'Tiền thuế GTGT'],
                  ['showColItemDiscount', 'Chiết khấu từng mặt hàng'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(printCfg[key])}
                    onChange={(e) => updatePrintCfg({ [key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
              ))}
              <p className="text-[11px] text-slate-500 pt-1">
                Tên HH, Số lượng và Tổng tiền thanh toán luôn được giữ lại.
              </p>
            </div>

            {/* Column 4: Tổng kết & Chân trang */}
            <div className="space-y-2.5 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
              <div className="text-xs font-bold text-slate-800 uppercase tracking-wide pb-1.5 border-b border-slate-200">
                4. Tổng kết & Chân trang
              </div>
              {(
                [
                  ['showSummaryPreTax', 'Tổng tiền hàng (Trước thuế)'],
                  ['showSummaryVat', 'Tổng thuế GTGT & chi tiết thuế'],
                  ['showSummaryDiscount', 'Chiết khấu hàng & tổng đơn'],
                  ['showSummaryPaidAndDebt', 'Đã thanh toán & Công nợ còn lại'],
                  ['showAmountInWords', 'Số tiền viết bằng chữ'],
                  ['showCreatorAndStatus', 'Người lập đơn & Trạng thái giao'],
                  ['showThankYouNote', 'Lời cảm ơn cuối phiếu'],
                  ['showSignatures', 'Khu vực chữ ký 3 bên'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(printCfg[key])}
                    onChange={(e) => updatePrintCfg({ [key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* QR Code Configuration + Live Preview */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-blue-600" />
              <h4 className="text-sm font-bold text-slate-800">
                Thiết lập Mã QR trên phiếu bán hàng
              </h4>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printCfg.showQrCode}
                onChange={(e) => updatePrintCfg({ showQrCode: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
              />
              <span>Hiển thị mã QR khi xem trước & in phiếu bán hàng</span>
            </label>
          </div>

          {printCfg.showQrCode && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left QR Form Controls */}
              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Loại nội dung mã QR
                  </label>
                  <select
                    value={printCfg.qrMode}
                    onChange={(e) =>
                      updatePrintCfg({ qrMode: e.target.value as SalesInvoicePrintSettings['qrMode'] })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 bg-white cursor-pointer"
                  >
                    <option value="vietqr">VietQR chuyển khoản ngân hàng (Chuẩn NAPAS)</option>
                    <option value="order_info">QR thông tin tra cứu đơn hàng</option>
                    <option value="custom">QR đường dẫn / nội dung tùy chỉnh</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vị trí đặt mã QR trên phiếu
                  </label>
                  <select
                    value={printCfg.qrPosition}
                    onChange={(e) =>
                      updatePrintCfg({
                        qrPosition: e.target.value as SalesInvoicePrintSettings['qrPosition'],
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 bg-white cursor-pointer"
                  >
                    <option value="footer_left">Cuối phiếu (Bên trái bảng tổng tiền)</option>
                    <option value="header_right">Đầu phiếu (Góc phải dưới mã đơn hàng)</option>
                  </select>
                </div>

                {printCfg.qrMode === 'vietqr' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Ngân hàng nhận chuyển khoản (Mã BIN VietQR)
                      </label>
                      <select
                        value={printCfg.qrBankBin}
                        onChange={(e) => updatePrintCfg({ qrBankBin: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 bg-white cursor-pointer"
                      >
                        {VIETNAM_BANKS.map((bank) => (
                          <option key={bank.bin} value={bank.bin}>
                            {bank.shortName} ({bank.bin}) — {bank.name}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Số tài khoản đang dùng:{' '}
                        <span className="font-mono font-bold text-slate-800">
                          {form.bankAccount ? form.bankAccount : 'Chưa nhập (lấy ở mục Thông tin đơn vị phía trên)'}
                        </span>
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Số tiền gắn tự động vào mã VietQR
                      </label>
                      <select
                        value={printCfg.qrAmountSource}
                        onChange={(e) =>
                          updatePrintCfg({
                            qrAmountSource: e.target.value as SalesInvoicePrintSettings['qrAmountSource'],
                          })
                        }
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 bg-white cursor-pointer"
                      >
                        <option value="debt_or_total">Công nợ còn lại (nếu đã trả bớt) hoặc Tổng đơn</option>
                        <option value="total_amount">Luôn gắn Tổng tiền thanh toán của đơn</option>
                        <option value="none">Không gắn sẵn số tiền (khách tự nhập)</option>
                      </select>
                    </div>
                  </>
                )}

                {printCfg.qrMode === 'custom' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Đường dẫn URL hoặc nội dung tùy chỉnh
                    </label>
                    <input
                      type="text"
                      value={printCfg.qrCustomText}
                      onChange={(e) => updatePrintCfg({ qrCustomText: e.target.value })}
                      placeholder="VD: https://zalo.me/0988123456 hoặc Tra cuu don {orderCode}"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 bg-white"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Hỗ trợ biến tự động: <code className="font-mono">{'{orderCode}'}</code>,{' '}
                      <code className="font-mono">{'{totalAmount}'}</code>,{' '}
                      <code className="font-mono">{'{customerName}'}</code>,{' '}
                      <code className="font-mono">{'{orderDate}'}</code>
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Chú thích hiển thị cạnh / dưới mã QR
                  </label>
                  <input
                    type="text"
                    value={printCfg.qrCaption}
                    onChange={(e) => updatePrintCfg({ qrCaption: e.target.value })}
                    placeholder="Quét mã QR để thanh toán"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kích thước mã QR trên bản in
                  </label>
                  <select
                    value={printCfg.qrSize}
                    onChange={(e) =>
                      updatePrintCfg({ qrSize: e.target.value as SalesInvoicePrintSettings['qrSize'] })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 bg-white cursor-pointer"
                  >
                    <option value="small">Nhỏ (78 px)</option>
                    <option value="medium">Vừa (96 px — Khuyên dùng)</option>
                    <option value="large">Lớn (120 px)</option>
                  </select>
                </div>
              </div>

              {/* Right Live QR Preview */}
              <div className="lg:col-span-4 bg-slate-50/70 p-4 rounded-xl border border-slate-200 flex flex-col items-center justify-center text-center space-y-2">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Xem trước mã QR mẫu (Đơn DH-001)
                </span>
                {previewQrDataUrl ? (
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl inline-block">
                    <img
                      src={previewQrDataUrl}
                      alt="Xem trước mã QR phiếu bán hàng"
                      className="w-28 h-28 object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-28 h-28 flex items-center justify-center bg-white border border-slate-200 rounded-xl text-xs text-slate-400">
                    Đang tạo QR...
                  </div>
                )}
                {printCfg.qrCaption && (
                  <div className="text-xs font-bold text-slate-800">{printCfg.qrCaption}</div>
                )}
                {previewQrSubLabel && (
                  <div className="text-[11px] font-mono tabular-nums text-slate-600">
                    {previewQrSubLabel}
                  </div>
                )}
                {printCfg.qrMode === 'vietqr' && !form.bankAccount && (
                  <p className="text-[11px] text-amber-700 leading-snug">
                    Chưa có Số tài khoản ngân hàng — tạm hiển thị QR thông tin đơn hàng cho đến khi bạn nhập Số TK.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 3.6: Cài đặt Giao diện hiển thị (Theme Selector) */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-xl border ${
                activeUiTheme === 'enterprise_minimal'
                  ? 'bg-[#007AFF]/10 text-[#007AFF] border-[#007AFF]/30'
                  : activeUiTheme === 'modern_saas'
                  ? 'bg-sky-50 text-[#005A9E] border-sky-200'
                  : 'bg-blue-50 text-blue-600 border-blue-200'
              }`}
            >
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Cài đặt Giao diện Hiển thị
              </h2>
              <p className="text-xs text-slate-500">
                Chọn phong cách giao diện phù hợp cho toàn bộ phần mềm (áp dụng và lưu tự động ngay khi chọn)
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border self-start sm:self-auto ${
              activeUiTheme === 'enterprise_minimal'
                ? 'bg-[#007AFF]/10 text-[#007AFF] border-[#007AFF]/30'
                : activeUiTheme === 'modern_saas'
                ? 'bg-sky-50 text-[#005A9E] border-sky-200'
                : 'bg-blue-50 text-blue-700 border-blue-200'
            }`}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>
              Đang dùng:{' '}
              {activeUiTheme === 'enterprise_minimal'
                ? 'Giao diện 3 — MacBook Form'
                : activeUiTheme === 'modern_saas'
                ? 'Giao diện 2 — Windown Form'
                : 'Giao diện 1 — Mặc định'}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Option 1: Classic Theme */}
          <button
            type="button"
            onClick={() => handleSelectUiTheme('classic')}
            className={`text-left rounded-xl p-4 border-2 transition-all cursor-pointer flex flex-col gap-3 ${
              activeUiTheme === 'classic'
                ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/20'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
            }`}
          >
            {/* Visual Mini Preview */}
            <div className="w-full h-28 rounded-lg border border-slate-200 bg-slate-100/90 p-2 flex gap-2 overflow-hidden">
              <div className="w-16 shrink-0 space-y-1">
                <div className="h-5 rounded-lg bg-blue-600 flex items-center px-1.5 gap-1">
                  <span className="w-2 h-2 rounded-sm bg-white/80" />
                  <span className="h-1.5 w-8 rounded bg-white/90" />
                </div>
                <div className="h-4 rounded-lg bg-white border border-slate-200/70" />
                <div className="h-4 rounded-lg bg-white border border-slate-200/70" />
                <div className="h-4 rounded-lg bg-white border border-slate-200/70" />
              </div>
              <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                <div className="h-5 rounded-lg bg-white border border-slate-200 flex items-center justify-between px-2">
                  <span className="h-1.5 w-12 rounded bg-slate-700" />
                  <span className="h-3 w-9 rounded bg-blue-600" />
                </div>
                <div className="flex-1 rounded-lg bg-white border border-slate-200 p-2 flex flex-col justify-between">
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-6 rounded bg-slate-50 border border-slate-200" />
                    <div className="h-6 rounded bg-blue-50 border border-blue-200" />
                    <div className="h-6 rounded bg-emerald-50 border border-emerald-200" />
                  </div>
                  <div className="h-2.5 w-3/4 rounded bg-slate-100" />
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 mt-auto">
              <div>
                <span className="font-bold text-sm text-slate-900 block">
                  Giao diện 1: Cổ điển Xanh dương
                </span>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Thanh điều hướng sáng nổi trên nền xám nhẹ, màu nhấn xanh dương & indigo truyền thống.
                </p>
              </div>
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  activeUiTheme === 'classic'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {activeUiTheme === 'classic' && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{activeUiTheme === 'classic' ? 'Đang chọn' : 'Chọn'}</span>
              </span>
            </div>
          </button>

          {/* Option 2: Windown Form Theme */}
          <button
            type="button"
            onClick={() => handleSelectUiTheme('modern_saas')}
            className={`text-left rounded-xl p-4 border-2 transition-all cursor-pointer flex flex-col gap-3 ${
              activeUiTheme === 'modern_saas'
                ? 'border-[#0078D7] bg-sky-50/45 ring-2 ring-[#0078D7]/20'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
            }`}
          >
            {/* Visual Mini Preview: Classic Windows Form Desktop App */}
            <div className="w-full h-28 rounded-[3px] border border-[#005A9E] bg-[#F0F0F0] flex flex-col overflow-hidden">
              {/* Top Windows Blue Title Bar */}
              <div className="h-5 bg-gradient-to-b from-[#0A64AD] to-[#004C8A] px-2 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[1px] bg-white/85" />
                  <span className="h-1.5 w-14 rounded-[1px] bg-white/95" />
                </div>
                <div className="flex items-center gap-1">
                  <span className="h-2.5 w-6 rounded-[2px] bg-white" />
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#D13438]" />
                </div>
              </div>
              <div className="flex-1 flex min-h-0">
                {/* Left Windows Explorer Panel */}
                <div className="w-16 shrink-0 bg-[#F4F6F9] border-r border-[#C5C8CE] p-1 space-y-1">
                  <div className="h-3.5 rounded-[2px] bg-[#CCE4F7] border border-[#0078D7] flex items-center px-1 gap-1">
                    <span className="w-1.5 h-1.5 rounded-[1px] bg-[#0078D7]" />
                    <span className="h-1 w-8 rounded-[1px] bg-[#003E73]" />
                  </div>
                  <div className="h-3 rounded-[2px] bg-white border border-[#D1D5DB]" />
                  <div className="h-3 rounded-[2px] bg-white border border-[#D1D5DB]" />
                </div>
                {/* Right WinForms GroupBox + DataGridView */}
                <div className="flex-1 p-1.5 flex flex-col gap-1 min-w-0">
                  <div className="h-4 rounded-[2px] bg-white border border-[#C5C8CE] flex items-center justify-between px-1.5">
                    <span className="h-1.5 w-12 rounded-[1px] bg-slate-700" />
                    <span className="h-2.5 w-8 rounded-[2px] bg-[#0078D7]" />
                  </div>
                  <div className="flex-1 rounded-[2px] bg-white border border-[#C5C8CE] overflow-hidden flex flex-col">
                    <div className="h-3 bg-[#E6EBF2] border-b border-[#B8BEC8] grid grid-cols-3 divide-x divide-[#D1D5DB]" />
                    <div className="flex-1 grid grid-cols-3 divide-x divide-[#ECEFF4] bg-white">
                      <div className="p-1 flex items-center justify-center text-[7px] font-bold text-slate-700 tabular-nums">125.000</div>
                      <div className="p-1 flex items-center justify-center text-[7px] font-bold text-[#107C10] tabular-nums">+42.500</div>
                      <div className="p-1 flex items-center justify-center text-[7px] font-bold text-[#D13438] tabular-nums">-8.200</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 mt-auto">
              <div>
                <span className="font-bold text-sm text-slate-900 block">
                  Giao diện 2: Windown Form
                </span>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Thanh tiêu đề xanh Windows <code className="font-mono text-[11px]">#005A9E</code>, nền form <code className="font-mono text-[11px]">#F0F0F0</code>, bảng DataGridView kẻ ô rõ nét, nút và khung góc vuông 3px.
                </p>
              </div>
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  activeUiTheme === 'modern_saas'
                    ? 'bg-[#0078D7] text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {activeUiTheme === 'modern_saas' && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{activeUiTheme === 'modern_saas' ? 'Đang chọn' : 'Chọn'}</span>
              </span>
            </div>
          </button>

          {/* Option 3: MacBook Form (macOS Desktop Window Design) */}
          <button
            type="button"
            onClick={() => handleSelectUiTheme('enterprise_minimal')}
            className={`text-left rounded-xl p-4 border-2 transition-all cursor-pointer flex flex-col gap-3 ${
              activeUiTheme === 'enterprise_minimal'
                ? 'border-[#007AFF] bg-[#F5F9FF] ring-2 ring-[#007AFF]/20'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
            }`}
          >
            {/* Visual Mini Preview: MacBook macOS Window */}
            <div className="w-full h-28 rounded-xl border border-[#D1D1D6] bg-[#F5F5F7] flex overflow-hidden shadow-2xs">
              {/* macOS Light Frosted Finder Sidebar with Traffic Lights */}
              <div className="w-16 shrink-0 bg-[#ECECEF] border-r border-[#D1D1D6] p-1.5 space-y-1">
                {/* Traffic lights */}
                <div className="flex items-center gap-0.5 px-0.5 pb-1 border-b border-[#D8D8DD]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF5F56]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FFBD2E]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#27C93F]" />
                </div>
                <div className="h-3.5 rounded-md bg-[#007AFF] flex items-center px-1">
                  <span className="h-1 w-9 rounded bg-white" />
                </div>
                <div className="h-3 rounded px-1 flex items-center">
                  <span className="h-1 w-8 rounded bg-[#8E8E93]" />
                </div>
                <div className="h-3 rounded px-1 flex items-center">
                  <span className="h-1 w-7 rounded bg-[#8E8E93]" />
                </div>
              </div>
              {/* Right macOS Unified Toolbar + Apple Sheets */}
              <div className="flex-1 flex flex-col min-w-0">
                <div className="h-5 bg-[#FBFBFD] border-b border-[#E5E5EA] px-2 flex items-center justify-between gap-1">
                  <span className="h-1.5 w-14 rounded bg-[#8E8E93]" />
                  <div className="flex items-center gap-1">
                    <span className="h-2.5 w-6 rounded bg-[#248A3D]" />
                    <span className="h-2.5 w-7 rounded bg-[#007AFF]" />
                  </div>
                </div>
                <div className="flex-1 p-1.5 space-y-1.5">
                  <div className="h-5 rounded-md bg-white border border-[#E5E5EA] px-1.5 flex items-center justify-between">
                    <div className="flex items-center gap-0.5 bg-[#F2F2F7] p-0.5 rounded">
                      <span className="h-2.5 w-6 rounded bg-white shadow-2xs" />
                      <span className="h-2.5 w-6 rounded" />
                    </div>
                    <span className="h-2.5 w-7 rounded bg-[#007AFF]" />
                  </div>
                  <div className="flex-1 rounded-md bg-white border border-[#E5E5EA] p-1.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="h-1.5 w-10 rounded bg-[#1D1D1F]" />
                      <div className="flex gap-1">
                        <span className="h-2 w-6 rounded-full bg-blue-100" />
                        <span className="h-2 w-6 rounded-full bg-emerald-100" />
                      </div>
                    </div>
                    <div className="h-2 w-full rounded bg-[#F5F5F7]" />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 mt-auto">
              <div>
                <span className="font-bold text-sm text-slate-900 block">
                  Giao diện 3: MacBook Form
                </span>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Thanh điều hướng macOS mờ <code className="font-mono text-[11px]">#ECECEF</code> kèm 3 nút đèn giao thông, thanh công cụ thống nhất, nền <code className="font-mono text-[11px]">#F5F5F7</code> & điểm nhấn xanh Apple <code className="font-mono text-[11px]">#007AFF</code>.
                </p>
              </div>
              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  activeUiTheme === 'enterprise_minimal'
                    ? 'bg-[#007AFF] text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {activeUiTheme === 'enterprise_minimal' && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{activeUiTheme === 'enterprise_minimal' ? 'Đang chọn' : 'Chọn'}</span>
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Section 4: Database reset options (CHỈ DÀNH CHO TÀI KHOẢN ADMIN) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-rose-600" />
            <h3 className="font-bold text-slate-800 text-base">
              Quản lý Dữ liệu Hệ thống (Reset & Khởi tạo)
            </h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border self-start sm:self-auto ${
              isAdmin
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Chỉ dành cho tài khoản Admin</span>
          </span>
        </div>

        {!isAdmin && (
          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 flex items-center gap-2.5 text-xs text-amber-900">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Tài khoản hiện tại không có quyền sử dụng chức năng <strong>Reset & Khởi tạo dữ liệu hệ thống</strong>. Vui lòng đăng nhập bằng tài khoản <strong>Admin</strong> để thực hiện thao tác này.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div
            className={`p-4 rounded-xl border flex flex-col justify-between space-y-3 ${
              isAdmin
                ? 'border-rose-200 bg-rose-50/50'
                : 'border-slate-200 bg-slate-50/60 opacity-70'
            }`}
          >
            <div>
              <h4 className={`font-bold text-sm ${isAdmin ? 'text-rose-900' : 'text-slate-600'}`}>
                Tạo dữ liệu mới trống
              </h4>
              <p className={`text-xs mt-1 leading-relaxed ${isAdmin ? 'text-rose-700' : 'text-slate-500'}`}>
                Xóa toàn bộ khách hàng, sản phẩm, phiếu nhập và đơn hàng. Hệ thống sẽ ở trạng thái trắng để bắt đầu đưa dữ liệu thực tế vào.
              </p>
            </div>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShowConfirmResetEmpty(true)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs self-start cursor-pointer shadow-sm"
              >
                Làm trống toàn bộ cơ sở dữ liệu
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-200 text-slate-500 font-bold text-xs self-start cursor-not-allowed"
                title="Chỉ tài khoản Admin mới được phép thực hiện chức năng này"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Làm trống toàn bộ cơ sở dữ liệu (Chỉ Admin)</span>
              </button>
            )}
          </div>

          <div
            className={`p-4 rounded-xl border flex flex-col justify-between space-y-3 ${
              isAdmin
                ? 'border-slate-200 bg-slate-50'
                : 'border-slate-200 bg-slate-50/60 opacity-70'
            }`}
          >
            <div>
              <h4 className={`font-bold text-sm ${isAdmin ? 'text-slate-900' : 'text-slate-600'}`}>
                Khôi phục dữ liệu mẫu ban đầu
              </h4>
              <p className={`text-xs mt-1 leading-relaxed ${isAdmin ? 'text-slate-600' : 'text-slate-500'}`}>
                Nạp lại dữ liệu mẫu về thiết bị điện Panasonic, Rạng Đông, Cadivi và các đơn hàng mẫu để kiểm thử tính năng FIFO, in ấn và báo cáo.
              </p>
            </div>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShowConfirmResetSample(true)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs self-start cursor-pointer shadow-sm"
              >
                Nạp lại dữ liệu mẫu Demo
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-200 text-slate-500 font-bold text-xs self-start cursor-not-allowed"
                title="Chỉ tài khoản Admin mới được phép thực hiện chức năng này"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Nạp lại dữ liệu mẫu Demo (Chỉ Admin)</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Modal Confirm Reset Empty */}
      {isAdmin && showConfirmResetEmpty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-lg text-slate-900">Xác nhận làm trống cơ sở dữ liệu?</h3>
            <p className="text-xs text-slate-600">
              Thao tác này sẽ xóa sạch toàn bộ hàng hóa, phiếu nhập, đơn hàng và công nợ trên thiết bị này.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmResetEmpty(false)}
                className="px-4 py-2 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isAdmin) return;
                  onResetEmptyData();
                  setShowConfirmResetEmpty(false);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Đồng ý làm trống dữ liệu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirm Reset Sample */}
      {isAdmin && showConfirmResetSample && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto">
              <RotateCcw className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-lg text-slate-900">Nạp lại dữ liệu mẫu Demo?</h3>
            <p className="text-xs text-slate-600">
              Hệ thống sẽ nạp lại các đơn hàng, phiếu nhập kho Cadivi, Rạng Đông, Panasonic để trải nghiệm.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmResetSample(false)}
                className="px-4 py-2 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isAdmin) return;
                  onResetSampleData();
                  setShowConfirmResetSample(false);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Đồng ý nạp mẫu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Thêm / Sửa Quy tắc tạo mã đơn */}
      {isRuleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-indigo-700 to-blue-700 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tags className="w-5 h-5 text-indigo-200" />
                <h3 className="font-bold text-base">
                  {editingRule ? 'Chỉnh sửa Quy tắc tạo mã đơn' : 'Thêm Quy tắc tạo mã đơn mới'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRuleModalOpen(false)}
                className="p-1.5 text-indigo-200 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tên quy tắc <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Ví dụ: Đơn bán hàng chuẩn (DH-), Đơn nội bộ (NB-)..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-medium text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Kiểu quy tắc
                  </label>
                  <select
                    value={rulePatternType}
                    onChange={(e) => setRulePatternType(e.target.value as OrderCodePatternType)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 bg-white cursor-pointer"
                  >
                    <option value="prefix_only">Theo ký tự (VD: DH-1)</option>
                    <option value="prefix_and_date">Ký tự + Ngày tháng (VD: DH-20260101-1)</option>
                    <option value="date_only">Theo ngày tháng (VD: 20260101-1)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Tiền tố ký tự (Prefix)
                  </label>
                  <input
                    type="text"
                    value={rulePrefix}
                    onChange={(e) => setRulePrefix(e.target.value)}
                    placeholder="VD: DH, NB, BH..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono font-bold text-indigo-800 uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Dấu ngăn cách
                  </label>
                  <input
                    type="text"
                    value={ruleSeparator}
                    onChange={(e) => setRuleSeparator(e.target.value)}
                    placeholder="VD: -, ;, , hoặc để trống"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono font-bold text-center text-slate-900"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5 text-center">
                    (Có thể là -, ;, , hoặc để trống)
                  </span>
                </div>

                {rulePatternType !== 'prefix_only' ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Định dạng ngày
                    </label>
                    <select
                      value={ruleDateFormat}
                      onChange={(e) => setRuleDateFormat(e.target.value as any)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 bg-white cursor-pointer"
                    >
                      <option value="YYYYMMDD">YYYYMMDD (20260101)</option>
                      <option value="YYMMDD">YYMMDD (260101)</option>
                      <option value="DDMMYYYY">DDMMYYYY (01012026)</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Định dạng ngày
                    </label>
                    <div className="px-3 py-2 bg-slate-100 rounded-xl text-xs text-slate-400 text-center font-medium">
                      Không áp dụng
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Chữ số tối thiểu STT
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={ruleMinDigits}
                    onChange={(e) => setRuleMinDigits(parseInt(e.target.value) || 1)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-center text-slate-900"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5 text-center">
                    (1: 1,2,3; 2: 01,02; 3: 001)
                  </span>
                </div>
              </div>

              {/* Live Preview Box */}
              <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-1">
                <span className="text-xs font-bold text-indigo-900 block">
                  Mẫu xem trước mã đơn hàng sẽ sinh:
                </span>
                <div className="font-mono text-sm font-bold text-indigo-800 flex flex-wrap items-center gap-2">
                  <span className="px-2 py-1 bg-white rounded-lg border border-indigo-200 shadow-2xs">
                    {formatOrderCode(
                      {
                        id: 'preview',
                        name: '',
                        patternType: rulePatternType,
                        prefix: rulePrefix,
                        separator: ruleSeparator,
                        dateFormat: ruleDateFormat,
                        minDigits: ruleMinDigits,
                        isDefault: false,
                      },
                      1,
                      '2026-01-01'
                    )}
                  </span>
                  <span>→</span>
                  <span className="px-2 py-1 bg-white rounded-lg border border-indigo-200 shadow-2xs">
                    {formatOrderCode(
                      {
                        id: 'preview',
                        name: '',
                        patternType: rulePatternType,
                        prefix: rulePrefix,
                        separator: ruleSeparator,
                        dateFormat: ruleDateFormat,
                        minDigits: ruleMinDigits,
                        isDefault: false,
                      },
                      2,
                      '2026-01-01'
                    )}
                  </span>
                  <span>→</span>
                  <span className="px-2 py-1 bg-white rounded-lg border border-indigo-200 shadow-2xs">
                    {formatOrderCode(
                      {
                        id: 'preview',
                        name: '',
                        patternType: rulePatternType,
                        prefix: rulePrefix,
                        separator: ruleSeparator,
                        dateFormat: ruleDateFormat,
                        minDigits: ruleMinDigits,
                        isDefault: false,
                      },
                      3,
                      '2026-01-01'
                    )}
                  </span>
                </div>
              </div>

              {/* Default & Lock checkboxes */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleIsDefault}
                    disabled={ruleIsLocked}
                    onChange={(e) => setRuleIsDefault(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                  />
                  <span className={`text-xs font-semibold ${ruleIsLocked ? 'text-slate-400' : 'text-slate-800'}`}>
                    Đặt làm quy tắc mặc định khi tạo đơn hàng mới
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleIsLocked}
                    onChange={(e) => {
                      const locked = e.target.checked;
                      setRuleIsLocked(locked);
                      if (locked) setRuleIsDefault(false);
                    }}
                    className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-amber-900 flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    Khóa quy tắc (không hiển thị khi tạo mới đơn hàng)
                  </span>
                </label>
              </div>

              {/* Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsRuleModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-sm transition-colors"
                >
                  {editingRule ? 'Cập nhật quy tắc' : 'Lưu quy tắc mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
