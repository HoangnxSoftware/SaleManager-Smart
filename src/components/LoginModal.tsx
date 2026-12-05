import React, { useState, useEffect, useRef } from 'react';
import { AppData, AppUser, DatabaseProfile, InitialSheetLoadStatus } from '../types';
import { useConfirm } from '../context/ConfirmContext';
import {
  loadDatabaseProfiles,
  getLastUsedDatabaseId,
  setLastUsedDatabaseId,
  createNewDatabase,
  deleteDatabaseProfile,
  DEMO_DATABASE_ID,
  DEFAULT_OFFICIAL_ADMIN_PASSWORD,
  DEFAULT_DEMO_PASSWORD,
  resetOfficialAdminPassword,
  saveData,
} from '../services/storage';
import {
  googleSignIn,
  listSpreadsheetsInFolder,
  createDatabaseSpreadsheetOnDrive,
  getAccessToken,
  loadDataFromGoogleSheets,
  syncDataToGoogleSheets,
  DRIVE_FOLDER_NAME,
  getGoogleDriveConnectionState,
  subscribeGoogleAuthState,
  hasGoogleAccessToken,
  GoogleDriveConnectionState,
} from '../services/googleDriveSheets';
import {
  AlertTriangle,
  Lock,
  User,
  LogIn,
  Database,
  PlusCircle,
  Cloud,
  CheckCircle2,
  Building,
  Building2,
  RefreshCw,
  Sparkles,
  ExternalLink,
  X,
  FileSpreadsheet,
  Link2,
  Trash2,
  Eye,
  EyeOff,
  KeyRound,
  Phone,
  FolderOpen,
  ArrowRightLeft,
} from 'lucide-react';

interface LoginModalProps {
  currentUser: AppUser | null;
  users: AppUser[];
  currentDatabaseId: string;
  onSelectDatabase: (databaseId: string) => void;
  onLogin: (user: AppUser, databaseId: string) => void;
  onDatabaseCreated: (newProfile: DatabaseProfile) => void;
  onUsersUpdated?: (updatedUsers: AppUser[], databaseId: string) => void;
  onClose?: () => void;
  initialSheetLoadStatus?: InitialSheetLoadStatus;
  initialSheetLoadMessage?: string | null;
  onPullFromSheets?: (databaseId: string) => Promise<AppData | null>;
  sheetSummary?: {
    orders: number;
    products: number;
    customers: number;
    purchases: number;
    lastSyncedAt?: string;
  } | null;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  currentUser: _currentUser,
  users,
  currentDatabaseId,
  onSelectDatabase,
  onLogin,
  onDatabaseCreated,
  onUsersUpdated,
  onClose,
  initialSheetLoadStatus = 'idle',
  initialSheetLoadMessage,
  onPullFromSheets,
  sheetSummary,
}) => {
  const confirm = useConfirm();

  // Database profiles
  const [profiles, setProfiles] = useState<DatabaseProfile[]>(() => loadDatabaseProfiles());
  const [selectedDbId, setSelectedDbId] = useState<string>(() => {
    return currentDatabaseId || getLastUsedDatabaseId();
  });
  const [lastEnterpriseDbId, setLastEnterpriseDbId] = useState<string>(() => {
    const initialId = currentDatabaseId || getLastUsedDatabaseId();
    if (initialId && initialId !== DEMO_DATABASE_ID) return initialId;
    const firstEnt = loadDatabaseProfiles().find((p) => !p.isDemo);
    return firstEnt?.id || '';
  });
  const [loginMode, setLoginMode] = useState<'enterprise' | 'demo'>(() => {
    const initialId = currentDatabaseId || getLastUsedDatabaseId();
    return initialId === DEMO_DATABASE_ID ? 'demo' : 'enterprise';
  });

  // Login form fields (NEVER auto-fill password)
  const [selectedAccountUsername, setSelectedAccountUsername] = useState<string>('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [isResettingAdminPass, setIsResettingAdminPass] = useState(false);

  // Create new database modal state
  const [showCreateDbModal, setShowCreateDbModal] = useState(false);
  const [newDbName, setNewDbName] = useState('');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newTaxCode, setNewTaxCode] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [createGoogleSheetAlso, setCreateGoogleSheetAlso] = useState(true);
  const [isCreatingDb, setIsCreatingDb] = useState(false);
  const [createDbStatusMsg, setCreateDbStatusMsg] = useState<string | null>(null);

  // Inline link/ID sheet state
  const [sheetUrlOrIdInput, setSheetUrlOrIdInput] = useState('');
  const [linkSheetError, setLinkSheetError] = useState<string | null>(null);
  const [isLinkingSheet, setIsLinkingSheet] = useState(false);

  // Drive connection state (MANDATORY before login)
  const [googleConn, setGoogleConn] = useState<GoogleDriveConnectionState>(() =>
    getGoogleDriveConnectionState()
  );
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleConnectError, setGoogleConnectError] = useState<string | null>(null);

  // Drive scan state (merged cleanly into the Database List box)
  const [isScanningDrive, setIsScanningDrive] = useState(false);
  const [connectingDriveFileId, setConnectingDriveFileId] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<Array<{ id: string; name: string }>>([]);
  const [driveStatusNote, setDriveStatusNote] = useState<string | null>(null);

  const enterpriseProfiles = profiles.filter((p) => !p.isDemo);
  const activeProfile = profiles.find((p) => p.id === selectedDbId) || profiles[0];
  const isSelectedDbDemo = activeProfile?.isDemo ?? selectedDbId === DEMO_DATABASE_ID;

  // Drive files in folder that aren't already registered locally
  const unscannedDriveFiles = driveFiles.filter(
    (df) => !enterpriseProfiles.some((p) => p.spreadsheetId === df.id)
  );

  const lastAutoPullKeyRef = useRef<string>('');
  const hasAutoScannedDriveRef = useRef<boolean>(false);

  useEffect(() => {
    setGoogleConn(getGoogleDriveConnectionState());
    const unsubscribe = subscribeGoogleAuthState((_hasToken, state) => {
      setGoogleConn(state);
      if (state.isConnected) {
        setGoogleConnectError(null);
      } else {
        hasAutoScannedDriveRef.current = false;
      }
    });
    return unsubscribe;
  }, []);

  // Silently scan Drive folder once connected so existing Sheets appear immediately in card 2
  useEffect(() => {
    if (!googleConn.isConnected || hasAutoScannedDriveRef.current) return;
    hasAutoScannedDriveRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const files = await listSpreadsheetsInFolder(token);
        if (!cancelled) {
          setDriveFiles(files);
        }
      } catch {
        // Silent background scan; user can still manually click "Quét Google Drive"
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [googleConn.isConnected]);

  // Automatically pull data from Google Sheets as soon as Google Drive connects (or DB changes while connected)
  useEffect(() => {
    if (!googleConn.isConnected) {
      lastAutoPullKeyRef.current = '';
      return;
    }
    if (!onPullFromSheets || isSelectedDbDemo || !activeProfile?.spreadsheetId) {
      return;
    }
    const pullKey = `${selectedDbId}:${activeProfile.spreadsheetId}`;
    if (lastAutoPullKeyRef.current === pullKey) {
      return;
    }
    lastAutoPullKeyRef.current = pullKey;
    void onPullFromSheets(selectedDbId);
  }, [
    googleConn.isConnected,
    selectedDbId,
    isSelectedDbDemo,
    activeProfile?.spreadsheetId,
    onPullFromSheets,
  ]);

  const handleConnectGoogleDrive = async () => {
    try {
      setIsConnectingGoogle(true);
      setGoogleConnectError(null);
      setLoginError(null);
      const res = await googleSignIn();
      if (!res?.accessToken) {
        setGoogleConnectError('Không thể lấy quyền truy cập Google Drive. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setGoogleConnectError(
        err?.message || 'Kết nối Google Drive không thành công. Vui lòng thử lại.'
      );
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  // Sync selected account when active database changes
  useEffect(() => {
    if (users && users.length > 0) {
      const currentSelectedExists = users.some(
        (u) => u.username.toLowerCase() === selectedAccountUsername.toLowerCase()
      );
      if (!currentSelectedExists) {
        setSelectedAccountUsername(users[0].username);
      }
    }
  }, [users, selectedAccountUsername]);

  // Switch selected database
  const handleDbChange = (id: string) => {
    setSelectedDbId(id);
    if (id === DEMO_DATABASE_ID) {
      setLoginMode('demo');
    } else {
      setLoginMode('enterprise');
      setLastEnterpriseDbId(id);
    }
    setLastUsedDatabaseId(id);
    onSelectDatabase(id);
    setPasswordInput('');
    setLoginError(null);
    setResetNotice(null);
  };

  // Header mode switch: Dữ liệu Doanh nghiệp vs Dùng thử Demo
  const handleSwitchMode = (mode: 'enterprise' | 'demo') => {
    setLoginMode(mode);
    setLoginError(null);
    setResetNotice(null);
    if (mode === 'demo') {
      if (selectedDbId !== DEMO_DATABASE_ID) {
        handleDbChange(DEMO_DATABASE_ID);
      }
      return;
    }

    // Switching back to Enterprise mode
    if (selectedDbId === DEMO_DATABASE_ID) {
      const targetId =
        enterpriseProfiles.find((p) => p.id === lastEnterpriseDbId)?.id ||
        enterpriseProfiles[0]?.id;
      if (targetId) {
        handleDbChange(targetId);
      }
    }
  };

  // Reset official admin password to software default
  const handleResetAdminPassword = async () => {
    if (isSelectedDbDemo) return;
    const ok = await confirm({
      title: 'Reset mật khẩu Admin về mặc định?',
      message:
        'Bạn có chắc muốn đặt lại mật khẩu tài khoản Admin của cơ sở dữ liệu này về mật khẩu mặc định ban đầu của phần mềm?\n\nLiên hệ tới Mr. Hoàng; số điện thoại/Zalo: 0943.970.656 để được giải quyết!',
      confirmText: 'Reset mật khẩu mặc định',
      cancelText: 'Hủy',
      type: 'warning',
    });
    if (!ok) return;

    try {
      setIsResettingAdminPass(true);
      const updatedUsers = await resetOfficialAdminPassword(selectedDbId);
      onUsersUpdated?.(updatedUsers, selectedDbId);
      setPasswordInput('');
      setLoginError(null);
      setResetNotice(
        'Đã reset mật khẩu tài khoản Admin về mật khẩu mặc định! Liên hệ tới Mr. Hoàng; số điện thoại/Zalo: 0943.970.656 để được giải quyết!'
      );
    } finally {
      setIsResettingAdminPass(false);
    }
  };

  // Submit login
  const handleFormLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setResetNotice(null);

    const token = await getAccessToken();
    if (!token || !hasGoogleAccessToken() || !googleConn.isConnected) {
      setLoginError(
        'Chưa kết nối Google Drive! Vui lòng hoàn tất Bước 1 (Kết nối tài khoản Google) trước khi đăng nhập vào phần mềm.'
      );
      return;
    }

    const trimmedUser = selectedAccountUsername.trim().toLowerCase();
    const trimmedPass = passwordInput.trim();

    if (!trimmedUser) {
      setLoginError('Vui lòng chọn hoặc nhập tên đăng nhập tài khoản.');
      return;
    }

    const matched = users.find((u) => {
      if (u.username.toLowerCase() !== trimmedUser) return false;
      if (u.password) {
        return u.password === trimmedPass;
      }
      return u.role === 'admin' && !isSelectedDbDemo
        ? trimmedPass === DEFAULT_OFFICIAL_ADMIN_PASSWORD
        : trimmedPass === DEFAULT_DEMO_PASSWORD;
    });

    if (matched) {
      if (!matched.isActive) {
        setLoginError('Tài khoản này hiện đang bị khóa trong CSDL. Vui lòng liên hệ Admin của đơn vị.');
        return;
      }
      setLastUsedDatabaseId(selectedDbId);
      onLogin(matched, selectedDbId);
    } else {
      if (isSelectedDbDemo) {
        setLoginError(
          'Mật khẩu không chính xác cho tài khoản này trong dữ liệu Demo. (Mật khẩu Admin dữ liệu Demo: 123)'
        );
      } else {
        setLoginError(
          'Tên đăng nhập hoặc mật khẩu không chính xác trong cơ sở dữ liệu đã chọn. Nếu quên mật khẩu Admin, hãy bấm "Reset mật khẩu mặc định" hoặc liên hệ Mr. Hoàng (SĐT/Zalo: 0943.970.656).'
        );
      }
    }
  };

  // Scan Drive folder for existing databases
  const handleScanDrive = async () => {
    try {
      setIsScanningDrive(true);
      setDriveStatusNote(`Đang kết nối Google Drive và quét thư mục "${DRIVE_FOLDER_NAME}"...`);
      let token = await getAccessToken();
      if (!token) {
        const signRes = await googleSignIn();
        token = signRes?.accessToken || null;
      }
      if (!token) {
        setDriveStatusNote('Vui lòng cho phép quyền truy cập Google Drive để quét danh sách cơ sở dữ liệu.');
        return;
      }

      const files = await listSpreadsheetsInFolder(token);
      setDriveFiles(files);
      setDriveStatusNote(
        files.length > 0
          ? `Tìm thấy ${files.length} cơ sở dữ liệu Google Sheets trong thư mục "${DRIVE_FOLDER_NAME}".`
          : `Chưa tìm thấy file Google Sheets nào trong thư mục "${DRIVE_FOLDER_NAME}".`
      );
    } catch (err: any) {
      setDriveStatusNote(`Lỗi khi quét Google Drive: ${err?.message || 'Không xác định'}`);
    } finally {
      setIsScanningDrive(false);
    }
  };

  // Connect spreadsheet file discovered on Drive
  const handleConnectDriveFile = async (file: { id: string; name: string }) => {
    const existing = profiles.find((p) => p.spreadsheetId === file.id);
    if (existing) {
      handleDbChange(existing.id);
      return;
    }

    try {
      setConnectingDriveFileId(file.id);
      const cleanTitle = file.name.replace(/^SaleManager_Smart_/, '').replace(/_/g, ' ');
      let companyName = cleanTitle || file.name;
      let taxCode = '';
      let address = '';
      let dbName = file.name;

      // Read metadata directly from sheet first if token available so card displays real company name/MST
      let loadedFromSheet: AppData | null = null;
      try {
        const token = await getAccessToken();
        if (token) {
          loadedFromSheet = await loadDataFromGoogleSheets(token, file.id);
          if (loadedFromSheet?.settings) {
            if (loadedFromSheet.settings.companyName?.trim()) {
              companyName = loadedFromSheet.settings.companyName.trim();
            }
            if (loadedFromSheet.settings.taxCode?.trim()) {
              taxCode = loadedFromSheet.settings.taxCode.trim();
            }
            if (loadedFromSheet.settings.address?.trim()) {
              address = loadedFromSheet.settings.address.trim();
            }
            if (loadedFromSheet.databaseName?.trim()) {
              dbName = loadedFromSheet.databaseName.trim();
            }
          }
        }
      } catch (e) {
        console.debug('Pre-load metadata from Drive file:', e);
      }

      const { profile } = createNewDatabase({
        name: dbName,
        companyName,
        taxCode,
        address,
        spreadsheetId: file.id,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${file.id}/edit`,
      });

      if (loadedFromSheet) {
        loadedFromSheet.databaseId = profile.id;
        loadedFromSheet.databaseName = profile.name;
        loadedFromSheet.spreadsheetId = file.id;
        saveData(loadedFromSheet, profile.id);
      }

      setProfiles(loadDatabaseProfiles());
      handleDbChange(profile.id);
      onDatabaseCreated(profile);
    } finally {
      setConnectingDriveFileId(null);
    }
  };

  // Inline connect spreadsheet by URL or ID
  const handleConnectSheetLink = async () => {
    setLinkSheetError(null);
    const raw = sheetUrlOrIdInput.trim();
    if (!raw) {
      setLinkSheetError('Vui lòng dán liên kết (URL) hoặc mã ID của file Google Sheets.');
      return;
    }

    let extractedId = raw;
    const match = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      extractedId = match[1];
    }

    try {
      setIsLinkingSheet(true);
      const existing = profiles.find((p) => p.spreadsheetId === extractedId);
      if (existing) {
        handleDbChange(existing.id);
        setSheetUrlOrIdInput('');
        return;
      }

      let companyName = 'Đơn vị liên kết Google Sheet';
      let taxCode = '';
      let address = '';
      let dbName = `Google Sheet (${extractedId.substring(0, 8)}...)`;
      let loadedFromSheet: AppData | null = null;

      try {
        let token = await getAccessToken();
        if (!token) {
          const signRes = await googleSignIn();
          token = signRes?.accessToken || null;
        }
        if (token) {
          loadedFromSheet = await loadDataFromGoogleSheets(token, extractedId);
          if (loadedFromSheet?.settings) {
            if (loadedFromSheet.settings.companyName?.trim()) {
              companyName = loadedFromSheet.settings.companyName.trim();
            }
            if (loadedFromSheet.settings.taxCode?.trim()) {
              taxCode = loadedFromSheet.settings.taxCode.trim();
            }
            if (loadedFromSheet.settings.address?.trim()) {
              address = loadedFromSheet.settings.address.trim();
            }
            if (loadedFromSheet.databaseName?.trim()) {
              dbName = loadedFromSheet.databaseName.trim();
            }
          }
        }
      } catch (e) {
        console.debug('Error reading linked spreadsheet:', e);
      }

      const { profile } = createNewDatabase({
        name: dbName,
        companyName,
        taxCode,
        address,
        spreadsheetId: extractedId,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${extractedId}/edit`,
      });

      if (loadedFromSheet) {
        loadedFromSheet.databaseId = profile.id;
        loadedFromSheet.databaseName = profile.name;
        loadedFromSheet.spreadsheetId = extractedId;
        saveData(loadedFromSheet, profile.id);
      }

      setProfiles(loadDatabaseProfiles());
      handleDbChange(profile.id);
      onDatabaseCreated(profile);
      setSheetUrlOrIdInput('');
    } catch (err: any) {
      setLinkSheetError(`Lỗi kiểm tra / kết nối file: ${err?.message || 'Không xác định'}`);
    } finally {
      setIsLinkingSheet(false);
    }
  };

  // Create new isolated database modal submit
  const handleCreateNewDatabaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyName.trim() || !newTaxCode.trim() || !newAddress.trim()) {
      setCreateDbStatusMsg(
        'Vui lòng điền đầy đủ thông tin bắt buộc: Tên đơn vị, Mã số thuế và Địa chỉ.'
      );
      return;
    }

    try {
      setIsCreatingDb(true);
      setCreateDbStatusMsg('Đang khởi tạo cơ sở dữ liệu riêng biệt...');

      let spreadsheetId: string | undefined = undefined;
      let spreadsheetUrl: string | undefined = undefined;
      let creationToken: string | null = null;

      if (createGoogleSheetAlso) {
        try {
          setCreateDbStatusMsg(`Đang kiểm tra thư mục "${DRIVE_FOLDER_NAME}" trên Google Drive...`);
          let token = await getAccessToken();
          if (!token) {
            const signRes = await googleSignIn();
            token = signRes?.accessToken || null;
          }
          if (token) {
            creationToken = token;
            setCreateDbStatusMsg(`Đang tạo file Google Sheets trong thư mục "${DRIVE_FOLDER_NAME}"...`);
            const res = await createDatabaseSpreadsheetOnDrive(
              token,
              newDbName || newCompanyName,
              newCompanyName
            );
            spreadsheetId = res.spreadsheetId;
            spreadsheetUrl = res.webUrl;
          }
        } catch (err) {
          console.warn('Không tạo Google Sheet tự động được lúc này, chuyển sang tạo CSDL cục bộ:', err);
        }
      }

      const { profile, data: newDbData } = createNewDatabase({
        name: newDbName.trim() || newCompanyName.trim(),
        companyName: newCompanyName.trim(),
        taxCode: newTaxCode.trim(),
        address: newAddress.trim(),
        spreadsheetId,
        spreadsheetUrl,
      });

      if (spreadsheetId && creationToken) {
        try {
          setCreateDbStatusMsg('Đang khởi tạo thông tin đơn vị ban đầu trên Google Sheet...');
          await syncDataToGoogleSheets(newDbData, creationToken, spreadsheetId);
        } catch (seedErr) {
          console.warn('Không thể ghi metadata ban đầu lên Google Sheet mới:', seedErr);
        }
      }

      const updatedList = loadDatabaseProfiles();
      setProfiles(updatedList);
      handleDbChange(profile.id);
      onDatabaseCreated(profile);
      setShowCreateDbModal(false);

      setNewDbName('');
      setNewCompanyName('');
      setNewTaxCode('');
      setNewAddress('');
      setCreateDbStatusMsg(null);
    } catch (err: any) {
      setCreateDbStatusMsg(`Lỗi tạo cơ sở dữ liệu mới: ${err?.message || 'Không xác định'}`);
    } finally {
      setIsCreatingDb(false);
    }
  };

  // Delete custom profile from local list (cannot delete Demo)
  const handleDeleteCustomProfile = async (pId: string, pName: string) => {
    const ok = await confirm({
      title: 'Xóa hồ sơ cơ sở dữ liệu khỏi máy?',
      message: `Bạn có chắc muốn xóa cấu hình "${pName}" khỏi danh sách trên thiết bị này? (File trên Google Drive vẫn được giữ nguyên)`,
      confirmText: 'Xóa khỏi danh sách',
      type: 'danger',
    });
    if (ok) {
      deleteDatabaseProfile(pId);
      const updated = loadDatabaseProfiles();
      setProfiles(updated);
      if (selectedDbId === pId) {
        const nextEnt = updated.find((p) => !p.isDemo);
        handleDbChange(nextEnt ? nextEnt.id : DEMO_DATABASE_ID);
      }
    }
  };

  // Dropdown display helper
  const getRoleLabel = (role: AppUser['role']) => {
    if (role === 'admin') return 'Admin (Quản trị hệ thống)';
    if (role === 'manager') return 'Quản lý';
    return 'Nhân viên bán hàng';
  };

  // Top notification banner copy
  const renderTopBanner = () => {
    if (loginMode === 'demo' || isSelectedDbDemo) {
      return (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Đang ở chế độ <strong>Dùng thử Demo</strong> ({activeProfile?.companyName}). Mật khẩu Admin mặc định:{' '}
            <strong className="font-mono">123</strong> — Mọi thao tác trên Demo không đồng bộ lên Google Sheets.
          </span>
        </div>
      );
    }

    if (!googleConn.isConnected) {
      return (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Vui lòng hoàn tất <strong>Bước 1 (Kết nối tài khoản Google)</strong> để tự động nhận dữ liệu từ Google Sheets và đăng nhập vào phần mềm.
          </span>
        </div>
      );
    }

    if (initialSheetLoadStatus === 'loading') {
      return (
        <div className="px-4 py-2.5 rounded-xl bg-[#EEF4FF] border border-[#C7D7FE] text-xs text-[#1E40AF] flex items-center gap-2.5">
          <RefreshCw className="w-4 h-4 text-[#2563EB] animate-spin shrink-0" />
          <span>
            Đang nhận dữ liệu cơ sở dữ liệu <strong>&ldquo;{activeProfile?.companyName}&rdquo;</strong> từ Google Sheets vào phần mềm...
          </span>
        </div>
      );
    }

    if (initialSheetLoadStatus === 'error') {
      return (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>
            {initialSheetLoadMessage ||
              'Chưa nhận được dữ liệu từ Google Sheets. Vui lòng thử nạp lại trước khi đồng bộ.'}
          </span>
        </div>
      );
    }

    if (initialSheetLoadStatus === 'loaded' && activeProfile?.spreadsheetId) {
      return (
        <div className="px-4 py-2.5 rounded-xl bg-[#EEF4FF] border border-[#D4E2FF] text-xs text-[#2B3F82] flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#4F46E5] shrink-0" />
          <span>
            Đã nhận xong dữ liệu cơ sở dữ liệu <strong>&ldquo;{activeProfile.companyName}&rdquo;</strong> từ Google Sheets. Vui lòng đăng nhập tài khoản phần mềm để vào làm việc.
          </span>
        </div>
      );
    }

    return (
      <div className="px-4 py-2.5 rounded-xl bg-[#EEF4FF] border border-[#D4E2FF] text-xs text-[#2B3F82] flex items-center gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#4F46E5] shrink-0" />
        <span>
          Đã sẵn sàng cơ sở dữ liệu <strong>&ldquo;{activeProfile?.companyName}&rdquo;</strong>. Vui lòng chọn hoặc nhập tài khoản để vào làm việc.
        </span>
      </div>
    );
  };

  const containerShell = (
    <div className="relative w-full min-w-0 max-w-[1080px] bg-[#F7F9FD] rounded-2xl border border-slate-200/90 shadow-xl p-3 sm:p-5 space-y-3.5 sm:space-y-4 overflow-hidden">
      {/* TOP DARK HEADER BAR */}
      <div className="bg-[#0F172A] text-white rounded-2xl px-3.5 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm min-w-0">
        <div className="flex items-start sm:items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#4F46E5] flex items-center justify-center shrink-0 shadow-xs">
              <Building2 className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-xl font-bold tracking-tight text-white leading-snug break-words">
                SaleManager-Smart · Quản lý Bán hàng &amp; Kho FIFO
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 leading-snug break-words">
                Đồng bộ thời gian thực Google Drive / Google Sheets
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Đóng cửa sổ"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-2.5 min-w-0 w-full lg:w-auto lg:shrink-0">
          {/* Segmented Control */}
          <div className="bg-white/10 p-1 rounded-xl grid grid-cols-2 sm:inline-flex items-center gap-1 border border-white/10 w-full sm:w-auto min-w-0">
            <button
              type="button"
              onClick={() => handleSwitchMode('enterprise')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer sm:whitespace-nowrap min-w-0 text-center ${
                loginMode === 'enterprise'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden truncate">Dữ liệu DN (Drive)</span>
              <span className="hidden sm:inline">Dữ liệu Doanh nghiệp (Google Drive)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('demo')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer sm:whitespace-nowrap min-w-0 text-center ${
                loginMode === 'demo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-200 hover:text-white hover:bg-white/10'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden truncate">Dùng thử Demo</span>
              <span className="hidden sm:inline">Dùng thử Demo (admin)</span>
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="hidden lg:inline-flex p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Đóng cửa sổ"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* NOTIFICATION STATUS BANNER */}
      {renderTopBanner()}

      {/* MAIN 2-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-w-0">
        {/* LEFT COLUMN (STEPS 1 & 2) */}
        <div className="lg:col-span-7 min-w-0 flex flex-col gap-4">
          {/* CARD 1: KẾT NỐI TÀI KHOẢN GOOGLE */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-5 shadow-2xs space-y-3.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0F172A] text-white text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums">
                  1
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Kết nối tài khoản Google (Bắt buộc)
                </h2>
              </div>

              {googleConn.isConnected ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#ECFDF5] text-[#047857] border border-[#6EE7B7] whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                  <span>Đã kết nối Google</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  <span>
                    {googleConn.status === 'expired'
                      ? 'Phiên Google đã hết hạn'
                      : googleConn.status === 'interrupted'
                      ? 'Kết nối bị gián đoạn'
                      : 'Chưa kết nối Google'}
                  </span>
                </span>
              )}
            </div>

            {googleConn.isConnected ? (
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 text-sm truncate">
                    {googleConn.user?.displayName || 'Tài khoản Google Drive'}
                  </div>
                  <div className="font-mono text-xs text-slate-500 truncate mt-0.5">
                    {googleConn.user?.email || 'Đã xác thực quyền Google Drive & Sheets'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isConnectingGoogle}
                  onClick={handleConnectGoogleDrive}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-50 text-center sm:whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span>{isConnectingGoogle ? 'Đang kết nối...' : 'Đổi tài khoản Google'}</span>
                </button>
              </div>
            ) : (
              <div className="bg-[#FFFBEB]/70 border border-amber-200 rounded-xl p-3.5 space-y-3 min-w-0">
                <p className="text-xs text-slate-700 leading-relaxed">
                  Hệ thống yêu cầu kết nối tài khoản Google để đồng bộ và bảo vệ dữ liệu trên{' '}
                  <strong>Google Drive / Google Sheets</strong> trước khi đăng nhập.
                </p>

                {(googleConnectError || googleConn.errorMessage) && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="break-words">{googleConnectError || googleConn.errorMessage}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isConnectingGoogle}
                  onClick={handleConnectGoogleDrive}
                  className="w-full sm:w-auto max-w-full inline-flex items-center justify-center gap-2 sm:gap-2.5 px-3.5 sm:px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm rounded-xl border border-slate-300 hover:border-indigo-400 shadow-2xs transition-all cursor-pointer disabled:opacity-60 text-center sm:whitespace-nowrap"
                >
                  {isConnectingGoogle ? (
                    <RefreshCw className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  )}
                  <span className="leading-snug">
                    {isConnectingGoogle
                      ? 'Đang kết nối Google Drive...'
                      : googleConn.status === 'expired' || googleConn.status === 'interrupted'
                      ? 'Kết nối lại Google Drive'
                      : 'Kết nối tài khoản Google (Đăng nhập Google)'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* CARD 2: CHỌN HOẶC TẠO CƠ SỞ DỮ LIỆU */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-5 shadow-2xs space-y-3.5 flex-1 flex flex-col min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0F172A] text-white text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums">
                  2
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  {loginMode === 'demo'
                    ? 'Cơ sở dữ liệu Dùng thử (Demo)'
                    : 'Chọn hoặc tạo Cơ sở dữ liệu'}
                </h2>
              </div>
            </div>

            {loginMode === 'demo' ? (
              <div className="space-y-3 flex-1 flex flex-col justify-between">
                <div className="p-4 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-rose-950 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-rose-800 text-sm">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Chế độ Dữ liệu Mẫu (Demo)</span>
                  </div>
                  <p className="leading-relaxed text-slate-700">
                    • Đây là kho dữ liệu giả lập sẵn có giúp trải nghiệm nhanh các tính năng bán hàng, kho FIFO, công nợ và báo cáo.
                  </p>
                  <p className="leading-relaxed font-semibold text-rose-700">
                    • Hệ thống khóa hoàn toàn chức năng đồng bộ lên Google Sheets trong chế độ Demo để bảo vệ dữ liệu thực tế của doanh nghiệp.
                  </p>
                  <p className="leading-relaxed text-slate-700">
                    • Tài khoản Admin Demo: <strong className="font-mono">admin</strong> · Mật khẩu:{' '}
                    <strong className="font-mono">123</strong>
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('enterprise')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer text-center sm:whitespace-nowrap"
                  >
                    <Cloud className="w-3.5 h-3.5 shrink-0" />
                    <span>Chuyển sang Dữ liệu Doanh nghiệp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleSwitchMode('enterprise');
                      setShowCreateDbModal(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-semibold transition-colors cursor-pointer text-center sm:whitespace-nowrap"
                  >
                    <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Tạo cơ sở dữ liệu mới</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 flex-1 flex flex-col min-w-0">
                {/* Action Buttons: Quét Google Drive & Tạo cơ sở dữ liệu mới */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={handleScanDrive}
                    disabled={isScanningDrive}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 text-center sm:whitespace-nowrap"
                  >
                    {isScanningDrive ? (
                      <RefreshCw className="w-3.5 h-3.5 text-indigo-600 animate-spin shrink-0" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-[#6D28D9] shrink-0" />
                    )}
                    <span>{isScanningDrive ? 'Đang quét Drive...' : 'Quét Google Drive'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCreateDbModal(true)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer text-center sm:whitespace-nowrap"
                  >
                    <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Tạo cơ sở dữ liệu mới</span>
                  </button>
                </div>

                {driveStatusNote && (
                  <div className="text-[11px] text-indigo-700 bg-indigo-50/70 border border-indigo-200 rounded-lg px-3 py-1.5">
                    {driveStatusNote}
                  </div>
                )}

                {/* Google Sheets Pull Status Card */}
                {googleConn.isConnected && activeProfile && !activeProfile.isDemo && activeProfile.spreadsheetId && (
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
                      initialSheetLoadStatus === 'loading'
                        ? 'bg-blue-50/80 border-blue-300 text-blue-950'
                        : initialSheetLoadStatus === 'error'
                        ? 'bg-rose-50/80 border-rose-300 text-rose-900'
                        : 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {initialSheetLoadStatus === 'loading' ? (
                        <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0 mt-0.5" />
                      ) : initialSheetLoadStatus === 'error' ? (
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-slate-900">
                          {initialSheetLoadStatus === 'loading'
                            ? 'Đang nhận dữ liệu từ Google Sheets vào phần mềm...'
                            : initialSheetLoadStatus === 'error'
                            ? 'Chưa nhận được dữ liệu từ Google Sheets'
                            : 'Đã nhận dữ liệu từ Google Sheets thành công'}
                        </div>
                        {initialSheetLoadStatus === 'loaded' && sheetSummary ? (
                          <div className="text-[11px] text-slate-700 tabular-nums">
                            Đã nhận dữ liệu từ Google Sheets ({sheetSummary.orders} đơn hàng ·{' '}
                            {sheetSummary.products} sản phẩm · {sheetSummary.customers} khách hàng ·{' '}
                            {sheetSummary.purchases} phiếu nhập).
                          </div>
                        ) : (
                          initialSheetLoadMessage && (
                            <div className="text-[11px] leading-snug">{initialSheetLoadMessage}</div>
                          )
                        )}
                      </div>
                    </div>

                    {onPullFromSheets && initialSheetLoadStatus !== 'loading' && (
                      <button
                        type="button"
                        onClick={() => void onPullFromSheets(selectedDbId)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-[#047857] border border-[#34D399] text-xs font-semibold transition-colors cursor-pointer text-center sm:whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {initialSheetLoadStatus === 'error'
                            ? 'Thử nạp lại từ Google Sheets'
                            : 'Nạp lại từ Google Sheets'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Database List in Folder */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">
                    Danh sách cơ sở dữ liệu trong thư mục {DRIVE_FOLDER_NAME}
                  </div>

                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-60 overflow-y-auto bg-white table-scrollbar">
                    {enterpriseProfiles.length === 0 && unscannedDriveFiles.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-500 space-y-2">
                        <p>
                          Chưa có cơ sở dữ liệu doanh nghiệp nào được kết nối trên thiết bị này.
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Nhấn <strong>Quét Google Drive</strong> để tìm file có sẵn hoặc{' '}
                          <strong>Tạo cơ sở dữ liệu mới</strong> để bắt đầu.
                        </p>
                      </div>
                    ) : (
                      <>
                        {enterpriseProfiles.map((p) => {
                          const isCurrent = p.id === selectedDbId;
                          return (
                            <div
                              key={p.id}
                              className={`p-3.5 transition-colors flex flex-col gap-2 ${
                                isCurrent ? 'bg-[#F1F5F9]/80' : 'bg-white hover:bg-slate-50/80'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-bold text-slate-900 text-xs sm:text-sm uppercase leading-snug break-words">
                                    {p.companyName || p.name}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-600 tabular-nums break-words [overflow-wrap:anywhere]">
                                    File: {p.name}
                                    {p.taxCode ? `   MST: ${p.taxCode}` : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                    {googleConn.user?.email && (
                                      <span>Admin: {googleConn.user.email}</span>
                                    )}
                                    {p.spreadsheetId ? (
                                      <a
                                        href={
                                          p.spreadsheetUrl ||
                                          `https://docs.google.com/spreadsheets/d/${p.spreadsheetId}/edit`
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                                      >
                                        <FileSpreadsheet className="w-3 h-3" />
                                        <span>Sheet: {p.spreadsheetId.substring(0, 10)}...</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    ) : (
                                      <span className="text-slate-400">Lưu cục bộ trên trình duyệt</span>
                                    )}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomProfile(p.id, p.name)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                                  title="Xóa hồ sơ CSDL này khỏi máy"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="flex items-center gap-2 pt-0.5">
                                {isCurrent ? (
                                  <span className="inline-flex items-center px-3.5 py-1.5 rounded-lg bg-[#0D9458] text-white text-xs font-bold whitespace-nowrap">
                                    Đang chọn
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleDbChange(p.id)}
                                    className="inline-flex items-center px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    Kết nối DB
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {unscannedDriveFiles.map((df) => {
                          const isConnecting = connectingDriveFileId === df.id;
                          return (
                            <div
                              key={df.id}
                              className="p-3.5 bg-white hover:bg-slate-50/80 transition-colors flex flex-col gap-2"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-bold text-slate-900 text-xs sm:text-sm uppercase leading-snug break-words">
                                  {df.name.replace(/^SaleManager_Smart_/, '').replace(/_/g, ' ')}
                                </div>
                                <div className="font-mono text-[11px] text-slate-600 break-words [overflow-wrap:anywhere]">
                                  File: {df.name}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono break-words [overflow-wrap:anywhere]">
                                  Google Sheet ID: {df.id}
                                </div>
                              </div>
                              <div>
                                <button
                                  type="button"
                                  disabled={isConnecting}
                                  onClick={() => void handleConnectDriveFile(df)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                >
                                  {isConnecting && <RefreshCw className="w-3 h-3 animate-spin" />}
                                  <span>{isConnecting ? 'Đang kết nối...' : 'Kết nối DB'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                </div>

                {/* Inline Link / ID Connect Box */}
                <div className="space-y-1.5 pt-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Hoặc gắn link / ID cơ sở dữ liệu Google Sheets để kết nối
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={sheetUrlOrIdInput}
                      onChange={(e) => {
                        setSheetUrlOrIdInput(e.target.value);
                        if (linkSheetError) setLinkSheetError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleConnectSheetLink();
                        }
                      }}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isLinkingSheet}
                      onClick={() => void handleConnectSheetLink()}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60 sm:whitespace-nowrap"
                    >
                      {isLinkingSheet ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      )}
                      <span>{isLinkingSheet ? 'Đang kiểm tra...' : 'Kiểm tra link'}</span>
                    </button>
                  </div>
                  {linkSheetError && (
                    <div className="text-[11px] text-rose-700 font-medium break-words">{linkSheetError}</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (STEP 3: LOGIN FORM) */}
        <div className="lg:col-span-5 min-w-0 flex flex-col">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-5 shadow-2xs flex-1 flex flex-col justify-between gap-5 min-w-0">
            <div className="space-y-4">
              {/* Step 3 Header */}
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0F172A] text-white text-xs font-bold inline-flex items-center justify-center shrink-0 tabular-nums">
                  3
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Đăng nhập tài khoản phần mềm
                </h2>
              </div>

              {/* Active DB Green / Summary Box */}
              {activeProfile && (
                <div
                  className={`rounded-xl border p-3.5 space-y-1.5 ${
                    isSelectedDbDemo
                      ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                      : 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                  }`}
                >
                  <div className="font-bold text-slate-900 text-xs sm:text-sm uppercase leading-snug">
                    {activeProfile.companyName || activeProfile.name}
                  </div>
                  <div
                    className={`font-mono text-[11px] tabular-nums break-words ${
                      isSelectedDbDemo ? 'text-amber-800' : 'text-[#047857]'
                    }`}
                  >
                    {activeProfile.taxCode ? `MST: ${activeProfile.taxCode} · ` : ''}
                    {activeProfile.name}
                  </div>

                  {!isSelectedDbDemo && activeProfile.spreadsheetId && (
                    <div className="text-[11px] flex items-start gap-1.5 pt-0.5 text-[#047857]">
                      {initialSheetLoadStatus === 'loading' ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0 mt-0.5" />
                          <span className="text-blue-800">
                            Đang nhận dữ liệu từ Google Sheets...
                          </span>
                        </>
                      ) : initialSheetLoadStatus === 'error' ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                          <span className="text-rose-700">
                            Chưa nhận được dữ liệu từ Google Sheets.
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" />
                          <span className="tabular-nums">
                            Đã nhận dữ liệu từ Google Sheets ({sheetSummary?.orders ?? 0} đơn ·{' '}
                            {sheetSummary?.products ?? 0} SP · {sheetSummary?.customers ?? 0} KH ·{' '}
                            {users.length} tài khoản).
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Login Form */}
              <form onSubmit={handleFormLogin} className="space-y-3.5">
                {loginError && (
                  <div className="p-3 text-xs text-rose-800 bg-rose-50 rounded-xl border border-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{loginError}</span>
                  </div>
                )}

                {resetNotice && (
                  <div className="p-3 text-xs text-amber-950 bg-amber-50 rounded-xl border border-amber-300 flex items-start gap-2">
                    <KeyRound className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span className="font-semibold text-amber-900">{resetNotice}</span>
                  </div>
                )}

                {/* Chọn tài khoản hoặc nhập tên đăng nhập */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Chọn tài khoản hoặc nhập tên đăng nhập
                  </label>
                  <select
                    value={
                      users.some(
                        (u) => u.username.toLowerCase() === selectedAccountUsername.trim().toLowerCase()
                      )
                        ? users.find(
                            (u) =>
                              u.username.toLowerCase() === selectedAccountUsername.trim().toLowerCase()
                          )?.username
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) {
                        setSelectedAccountUsername(e.target.value);
                        setPasswordInput('');
                        setLoginError(null);
                      }
                    }}
                    className="w-full max-w-full min-w-0 truncate px-3 py-2.5 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium text-slate-900 bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.username}>
                        {u.username} — {u.fullName} ({getRoleLabel(u.role)})
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={selectedAccountUsername}
                    onChange={(e) => {
                      setSelectedAccountUsername(e.target.value);
                      setLoginError(null);
                    }}
                    placeholder="Nhập tên đăng nhập..."
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium text-slate-900 bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* Mật khẩu */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">Mật khẩu</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Nhập mật khẩu tài khoản..."
                      className="w-full pl-3 pr-10 py-2.5 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {isSelectedDbDemo ? (
                    <div className="text-[11px] text-slate-500">
                      Mật khẩu mặc định Admin Demo: <strong className="font-mono text-slate-700">123</strong>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span>Quên mật khẩu tài khoản Admin?</span>
                      <button
                        type="button"
                        disabled={isResettingAdminPass}
                        onClick={handleResetAdminPassword}
                        className="font-semibold text-[#6D28D9] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {isResettingAdminPass ? 'Đang reset...' : 'Reset mật khẩu mặc định'}
                      </button>
                    </div>
                  )}
                </div>

                {!googleConn.isConnected && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="flex items-start sm:items-center gap-1.5 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                      <span>Cần kết nối Google ở Bước 1 trước khi đăng nhập.</span>
                    </span>
                    <button
                      type="button"
                      disabled={isConnectingGoogle}
                      onClick={handleConnectGoogleDrive}
                      className="w-full sm:w-auto px-2.5 py-1.5 sm:py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 cursor-pointer text-center sm:whitespace-nowrap"
                    >
                      Kết nối ngay
                    </button>
                  </div>
                )}

                {/* Submit CTA */}
                <button
                  type="submit"
                  disabled={!googleConn.isConnected || isConnectingGoogle}
                  className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs sm:text-sm font-bold text-center transition-colors ${
                    !googleConn.isConnected || isConnectingGoogle
                      ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                      : 'bg-[#0F172A] hover:bg-[#1E293B] text-white cursor-pointer shadow-xs'
                  }`}
                >
                  {googleConn.isConnected ? (
                    <LogIn className="w-4 h-4 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 shrink-0" />
                  )}
                  <span className="leading-snug">
                    {googleConn.isConnected
                      ? 'Đăng nhập vào phần mềm'
                      : 'Kết nối Google ở Bước 1 để đăng nhập'}
                  </span>
                </button>
              </form>
            </div>

            {/* Bottom Rules Notes */}
            <div className="border-t border-slate-100 pt-3.5 space-y-1.5 text-[11px] text-slate-500 leading-relaxed">
              <p>
                • Mỗi tài khoản chỉ đăng nhập được trên{' '}
                <strong className="text-slate-700">1 thiết bị tại một thời điểm</strong>. Đăng nhập ở
                thiết bị mới sẽ tự động đăng xuất thiết bị cũ.
              </p>
              <p>
                • Dữ liệu thay đổi sẽ được đồng bộ liên tục lên Google Sheets của doanh nghiệp.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* FOOTER SUPPORT BAR */}
      <div className="bg-white rounded-2xl border border-slate-200/90 px-3.5 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shadow-2xs min-w-0">
        <div className="flex items-start sm:items-center gap-2 text-slate-700 font-medium min-w-0">
          <Phone className="w-4 h-4 text-[#6D28D9] shrink-0 mt-0.5 sm:mt-0" />
          <span className="break-words">
            Hỗ trợ triển khai &amp; cấp bản quyền sử dụng:{' '}
            <strong className="text-slate-900">Mr. Hoàng</strong>
          </span>
        </div>
        <a
          href="https://zalo.me/0943970656"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#6D28D9] font-semibold hover:underline tabular-nums break-words"
        >
          Số điện thoại / Zalo: 0943.970.656 (0943970656)
        </a>
      </div>

      {/* MODAL 1: CREATE NEW ISOLATED DATABASE */}
      {showCreateDbModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-900/75 backdrop-blur-xs overflow-y-auto">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-4">
            <div className="bg-[#0F172A] p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Building className="w-5 h-5 text-[#A78BFA]" />
                <div>
                  <h3 className="font-bold text-base">Tạo Cơ sở Dữ liệu Mới (Trống)</h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Lưu tập trung trong thư mục {DRIVE_FOLDER_NAME} trên Google Drive
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateDbModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateNewDatabaseSubmit} className="p-5 space-y-4 text-xs sm:text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên đơn vị / Doanh nghiệp <span className="text-rose-500">* (Bắt buộc)</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCompanyName}
                  onChange={(e) => {
                    setNewCompanyName(e.target.value);
                    if (!newDbName) {
                      setNewDbName(`CSDL_${e.target.value.replace(/\s+/g, '_')}`);
                    }
                  }}
                  placeholder="VD: CÔNG TY CỔ PHẦN CÔNG NGHỆ THĂNG LONG"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mã số thuế (MST) <span className="text-rose-500">* (Bắt buộc)</span>
                </label>
                <input
                  type="text"
                  required
                  value={newTaxCode}
                  onChange={(e) => setNewTaxCode(e.target.value)}
                  placeholder="VD: 0109888999"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Địa chỉ đơn vị <span className="text-rose-500">* (Bắt buộc)</span>
                </label>
                <input
                  type="text"
                  required
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="VD: Số 123 Đường Cầu Giấy, Quận Cầu Giấy, Hà Nội"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên cơ sở dữ liệu / Tên file:
                </label>
                <input
                  type="text"
                  value={newDbName}
                  onChange={(e) => setNewDbName(e.target.value)}
                  placeholder="VD: CSDL_ChiNhanhHanoi_2026"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createGoogleSheetAlso}
                  onChange={(e) => setCreateGoogleSheetAlso(e.target.checked)}
                  className="mt-0.5 rounded border-indigo-300 text-[#6D28D9] focus:ring-indigo-500"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  Tự động khởi tạo file Google Sheet riêng biệt trong thư mục{' '}
                  <strong>{DRIVE_FOLDER_NAME}</strong> trên Google Drive cho cơ sở dữ liệu này.
                </span>
              </label>

              {createDbStatusMsg && (
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-800 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#6D28D9] shrink-0" />
                  <span>{createDbStatusMsg}</span>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isCreatingDb}
                  onClick={() => setShowCreateDbModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700 cursor-pointer text-xs"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isCreatingDb}
                  className="px-4 py-2 bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50 text-xs"
                >
                  {isCreatingDb ? 'Đang khởi tạo...' : 'Xác nhận tạo CSDL mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  // If opened as modal over workspace (with onClose), wrap with modal overlay; otherwise render directly on page
  if (onClose) {
    return (
      <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-5 bg-slate-950/75 backdrop-blur-sm overflow-y-auto overflow-x-hidden">
        <div className="my-auto w-full min-w-0 flex justify-center max-h-[95vh] overflow-y-auto overflow-x-hidden">
          {containerShell}
        </div>
      </div>
    );
  }

  return containerShell;
};
