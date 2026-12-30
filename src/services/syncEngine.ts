import {
  AppData,
  AppUser,
  SyncAction,
  SyncEntityType,
  SyncQueueOperation,
  SyncStatus,
  DeletedOrderRecord,
} from '../types';
import { generateUUIDv4 } from '../utils/uuid';
import {
  idbGetSyncQueue,
  idbSaveSyncQueueOp,
  idbDeleteSyncQueueOp,
} from './indexedDbStorage';
import { getCurrentDeviceId, getCurrentDeviceName } from './deviceService';
import {
  mergeDeletedOrders,
  filterDeletedOrders,
  deduplicateOrders,
  ensureOrdersHaveRootCode,
} from './orderCodeService';

export interface SyncableRecord {
  id: string;
  clientId?: string;
  updatedAt?: string;
  createdBy?: string;
  syncStatus?: SyncStatus;
  syncError?: string;
}

const UNSYNCED_STATUSES = new Set<SyncStatus>(['pending', 'syncing', 'failed']);

/**
 * Ensures any record created or updated locally gets:
 * - Unique `clientId` (UUID v4) preserved across updates
 * - Fresh ISO `updatedAt` timestamp
 * - `createdBy` (user email / fullName / username)
 * - `syncStatus: 'pending'`
 */
export function stampRecordForSync<T extends SyncableRecord>(
  record: T,
  existing?: Partial<T> | null,
  user?: AppUser | null,
  options?: { isNew?: boolean }
): T {
  const nowIso = new Date().toISOString();
  const userLabel =
    user?.email || user?.fullName || user?.username || existing?.createdBy || record.createdBy || 'unknown';
  const stableClientId =
    (existing?.clientId && existing.clientId.trim()) ||
    (record.clientId && record.clientId.trim()) ||
    generateUUIDv4();

  return {
    ...record,
    id: record.id || existing?.id || stableClientId,
    clientId: stableClientId,
    updatedAt: nowIso,
    createdBy: options?.isNew
      ? userLabel
      : existing?.createdBy || record.createdBy || userLabel,
    syncStatus: 'pending',
    syncError: undefined,
  };
}

/**
 * Safely returns a record's canonical merge key:
 * 1. clientId (UUID v4 — highest priority for multi-user idempotency)
 * 2. fallbackKey (e.g., rootCode for orders)
 * 3. business code (orderCode / billNo / code)
 * 4. id
 */
function getRecordKeys(record: any, fallbackKeyFn?: (r: any) => string | undefined): string[] {
  const keys: string[] = [];
  if (record?.clientId && String(record.clientId).trim()) {
    keys.push(`cid:${String(record.clientId).trim().toLowerCase()}`);
  }
  if (record?.id && String(record.id).trim()) {
    keys.push(`id:${String(record.id).trim().toLowerCase()}`);
  }
  if (fallbackKeyFn) {
    const fk = fallbackKeyFn(record);
    if (fk && fk.trim()) {
      keys.push(`fk:${fk.trim().toLowerCase()}`);
    }
  }
  return keys;
}

export interface MergeServerDataOptions<T> {
  /** Secondary business key matcher for legacy rows that don't have a clientId yet (e.g. rootCode or code) */
  getFallbackKey?: (record: T) => string | undefined;
  /** Optional set of clientIds/recordIds/codes that have a local pending/syncing/failed delete op */
  pendingDeleteKeys?: Set<string>;
  /**
   * When true (e.g. manual pull, initial reload, or detected Google Sheets version restore/rollback),
   * server rows always win over already-`synced` local records even if server `updatedAt` is older.
   * Local `pending` / `syncing` / `failed` records and pending deletes remain strictly preserved.
   */
  authoritativeServer?: boolean;
}

/**
 * Core safe multi-user merge function:
 *   mergeServerData(serverRows, localRecords, options)
 *
 * Guarantees:
 * 1. Keeps ALL new records created by other users from `serverRows`.
 * 2. STRICTLY preserves ALL local records with `syncStatus` in ("pending" | "syncing" | "failed")
 *    — they are NEVER deleted or overwritten when refreshing/polling from Google Sheets.
 * 3. Respects local pending delete operations (does not resurrect items awaiting deletion).
 * 4. For records synced on both sides, keeps whichever version has the newer `updatedAt` (LWW).
 */
export function mergeServerData<T extends SyncableRecord>(
  serverRows: T[] = [],
  localRecords: T[] = [],
  options: MergeServerDataOptions<T> = {}
): T[] {
  const { getFallbackKey, pendingDeleteKeys, authoritativeServer } = options;

  const isPendingDelete = (rec: T): boolean => {
    if (!pendingDeleteKeys || pendingDeleteKeys.size === 0) return false;
    const keys = getRecordKeys(rec, getFallbackKey);
    return keys.some((k) => pendingDeleteKeys.has(k));
  };

  // Index local records by all their match keys
  const mergedList: T[] = [];
  const keyToIndex = new Map<string, number>();

  const registerKeys = (rec: T, idx: number) => {
    for (const k of getRecordKeys(rec, getFallbackKey)) {
      if (!keyToIndex.has(k)) keyToIndex.set(k, idx);
    }
  };

  const findIndex = (rec: T): number => {
    for (const k of getRecordKeys(rec, getFallbackKey)) {
      const idx = keyToIndex.get(k);
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  // Step 1: Seed with all server records (excluding items with local pending delete)
  for (const sRow of serverRows || []) {
    if (!sRow) continue;
    if (isPendingDelete(sRow)) continue;

    const cleanServerRow: T = {
      ...sRow,
      syncStatus: 'synced',
      syncError: undefined,
    };

    const existingIdx = findIndex(cleanServerRow);
    if (existingIdx === -1) {
      const idx = mergedList.length;
      mergedList.push(cleanServerRow);
      registerKeys(cleanServerRow, idx);
    } else {
      // Deduplicate server rows using latest updatedAt
      const current = mergedList[existingIdx];
      const curMs = new Date(current.updatedAt || 0).getTime();
      const incMs = new Date(cleanServerRow.updatedAt || 0).getTime();
      if (incMs >= curMs) {
        mergedList[existingIdx] = cleanServerRow;
        registerKeys(cleanServerRow, existingIdx);
      }
    }
  }

  // Step 2: Merge local records carefully
  for (const lRec of localRecords || []) {
    if (!lRec) continue;
    if (isPendingDelete(lRec)) continue;

    const localIsUnsynced = Boolean(lRec.syncStatus && UNSYNCED_STATUSES.has(lRec.syncStatus));
    const matchIdx = findIndex(lRec);

    if (matchIdx === -1) {
      // Only exist locally:
      // - ALWAYS keep if status is pending | syncing | failed (never drop unsynced local work!)
      // - If previously synced (or legacy with no syncStatus) and absent from server,
      //   assume it was deleted on another device — do NOT resurrect.
      if (localIsUnsynced) {
        const idx = mergedList.length;
        mergedList.push(lRec);
        registerKeys(lRec, idx);
      }
      continue;
    }

    // Exists on both server and local:
    const serverRec = mergedList[matchIdx];
    if (localIsUnsynced) {
      // NEVER overwrite local unsynced changes on poll/refresh!
      // Preserve local clientId/fields while keeping any server-only metadata if missing.
      mergedList[matchIdx] = {
        ...serverRec,
        ...lRec,
        clientId: lRec.clientId || serverRec.clientId,
        syncStatus: lRec.syncStatus,
      };
      registerKeys(mergedList[matchIdx], matchIdx);
    } else {
      // Both are synced:
      // - In authoritativeServer mode (manual pull / reload / version restore), always take server row
      // - Otherwise, compare updatedAt (Last-Write-Wins)
      const serverMs = new Date(serverRec.updatedAt || 0).getTime();
      const localMs = new Date(lRec.updatedAt || 0).getTime();
      if (!authoritativeServer && localMs > serverMs) {
        mergedList[matchIdx] = {
          ...serverRec,
          ...lRec,
          syncStatus: 'synced',
          syncError: undefined,
        };
      } else {
        mergedList[matchIdx] = {
          ...lRec,
          ...serverRec,
          // Keep stable local UUID/id if server row came from a legacy sheet row without clientId
          clientId: serverRec.clientId || lRec.clientId,
          syncStatus: 'synced',
          syncError: undefined,
        };
      }
      registerKeys(mergedList[matchIdx], matchIdx);
    }
  }

  return mergedList;
}

function buildPendingDeleteKeysForEntity(
  pendingOps: SyncQueueOperation[],
  entity: SyncEntityType,
  fallbackKeyFn?: (r: any) => string | undefined
): Set<string> {
  const keys = new Set<string>();
  for (const op of pendingOps) {
    if (op.entity !== entity || op.action !== 'delete') continue;
    if (op.clientId) keys.add(`cid:${op.clientId.trim().toLowerCase()}`);
    if (op.recordId) keys.add(`id:${op.recordId.trim().toLowerCase()}`);
    if (fallbackKeyFn && op.payload) {
      const fk = fallbackKeyFn(op.payload);
      if (fk && fk.trim()) keys.add(`fk:${fk.trim().toLowerCase()}`);
    }
  }
  return keys;
}

export interface MergeAppDataOptions {
  /**
   * When true (manual pull, fresh reload, or detected Google Sheets version restore/rollback),
   * Google Sheets becomes authoritative for all `synced` records and `deletedOrders` tombstones,
   * while strictly preserving local `pending` / `syncing` / `failed` records and pending delete ops.
   */
  authoritativeServer?: boolean;
}

/**
 * Safely merges a full AppData snapshot fetched from Google Sheets with local AppData
 * and the current persistent syncQueue.
 */
export function mergeAppDataWithServer(
  serverData: AppData,
  localData: AppData,
  pendingOps: SyncQueueOperation[] = [],
  options: MergeAppDataOptions = {}
): AppData {
  const { authoritativeServer } = options;
  const mergedDeleted: DeletedOrderRecord[] = authoritativeServer
    ? [...(serverData.deletedOrders || [])]
    : mergeDeletedOrders(localData.deletedOrders || [], serverData.deletedOrders || []);

  // Also ensure any pending order deletes act as tombstones locally
  const pendingOrderDeleteKeys = buildPendingDeleteKeysForEntity(
    pendingOps,
    'order',
    (o) => o?.rootCode || o?.orderCode
  );

  const rawMergedOrders = mergeServerData(
    filterDeletedOrders(serverData.orders || [], mergedDeleted),
    filterDeletedOrders(localData.orders || [], mergedDeleted),
    {
      getFallbackKey: (o) => o.rootCode || o.orderCode,
      pendingDeleteKeys: pendingOrderDeleteKeys,
      authoritativeServer,
    }
  );
  const cleanOrders = deduplicateOrders(
    ensureOrdersHaveRootCode(filterDeletedOrders(rawMergedOrders, mergedDeleted), mergedDeleted),
    mergedDeleted
  ).sort(
    (a, b) =>
      String(b.orderDate || '').localeCompare(String(a.orderDate || '')) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  const mergedPurchases = mergeServerData(serverData.purchases || [], localData.purchases || [], {
    getFallbackKey: (p) => p.billNo,
    pendingDeleteKeys: buildPendingDeleteKeysForEntity(pendingOps, 'purchase', (p) => p?.billNo),
    authoritativeServer,
  }).sort(
    (a, b) =>
      String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  const mergedCustomers = mergeServerData(serverData.customers || [], localData.customers || [], {
    getFallbackKey: (c) => c.code,
    pendingDeleteKeys: buildPendingDeleteKeysForEntity(pendingOps, 'customer', (c) => c?.code),
    authoritativeServer,
  });

  const mergedSuppliers = mergeServerData(serverData.suppliers || [], localData.suppliers || [], {
    getFallbackKey: (s) => s.code,
    pendingDeleteKeys: buildPendingDeleteKeysForEntity(pendingOps, 'supplier', (s) => s?.code),
    authoritativeServer,
  });

  const mergedProducts = mergeServerData(serverData.products || [], localData.products || [], {
    getFallbackKey: (p) => p.code,
    pendingDeleteKeys: buildPendingDeleteKeysForEntity(pendingOps, 'product', (p) => p?.code),
    authoritativeServer,
  });

  const mergedDebts = mergeServerData(serverData.debtPayments || [], localData.debtPayments || [], {
    getFallbackKey: (d) => d.code,
    pendingDeleteKeys: buildPendingDeleteKeysForEntity(pendingOps, 'debtPayment', (d) => d?.code),
    authoritativeServer,
  });

  // Preserve local Apps Script config if server didn't store it
  const mergedSettings = {
    ...(serverData.settings || localData.settings),
    appsScriptUrl: localData.settings?.appsScriptUrl || serverData.settings?.appsScriptUrl,
    appsScriptSecret: localData.settings?.appsScriptSecret || serverData.settings?.appsScriptSecret,
  };

  return {
    ...serverData,
    databaseId: localData.databaseId || serverData.databaseId,
    databaseName: serverData.databaseName || localData.databaseName,
    spreadsheetId: serverData.spreadsheetId || localData.spreadsheetId,
    settings: mergedSettings,
    orders: cleanOrders,
    deletedOrders: mergedDeleted,
    purchases: mergedPurchases,
    customers: mergedCustomers,
    suppliers: mergedSuppliers,
    products: mergedProducts,
    debtPayments: mergedDebts,
    users:
      serverData.users && serverData.users.length > 0 ? serverData.users : localData.users,
    activeSessions: localData.activeSessions || serverData.activeSessions,
    auditLogs:
      (localData.auditLogs?.length || 0) >= (serverData.auditLogs?.length || 0)
        ? localData.auditLogs
        : serverData.auditLogs,
    lastSyncedAt: serverData.lastSyncedAt || new Date().toISOString(),
    syncSource: 'google_drive',
  };
}

export interface SyncQueueSnapshot {
  ops: SyncQueueOperation[];
  pendingCount: number;
  syncingCount: number;
  failedCount: number;
  isProcessing: boolean;
}

export interface SyncQueueOpResult {
  ok: boolean;
  busy?: boolean;
  paused?: boolean;
  retryAfterMs?: number;
  error?: string;
  serverUpdatedAt?: string;
}

export type SyncQueueExecutor = (op: SyncQueueOperation) => Promise<SyncQueueOpResult>;
export type SyncQueueBatchExecutor = (
  ops: SyncQueueOperation[]
) => Promise<Map<string, SyncQueueOpResult>>;

export interface SyncQueueCallbacks {
  executor: SyncQueueExecutor;
  batchExecutor?: SyncQueueBatchExecutor;
  canRun?: () => boolean;
  onOpStatusChange?: (op: SyncQueueOperation, status: SyncStatus, error?: string) => void;
  onOpsStatusChange?: (ops: SyncQueueOperation[], status: SyncStatus, error?: string) => void;
  onOpSynced?: (op: SyncQueueOperation, serverUpdatedAt?: string) => void;
  onOpsSynced?: (ops: SyncQueueOperation[], serverUpdatedAt?: string) => void;
}

const MAX_AUTO_RETRIES = 8;
const BASE_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 60000;
const BUSY_DEFAULT_COOLDOWN_MS = 15000;
const MAX_BATCH_SIZE = 500;
const KICK_COALESCE_MS = 250;
const INTER_BATCH_GAP_MS = 350;

const RECOVERABLE_ERROR_RE =
  /Chưa kết nối Google Drive|giới hạn tần suất|đang bận|HTTP 429|HTTP 503|Lỗi mạng|tạm giãn nhịp|Đang chờ kết nối|Apps Script URL/i;

function computeBackoffMs(retryCount: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, retryCount - 1)));
  const jitter = Math.floor(Math.random() * 600);
  return exp + jitter;
}

/**
 * Single sequential background sync queue worker with exponential backoff retry.
 * - Strictly 1 worker loop active at a time (`isProcessing` lock).
 * - Coalesces duplicate pending operations for the same (databaseId, entity, clientId).
 * - Never loses queued operations across browser reloads (persisted in IndexedDB).
 */
class SyncQueueManager {
  private ops: SyncQueueOperation[] = [];
  private isLoaded = false;
  private isProcessing = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private kickTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(snap: SyncQueueSnapshot) => void>();
  private callbacks: SyncQueueCallbacks | null = null;
  private onlineListenerAttached = false;

  public configure(callbacks: SyncQueueCallbacks) {
    this.callbacks = callbacks;
    if (!this.onlineListenerAttached && typeof window !== 'undefined') {
      this.onlineListenerAttached = true;
      window.addEventListener('online', () => {
        // Reset nextRetryAt for failed/pending items when connectivity returns
        this.ops.forEach((op) => {
          if (op.status === 'pending' && op.nextRetryAt) {
            op.nextRetryAt = undefined;
          }
        });
        void this.kick();
      });
    }
  }

  public async hydrate(databaseId?: string): Promise<SyncQueueOperation[]> {
    const loaded = await idbGetSyncQueue();
    // Auto-recover ops left in 'syncing' or marked 'failed' solely due to transient auth/rate-limit pauses
    const normalized: SyncQueueOperation[] = [];
    const toPersist: SyncQueueOperation[] = [];
    for (const op of loaded) {
      if (op.status === 'syncing') {
        const fixed: SyncQueueOperation = { ...op, status: 'pending', nextRetryAt: undefined };
        toPersist.push(fixed);
        normalized.push(fixed);
      } else if (op.status === 'failed' && op.lastError && RECOVERABLE_ERROR_RE.test(op.lastError)) {
        const fixed: SyncQueueOperation = {
          ...op,
          status: 'pending',
          retryCount: 0,
          lastError: undefined,
          nextRetryAt: undefined,
        };
        toPersist.push(fixed);
        normalized.push(fixed);
      } else if (op.status === 'pending' && op.lastError && RECOVERABLE_ERROR_RE.test(op.lastError)) {
        const fixed: SyncQueueOperation = {
          ...op,
          retryCount: 0,
          lastError: undefined,
          nextRetryAt: undefined,
        };
        toPersist.push(fixed);
        normalized.push(fixed);
      } else {
        normalized.push(op);
      }
    }
    if (toPersist.length > 0) {
      await Promise.all(toPersist.map((op) => idbSaveSyncQueueOp(op)));
    }
    this.ops = normalized;
    this.isLoaded = true;
    this.notify();
    return databaseId ? this.ops.filter((o) => o.databaseId === databaseId) : this.ops;
  }

  public getOps(databaseId?: string): SyncQueueOperation[] {
    return databaseId ? this.ops.filter((o) => o.databaseId === databaseId) : [...this.ops];
  }

  public getSnapshot(databaseId?: string): SyncQueueSnapshot {
    const scoped = this.getOps(databaseId);
    return {
      ops: scoped,
      pendingCount: scoped.filter((o) => o.status === 'pending').length,
      syncingCount: scoped.filter((o) => o.status === 'syncing').length,
      failedCount: scoped.filter((o) => o.status === 'failed').length,
      isProcessing: this.isProcessing,
    };
  }

  public subscribe(listener: (snap: SyncQueueSnapshot) => void, databaseId?: string): () => void {
    const wrapped = () => listener(this.getSnapshot(databaseId));
    this.listeners.add(wrapped);
    listener(this.getSnapshot(databaseId));
    return () => {
      this.listeners.delete(wrapped);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn(this.getSnapshot());
      } catch {
        // ignore listener error
      }
    });
  }

  /**
   * Enqueue a single record delta operation (`create` | `update` | `delete`).
   * Coalesces with an existing *pending* (not currently syncing) op for the same record.
   */
  public async enqueue(params: {
    databaseId: string;
    spreadsheetId?: string;
    entity: SyncEntityType;
    action: SyncAction;
    clientId: string;
    recordId: string;
    payload?: any;
    updatedAt: string;
    createdBy: string;
    autoKick?: boolean;
  }): Promise<SyncQueueOperation> {
    if (!this.isLoaded) {
      await this.hydrate();
    }

    const nowIso = new Date().toISOString();

    // Check if there is already a pending or failed op for the exact same (databaseId, entity, clientId)
    const existingIdx = this.ops.findIndex(
      (op) =>
        op.databaseId === params.databaseId &&
        op.entity === params.entity &&
        op.clientId === params.clientId &&
        (op.status === 'pending' || op.status === 'failed')
    );

    if (existingIdx !== -1) {
      const existing = this.ops[existingIdx];

      // If created locally and then deleted before ever reaching server, cancel out both!
      if (existing.action === 'create' && params.action === 'delete') {
        this.ops.splice(existingIdx, 1);
        await idbDeleteSyncQueueOp(existing.opId);
        this.notify();
        return existing;
      }

      // Coalesce create+update -> create with latest payload; update+update -> update with latest payload
      const mergedAction: SyncAction =
        existing.action === 'create' && params.action === 'update' ? 'create' : params.action;

      const updatedOp: SyncQueueOperation = {
        ...existing,
        spreadsheetId: params.spreadsheetId || existing.spreadsheetId,
        action: mergedAction,
        payload: params.payload !== undefined ? params.payload : existing.payload,
        updatedAt: params.updatedAt,
        createdBy: params.createdBy,
        status: 'pending',
        retryCount: 0,
        lastError: undefined,
        nextRetryAt: undefined,
      };
      this.ops[existingIdx] = updatedOp;
      await idbSaveSyncQueueOp(updatedOp);
      this.callbacks?.onOpStatusChange?.(updatedOp, 'pending');
      this.notify();
      if (params.autoKick !== false) {
        this.scheduleKick();
      }
      return updatedOp;
    }

    const newOp: SyncQueueOperation = {
      opId: generateUUIDv4(),
      databaseId: params.databaseId,
      spreadsheetId: params.spreadsheetId,
      entity: params.entity,
      action: params.action,
      clientId: params.clientId,
      recordId: params.recordId,
      payload: params.payload,
      updatedAt: params.updatedAt,
      createdBy: params.createdBy,
      status: 'pending',
      retryCount: 0,
      createdAt: nowIso,
      deviceId: getCurrentDeviceId(),
      deviceName: getCurrentDeviceName(),
    };

    this.ops.push(newOp);
    await idbSaveSyncQueueOp(newOp);
    this.callbacks?.onOpStatusChange?.(newOp, 'pending');
    this.notify();

    if (params.autoKick !== false) {
      this.scheduleKick();
    }
    return newOp;
  }

  private scheduleKick(delayMs: number = KICK_COALESCE_MS): void {
    if (this.isProcessing) return;
    if (this.kickTimer) {
      clearTimeout(this.kickTimer);
    }
    this.kickTimer = setTimeout(() => {
      this.kickTimer = null;
      void this.kick();
    }, delayMs);
  }

  /**
   * Manually resets all failed (and delayed pending) ops and starts processing immediately.
   */
  public async retryAll(databaseId?: string): Promise<void> {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    for (const op of this.ops) {
      if (databaseId && op.databaseId !== databaseId) continue;
      if (op.status === 'failed' || op.status === 'pending') {
        op.status = 'pending';
        op.retryCount = 0;
        op.lastError = undefined;
        op.nextRetryAt = undefined;
        await idbSaveSyncQueueOp(op);
        this.callbacks?.onOpStatusChange?.(op, 'pending');
      }
    }
    this.notify();
    await this.kick();
  }

  /**
   * Drops a single failed op (e.g., user explicitly discards a stuck item)
   */
  public async dismissOp(opId: string): Promise<void> {
    this.ops = this.ops.filter((o) => o.opId !== opId);
    await idbDeleteSyncQueueOp(opId);
    this.notify();
  }

  /**
   * Starts the single sequential worker loop if not already running.
   */
  public async kick(): Promise<void> {
    if (this.kickTimer) {
      clearTimeout(this.kickTimer);
      this.kickTimer = null;
    }
    if (this.isProcessing) return;
    if (!this.callbacks) return;
    if (this.callbacks.canRun && !this.callbacks.canRun()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    this.isProcessing = true;
    this.notify();

    let earliestNextRetry: number | null = null;

    try {
      while (true) {
        if (this.callbacks?.canRun && !this.callbacks.canRun()) {
          break;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          break;
        }

        const now = Date.now();
        // Strictly FIFO starting from the earliest ready pending op
        const firstIdx = this.ops.findIndex(
          (op) => op.status === 'pending' && (!op.nextRetryAt || op.nextRetryAt <= now)
        );

        if (firstIdx === -1) {
          const waitingOps = this.ops.filter(
            (op) => op.status === 'pending' && op.nextRetryAt && op.nextRetryAt > now
          );
          if (waitingOps.length > 0) {
            earliestNextRetry = Math.min(...waitingOps.map((o) => o.nextRetryAt!));
          }
          break;
        }

        // Batch ready ops sharing the same (databaseId, spreadsheetId, entity)
        const anchor = this.ops[firstIdx];
        const batch: SyncQueueOperation[] = [];
        if (this.callbacks.batchExecutor) {
          for (const op of this.ops) {
            if (batch.length >= MAX_BATCH_SIZE) break;
            if (
              op.status === 'pending' &&
              (!op.nextRetryAt || op.nextRetryAt <= now) &&
              op.databaseId === anchor.databaseId &&
              (op.spreadsheetId || '') === (anchor.spreadsheetId || '') &&
              op.entity === anchor.entity
            ) {
              batch.push(op);
            }
          }
        } else {
          batch.push(anchor);
        }

        // Mark batch as syncing in parallel
        for (const op of batch) {
          op.status = 'syncing';
        }
        await Promise.all(batch.map((op) => idbSaveSyncQueueOp(op)));
        if (this.callbacks.onOpsStatusChange) {
          this.callbacks.onOpsStatusChange(batch, 'syncing');
        } else if (this.callbacks.onOpStatusChange) {
          batch.forEach((op) => this.callbacks!.onOpStatusChange!(op, 'syncing'));
        }
        this.notify();

        let resultMap: Map<string, SyncQueueOpResult>;
        try {
          if (this.callbacks.batchExecutor) {
            resultMap = await this.callbacks.batchExecutor(batch);
          } else {
            const single = await this.callbacks.executor(batch[0]);
            resultMap = new Map([[batch[0].opId, single]]);
          }
        } catch (err: any) {
          const fallbackErr: SyncQueueOpResult = {
            ok: false,
            error: err?.message || 'Lỗi kết nối khi đồng bộ',
          };
          resultMap = new Map(batch.map((op) => [op.opId, fallbackErr]));
        }

        const succeededOps: SyncQueueOperation[] = [];
        const failedFinalOps: SyncQueueOperation[] = [];
        const retryOps: SyncQueueOperation[] = [];
        const succeededIds = new Set<string>();
        let latestServerTime: string | undefined;
        let hitRateLimit = false;
        let hitAuthPause = false;

        for (const op of batch) {
          const res = resultMap.get(op.opId) || { ok: false, error: 'Không có phản hồi đồng bộ' };
          if (res.ok) {
            succeededOps.push(op);
            succeededIds.add(op.opId);
            if (res.serverUpdatedAt) latestServerTime = res.serverUpdatedAt;
          } else if (res.paused) {
            // Calmly wait for Google Drive reconnection without burning retries or showing errors
            hitAuthPause = true;
            op.status = 'pending';
            op.nextRetryAt = undefined;
            op.lastError = res.error || 'Đang chờ kết nối Google Drive để tự động đồng bộ tiếp';
            retryOps.push(op);
          } else if (res.busy) {
            // Rate-limit / busy cooldown: keep pending, do NOT burn retryCount or mark failed
            hitRateLimit = true;
            const cooldownMs = Math.max(2000, res.retryAfterMs || BUSY_DEFAULT_COOLDOWN_MS);
            op.status = 'pending';
            op.nextRetryAt = Date.now() + cooldownMs;
            op.lastError =
              res.error || 'Tạm giãn nhịp đồng bộ để tránh giới hạn tần suất Google Sheets API';
            retryOps.push(op);
            earliestNextRetry = earliestNextRetry
              ? Math.min(earliestNextRetry, op.nextRetryAt)
              : op.nextRetryAt;
          } else {
            op.retryCount += 1;
            op.lastError = res.error || 'Lỗi đồng bộ';
            if (op.retryCount >= MAX_AUTO_RETRIES) {
              op.status = 'failed';
              op.nextRetryAt = undefined;
              failedFinalOps.push(op);
            } else {
              const delay = computeBackoffMs(op.retryCount);
              op.status = 'pending';
              op.nextRetryAt = Date.now() + delay;
              retryOps.push(op);
              earliestNextRetry = earliestNextRetry
                ? Math.min(earliestNextRetry, op.nextRetryAt)
                : op.nextRetryAt;
            }
          }
        }

        if (succeededOps.length > 0) {
          this.ops = this.ops.filter((item) => !succeededIds.has(item.opId));
          await Promise.all(succeededOps.map((op) => idbDeleteSyncQueueOp(op.opId)));

          // Only mark records 'synced' if no newer pending op arrived for the same record
          const toMarkSynced = succeededOps.filter(
            (op) =>
              !this.ops.some(
                (item) =>
                  item.databaseId === op.databaseId &&
                  item.entity === op.entity &&
                  item.clientId === op.clientId
              )
          );
          if (toMarkSynced.length > 0) {
            if (this.callbacks.onOpsSynced) {
              this.callbacks.onOpsSynced(toMarkSynced, latestServerTime);
            } else if (this.callbacks.onOpSynced) {
              toMarkSynced.forEach((op) => this.callbacks!.onOpSynced!(op, latestServerTime));
            }
          }
        }

        if (failedFinalOps.length > 0) {
          await Promise.all(failedFinalOps.map((op) => idbSaveSyncQueueOp(op)));
          if (this.callbacks.onOpsStatusChange) {
            this.callbacks.onOpsStatusChange(failedFinalOps, 'failed', failedFinalOps[0].lastError);
          } else if (this.callbacks.onOpStatusChange) {
            failedFinalOps.forEach((op) =>
              this.callbacks!.onOpStatusChange!(op, 'failed', op.lastError)
            );
          }
        }

        if (retryOps.length > 0) {
          await Promise.all(retryOps.map((op) => idbSaveSyncQueueOp(op)));
          if (this.callbacks.onOpsStatusChange) {
            this.callbacks.onOpsStatusChange(retryOps, 'pending', retryOps[0].lastError);
          } else if (this.callbacks.onOpStatusChange) {
            retryOps.forEach((op) =>
              this.callbacks!.onOpStatusChange!(op, 'pending', op.lastError)
            );
          }
        }

        this.notify();

        if (hitAuthPause || hitRateLimit || retryOps.length > 0) {
          break;
        }

        // Brief polite pause between consecutive batches to stay safely under 60 req/min
        const hasMoreReady = this.ops.some(
          (op) => op.status === 'pending' && (!op.nextRetryAt || op.nextRetryAt <= Date.now())
        );
        if (hasMoreReady) {
          await new Promise((resolve) => setTimeout(resolve, INTER_BATCH_GAP_MS));
        }
      }
    } finally {
      this.isProcessing = false;
      this.notify();
      if (earliestNextRetry !== null) {
        const waitMs = Math.max(500, earliestNextRetry - Date.now());
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          void this.kick();
        }, waitMs);
      }
    }
  }
}

export const syncQueue = new SyncQueueManager();
