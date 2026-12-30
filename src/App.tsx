import React, { useState, useEffect, useCallback } from 'react';
import {
  AppData,
  AppUser,
  AppSettings,
  Customer,
  Supplier,
  Product,
  Order,
  DeletedOrderRecord,
  PurchaseBill,
  DebtPayment,
  DatabaseProfile,
  AuditLogAction,
  AuditLogEntity,
  DeviceSession,
  UiTheme,
  InitialSheetLoadStatus,
  SyncEntityType,
  SyncAction,
  SyncQueueOperation,
  SyncStatus,
} from './types';
import {
  loadData,
  loadDataAsync,
  saveData,
  loadDatabaseProfiles,
  getLastUsedDatabaseId,
  setLastUsedDatabaseId,
  getEmptyData,
  getSampleData,
  DEMO_DATABASE_ID,
  saveUiThemePreference,
} from './services/storage';
import {
  loadDataFromGoogleSheets,
  fetchSpreadsheetMetadata,
  getAccessToken,
  googleSignIn,
  hasGoogleAccessToken,
  subscribeGoogleAuthState,
  initAuth,
  getGoogleDriveConnectionState,
  verifyGoogleDriveConnection,
  markGoogleConnectionInterrupted,
  GoogleDriveConnectionState,
  GoogleDriveConnectionError,
} from './services/googleDriveSheets';
import {
  executeDeltaOperation,
  executeDeltaBatch,
  invalidateDeltaCache,
  isSheetsRateLimited,
} from './services/deltaSyncTransport';
import {
  stampRecordForSync,
  mergeAppDataWithServer,
  syncQueue,
  SyncQueueSnapshot,
} from './services/syncEngine';
import { Navbar } from './components/Navigation/Navbar';
import { Sidebar, MainTab } from './components/Navigation/Sidebar';
import { MobileNav } from './components/Navigation/MobileNav';
import { SalesManager } from './components/Sales/SalesManager';
import { OrderFormModal } from './components/Sales/OrderFormModal';
import { InventoryManager } from './components/Inventory/InventoryManager';
import { PartnersManager } from './components/Partners/PartnersManager';
import { ProductManager } from './components/Products/ProductManager';
import { DebtManager } from './components/Debts/DebtManager';
import { ReportsManager } from './components/Reports/ReportsManager';
import { UserManager } from './components/Users/UserManager';
import { SettingsManager } from './components/Settings/SettingsManager';
import { LoginModal } from './components/LoginModal';
import { ExitConfirmModal } from './components/Common/ExitConfirmModal';
import { GoogleSheetsSyncModal } from './components/Common/GoogleSheetsSyncModal';
import { GoogleDriveReconnectModal } from './components/Common/GoogleDriveReconnectModal';
import { AuditLogModal } from './components/Common/AuditLogModal';
import { DeviceConflictModal } from './components/Common/DeviceConflictModal';
import { SyncQueuePanel } from './components/Common/SyncQueuePanel';
import { AlertTriangle, CloudOff, WifiOff, RefreshCw } from 'lucide-react';
import {
  resequenceOrders,
  DEFAULT_ORDER_CODE_RULES,
  mergeOrdersByRootCode,
  deduplicateOrders,
  mergeDeletedOrders,
  filterDeletedOrders,
  reconcileRemoteOrdersWithLocal,
  generateNextRootCode,
  ensureOrdersHaveRootCode,
} from './services/orderCodeService';
import {
  getCurrentDeviceName,
  setCurrentDeviceName,
  getCurrentDeviceId,
  registerOrUpdateDeviceSession,
  checkDeviceConflict,
} from './services/deviceService';
import { createAuditLogEntry, appendAuditLog } from './services/auditLogService';
import { syncCustomersIntoSuppliers } from './services/supplierCustomerSyncService';

export default function App() {
  // Database connection state: remember previous file / database id
  const [selectedDbId, setSelectedDbId] = useState<string>(() => getLastUsedDatabaseId());
  const [data, setData] = useState<AppData>(() => {
    const loaded = loadData(selectedDbId);
    return {
      ...loaded,
      orders: filterDeletedOrders(deduplicateOrders(loaded.orders), loaded.deletedOrders),
    };
  });

  // Authentication state: MUST show Login Window first when opening app!
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);

  const [currentTab, setCurrentTab] = useState<MainTab>('sales');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('SALEMANAGER_SIDEBAR_COLLAPSED') === 'true';
    } catch {
      return false;
    }
  });

  const uiTheme: UiTheme =
    data.settings?.uiTheme === 'enterprise_minimal'
      ? 'enterprise_minimal'
      : data.settings?.uiTheme === 'modern_saas'
      ? 'modern_saas'
      : 'classic';
  const isSaasTheme = uiTheme === 'modern_saas';
  const isEnterpriseTheme = uiTheme === 'enterprise_minimal';

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-ui-theme',
      isEnterpriseTheme ? 'enterprise-minimal' : isSaasTheme ? 'modern-saas' : 'classic'
    );
  }, [isEnterpriseTheme, isSaasTheme]);

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('SALEMANAGER_SIDEBAR_COLLAPSED', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Modals
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);
  const [syncModalMode, setSyncModalMode] = useState<'push' | 'pull' | null>(null);

  // Syncing state
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    const stored = localStorage.getItem('SALEMANAGER_AUTOSYNC_ENABLED');
    return stored !== null ? stored === 'true' : true;
  });
  const [globalBanner, setGlobalBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Audit log & Device sync states
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [deviceConflictSession, setDeviceConflictSession] = useState<DeviceSession | null>(null);
  const [hasDismissedConflict, setHasDismissedConflict] = useState(false);
  const [currentDeviceNameState, setCurrentDeviceNameState] = useState(() => getCurrentDeviceName());
  const [googleConnState, setGoogleConnState] = useState<GoogleDriveConnectionState>(() =>
    getGoogleDriveConnectionState()
  );
  const [hasPendingSync, setHasPendingSync] = useState(false);
  const [hasDismissedDriveModal, setHasDismissedDriveModal] = useState(false);
  const [isReconnectingGoogle, setIsReconnectingGoogle] = useState(false);
  const [isCheckingGoogleConn, setIsCheckingGoogleConn] = useState(false);
  const [googleReconnectError, setGoogleReconnectError] = useState<string | null>(null);
  const [initialSheetLoadStatus, setInitialSheetLoadStatus] = useState<InitialSheetLoadStatus>('idle');
  const [initialSheetLoadMessage, setInitialSheetLoadMessage] = useState<string | null>(null);
  const [loadedSheetDatabaseId, setLoadedSheetDatabaseId] = useState<string | null>(null);
  const [loadedSpreadsheetId, setLoadedSpreadsheetId] = useState<string | null>(null);
  const immediateSyncRequestedRef = React.useRef(false);
  const skipNextAutoPushRef = React.useRef(false);
  const pullRequestIdRef = React.useRef(0);
  const lastDriveCheckRef = React.useRef<number>(0);
  const lastDriveModifiedTimeRef = React.useRef<string | null>(null);
  const lastDriveModSpreadsheetIdRef = React.useRef<string | null>(null);
  const lastLocalWriteAtRef = React.useRef<number>(0);
  const prevDriveStatusRef = React.useRef<string>(googleConnState.status);
  const wasDriveConnectedRef = React.useRef<boolean>(googleConnState.isConnected);
  const latestDataRef = React.useRef<AppData>(data);
  latestDataRef.current = data;
  const selectedDbIdRef = React.useRef<string>(selectedDbId);
  selectedDbIdRef.current = selectedDbId;
  const currentUserRef = React.useRef<AppUser | null>(currentUser);
  currentUserRef.current = currentUser;
  const [syncQueueSnap, setSyncQueueSnap] = useState<SyncQueueSnapshot>(() =>
    syncQueue.getSnapshot(selectedDbId)
  );

  const hasGoogleToken = googleConnState.isConnected;
  const needsInitialSheetLoad = !data.isDemo && Boolean(data.spreadsheetId);
  const isInitialSheetLoadReady =
    !needsInitialSheetLoad ||
    (initialSheetLoadStatus === 'loaded' &&
      loadedSheetDatabaseId === selectedDbId &&
      loadedSpreadsheetId === data.spreadsheetId);
  const isPushSyncBlocked = needsInitialSheetLoad && !isInitialSheetLoadReady;
  const isPushSyncBlockedRef = React.useRef(isPushSyncBlocked);
  isPushSyncBlockedRef.current = isPushSyncBlocked;

  // Map SyncEntityType -> AppData collection key
  const getEntityArrayKey = (
    entity: SyncEntityType
  ): 'orders' | 'purchases' | 'customers' | 'suppliers' | 'products' | 'debtPayments' => {
    switch (entity) {
      case 'order':
        return 'orders';
      case 'purchase':
        return 'purchases';
      case 'customer':
        return 'customers';
      case 'supplier':
        return 'suppliers';
      case 'product':
        return 'products';
      case 'debtPayment':
        return 'debtPayments';
    }
  };

  // Helper: update syncStatus/syncError for a single record in local state
  const applyRecordSyncStatus = useCallback(
    (
      op: SyncQueueOperation,
      status: SyncStatus,
      error?: string,
      serverUpdatedAt?: string
    ) => {
      if (status === 'synced') {
        lastLocalWriteAtRef.current = Date.now();
        lastDriveModifiedTimeRef.current = null;
      }
      if (op.action === 'delete') {
        if (status === 'synced') {
          setData((prev) => {
            if (op.databaseId && prev.databaseId && op.databaseId !== prev.databaseId) {
              return prev;
            }
            return {
              ...prev,
              lastSyncedAt: serverUpdatedAt || new Date().toISOString(),
              syncSource: 'google_drive' as const,
            };
          });
        }
        return;
      }
      const key = getEntityArrayKey(op.entity);
      setData((prev) => {
        if (op.databaseId && prev.databaseId && op.databaseId !== prev.databaseId) {
          return prev;
        }
        const list = (prev[key] || []) as any[];
        let changed = false;
        const nextList = list.map((rec) => {
          const matchClient = op.clientId && rec.clientId && rec.clientId === op.clientId;
          const matchId = op.recordId && rec.id === op.recordId;
          if (matchClient || matchId) {
            changed = true;
            return {
              ...rec,
              syncStatus: status,
              syncError: error,
              ...(serverUpdatedAt && status === 'synced' ? { lastServerSyncedAt: serverUpdatedAt } : {}),
            };
          }
          return rec;
        });
        if (!changed) return prev;
        const updated: AppData = {
          ...prev,
          [key]: nextList,
          ...(status === 'synced'
            ? {
                lastSyncedAt: serverUpdatedAt || new Date().toISOString(),
                syncSource: 'google_drive' as const,
              }
            : {}),
        };
        return updated;
      });
    },
    []
  );

  // Helper: batch update syncStatus/syncError in ONE single React render
  const applyBatchRecordSyncStatus = useCallback(
    (
      ops: SyncQueueOperation[],
      status: SyncStatus,
      error?: string,
      serverUpdatedAt?: string
    ) => {
      if (ops.length === 0) return;
      if (status === 'synced') {
        lastLocalWriteAtRef.current = Date.now();
        lastDriveModifiedTimeRef.current = null;
      }

      const byEntity = new Map<SyncEntityType, { cids: Set<string>; rids: Set<string> }>();
      let hasDeleteSynced = false;
      for (const op of ops) {
        if (op.action === 'delete') {
          if (status === 'synced') hasDeleteSynced = true;
          continue;
        }
        let bucket = byEntity.get(op.entity);
        if (!bucket) {
          bucket = { cids: new Set(), rids: new Set() };
          byEntity.set(op.entity, bucket);
        }
        if (op.clientId) bucket.cids.add(op.clientId);
        if (op.recordId) bucket.rids.add(op.recordId);
      }

      if (byEntity.size === 0 && !hasDeleteSynced) return;

      setData((prev) => {
        const dbMatch = ops.some(
          (op) => !op.databaseId || !prev.databaseId || op.databaseId === prev.databaseId
        );
        if (!dbMatch) return prev;

        let anyChanged = false;
        const next: AppData = { ...prev };

        byEntity.forEach(({ cids, rids }, entity) => {
          const key = getEntityArrayKey(entity);
          const list = (prev[key] || []) as any[];
          let listChanged = false;
          const nextList = list.map((rec) => {
            const matchClient = rec.clientId && cids.has(rec.clientId);
            const matchId = rec.id && rids.has(rec.id);
            if (matchClient || matchId) {
              listChanged = true;
              return {
                ...rec,
                syncStatus: status,
                syncError: error,
                ...(serverUpdatedAt && status === 'synced' ? { lastServerSyncedAt: serverUpdatedAt } : {}),
              };
            }
            return rec;
          });
          if (listChanged) {
            (next as any)[key] = nextList;
            anyChanged = true;
          }
        });

        if (!anyChanged && !hasDeleteSynced) return prev;
        if (status === 'synced') {
          next.lastSyncedAt = serverUpdatedAt || new Date().toISOString();
          next.syncSource = 'google_drive';
        }
        return next;
      });
    },
    []
  );

  // Configure and hydrate the batched delta sync queue worker
  useEffect(() => {
    syncQueue.configure({
      canRun: () => {
        const cur = latestDataRef.current;
        if (!cur || cur.isDemo) return false;
        if (isPushSyncBlockedRef.current) return false;
        const hasAppsScript = Boolean(cur.settings?.appsScriptUrl?.trim());
        if (hasAppsScript) return true;
        return Boolean(cur.spreadsheetId) && hasGoogleAccessToken();
      },
      executor: async (op) => {
        const cur = latestDataRef.current;
        const token = await getAccessToken();
        return executeDeltaOperation(op, cur.settings, token, cur.spreadsheetId);
      },
      batchExecutor: async (ops) => {
        const cur = latestDataRef.current;
        const token = await getAccessToken();
        return executeDeltaBatch(ops, cur.settings, token, cur.spreadsheetId);
      },
      onOpStatusChange: (op, status, error) => {
        applyRecordSyncStatus(op, status, error);
      },
      onOpsStatusChange: (ops, status, error) => {
        applyBatchRecordSyncStatus(ops, status, error);
      },
      onOpSynced: (op, serverUpdatedAt) => {
        applyRecordSyncStatus(op, 'synced', undefined, serverUpdatedAt);
      },
      onOpsSynced: (ops, serverUpdatedAt) => {
        applyBatchRecordSyncStatus(ops, 'synced', undefined, serverUpdatedAt);
      },
    });

    void syncQueue.hydrate(selectedDbId).then(() => {
      setSyncQueueSnap(syncQueue.getSnapshot(selectedDbId));
    });
  }, [applyRecordSyncStatus, applyBatchRecordSyncStatus]);

  useEffect(() => {
    const unsub = syncQueue.subscribe((snap) => {
      setSyncQueueSnap(snap);
      const pending = snap.pendingCount + snap.syncingCount + snap.failedCount;
      setHasPendingSync(pending > 0);
      setIsAutoSyncing(snap.isProcessing || snap.syncingCount > 0);
    }, selectedDbId);
    return unsub;
  }, [selectedDbId]);

  // Helper: enqueue a single record delta operation (NO full overwrite!)
  const enqueueDeltaOp = useCallback(
    (
      entity: SyncEntityType,
      action: SyncAction,
      record: { id: string; clientId?: string; updatedAt?: string; createdBy?: string; [k: string]: any }
    ) => {
      const cur = latestDataRef.current;
      if (cur.isDemo) return;
      const user = currentUserRef.current;
      const userLabel = user?.email || user?.fullName || user?.username || record.createdBy || 'unknown';
      const cid = record.clientId || record.id;
      const updatedAt = record.updatedAt || new Date().toISOString();
      void syncQueue.enqueue({
        databaseId: selectedDbIdRef.current,
        spreadsheetId: cur.spreadsheetId,
        entity,
        action,
        clientId: cid,
        recordId: record.id,
        payload: action === 'delete'
          ? {
              id: record.id,
              clientId: cid,
              rootCode: record.rootCode,
              orderCode: record.orderCode,
              billNo: record.billNo,
              code: record.code,
            }
          : record,
        updatedAt,
        createdBy: userLabel,
      });
    },
    []
  );

  useEffect(() => {
    const unsubFirebase = initAuth();
    setGoogleConnState(getGoogleDriveConnectionState());
    const unsubDrive = subscribeGoogleAuthState((_hasToken, state) => {
      setGoogleConnState(state);
    });
    return () => {
      unsubFirebase();
      unsubDrive();
    };
  }, []);

  // Reset modal dismissal if connection status transitions to a new disconnection/interruption state
  useEffect(() => {
    if (
      !googleConnState.isConnected &&
      prevDriveStatusRef.current !== googleConnState.status
    ) {
      setHasDismissedDriveModal(false);
      setGoogleReconnectError(null);
    }
    prevDriveStatusRef.current = googleConnState.status;
  }, [googleConnState.isConnected, googleConnState.status]);

  // Monitor Google Drive connectivity during active work (offline/online, focus, 60s heartbeat)
  useEffect(() => {
    if (!currentUser) return;

    const runHealthCheck = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastDriveCheckRef.current < 15000) return;
      lastDriveCheckRef.current = now;
      await verifyGoogleDriveConnection();
    };

    const handleOffline = () => {
      markGoogleConnectionInterrupted(
        'Mất kết nối Internet. Kết nối Google Drive đang bị gián đoạn.'
      );
    };

    const handleOnline = () => {
      void runHealthCheck(true);
    };

    const handleFocusOrVisibility = () => {
      if (!document.hidden) {
        void runHealthCheck(false);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocusOrVisibility);
    document.addEventListener('visibilitychange', handleFocusOrVisibility);

    // Check immediately if browser already reports offline or missing token
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      handleOffline();
    } else {
      void runHealthCheck(true);
    }

    const heartbeatId = setInterval(() => {
      if (!document.hidden) {
        void runHealthCheck(true);
      }
    }, 60000);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocusOrVisibility);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      clearInterval(heartbeatId);
    };
  }, [currentUser]);

  const handleReconnectGoogleDrive = async () => {
    try {
      setIsReconnectingGoogle(true);
      setGoogleReconnectError(null);
      const res = await googleSignIn();
      if (!res?.accessToken) {
        setGoogleReconnectError('Không lấy được quyền truy cập Google Drive. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setGoogleReconnectError(
        err?.message || 'Kết nối lại Google Drive thất bại. Vui lòng thử lại.'
      );
    } finally {
      setIsReconnectingGoogle(false);
    }
  };

  const handleRetryDriveCheck = async () => {
    try {
      setIsCheckingGoogleConn(true);
      setGoogleReconnectError(null);
      const state = await verifyGoogleDriveConnection();
      if (!state.isConnected) {
        setGoogleReconnectError(
          state.errorMessage || 'Chưa thể khôi phục kết nối Google Drive. Vui lòng thử kết nối lại.'
        );
      }
    } finally {
      setIsCheckingGoogleConn(false);
    }
  };

  // Auto-resume sync immediately when Google Drive connection is restored during work
  useEffect(() => {
    const wasConnected = wasDriveConnectedRef.current;
    wasDriveConnectedRef.current = googleConnState.isConnected;

    if (!wasConnected && googleConnState.isConnected && currentUser) {
      setHasDismissedDriveModal(false);
      setGoogleReconnectError(null);

      const currentData = latestDataRef.current;
      if (!currentData.isDemo && currentData.spreadsheetId && isPushSyncBlockedRef.current) {
        // Initial pull was not yet completed: pull from Google Sheets first, NEVER push yet
        void pullSheetsDataForDatabase(selectedDbId, { isLoginReload: true, loginUser: currentUser }).then(
          (pulled) => {
            if (pulled) {
              setGlobalBanner({
                type: 'success',
                message:
                  '✓ Đã kết nối lại Google Drive và nạp xong dữ liệu từ Google Sheets vào phần mềm!',
              });
            }
          }
        );
      } else if (!currentData.isDemo && (currentData.spreadsheetId || currentData.settings?.appsScriptUrl) && autoSyncEnabled && !isPushSyncBlockedRef.current) {
        // Safely recover & flush queued delta operations instead of overwriting the whole spreadsheet
        const snapBefore = syncQueue.getSnapshot(selectedDbId);
        const hasQueued = snapBefore.pendingCount + snapBefore.failedCount > 0;
        void syncQueue.retryAll(selectedDbId).then(() => {
          setGlobalBanner({
            type: 'success',
            message: hasQueued
              ? '✓ Đã kết nối lại Google Drive và tiếp tục đồng bộ hàng đợi thay đổi lên Google Sheets!'
              : '✓ Đã kết nối lại Google Drive thành công!',
          });
        });
      } else {
        setGlobalBanner({
          type: 'success',
          message: '✓ Đã kết nối lại Google Drive thành công!',
        });
      }
    }
  }, [googleConnState.isConnected, currentUser, autoSyncEnabled, selectedDbId]);

  // Helper log hành động người dùng theo thời gian thực
  const logUserAction = useCallback(
    (action: AuditLogAction, entity: AuditLogEntity, entityName: string, details: string, entityId?: string) => {
      if (!currentUser) return;
      const entry = createAuditLogEntry(currentUser, action, entity, entityName, details, entityId);
      setData((prev) => ({
        ...prev,
        auditLogs: appendAuditLog(prev.auditLogs, entry),
      }));
    },
    [currentUser]
  );

  // Đổi tên thiết bị
  const handleChangeDeviceName = () => {
    const currentName = getCurrentDeviceName();
    const newName = prompt('Nhập tên cho thiết bị này để phân biệt khi đồng bộ (ví dụ: Máy kế toán, Laptop quản lý...):', currentName);
    if (newName && newName.trim() && newName.trim() !== currentName) {
      setCurrentDeviceName(newName.trim());
      setCurrentDeviceNameState(newName.trim());
      if (currentUser) {
        setData((prev) => {
          const { updatedSessions } = registerOrUpdateDeviceSession(currentUser, prev.activeSessions);
          return {
            ...prev,
            activeSessions: updatedSessions,
          };
        });
      }
    }
  };

  // Periodic device session heartbeat & conflict check (mỗi 20 giây)
  useEffect(() => {
    if (!currentUser) return;

    // Heartbeat update immediately
    setData((prev) => {
      const { updatedSessions, conflictingSession } = registerOrUpdateDeviceSession(currentUser, prev.activeSessions);
      if (conflictingSession && !hasDismissedConflict) {
        setDeviceConflictSession(conflictingSession);
      }
      return {
        ...prev,
        activeSessions: updatedSessions,
      };
    });

    const interval = setInterval(() => {
      setData((prev) => {
        const { updatedSessions, conflictingSession } = registerOrUpdateDeviceSession(currentUser, prev.activeSessions);
        if (conflictingSession && !hasDismissedConflict) {
          setDeviceConflictSession(conflictingSession);
        }
        return {
          ...prev,
          activeSessions: updatedSessions,
        };
      });
    }, 20000);

    return () => clearInterval(interval);
  }, [currentUser, hasDismissedConflict]);

  // Requirement: "Khi tắt trang phần mềm cũng phải hiện thông báo thoát chương trình"
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'Bạn có chắc chắn muốn thoát khỏi chương trình? Hãy đảm bảo dữ liệu đã được đồng bộ lên Google Sheets!';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  // Auto save to persistent storage on data changes
  useEffect(() => {
    if (!data.databaseId || data.databaseId === selectedDbId) {
      saveData(data, selectedDbId);
    }
  }, [data, selectedDbId]);

  // Hydrate full dataset from IndexedDB on startup or database switch
  useEffect(() => {
    let isMounted = true;
    loadDataAsync(selectedDbId).then((fullData) => {
      if (isMounted && fullData) {
        skipNextAutoPushRef.current = true;
        setData((current) => {
          const mergedDeleted = mergeDeletedOrders(current.deletedOrders, fullData.deletedOrders);
          const filteredFullOrders = filterDeletedOrders(fullData.orders, mergedDeleted);
          const filteredCurrentOrders = filterDeletedOrders(current.orders, mergedDeleted);
          if (
            filteredFullOrders.length > filteredCurrentOrders.length ||
            fullData.products.length > current.products.length ||
            fullData.customers.length > current.customers.length
          ) {
            return {
              ...fullData,
              orders: filteredFullOrders,
              deletedOrders: mergedDeleted,
            };
          }
          if (mergedDeleted.length !== (current.deletedOrders?.length || 0)) {
            return {
              ...current,
              orders: filteredCurrentOrders,
              deletedOrders: mergedDeleted,
            };
          }
          return current;
        });
      }
    });
    return () => {
      isMounted = false;
    };
  }, [selectedDbId]);

  // Hide sales person from restricted tabs
  useEffect(() => {
    if (!currentUser) return;
    if (currentUser.role === 'salesperson') {
      if (['inventory', 'debts', 'reports', 'users', 'settings'].includes(currentTab)) {
        setCurrentTab('sales');
      }
    } else if (currentUser.role === 'manager') {
      if (currentTab === 'users') {
        setCurrentTab('sales');
      }
    }
  }, [currentUser, currentTab]);

  // Pull complete dataset from Google Sheets for a database (used on Drive connect, DB switch, and Login reload)
  const pullSheetsDataForDatabase = useCallback(
    async (
      dbId: string,
      options?: { isLoginReload?: boolean; loginUser?: AppUser; extraData?: AppData }
    ): Promise<AppData | null> => {
      const reqId = ++pullRequestIdRef.current;
      const loaded = options?.extraData || (await loadDataAsync(dbId));
      const profiles = loadDatabaseProfiles();
      const profile = profiles.find((p) => p.id === dbId);
      const targetSpreadsheetId = loaded.spreadsheetId || profile?.spreadsheetId;

      if (loaded.isDemo || !targetSpreadsheetId) {
        if (reqId === pullRequestIdRef.current) {
          setInitialSheetLoadStatus('not_needed');
          setInitialSheetLoadMessage(null);
          setLoadedSheetDatabaseId(dbId);
          setLoadedSpreadsheetId(null);
        }
        return loaded;
      }

      if (reqId === pullRequestIdRef.current) {
        setInitialSheetLoadStatus('loading');
        setInitialSheetLoadMessage(
          options?.isLoginReload
            ? 'Đang nạp lại toàn bộ dữ liệu từ Google Sheets vào phần mềm...'
            : 'Đang tự động nhận dữ liệu từ Google Sheets...'
        );
      }

      try {
        const token = await getAccessToken();
        if (!token) {
          if (reqId === pullRequestIdRef.current) {
            setInitialSheetLoadStatus('error');
            setInitialSheetLoadMessage(
              'Chưa có quyền truy cập Google Drive để nhận dữ liệu từ Google Sheets. Chức năng đẩy dữ liệu lên đang tạm khóa.'
            );
          }
          return null;
        }

        const freshData = await loadDataFromGoogleSheets(token, targetSpreadsheetId);
        if (reqId !== pullRequestIdRef.current) {
          return null;
        }

        if (!freshData) {
          setInitialSheetLoadStatus('error');
          setInitialSheetLoadMessage(
            'Không thể đọc dữ liệu từ Google Sheets. Chức năng đẩy dữ liệu lên đang tạm khóa để bảo toàn dữ liệu.'
          );
          return null;
        }

        const pendingOps = syncQueue.getOps(dbId);
        const isBrandNewBlankRemoteSheet =
          !freshData.lastSyncedAt &&
          !freshData.settings.taxCode &&
          freshData.orders.length === 0 &&
          freshData.products.length === 0 &&
          freshData.customers.length === 0 &&
          freshData.purchases.length === 0 &&
          freshData.users.length <= 1;

        const baseMerged = mergeAppDataWithServer(
          freshData,
          {
            ...loaded,
            databaseId: dbId,
            spreadsheetId: targetSpreadsheetId,
          },
          pendingOps,
          { authoritativeServer: true }
        );

        const resolvedUsers =
          isBrandNewBlankRemoteSheet && loaded.users.length > 0
            ? loaded.users
            : freshData.users.length > 0
            ? freshData.users
            : loaded.users;

        const resolvedSettings =
          isBrandNewBlankRemoteSheet && loaded.settings.taxCode
            ? { ...loaded.settings, appsScriptUrl: loaded.settings.appsScriptUrl, appsScriptSecret: loaded.settings.appsScriptSecret }
            : baseMerged.settings;

        let mergedAuditLogs = freshData.auditLogs || loaded.auditLogs || [];
        if (options?.loginUser && loaded.auditLogs && loaded.auditLogs.length > 0) {
          const latestLocalLog = loaded.auditLogs[0];
          const alreadyHasLoginLog = mergedAuditLogs.some((l) => l.id === latestLocalLog.id);
          if (!alreadyHasLoginLog) {
            mergedAuditLogs = [latestLocalLog, ...mergedAuditLogs];
          }
        }

        const mergedData: AppData = {
          ...baseMerged,
          databaseId: dbId,
          databaseName: freshData.databaseName || loaded.databaseName || profile?.name,
          spreadsheetId: targetSpreadsheetId,
          settings: resolvedSettings,
          users: resolvedUsers,
          activeSessions: options?.loginUser
            ? registerOrUpdateDeviceSession(options.loginUser, freshData.activeSessions).updatedSessions
            : freshData.activeSessions || loaded.activeSessions,
          auditLogs: mergedAuditLogs,
        };

        skipNextAutoPushRef.current = true;
        setData(mergedData);
        saveData(mergedData, dbId);
        setInitialSheetLoadStatus('loaded');
        setInitialSheetLoadMessage(null);
        setLoadedSheetDatabaseId(dbId);
        setLoadedSpreadsheetId(targetSpreadsheetId);
        return mergedData;
      } catch (err: any) {
        if (reqId === pullRequestIdRef.current) {
          setInitialSheetLoadStatus('error');
          setInitialSheetLoadMessage(
            err?.message ||
              'Lỗi khi nhận dữ liệu từ Google Sheets. Chức năng đẩy dữ liệu lên đang tạm khóa.'
          );
        }
        return null;
      }
    },
    []
  );

  // Database switch handler
  const handleSelectDatabase = async (dbId: string) => {
    setSelectedDbId(dbId);
    setLastUsedDatabaseId(dbId);
    const loaded = await loadDataAsync(dbId);
    skipNextAutoPushRef.current = true;
    setData(loaded);

    await pullSheetsDataForDatabase(dbId, { extraData: loaded });
  };

  // Login success handler: ALWAYS reload all data from Google Sheets and block push until loaded
  const handleLoginSuccess = async (user: AppUser, dbId: string) => {
    setSelectedDbId(dbId);
    setLastUsedDatabaseId(dbId);
    const loaded = await loadDataAsync(dbId);

    const profiles = loadDatabaseProfiles();
    const profile = profiles.find((p) => p.id === dbId);
    const targetSpreadsheetId = loaded.spreadsheetId || profile?.spreadsheetId;
    const needsSheets = !loaded.isDemo && Boolean(targetSpreadsheetId);

    // Block all push syncs BEFORE entering workspace if this DB is linked to Google Sheets
    if (needsSheets) {
      setInitialSheetLoadStatus('loading');
      setInitialSheetLoadMessage('Đang nạp lại toàn bộ dữ liệu từ Google Sheets vào phần mềm...');
      setLoadedSheetDatabaseId(null);
      setLoadedSpreadsheetId(null);
    } else {
      setInitialSheetLoadStatus('not_needed');
      setInitialSheetLoadMessage(null);
      setLoadedSheetDatabaseId(dbId);
      setLoadedSpreadsheetId(null);
    }

    // Register device session & check concurrent login conflict
    setHasDismissedConflict(false);
    const { updatedSessions, conflictingSession } = registerOrUpdateDeviceSession(
      user,
      loaded.activeSessions
    );
    if (conflictingSession) {
      setDeviceConflictSession(conflictingSession);
    }

    // Record login audit log
    const loginLog = createAuditLogEntry(
      user,
      'create',
      'user',
      user.fullName,
      `Đăng nhập vào hệ thống từ thiết bị "${getCurrentDeviceName()}"`
    );

    const updatedData: AppData = {
      ...loaded,
      spreadsheetId: targetSpreadsheetId,
      activeSessions: updatedSessions,
      auditLogs: appendAuditLog(loaded.auditLogs, loginLog),
    };

    skipNextAutoPushRef.current = true;
    setData(updatedData);
    saveData(updatedData, dbId);
    setCurrentUser(user);
    setIsLoginModalOpen(false);

    // Force full reload from Google Sheets right after login
    if (needsSheets) {
      const pulled = await pullSheetsDataForDatabase(dbId, {
        isLoginReload: true,
        loginUser: user,
        extraData: updatedData,
      });
      if (pulled) {
        setGlobalBanner({
          type: 'success',
          message: '✓ Đã nạp lại toàn bộ dữ liệu từ Google Sheets vào phần mềm thành công!',
        });
      } else {
        setGlobalBanner({
          type: 'error',
          message:
            '⚠️ Chưa nạp xong dữ liệu từ Google Sheets! Hệ thống đã tạm khóa chức năng đồng bộ đẩy dữ liệu lên cho đến khi nạp lại thành công.',
        });
      }
    }
  };

  // Database created handler
  const handleDatabaseCreated = async (profile: DatabaseProfile) => {
    setSelectedDbId(profile.id);
    setLastUsedDatabaseId(profile.id);
    const loaded = await loadDataAsync(profile.id);
    skipNextAutoPushRef.current = true;
    setData(loaded);
    if (!profile.isDemo && profile.spreadsheetId) {
      await pullSheetsDataForDatabase(profile.id, { extraData: loaded });
    } else {
      setInitialSheetLoadStatus('not_needed');
      setInitialSheetLoadMessage(null);
      setLoadedSheetDatabaseId(profile.id);
      setLoadedSpreadsheetId(null);
    }
  };

  // Users updated handler (e.g. after resetting official Admin password from LoginModal)
  const handleUsersUpdatedFromLogin = (updatedUsers: AppUser[], dbId: string) => {
    setData((prev) => {
      if (prev.databaseId === dbId || selectedDbId === dbId) {
        return { ...prev, users: updatedUsers };
      }
      return prev;
    });
  };

  // Order Handlers
  const handleSaveOrder = (newOrder: Order) => {
    const existingOrder = data.orders.find(
      (o) =>
        o.id === newOrder.id ||
        ((!o.id || !newOrder.id) &&
          newOrder.rootCode &&
          o.rootCode &&
          o.rootCode.trim().toUpperCase() === newOrder.rootCode.trim().toUpperCase())
    );

    const isAdmin = currentUser?.role === 'admin';
    if (existingOrder?.deliveryStatus === 'completed' && !isAdmin) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Đơn hàng đã hoàn thành, chỉ tài khoản Admin mới được phép chỉnh sửa!',
      });
      alert('Đơn hàng đã hoàn thành! Chỉ tài khoản Admin mới được phép chỉnh sửa.');
      return;
    }

    if (newOrder.deliveryStatus === 'completed' && existingOrder?.deliveryStatus !== 'completed' && !isAdmin) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng!',
      });
      alert('Chỉ tài khoản Admin mới được phép tích hoàn thành đơn hàng!');
      return;
    }

    const isExisting = Boolean(existingOrder);
    const curData = latestDataRef.current;
    const deletedListSync = curData.deletedOrders || [];
    const existingIdxSync = curData.orders.findIndex(
      (o) =>
        o.id === newOrder.id ||
        (newOrder.clientId && o.clientId && o.clientId === newOrder.clientId) ||
        ((!o.id || !newOrder.id) &&
          newOrder.rootCode &&
          o.rootCode &&
          o.rootCode.trim().toUpperCase() === newOrder.rootCode.trim().toUpperCase())
    );
    let stampedOrder = stampRecordForSync(
      newOrder,
      existingIdxSync !== -1 ? curData.orders[existingIdxSync] : existingOrder,
      currentUser,
      { isNew: existingIdxSync === -1 }
    );
    const usedRootSetSync = new Set<string>([
      ...(deletedListSync.map((d) => d.rootCode?.trim().toUpperCase()).filter(Boolean) as string[]),
      ...(curData.orders
        .filter((_, idx) => idx !== existingIdxSync)
        .map((o) => o.rootCode?.trim().toUpperCase())
        .filter(Boolean) as string[]),
    ]);
    const currentRootUpperSync = stampedOrder.rootCode?.trim().toUpperCase();
    if (!currentRootUpperSync || (existingIdxSync === -1 && usedRootSetSync.has(currentRootUpperSync))) {
      stampedOrder = {
        ...stampedOrder,
        rootCode: generateNextRootCode(
          curData.orders,
          deletedListSync,
          stampedOrder.createdAt || stampedOrder.orderDate
        ),
      };
    }

    setData((prev) => {
      const deletedList = prev.deletedOrders || [];
      const existingIdx = prev.orders.findIndex(
        (o) =>
          o.id === stampedOrder.id ||
          (stampedOrder.clientId && o.clientId && o.clientId === stampedOrder.clientId)
      );
      const updatedOrders =
        existingIdx !== -1
          ? prev.orders.map((o, idx) => (idx === existingIdx ? stampedOrder : o))
          : [stampedOrder, ...prev.orders];
      const cleanOrders = deduplicateOrders(
        ensureOrdersHaveRootCode(updatedOrders, deletedList),
        deletedList
      );
      return {
        ...prev,
        orders: cleanOrders,
      };
    });

    enqueueDeltaOp('order', isExisting ? 'update' : 'create', stampedOrder);

    logUserAction(
      isExisting ? 'update' : 'create',
      'order',
      newOrder.orderCode,
      `${isExisting ? 'Cập nhật' : 'Tạo mới'} đơn hàng ${newOrder.orderCode} - Khách: ${newOrder.customerName} - Tổng tiền: ${newOrder.totalAmount.toLocaleString('vi-VN')} đ`,
      newOrder.id
    );
  };

  const handleBatchUpdateOrders = (newOrUpdatedOrders: Order[]) => {
    const isAdmin = currentUser?.role === 'admin';
    const allowedOrders = isAdmin
      ? newOrUpdatedOrders
      : newOrUpdatedOrders.filter((incoming) => {
          const existing = data.orders.find(
            (o) =>
              o.id === incoming.id ||
              (incoming.rootCode && o.rootCode && o.rootCode.trim().toUpperCase() === incoming.rootCode.trim().toUpperCase())
          );
          if (existing?.deliveryStatus === 'completed') return false;
          if (incoming.deliveryStatus === 'completed') return false;
          return true;
        });

    if (!isAdmin && allowedOrders.length === 0 && newOrUpdatedOrders.length > 0) {
      alert('Chỉ tài khoản Admin mới được phép hoàn thành hoặc chỉnh sửa đơn hàng đã hoàn thành!');
      return;
    }

    const cur = latestDataRef.current;
    const deletedListSync = cur.deletedOrders || [];
    const existingById = new Map(cur.orders.map((o) => [o.id, o]));
    const usedRootSet = new Set<string>([
      ...(deletedListSync.map((d) => d.rootCode?.trim().toUpperCase()).filter(Boolean) as string[]),
      ...(cur.orders.map((o) => o.rootCode?.trim().toUpperCase()).filter(Boolean) as string[]),
    ]);
    const normalizedIncoming: Order[] = [];
    const stampedBatch: Array<{ action: SyncAction; order: Order }> = [];

    for (const incoming of allowedOrders) {
      const existingOrd = existingById.get(incoming.id);
      const isExisting = Boolean(existingOrd);
      const incRootUpper = incoming.rootCode?.trim().toUpperCase();
      let nextOrd = stampRecordForSync(incoming, existingOrd, currentUser, { isNew: !isExisting });
      if (!isExisting && (!incRootUpper || usedRootSet.has(incRootUpper))) {
        const freshRoot = generateNextRootCode(
          [...cur.orders, ...normalizedIncoming],
          deletedListSync,
          nextOrd.createdAt || nextOrd.orderDate
        );
        usedRootSet.add(freshRoot.toUpperCase());
        const orderCodeWasRoot = Boolean(
          incRootUpper && nextOrd.orderCode?.trim().toUpperCase() === incRootUpper
        );
        nextOrd = {
          ...nextOrd,
          rootCode: freshRoot,
          orderCode: orderCodeWasRoot ? freshRoot : nextOrd.orderCode,
        };
      } else if (incRootUpper) {
        usedRootSet.add(incRootUpper);
      }
      normalizedIncoming.push(nextOrd);
      stampedBatch.push({ action: isExisting ? 'update' : 'create', order: nextOrd });
    }

    setData((prev) => {
      const deletedList = prev.deletedOrders || [];
      const combined = [...normalizedIncoming, ...prev.orders];
      const cleanOrders = deduplicateOrders(
        ensureOrdersHaveRootCode(combined, deletedList),
        deletedList
      );
      return {
        ...prev,
        orders: cleanOrders,
      };
    });

    for (const item of stampedBatch) {
      enqueueDeltaOp('order', item.action, item.order);
    }

    logUserAction(
      'import_excel',
      'order',
      `${allowedOrders.length} đơn hàng`,
      `Nhập/đồng bộ hàng loạt ${allowedOrders.length} đơn hàng từ Excel hoặc chức năng tính lại giá`
    );
  };

  const handleDeleteOrder = (orderId: string) => {
    // REQUIREMENT: "chỉ cho tài khoản Admin xóa đơn hàng"
    if (currentUser?.role !== 'admin') {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Chỉ tài khoản Admin mới được phép xóa đơn hàng khỏi hệ thống!',
      });
      alert('Chỉ tài khoản Admin mới được phép xóa đơn hàng!');
      return;
    }

    const deletedOrder = data.orders.find((o) => o.id === orderId);
    const nowIso = new Date().toISOString();
    immediateSyncRequestedRef.current = true;

    setData((prev) => {
      const ensuredPrev = ensureOrdersHaveRootCode(prev.orders, prev.deletedOrders || []);
      const targetOrder = ensuredPrev.find((o) => o.id === orderId) || deletedOrder;
      const newTombstone: DeletedOrderRecord | null = targetOrder
        ? {
            id: targetOrder.id,
            rootCode: targetOrder.rootCode,
            orderCode: targetOrder.orderCode,
            deletedAt: nowIso,
            deletedById: currentUser?.id,
            deletedByName: currentUser?.fullName || currentUser?.username,
          }
        : {
            id: orderId,
            deletedAt: nowIso,
            deletedById: currentUser?.id,
            deletedByName: currentUser?.fullName || currentUser?.username,
          };

      const mergedDeleted = mergeDeletedOrders(
        prev.deletedOrders || [],
        newTombstone ? [newTombstone] : []
      );
      const remaining = filterDeletedOrders(
        ensuredPrev.filter((o) => o.id !== orderId),
        mergedDeleted
      );
      return {
        ...prev,
        orders: deduplicateOrders(remaining, mergedDeleted),
        deletedOrders: mergedDeleted,
      };
    });

    if (deletedOrder) {
      enqueueDeltaOp('order', 'delete', {
        ...deletedOrder,
        updatedAt: nowIso,
      });
    } else {
      enqueueDeltaOp('order', 'delete', { id: orderId, clientId: orderId, updatedAt: nowIso });
    }

    logUserAction(
      'delete',
      'order',
      deletedOrder?.orderCode || `Đơn hàng ${orderId}`,
      `Xóa đơn hàng ${deletedOrder?.orderCode || orderId} - Khách hàng: ${deletedOrder?.customerName || '—'}`,
      orderId
    );
  };

  const handleBatchDeleteOrders = (orderIds: string[]) => {
    // REQUIREMENT: "chỉ cho tài khoản Admin xóa đơn hàng"
    if (currentUser?.role !== 'admin') {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Chỉ tài khoản Admin mới được phép xóa đơn hàng khỏi hệ thống!',
      });
      alert('Chỉ tài khoản Admin mới được phép xóa đơn hàng!');
      return;
    }

    const nowIso = new Date().toISOString();
    const targetIdSet = new Set(orderIds);
    const toDelete = data.orders.filter((o) => targetIdSet.has(o.id));
    immediateSyncRequestedRef.current = true;

    setData((prev) => {
      const ensuredPrev = ensureOrdersHaveRootCode(prev.orders, prev.deletedOrders || []);
      const newTombstones: DeletedOrderRecord[] = ensuredPrev
        .filter((o) => targetIdSet.has(o.id))
        .map((o) => ({
          id: o.id,
          rootCode: o.rootCode,
          orderCode: o.orderCode,
          deletedAt: nowIso,
          deletedById: currentUser?.id,
          deletedByName: currentUser?.fullName || currentUser?.username,
        }));

      const mergedDeleted = mergeDeletedOrders(prev.deletedOrders || [], newTombstones);
      const remaining = filterDeletedOrders(
        ensuredPrev.filter((o) => !targetIdSet.has(o.id)),
        mergedDeleted
      );
      return {
        ...prev,
        orders: deduplicateOrders(remaining, mergedDeleted),
        deletedOrders: mergedDeleted,
      };
    });

    for (const ord of toDelete) {
      enqueueDeltaOp('order', 'delete', { ...ord, updatedAt: nowIso });
    }

    logUserAction(
      'delete',
      'order',
      `${orderIds.length} đơn hàng`,
      `Xóa hàng loạt ${orderIds.length} đơn hàng khỏi hệ thống`
    );
  };

  const handleResequenceOrders = () => {
    const cur = latestDataRef.current;
    const rules =
      cur.settings.orderCodeRules && cur.settings.orderCodeRules.length > 0
        ? cur.settings.orderCodeRules
        : DEFAULT_ORDER_CODE_RULES;
    const changedOrders: Order[] = [];
    const resequenced = resequenceOrders(cur.orders, rules).map((ord) => {
      const old = cur.orders.find((p) => p.id === ord.id);
      if (old && old.orderCode !== ord.orderCode) {
        const stamped = stampRecordForSync(ord, old, currentUser);
        changedOrders.push(stamped);
        return stamped;
      }
      return ord;
    });

    setData((prev) => ({
      ...prev,
      orders: resequenced,
    }));

    for (const ord of changedOrders) {
      enqueueDeltaOp('order', 'update', ord);
    }

    logUserAction(
      'update',
      'order',
      'Đánh số thứ tự lại',
      'Tự động đánh lại số đơn hàng theo thứ tự tăng dần theo quy tắc'
    );
  };

  // Customer Handlers
  const handleSaveCustomer = (customer: Customer) => {
    const cur = latestDataRef.current;
    const existing = cur.customers.find((c) => c.id === customer.id);
    const isExisting = Boolean(existing);
    const stampedCustomer = stampRecordForSync(customer, existing, currentUser, { isNew: !isExisting });

    let stampedSupplier: Supplier | null = null;
    let supplierAction: SyncAction = 'create';
    if (stampedCustomer.isSupplier) {
      const res = syncCustomersIntoSuppliers([stampedCustomer], cur.suppliers);
      const prevSupIds = new Set(cur.suppliers.map((s) => s.id));
      const changedSup = res.suppliers.find(
        (s) => !prevSupIds.has(s.id) || cur.suppliers.find((ps) => ps.id === s.id) !== s
      );
      if (changedSup) {
        const prevSup = cur.suppliers.find((ps) => ps.id === changedSup.id);
        supplierAction = prevSup ? 'update' : 'create';
        stampedSupplier = stampRecordForSync(changedSup, prevSup, currentUser, { isNew: !prevSup });
      }
    }

    setData((prev) => {
      const exists = prev.customers.some((c) => c.id === stampedCustomer.id);
      const nextCustomers = exists
        ? prev.customers.map((c) => (c.id === stampedCustomer.id ? stampedCustomer : c))
        : [...prev.customers, stampedCustomer];
      let nextSuppliers = prev.suppliers;
      if (stampedSupplier) {
        const supExists = prev.suppliers.some((s) => s.id === stampedSupplier!.id);
        nextSuppliers = supExists
          ? prev.suppliers.map((s) => (s.id === stampedSupplier!.id ? stampedSupplier! : s))
          : [...prev.suppliers, stampedSupplier];
      }
      return {
        ...prev,
        customers: nextCustomers,
        suppliers: nextSuppliers,
      };
    });

    enqueueDeltaOp('customer', isExisting ? 'update' : 'create', stampedCustomer);
    if (stampedSupplier) {
      enqueueDeltaOp('supplier', supplierAction, stampedSupplier);
    }

    logUserAction(
      isExisting ? 'update' : 'create',
      'customer',
      stampedCustomer.name,
      `${isExisting ? 'Cập nhật' : 'Thêm'} khách hàng: ${stampedCustomer.name} (Mã: ${stampedCustomer.code}, MST: ${stampedCustomer.taxCode || '—'})${stampedCustomer.isSupplier ? ' [Đồng bộ sang NCC]' : ''}`,
      stampedCustomer.id
    );
  };

  const handleBatchUpdateCustomers = (newOrUpdatedCustomers: Customer[]) => {
    const cur = latestDataRef.current;
    const custMap = new Map<string, Customer>();
    cur.customers.forEach((c) => custMap.set(c.id, c));
    const custOps: Array<{ action: SyncAction; rec: Customer }> = [];
    const stampedList = newOrUpdatedCustomers.map((c) => {
      const ex = custMap.get(c.id);
      const stamped = stampRecordForSync(c, ex, currentUser, { isNew: !ex });
      custMap.set(stamped.id, stamped);
      custOps.push({ action: ex ? 'update' : 'create', rec: stamped });
      return stamped;
    });
    const prevSupMap = new Map(cur.suppliers.map((s) => [s.id, s]));
    const { suppliers: syncedSups } = syncCustomersIntoSuppliers(stampedList, cur.suppliers);
    const supOps: Array<{ action: SyncAction; rec: Supplier }> = [];
    const nextSuppliers = syncedSups.map((s) => {
      const prevS = prevSupMap.get(s.id);
      if (!prevS || prevS !== s) {
        const stampedS = stampRecordForSync(s, prevS, currentUser, { isNew: !prevS });
        supOps.push({ action: prevS ? 'update' : 'create', rec: stampedS });
        return stampedS;
      }
      return s;
    });

    setData((prev) => ({
      ...prev,
      customers: Array.from(custMap.values()),
      suppliers: nextSuppliers,
    }));

    for (const op of custOps) enqueueDeltaOp('customer', op.action, op.rec);
    for (const op of supOps) enqueueDeltaOp('supplier', op.action, op.rec);

    logUserAction(
      'import_excel',
      'customer',
      `${newOrUpdatedCustomers.length} khách hàng`,
      `Cập nhật/nhập hàng loạt ${newOrUpdatedCustomers.length} khách hàng`
    );
  };

  const handleDeleteCustomer = (customerId: string) => {
    const cust = data.customers.find((c) => c.id === customerId);
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      customers: prev.customers.filter((c) => c.id !== customerId),
    }));

    enqueueDeltaOp('customer', 'delete', cust ? { ...cust, updatedAt: nowIso } : { id: customerId, clientId: customerId, updatedAt: nowIso });

    logUserAction(
      'delete',
      'customer',
      cust?.name || `Khách hàng ${customerId}`,
      `Xóa khách hàng: ${cust?.name || customerId} (Mã: ${cust?.code || '—'})`,
      customerId
    );
  };

  // Inventory & Purchase Handlers
  const handleSavePurchase = (bill: PurchaseBill) => {
    const existing = data.purchases.find((b) => b.id === bill.id);
    const isExisting = Boolean(existing);
    const stamped = stampRecordForSync(bill, existing, currentUser, { isNew: !isExisting });
    setData((prev) => {
      const exists = prev.purchases.some((b) => b.id === stamped.id);
      return {
        ...prev,
        purchases: exists
          ? prev.purchases.map((b) => (b.id === stamped.id ? stamped : b))
          : [stamped, ...prev.purchases],
      };
    });

    enqueueDeltaOp('purchase', isExisting ? 'update' : 'create', stamped);

    logUserAction(
      isExisting ? 'update' : 'create',
      'purchase',
      stamped.billNo,
      `${isExisting ? 'Cập nhật' : 'Tạo mới'} phiếu nhập hàng ${stamped.billNo} - NCC: ${stamped.supplierName} - Tổng tiền: ${stamped.totalAmount.toLocaleString('vi-VN')} đ`,
      stamped.id
    );
  };

  const handleBatchUpdatePurchases = (bills: PurchaseBill[]) => {
    const cur = latestDataRef.current;
    const map = new Map<string, PurchaseBill>();
    cur.purchases.forEach((p) => map.set(p.id, p));
    const ops: Array<{ action: SyncAction; rec: PurchaseBill }> = [];
    bills.forEach((p) => {
      const ex = map.get(p.id);
      const stamped = stampRecordForSync(p, ex, currentUser, { isNew: !ex });
      map.set(stamped.id, stamped);
      ops.push({ action: ex ? 'update' : 'create', rec: stamped });
    });

    setData((prev) => ({
      ...prev,
      purchases: Array.from(map.values()),
    }));

    for (const op of ops) enqueueDeltaOp('purchase', op.action, op.rec);

    logUserAction(
      'import',
      'purchase',
      `${bills.length} phiếu nhập`,
      `Nhập/cập nhật hàng loạt ${bills.length} phiếu nhập kho từ Excel`
    );
  };

  const handleDeletePurchase = (billId: string) => {
    const bill = data.purchases.find((b) => b.id === billId);
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      purchases: prev.purchases.filter((b) => b.id !== billId),
    }));

    enqueueDeltaOp('purchase', 'delete', bill ? { ...bill, updatedAt: nowIso } : { id: billId, clientId: billId, updatedAt: nowIso });

    logUserAction(
      'delete',
      'purchase',
      bill?.billNo || `Phiếu nhập ${billId}`,
      `Xóa phiếu nhập kho: ${bill?.billNo || billId} - NCC: ${bill?.supplierName || '—'}`,
      billId
    );
  };

  const handleBatchDeletePurchases = (billIds: string[]) => {
    if (!billIds || billIds.length === 0) return;
    const idSet = new Set(billIds);
    const deletedBills = data.purchases.filter((b) => idSet.has(b.id));
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      purchases: prev.purchases.filter((b) => !idSet.has(b.id)),
    }));

    for (const b of deletedBills) {
      enqueueDeltaOp('purchase', 'delete', { ...b, updatedAt: nowIso });
    }

    logUserAction(
      'delete',
      'purchase',
      `${deletedBills.length} phiếu nhập`,
      `Xóa hàng loạt ${deletedBills.length} phiếu nhập kho: ${deletedBills.map((b) => b.billNo).slice(0, 5).join(', ')}${deletedBills.length > 5 ? '...' : ''}`
    );
  };

  // Supplier Handlers
  const handleSaveSupplier = (supplier: Supplier) => {
    const existing = data.suppliers.find((s) => s.id === supplier.id);
    const isExisting = Boolean(existing);
    const stamped = stampRecordForSync(supplier, existing, currentUser, { isNew: !isExisting });
    setData((prev) => {
      const exists = prev.suppliers.some((s) => s.id === stamped.id);
      return {
        ...prev,
        suppliers: exists
          ? prev.suppliers.map((s) => (s.id === stamped.id ? stamped : s))
          : [...prev.suppliers, stamped],
      };
    });

    enqueueDeltaOp('supplier', isExisting ? 'update' : 'create', stamped);

    logUserAction(
      isExisting ? 'update' : 'create',
      'supplier',
      stamped.name,
      `${isExisting ? 'Cập nhật' : 'Thêm'} đơn vị cung cấp: ${stamped.name} (Mã: ${stamped.code}, MST: ${stamped.taxCode || '—'})`,
      stamped.id
    );
  };

  const handleBatchUpdateSuppliers = (newOrUpdatedSuppliers: Supplier[]) => {
    const cur = latestDataRef.current;
    const map = new Map<string, Supplier>();
    cur.suppliers.forEach((s) => map.set(s.id, s));
    const ops: Array<{ action: SyncAction; rec: Supplier }> = [];
    newOrUpdatedSuppliers.forEach((s) => {
      const ex = map.get(s.id);
      const stamped = stampRecordForSync(s, ex, currentUser, { isNew: !ex });
      map.set(stamped.id, stamped);
      ops.push({ action: ex ? 'update' : 'create', rec: stamped });
    });

    setData((prev) => ({
      ...prev,
      suppliers: Array.from(map.values()),
    }));

    for (const op of ops) enqueueDeltaOp('supplier', op.action, op.rec);

    logUserAction(
      'import_excel',
      'supplier',
      `${newOrUpdatedSuppliers.length} NCC`,
      `Cập nhật/nhập hàng loạt ${newOrUpdatedSuppliers.length} đơn vị cung cấp`
    );
  };

  const handleDeleteSupplier = (supplierId: string) => {
    const sup = data.suppliers.find((s) => s.id === supplierId);
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      suppliers: prev.suppliers.filter((s) => s.id !== supplierId),
    }));

    enqueueDeltaOp('supplier', 'delete', sup ? { ...sup, updatedAt: nowIso } : { id: supplierId, clientId: supplierId, updatedAt: nowIso });

    logUserAction(
      'delete',
      'supplier',
      sup?.name || `NCC ${supplierId}`,
      `Xóa đơn vị cung cấp: ${sup?.name || supplierId} (Mã: ${sup?.code || '—'})`,
      supplierId
    );
  };

  const handleBatchDeleteSuppliers = (supplierIds: string[]) => {
    if (!supplierIds || supplierIds.length === 0) return;
    const idSet = new Set(supplierIds);
    const deletedSuppliers = data.suppliers.filter((s) => idSet.has(s.id));
    const nowIso = new Date().toISOString();

    setData((prev) => ({
      ...prev,
      suppliers: prev.suppliers.filter((s) => !idSet.has(s.id)),
    }));

    for (const s of deletedSuppliers) {
      enqueueDeltaOp('supplier', 'delete', { ...s, updatedAt: nowIso });
    }

    logUserAction(
      'delete',
      'supplier',
      `${deletedSuppliers.length} ĐVCC`,
      `Xóa hàng loạt ${deletedSuppliers.length} đơn vị cung cấp: ${deletedSuppliers
        .map((s) => s.code)
        .slice(0, 5)
        .join(', ')}${deletedSuppliers.length > 5 ? '...' : ''}`
    );
  };

  // Product Handlers
  const handleSaveProduct = (product: Product) => {
    const existing = data.products.find((p) => p.id === product.id);
    const isExisting = Boolean(existing);
    const stamped = stampRecordForSync(product, existing, currentUser, { isNew: !isExisting });
    setData((prev) => {
      const exists = prev.products.some((p) => p.id === stamped.id);
      return {
        ...prev,
        products: exists
          ? prev.products.map((p) => (p.id === stamped.id ? stamped : p))
          : [...prev.products, stamped],
      };
    });

    enqueueDeltaOp('product', isExisting ? 'update' : 'create', stamped);

    logUserAction(
      isExisting ? 'update' : 'create',
      'product',
      stamped.name,
      `${isExisting ? 'Cập nhật' : 'Thêm'} sản phẩm: ${stamped.name} (Mã: ${stamped.code}, ĐVT: ${stamped.saleUnit})`,
      stamped.id
    );
  };

  const handleBatchUpdateProducts = (products: Product[]) => {
    const cur = latestDataRef.current;
    const map = new Map<string, Product>();
    cur.products.forEach((p) => map.set(p.id, p));
    const ops: Array<{ action: SyncAction; rec: Product }> = [];
    products.forEach((p) => {
      const ex = map.get(p.id);
      const stamped = stampRecordForSync(p, ex, currentUser, { isNew: !ex });
      map.set(stamped.id, stamped);
      ops.push({ action: ex ? 'update' : 'create', rec: stamped });
    });

    setData((prev) => ({
      ...prev,
      products: Array.from(map.values()),
    }));

    for (const op of ops) enqueueDeltaOp('product', op.action, op.rec);

    logUserAction(
      'import_excel',
      'product',
      `${products.length} sản phẩm`,
      `Nhập/cập nhật hàng loạt ${products.length} sản phẩm hàng hóa từ Excel`
    );
  };

  const handleDeleteProduct = (productId: string) => {
    const prod = data.products.find((p) => p.id === productId);
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      products: prev.products.filter((p) => p.id !== productId),
    }));

    enqueueDeltaOp('product', 'delete', prod ? { ...prod, updatedAt: nowIso } : { id: productId, clientId: productId, updatedAt: nowIso });

    logUserAction(
      'delete',
      'product',
      prod?.name || `Sản phẩm ${productId}`,
      `Xóa sản phẩm hàng hóa: ${prod?.name || productId} (Mã: ${prod?.code || '—'})`,
      productId
    );
  };

  // Debt Payment Handlers
  const handleSaveDebtPayment = (payment: DebtPayment) => {
    const stamped = stampRecordForSync(payment, null, currentUser, { isNew: true });
    setData((prev) => ({
      ...prev,
      debtPayments: [stamped, ...prev.debtPayments],
    }));

    enqueueDeltaOp('debtPayment', 'create', stamped);

    logUserAction(
      'create',
      'debt_payment',
      stamped.code,
      `Ghi nhận thanh toán công nợ ${stamped.code} (${stamped.type === 'customer' ? 'Khách hàng' : 'Nhà cung cấp'}: ${stamped.entityName}, Số tiền: ${stamped.amount.toLocaleString('vi-VN')} đ)`,
      stamped.id
    );
  };

  const handleDeleteDebtPayment = (paymentId: string) => {
    const pay = data.debtPayments.find((p) => p.id === paymentId);
    const nowIso = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      debtPayments: prev.debtPayments.filter((p) => p.id !== paymentId),
    }));

    enqueueDeltaOp('debtPayment', 'delete', pay ? { ...pay, updatedAt: nowIso } : { id: paymentId, clientId: paymentId, updatedAt: nowIso });

    logUserAction(
      'delete',
      'debt_payment',
      pay?.code || `Phiếu thu/chi ${paymentId}`,
      `Xóa phiếu thanh toán công nợ: ${pay?.code || paymentId}`,
      paymentId
    );
  };

  const handleBatchUpdateDebtPayments = (newPayments: DebtPayment[]) => {
    const stampedList = newPayments.map((p) => stampRecordForSync(p, null, currentUser, { isNew: true }));
    setData((prev) => ({
      ...prev,
      debtPayments: [...stampedList, ...prev.debtPayments],
    }));
    for (const p of stampedList) {
      enqueueDeltaOp('debtPayment', 'create', p);
    }
  };

  // User Handlers
  const handleSaveUser = (user: AppUser) => {
    setData((prev) => {
      const exists = prev.users.some((u) => u.id === user.id);
      return {
        ...prev,
        users: exists
          ? prev.users.map((u) => (u.id === user.id ? user : u))
          : [...prev.users, user],
      };
    });
  };

  const handleDeleteUser = (userId: string) => {
    setData((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.id !== userId),
    }));
  };

  // Settings & Reset Handlers
  const handleUpdateSettings = (settings: AppSettings) => {
    if (settings.uiTheme) {
      saveUiThemePreference(settings.uiTheme);
    }
    setData((prev) => ({
      ...prev,
      settings,
    }));
  };

  const handleResetEmptyData = () => {
    if (currentUser?.role !== 'admin') {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Chỉ tài khoản Admin mới được phép làm trống cơ sở dữ liệu!',
      });
      return;
    }
    const empty = getEmptyData({
      databaseId: selectedDbId,
      companyName: data.settings.companyName,
      taxCode: data.settings.taxCode,
      address: data.settings.address,
    });
    setData(empty);
    saveData(empty, selectedDbId);
    setGlobalBanner({
      type: 'success',
      message: 'Đã tạo cơ sở dữ liệu mới trống thành công! Bạn có thể bắt đầu nhập liệu.',
    });
  };

  const handleResetSampleData = () => {
    if (currentUser?.role !== 'admin') {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ BẠN KHÔNG CÓ QUYỀN: Chỉ tài khoản Admin mới được phép khôi phục dữ liệu mẫu Demo!',
      });
      return;
    }
    const sample = getSampleData();
    setData(sample);
    saveData(sample, DEMO_DATABASE_ID);
    setSelectedDbId(DEMO_DATABASE_ID);
    setLastUsedDatabaseId(DEMO_DATABASE_ID);
    setGlobalBanner({
      type: 'success',
      message: 'Đã khôi phục dữ liệu mẫu thử nghiệm thành công!',
    });
  };

  // Direction 1 (Multi-user safe): Flush queued delta operations sequentially when online/connected.
  // STRICT RULE: ZERO full-sheet overwrite! Only per-record ops in `syncQueue` are sent.
  const isInitialMount = React.useRef(true);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (!autoSyncEnabled || data.isDemo || !currentUser || isPushSyncBlocked) {
      return;
    }
    const hasEndpoint = Boolean(data.settings?.appsScriptUrl?.trim()) || (googleConnState.isConnected && Boolean(data.spreadsheetId));
    if (hasEndpoint) {
      void syncQueue.kick();
    }
  }, [
    autoSyncEnabled,
    data.isDemo,
    currentUser,
    data.spreadsheetId,
    data.settings?.appsScriptUrl,
    googleConnState.isConnected,
    isPushSyncBlocked,
  ]);

  // Direction 2: Multi-device auto-pull (merges server updates using mergeAppDataWithServer,
  // STRICTLY preserving all local records with syncStatus in ["pending", "syncing", "failed"])
  useEffect(() => {
    if (!autoSyncEnabled || data.isDemo || !data.spreadsheetId || !currentUser) {
      return;
    }

    // Reset cached Drive modifiedTime when switching spreadsheets
    if (lastDriveModSpreadsheetIdRef.current !== data.spreadsheetId) {
      lastDriveModSpreadsheetIdRef.current = data.spreadsheetId;
      lastDriveModifiedTimeRef.current = null;
    }

    const intervalId = setInterval(async () => {
      const qSnap = syncQueue.getSnapshot(selectedDbId);
      if (
        document.hidden ||
        isSyncing ||
        isAutoSyncing ||
        qSnap.pendingCount > 0 ||
        qSnap.syncingCount > 0 ||
        qSnap.isProcessing ||
        isSheetsRateLimited()
      ) {
        return;
      }

      try {
        const token = await getAccessToken();
        if (!token) return;

        const meta = await fetchSpreadsheetMetadata(token, data.spreadsheetId!);
        if (!meta) return;

        const remoteTime = meta.lastSyncedAt ? new Date(meta.lastSyncedAt).getTime() : NaN;
        const localTime = data.lastSyncedAt ? new Date(data.lastSyncedAt).getTime() : 0;

        // 1. Detect forward remote updates (other devices)
        const isNewerRemote = !isNaN(remoteTime) && remoteTime > localTime + 3000;
        // 2. Detect rollback (Google Sheets File -> Version history restored an older snapshot)
        const isRollback =
          !isNaN(remoteTime) && !isNaN(localTime) && localTime > 0 && remoteTime < localTime - 3000;

        // 3. Detect Drive modifiedTime change (catches Version history restore even if lastSyncedAt matches)
        const remoteDriveMod = meta.driveModifiedTime || null;
        let isDriveModifiedExternally = false;
        if (remoteDriveMod) {
          if (!lastDriveModifiedTimeRef.current) {
            lastDriveModifiedTimeRef.current = remoteDriveMod;
          } else if (remoteDriveMod !== lastDriveModifiedTimeRef.current) {
            const isRecentOwnWrite = Date.now() - lastLocalWriteAtRef.current < 35000;
            if (!isRecentOwnWrite) {
              isDriveModifiedExternally = true;
            } else {
              lastDriveModifiedTimeRef.current = remoteDriveMod;
            }
          }
        }

        if (isNewerRemote || isRollback || isDriveModifiedExternally) {
          if (isRollback || isDriveModifiedExternally) {
            invalidateDeltaCache(data.spreadsheetId!);
          }
          const restored = await loadDataFromGoogleSheets(token, data.spreadsheetId!);
          if (restored) {
            const pendingOps = syncQueue.getOps(selectedDbId);
            const authoritativeServer = isRollback || isDriveModifiedExternally;
            skipNextAutoPushRef.current = true;
            setData((prev) => {
              const merged = mergeAppDataWithServer(restored, prev, pendingOps, {
                authoritativeServer,
              });
              saveData(merged, selectedDbId);
              return merged;
            });
            if (remoteDriveMod) {
              lastDriveModifiedTimeRef.current = remoteDriveMod;
            }
            const timeLabel = meta.lastSyncedAt
              ? new Date(meta.lastSyncedAt).toLocaleString('vi-VN')
              : new Date().toLocaleTimeString('vi-VN');
            setGlobalBanner({
              type: 'success',
              message: isRollback
                ? `↩️ Phát hiện Google Sheets đã khôi phục phiên bản cũ (${timeLabel}) — đã tự động nạp lại dữ liệu!`
                : isDriveModifiedExternally
                ? `🔄 Phát hiện Google Sheets vừa có thay đổi/khôi phục mới — đã tự động nạp lại dữ liệu!`
                : `🔄 Đã tự động cập nhật dữ liệu mới nhất từ Google Sheets (thiết bị khác) lúc ${new Date(meta.lastSyncedAt!).toLocaleTimeString('vi-VN')} (giữ nguyên các bản ghi đang chờ gửi)!`,
            });
          }
        }
      } catch (err) {
        console.debug('Background multi-device check error:', err);
      }
    }, 45000);

    return () => clearInterval(intervalId);
  }, [
    autoSyncEnabled,
    data.isDemo,
    data.spreadsheetId,
    data.lastSyncedAt,
    currentUser,
    isSyncing,
    isAutoSyncing,
    selectedDbId,
  ]);

  const handleToggleAutoSync = (enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    localStorage.setItem('SALEMANAGER_AUTOSYNC_ENABLED', String(enabled));
  };

  // Quick 1-Click Sync to Google Drive / Sheets (Opens selector modal with mismatch detection)
  const handleQuickSync = () => {
    if (!googleConnState.isConnected) {
      setHasDismissedDriveModal(false);
      return;
    }
    if (data.isDemo) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ CẢNH BÁO: Bạn đang sử dụng dữ liệu mẫu Demo! Không cho phép đồng bộ lên Google Sheets để tránh ghi đè dữ liệu thật. Vui lòng chuyển sang hoặc tạo cơ sở dữ liệu thực tế.',
      });
      return;
    }
    if (isPushSyncBlocked) {
      setGlobalBanner({
        type: 'error',
        message:
          initialSheetLoadStatus === 'loading'
            ? '⏳ Đang nạp lại dữ liệu từ Google Sheets vào phần mềm. Vui lòng chờ nạp xong trước khi đồng bộ đẩy dữ liệu lên!'
            : '🔒 Chưa nạp xong dữ liệu từ Google Sheets! Hệ thống đang tạm khóa đồng bộ đẩy dữ liệu lên. Vui lòng bấm "Nạp lại từ Google Sheets" trước.',
      });
      return;
    }
    setSyncModalMode('push');
  };

  // 1. Manual Reset / Làm mới dữ liệu tại chỗ
  const handleManualResetData = async () => {
    try {
      const loaded = await loadDataAsync(selectedDbId);
      const cleanOrders = filterDeletedOrders(deduplicateOrders(loaded.orders), loaded.deletedOrders);
      const refreshed: AppData = {
        ...loaded,
        orders: cleanOrders,
      };
      skipNextAutoPushRef.current = true;
      setData(refreshed);
      saveData(refreshed, selectedDbId);
      setGlobalBanner({
        type: 'success',
        message: `✓ Đã làm mới hệ thống: Kiểm tra toàn vẹn ${cleanOrders.length} đơn hàng, khử sạch mã trùng lặp và tính toán lại tồn kho & công nợ!`,
      });
      logUserAction('import', 'settings', 'Làm mới', 'Làm mới và kiểm tra toàn vẹn dữ liệu thủ công');
    } catch (err: any) {
      console.error(err);
      setGlobalBanner({
        type: 'error',
        message: `Lỗi làm mới dữ liệu: ${err.message || 'Thao tác không thành công'}`,
      });
    }
  };

  // 2. Manual Push / Đẩy hàng đợi delta (KHÔNG ghi đè toàn bảng!)
  const handleManualPush = async () => {
    if (data.isDemo) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ CẢNH BÁO: Dữ liệu mẫu Demo không cho phép đẩy lên Google Sheets để tránh ghi đè dữ liệu thật.',
      });
      return;
    }

    if (isPushSyncBlocked) {
      setGlobalBanner({
        type: 'error',
        message:
          initialSheetLoadStatus === 'loading'
            ? '⏳ Đang nạp lại dữ liệu từ Google Sheets vào phần mềm. Không thể đẩy dữ liệu lên khi chưa nạp xong!'
            : '🔒 Chưa nạp xong dữ liệu từ Google Sheets! Chức năng Đẩy lên Sheets đang tạm khóa để tránh ghi đè dữ liệu. Hãy bấm "Nhận từ Sheets" trước.',
      });
      return;
    }

    if (!data.spreadsheetId && !data.settings?.appsScriptUrl?.trim()) {
      setSyncModalMode('push');
      return;
    }

    setIsSyncing(true);
    try {
      if (!data.settings?.appsScriptUrl?.trim()) {
        let token = await getAccessToken();
        if (!token) {
          const signinRes = await googleSignIn();
          token = signinRes?.accessToken || null;
        }
        if (!token) {
          setSyncModalMode('push');
          setIsSyncing(false);
          return;
        }
      }

      // Enqueue any locally unsynced records missing from syncQueue (safety net)
      const existingOps = syncQueue.getOps(selectedDbId);
      const queuedClientIds = new Set(existingOps.map((o) => `${o.entity}:${o.clientId}`));
      const unsyncedStatuses = new Set<SyncStatus>(['pending', 'failed', 'syncing']);
      const scanAndEnqueue = (entity: SyncEntityType, records: any[]) => {
        for (const r of records || []) {
          if (r?.syncStatus && unsyncedStatuses.has(r.syncStatus)) {
            const cid = r.clientId || r.id;
            if (!queuedClientIds.has(`${entity}:${cid}`)) {
              enqueueDeltaOp(entity, 'update', r);
            }
          }
        }
      };
      scanAndEnqueue('order', data.orders);
      scanAndEnqueue('purchase', data.purchases);
      scanAndEnqueue('customer', data.customers);
      scanAndEnqueue('supplier', data.suppliers);
      scanAndEnqueue('product', data.products);
      scanAndEnqueue('debtPayment', data.debtPayments);

      await syncQueue.retryAll(selectedDbId);
      const snap = syncQueue.getSnapshot(selectedDbId);
      const remaining = snap.pendingCount + snap.failedCount;

      if (remaining === 0) {
        setGlobalBanner({
          type: 'success',
          message: '✓ Hàng đợi delta đã trống — toàn bộ thay đổi đã được đồng bộ an toàn lên Google Sheets (không ghi đè toàn bảng)!',
        });
      } else if (snap.failedCount === 0) {
        setGlobalBanner({
          type: 'success',
          message: `Hệ thống đang tự động giãn nhịp và sẽ gửi tiếp ${snap.pendingCount} bản ghi còn lại để tránh giới hạn Google Sheets API.`,
        });
      } else {
        setGlobalBanner({
          type: 'error',
          message: `Còn ${remaining} thao tác đang chờ gửi hoặc gặp lỗi (${snap.failedCount} lỗi). Mở biểu tượng hàng đợi để xem chi tiết.`,
        });
      }
      logUserAction('update', 'settings', 'Google Sheets', 'Đẩy hàng đợi delta thủ công lên Google Sheets');
    } catch (err: any) {
      console.error('Manual push error:', err);
      setGlobalBanner({
        type: 'error',
        message: `Lỗi đẩy hàng đợi lên Google Sheets: ${err.message || 'Vui lòng kiểm tra kết nối'}`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // 3. Manual Pull / Nhận dữ liệu từ Google Sheets (sử dụng mergeAppDataWithServer để giữ bản ghi pending/syncing/failed)
  const handleManualPull = async () => {
    if (data.isDemo) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ Chế độ Demo không hỗ trợ nhận dữ liệu từ Google Sheets.',
      });
      return;
    }

    if (!data.spreadsheetId) {
      setSyncModalMode('pull');
      return;
    }

    setIsSyncing(true);
    try {
      let token = await getAccessToken();
      if (!token) {
        const signinRes = await googleSignIn();
        token = signinRes?.accessToken || null;
      }

      if (!token) {
        setSyncModalMode('pull');
        setIsSyncing(false);
        return;
      }

      const restored = await loadDataFromGoogleSheets(token, data.spreadsheetId);
      if (restored) {
        invalidateDeltaCache(data.spreadsheetId);
        const pendingOps = syncQueue.getOps(selectedDbId);
        const updated = mergeAppDataWithServer(restored, data, pendingOps, {
          authoritativeServer: true,
        });
        lastDriveModifiedTimeRef.current = null;
        skipNextAutoPushRef.current = true;
        setData(updated);
        saveData(updated, selectedDbId);
        setInitialSheetLoadStatus('loaded');
        setInitialSheetLoadMessage(null);
        setLoadedSheetDatabaseId(selectedDbId);
        setLoadedSpreadsheetId(data.spreadsheetId || null);
        const unsyncedCount = pendingOps.length;
        setGlobalBanner({
          type: 'success',
          message: `✓ Đã nhận dữ liệu mới nhất từ Google Sheets (${updated.orders.length} đơn hàng)${unsyncedCount > 0 ? ` · Đã giữ nguyên ${unsyncedCount} thao tác cục bộ đang chờ đồng bộ!` : '!'}`,
        });
        logUserAction('import', 'settings', 'Google Sheets', 'Nhận dữ liệu thủ công từ Google Sheets (mergeServerData)');
      }
    } catch (err: any) {
      console.error('Manual pull error:', err);
      setGlobalBanner({
        type: 'error',
        message: `Lỗi nhận dữ liệu từ Google Sheets: ${err.message || 'Không thể tải dữ liệu'}`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // 4. Manual 2-Way Sync / Đẩy hàng đợi delta rồi kéo & gộp an toàn (NO FULL OVERWRITE!)
  const handleManualSync2Way = async () => {
    if (data.isDemo) {
      setGlobalBanner({
        type: 'error',
        message: '⚠️ Chế độ Demo không hỗ trợ đồng bộ 2 chiều.',
      });
      return;
    }

    if (isPushSyncBlocked) {
      setGlobalBanner({
        type: 'error',
        message:
          initialSheetLoadStatus === 'loading'
            ? '⏳ Đang nạp lại dữ liệu từ Google Sheets vào phần mềm. Không thể đồng bộ đẩy dữ liệu lên khi chưa nạp xong!'
            : '🔒 Chưa nạp xong dữ liệu từ Google Sheets! Không thể đẩy dữ liệu lên lúc này. Vui lòng dùng "Nhận từ Sheets" để nạp dữ liệu trước.',
      });
      return;
    }

    if (!data.spreadsheetId) {
      setSyncModalMode('push');
      return;
    }

    setIsSyncing(true);
    try {
      if (!data.settings?.appsScriptUrl?.trim()) {
        let token = await getAccessToken();
        if (!token) {
          const signinRes = await googleSignIn();
          token = signinRes?.accessToken || null;
        }
        if (!token) {
          setSyncModalMode('push');
          setIsSyncing(false);
          return;
        }
      }

      // Step A: Flush pending local delta queue safely
      await syncQueue.retryAll(selectedDbId);

      // Step B: Pull latest from Google Sheets & merge safely without losing unsynced local records
      const token = await getAccessToken();
      if (token && data.spreadsheetId) {
        const remote = await loadDataFromGoogleSheets(token, data.spreadsheetId);
        if (remote) {
          invalidateDeltaCache(data.spreadsheetId);
          const pendingOps = syncQueue.getOps(selectedDbId);
          const merged = mergeAppDataWithServer(remote, latestDataRef.current, pendingOps, {
            authoritativeServer: true,
          });
          lastDriveModifiedTimeRef.current = null;
          skipNextAutoPushRef.current = true;
          setData(merged);
          saveData(merged, selectedDbId);
        }
      }

      const snap = syncQueue.getSnapshot(selectedDbId);
      setGlobalBanner({
        type: snap.failedCount > 0 ? 'error' : 'success',
        message:
          snap.failedCount > 0
            ? `Đã đồng bộ xong dữ liệu từ máy chủ, còn ${snap.failedCount} thao tác lỗi cần thử lại.`
            : '✓ Đồng bộ 2 chiều an toàn hoàn tất (delta upsert + gộp dữ liệu đa người dùng, không ghi đè toàn bảng)!',
      });
      logUserAction('update', 'settings', 'Google Sheets', 'Đồng bộ 2 chiều delta thủ công');
    } catch (err: any) {
      console.error('2-way sync error:', err);
      setGlobalBanner({
        type: 'error',
        message: `Lỗi đồng bộ 2 chiều: ${err.message || 'Vui lòng kiểm tra kết nối mạng'}`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Exit & Logout handlers
  const handleOpenExitConfirm = () => {
    setIsExitModalOpen(true);
  };

  const handleDirectLogout = () => {
    setLastUsedDatabaseId(selectedDbId);
    setCurrentUser(null);
    setIsExitModalOpen(false);
    setInitialSheetLoadStatus('idle');
    setInitialSheetLoadMessage(null);
    setLoadedSheetDatabaseId(null);
    setLoadedSpreadsheetId(null);
  };

  const handleConfirmSyncAndExit = async () => {
    if (data.isDemo) {
      handleDirectLogout();
      return;
    }

    if (isPushSyncBlocked) {
      throw new Error(
        'Chưa nạp xong dữ liệu từ Google Sheets nên không thể đồng bộ đẩy lên trước khi thoát. Vui lòng chọn "Thoát không đồng bộ" hoặc chờ nạp xong dữ liệu.'
      );
    }

    if (!data.settings?.appsScriptUrl?.trim()) {
      let token = await getAccessToken();
      if (!token) {
        const signinRes = await googleSignIn();
        token = signinRes?.accessToken || null;
      }
      if (!token) {
        throw new Error('Vui lòng kết nối tài khoản Google (hoặc cấu hình Apps Script URL) để đẩy hàng đợi trước khi thoát.');
      }
    }

    await syncQueue.retryAll(selectedDbId);
    const snap = syncQueue.getSnapshot(selectedDbId);
    if (snap.pendingCount + snap.failedCount > 0) {
      throw new Error(`Vẫn còn ${snap.pendingCount + snap.failedCount} thao tác chưa lên Sheets. Bạn có thể chọn "Thoát không đồng bộ" (hàng đợi vẫn được lưu an toàn trên máy).`);
    }
    handleDirectLogout();
  };

  const loginSheetSummary = {
    orders: data.orders.length,
    products: data.products.length,
    customers: data.customers.length,
    purchases: data.purchases.length,
    lastSyncedAt: data.lastSyncedAt,
  };

  // 1. REQUIREMENT: "khi mở phần mềm hiện cửa sổ đăng nhập đầu tiên"
  if (!currentUser) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#EEF2F9] flex items-start sm:items-center justify-center p-2.5 sm:p-5">
        <LoginModal
          currentUser={null}
          users={data.users}
          currentDatabaseId={selectedDbId}
          onSelectDatabase={handleSelectDatabase}
          onLogin={handleLoginSuccess}
          onDatabaseCreated={handleDatabaseCreated}
          onUsersUpdated={handleUsersUpdatedFromLogin}
          initialSheetLoadStatus={initialSheetLoadStatus}
          initialSheetLoadMessage={initialSheetLoadMessage}
          onPullFromSheets={(dbId) => pullSheetsDataForDatabase(dbId)}
          sheetSummary={loginSheetSummary}
        />
      </div>
    );
  }

  const demoBanner = data.isDemo ? (
    <div className="bg-rose-600 text-white px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold shadow-md flex items-center justify-between border-b border-rose-700 animate-pulse z-50">
      <div className="w-full px-2 sm:px-6 lg:px-8 xl:px-10 mx-auto flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-300 shrink-0" />
          <span className="truncate sm:whitespace-normal">
            CẢNH BÁO: BẠN ĐANG SỬ DỤNG DỮ LIỆU MẪU (DEMO) — KHÔNG ĐỒNG BỘ LÊN SHEETS!
          </span>
        </div>
        <button
          type="button"
          onClick={handleOpenExitConfirm}
          className="px-2.5 sm:px-3 py-1 bg-white text-rose-700 hover:bg-rose-50 text-xs font-bold rounded-lg shrink-0 cursor-pointer shadow-xs whitespace-nowrap"
        >
          Đổi CSDL Thật
        </button>
      </div>
    </div>
  ) : null;

  const driveWarningBanner = !googleConnState.isConnected ? (
    <div
      className={`px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-bold shadow-md border-b z-30 ${
        googleConnState.status === 'interrupted'
          ? 'bg-amber-500 text-slate-950 border-amber-600'
          : 'bg-rose-600 text-white border-rose-700'
      }`}
    >
      <div className="w-full px-2 sm:px-6 lg:px-8 xl:px-10 mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {googleConnState.status === 'interrupted' ? (
            <WifiOff className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          ) : (
            <CloudOff className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          )}
          <span className="leading-snug">
            {googleConnState.status === 'interrupted'
              ? 'CẢNH BÁO: Kết nối Google Drive bị gián đoạn! '
              : 'CẢNH BÁO: Phiên kết nối Google Drive đã hết hạn! '}
            {hasPendingSync
              ? 'Có dữ liệu mới đang chờ đồng bộ lên Google Sheets. Vui lòng kết nối lại để đồng bộ liên tục.'
              : 'Vui lòng kết nối lại Google Drive để việc đồng bộ dữ liệu được diễn ra liên tục.'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {googleConnState.status === 'interrupted' && (
            <button
              type="button"
              disabled={isCheckingGoogleConn || isReconnectingGoogle}
              onClick={handleRetryDriveCheck}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/90 hover:bg-white text-slate-900 text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGoogleConn ? 'animate-spin' : ''}`} />
              <span>{isCheckingGoogleConn ? 'Đang kiểm tra...' : 'Kiểm tra lại'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={isReconnectingGoogle}
            onClick={handleReconnectGoogleDrive}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-rose-700 hover:bg-rose-50 text-xs font-black shadow-xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isReconnectingGoogle ? 'animate-spin' : ''}`} />
            <span>{isReconnectingGoogle ? 'Đang kết nối...' : 'Kết nối lại Google Drive'}</span>
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const initialSheetLoadBanner =
    isPushSyncBlocked && currentUser ? (
      <div
        className={`px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-bold shadow-md border-b z-30 ${
          initialSheetLoadStatus === 'loading'
            ? 'bg-blue-600 text-white border-blue-700'
            : 'bg-amber-500 text-slate-950 border-amber-600'
        }`}
      >
        <div className="w-full px-2 sm:px-6 lg:px-8 xl:px-10 mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {initialSheetLoadStatus === 'loading' ? (
              <RefreshCw className="w-4 h-4 sm:w-5 sm:h-5 animate-spin shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            )}
            <span className="leading-snug">
              {initialSheetLoadStatus === 'loading'
                ? 'Đang nạp lại toàn bộ dữ liệu từ Google Sheets vào phần mềm... Chức năng đồng bộ đẩy dữ liệu lên đang tạm khóa cho đến khi nạp xong.'
                : initialSheetLoadMessage ||
                  'Chưa nạp xong dữ liệu từ Google Sheets! Chức năng đồng bộ đẩy dữ liệu lên đang tạm khóa để tránh ghi đè dữ liệu.'}
            </span>
          </div>
          {initialSheetLoadStatus !== 'loading' && (
            <button
              type="button"
              onClick={() =>
                void pullSheetsDataForDatabase(selectedDbId, {
                  isLoginReload: true,
                  loginUser: currentUser,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-black shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Nạp lại từ Google Sheets</span>
            </button>
          )}
        </div>
      </div>
    ) : null;

  const globalBannerEl = globalBanner ? (
    <div
      className={`px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between transition-all ${
        globalBanner.type === 'success'
          ? 'bg-emerald-600 text-white'
          : 'bg-rose-600 text-white'
      }`}
    >
      <div className="w-full px-2 sm:px-6 lg:px-8 xl:px-10 mx-auto flex items-center justify-between gap-2">
        <span className="truncate">{globalBanner.message}</span>
        <button
          onClick={() => setGlobalBanner(null)}
          className="text-white/80 hover:text-white ml-2 underline cursor-pointer shrink-0"
        >
          Đóng
        </button>
      </div>
    </div>
  ) : null;

  const navbarEl = (
    <Navbar
      currentUser={currentUser}
      settings={data.settings}
      onOpenOrderModal={() => setIsOrderModalOpen(true)}
      onOpenLoginModal={() => setIsLoginModalOpen(true)}
      onLogout={handleOpenExitConfirm}
      onQuickSync={handleQuickSync}
      isSyncing={isSyncing}
      lastSyncedAt={data.lastSyncedAt}
      isDemo={data.isDemo}
      databaseName={data.databaseName || data.settings.companyName}
      autoSyncEnabled={autoSyncEnabled}
      isAutoSyncing={isAutoSyncing}
      onOpenAuditLog={() => setIsAuditLogOpen(true)}
      currentDeviceName={currentDeviceNameState}
      onChangeDeviceName={handleChangeDeviceName}
      isGoogleAuthenticated={hasGoogleToken}
      isSpreadsheetLinked={Boolean(data.spreadsheetId)}
      googleConnectionStatus={googleConnState.status}
      isPushBlocked={isPushSyncBlocked}
      initialSheetLoadStatus={initialSheetLoadStatus}
      uiTheme={uiTheme}
      currentTab={currentTab}
    />
  );

  const sidebarEl = (
    <Sidebar
      currentTab={currentTab}
      onSelectTab={setCurrentTab}
      currentUser={currentUser}
      ordersCount={data.orders.length}
      purchasesCount={data.purchases.length}
      settings={data.settings}
      uiTheme={uiTheme}
      isCollapsed={isSidebarCollapsed}
      onToggleCollapse={handleToggleSidebarCollapse}
      isSyncing={isSyncing}
      isAutoSyncing={isAutoSyncing}
      autoSyncEnabled={autoSyncEnabled}
      lastSyncedAt={data.lastSyncedAt}
      spreadsheetId={data.spreadsheetId}
      isDemo={data.isDemo}
      currentDeviceName={currentDeviceNameState}
      isPushBlocked={isPushSyncBlocked}
      initialSheetLoadStatus={initialSheetLoadStatus}
      onManualReset={handleManualResetData}
      onManualPush={handleManualPush}
      onManualPull={handleManualPull}
      onManualSync2Way={handleManualSync2Way}
      onOpenSyncModal={() => {
        if (isPushSyncBlocked) {
          handleQuickSync();
          return;
        }
        setSyncModalMode('push');
      }}
    />
  );

  const mainContent = (
    <main
      className={`flex-1 min-w-0 max-w-full overflow-x-clip ${
        isEnterpriseTheme
          ? 'bg-[#F5F5F7] p-4 sm:p-5 lg:p-6'
          : isSaasTheme
          ? 'bg-[#F0F0F0] p-2.5 sm:p-4 lg:p-5'
          : 'py-3 sm:py-6'
      }`}
    >
          {currentTab === 'sales' && (
            <SalesManager
              orders={data.orders}
              deletedOrders={data.deletedOrders}
              customers={data.customers}
              products={data.products}
              purchases={data.purchases}
              debtPayments={data.debtPayments}
              currentUser={currentUser}
              settings={data.settings}
              users={data.users}
              onSaveOrder={handleSaveOrder}
              onBatchUpdateOrders={handleBatchUpdateOrders}
              onDeleteOrder={handleDeleteOrder}
              onBatchDeleteOrders={handleBatchDeleteOrders}
              onSaveCustomer={handleSaveCustomer}
              onBatchUpdateCustomers={handleBatchUpdateCustomers}
              onAddNewProduct={handleSaveProduct}
              onBatchUpdateProducts={handleBatchUpdateProducts}
            />
          )}

          {currentTab === 'inventory' && (
            <InventoryManager
              purchases={data.purchases}
              suppliers={data.suppliers}
              products={data.products}
              currentUser={currentUser}
              settings={data.settings}
              onSavePurchase={handleSavePurchase}
              onDeletePurchase={handleDeletePurchase}
              onBatchDeletePurchases={handleBatchDeletePurchases}
              onBatchUpdatePurchases={handleBatchUpdatePurchases}
              onSaveSupplier={handleSaveSupplier}
              onBatchUpdateSuppliers={handleBatchUpdateSuppliers}
              onAddNewProduct={handleSaveProduct}
              onBatchUpdateProducts={handleBatchUpdateProducts}
            />
          )}

          {currentTab === 'partners' && (
            <PartnersManager
              customers={data.customers}
              suppliers={data.suppliers}
              currentUser={currentUser}
              settings={data.settings}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onBatchUpdateCustomers={handleBatchUpdateCustomers}
              onSaveSupplier={handleSaveSupplier}
              onDeleteSupplier={handleDeleteSupplier}
              onBatchDeleteSuppliers={handleBatchDeleteSuppliers}
              onBatchUpdateSuppliers={handleBatchUpdateSuppliers}
            />
          )}

          {currentTab === 'products' && (
            <ProductManager
              products={data.products}
              purchases={data.purchases}
              orders={data.orders}
              currentUser={currentUser}
              settings={data.settings}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onBatchUpdateProducts={handleBatchUpdateProducts}
            />
          )}

          {currentTab === 'debts' && (
            <DebtManager
              customers={data.customers}
              suppliers={data.suppliers}
              orders={data.orders}
              purchases={data.purchases}
              debtPayments={data.debtPayments}
              uiTheme={uiTheme}
              onSaveDebtPayment={handleSaveDebtPayment}
              onDeleteDebtPayment={handleDeleteDebtPayment}
              onBatchUpdateDebtPayments={handleBatchUpdateDebtPayments}
            />
          )}

          {currentTab === 'reports' && (
            <ReportsManager
              data={data}
              currentUser={currentUser}
              settings={data.settings}
              onSaveOrder={handleSaveOrder}
            />
          )}

          {currentTab === 'users' && (
            <UserManager
              users={data.users}
              currentUser={currentUser}
              uiTheme={uiTheme}
              onSaveUser={handleSaveUser}
              onDeleteUser={handleDeleteUser}
            />
          )}

          {currentTab === 'settings' && (
            <SettingsManager
              data={data}
              currentUser={currentUser}
              onUpdateSettings={handleUpdateSettings}
              onRestoreFromSheets={(restored) => {
                skipNextAutoPushRef.current = true;
                setData(restored);
                saveData(restored, selectedDbId);
                if (!restored.isDemo && restored.spreadsheetId) {
                  setInitialSheetLoadStatus('loaded');
                  setInitialSheetLoadMessage(null);
                  setLoadedSheetDatabaseId(selectedDbId);
                  setLoadedSpreadsheetId(restored.spreadsheetId);
                }
              }}
              onResetEmptyData={handleResetEmptyData}
              onResetSampleData={handleResetSampleData}
              onResequenceOrders={handleResequenceOrders}
              onOpenSyncModal={(mode) => {
                if (mode === 'push' && isPushSyncBlocked) {
                  handleQuickSync();
                  return;
                }
                setSyncModalMode(mode);
              }}
              onOpenSwitchDatabaseModal={() => setIsLoginModalOpen(true)}
              autoSyncEnabled={autoSyncEnabled}
              onToggleAutoSync={handleToggleAutoSync}
              isAutoSyncing={isAutoSyncing}
              isPushBlocked={isPushSyncBlocked}
              initialSheetLoadStatus={initialSheetLoadStatus}
              initialSheetLoadMessage={initialSheetLoadMessage}
              onRetryInitialPull={() =>
                void pullSheetsDataForDatabase(selectedDbId, {
                  isLoginReload: true,
                  loginUser: currentUser,
                })
              }
            />
          )}
        </main>
  );

  return (
    <div
      className={`min-h-screen text-slate-900 flex font-sans pb-20 md:pb-0 max-w-full overflow-x-clip ${
        isEnterpriseTheme
          ? 'flex-row bg-[#F5F5F7]'
          : isSaasTheme
          ? 'flex-col bg-[#F0F0F0]'
          : 'flex-col bg-slate-100/70'
      }`}
    >
      {isEnterpriseTheme ? (
        <>
          {/* Full-Height macOS Finder Left Sidebar */}
          {sidebarEl}

          {/* Right Workspace Column: Top Header + Banners + Main Content */}
          <div className="flex-1 flex flex-col min-w-0 max-w-full overflow-x-clip">
            {demoBanner}
            {navbarEl}
            {driveWarningBanner}
            {initialSheetLoadBanner}
            {globalBannerEl}
            {mainContent}
          </div>
        </>
      ) : (
        <>
          {demoBanner}
          {navbarEl}
          {driveWarningBanner}
          {initialSheetLoadBanner}
          {globalBannerEl}
          <div
            className={`w-full flex flex-1 max-w-full overflow-x-clip ${
              isSaasTheme ? '' : 'px-2.5 sm:px-6 lg:px-8 xl:px-10 gap-4 sm:gap-6'
            }`}
          >
            {sidebarEl}
            {mainContent}
          </div>
        </>
      )}


      {/* Global Order Creation Modal triggered from Navbar or anywhere */}
      {isOrderModalOpen && (
        <OrderFormModal
          isOpen={isOrderModalOpen}
          onClose={() => setIsOrderModalOpen(false)}
          onSave={handleSaveOrder}
          customers={data.customers}
          products={data.products}
          purchases={data.purchases}
          allOrders={data.orders}
          deletedOrders={data.deletedOrders}
          debtPayments={data.debtPayments}
          currentUser={currentUser}
          settings={data.settings}
          users={data.users}
          onAddNewCustomer={handleSaveCustomer}
        />
      )}

      {/* Switch Database / Account Modal */}
      {isLoginModalOpen && (
        <LoginModal
          currentUser={currentUser}
          users={data.users}
          currentDatabaseId={selectedDbId}
          onSelectDatabase={handleSelectDatabase}
          onLogin={handleLoginSuccess}
          onDatabaseCreated={handleDatabaseCreated}
          onUsersUpdated={handleUsersUpdatedFromLogin}
          onClose={() => setIsLoginModalOpen(false)}
          initialSheetLoadStatus={initialSheetLoadStatus}
          initialSheetLoadMessage={initialSheetLoadMessage}
          onPullFromSheets={(dbId) => pullSheetsDataForDatabase(dbId)}
          sheetSummary={loginSheetSummary}
        />
      )}

      {/* Exit Confirmation Modal */}
      {isExitModalOpen && (
        <ExitConfirmModal
          isOpen={isExitModalOpen}
          onClose={() => setIsExitModalOpen(false)}
          onConfirmExitWithoutSync={handleDirectLogout}
          onConfirmSyncAndExit={handleConfirmSyncAndExit}
          data={data}
          isSyncing={isSyncing}
          isPushBlocked={isPushSyncBlocked}
        />
      )}

      {/* Audit Log / Nhật ký thao tác Modal */}
      {isAuditLogOpen && (
        <AuditLogModal
          isOpen={isAuditLogOpen}
          onClose={() => setIsAuditLogOpen(false)}
          logs={data.auditLogs || []}
          users={data.users}
          databaseName={data.databaseName || data.settings.companyName}
        />
      )}

      {/* Device Conflict Warning Modal */}
      {deviceConflictSession && !hasDismissedConflict && (
        <DeviceConflictModal
          isOpen={true}
          conflictingSession={deviceConflictSession}
          currentUser={currentUser}
          currentDeviceName={currentDeviceNameState}
          onContinueThisDevice={() => {
            setHasDismissedConflict(true);
            setDeviceConflictSession(null);
          }}
          onLogout={handleDirectLogout}
        />
      )}

      {/* Google Sheets Sync & Database Selector Modal */}
      {syncModalMode && (
        <GoogleSheetsSyncModal
          isOpen={!!syncModalMode}
          mode={syncModalMode}
          data={data}
          isPushBlocked={isPushSyncBlocked}
          onClose={() => setSyncModalMode(null)}
          onSuccessPush={(spreadsheetId, webUrl, syncedAt) => {
            const now = syncedAt || new Date().toISOString();
            setData((prev) => {
              const updated: AppData = {
                ...prev,
                spreadsheetId,
                lastSyncedAt: now,
                syncSource: 'google_drive',
              };
              saveData(updated, selectedDbId);
              return updated;
            });
            setGlobalBanner({
              type: 'success',
              message: '✓ Đã đồng bộ dữ liệu toàn vẹn dạng text lên Google Sheets thành công!',
            });
          }}
          onSuccessPull={(restoredData) => {
            const isSameDb =
              (restoredData.databaseId && restoredData.databaseId === data.databaseId) ||
              (restoredData.spreadsheetId && restoredData.spreadsheetId === data.spreadsheetId);
            const finalPullData: AppData = isSameDb
              ? mergeAppDataWithServer(restoredData, data, syncQueue.getOps(selectedDbId), {
                  authoritativeServer: true,
                })
              : restoredData;
            lastDriveModifiedTimeRef.current = null;
            invalidateDeltaCache(finalPullData.spreadsheetId);
            skipNextAutoPushRef.current = true;
            setData(finalPullData);
            saveData(finalPullData, selectedDbId);
            if (!finalPullData.isDemo && finalPullData.spreadsheetId) {
              setInitialSheetLoadStatus('loaded');
              setInitialSheetLoadMessage(null);
              setLoadedSheetDatabaseId(selectedDbId);
              setLoadedSpreadsheetId(finalPullData.spreadsheetId);
            }
            setGlobalBanner({
              type: 'success',
              message: '✓ Đã nạp và gộp dữ liệu từ Google Sheets thành công (giữ nguyên các bản ghi đang chờ đồng bộ)!',
            });
          }}
          onDatabaseCreated={handleDatabaseCreated}
        />
      )}

      {/* Google Drive Interruption / Session Expiry Reconnect Modal */}
      <GoogleDriveReconnectModal
        isOpen={Boolean(currentUser) && !googleConnState.isConnected && !hasDismissedDriveModal}
        connectionState={googleConnState}
        hasPendingSync={hasPendingSync}
        isReconnecting={isReconnectingGoogle}
        isCheckingConnection={isCheckingGoogleConn}
        reconnectError={googleReconnectError}
        onReconnectGoogle={handleReconnectGoogleDrive}
        onRetryCheck={handleRetryDriveCheck}
        onDismissTemporary={() => setHasDismissedDriveModal(true)}
      />

      {/* Persistent Multi-user Delta Sync Queue Badge & Drawer */}
      <SyncQueuePanel
        snapshot={syncQueueSnap}
        isDemo={data.isDemo}
        onRetryAll={() => {
          void syncQueue.retryAll(selectedDbId);
        }}
        onDismissOp={(opId) => {
          void syncQueue.dismissOp(opId);
        }}
      />

      {/* Mobile Bottom Navigation Bar: Fix & Fit for Phone screens */}
      <MobileNav
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        currentUser={currentUser}
        ordersCount={data.orders.length}
        purchasesCount={data.purchases.length}
        onOpenSyncModal={() => {
          if (isPushSyncBlocked) {
            handleQuickSync();
            return;
          }
          setSyncModalMode('push');
        }}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onLogout={handleOpenExitConfirm}
        onOpenAuditLog={() => setIsAuditLogOpen(true)}
        isGoogleConnected={hasGoogleToken && Boolean(data.spreadsheetId)}
        isDemo={data.isDemo}
        uiTheme={uiTheme}
        isSyncing={isSyncing}
        isAutoSyncing={isAutoSyncing}
        autoSyncEnabled={autoSyncEnabled}
        lastSyncedAt={data.lastSyncedAt}
        spreadsheetId={data.spreadsheetId}
        currentDeviceName={currentDeviceNameState}
        isPushBlocked={isPushSyncBlocked}
        initialSheetLoadStatus={initialSheetLoadStatus}
        onManualReset={handleManualResetData}
        onManualPush={handleManualPush}
        onManualPull={handleManualPull}
        onManualSync2Way={handleManualSync2Way}
      />
    </div>
  );
}
