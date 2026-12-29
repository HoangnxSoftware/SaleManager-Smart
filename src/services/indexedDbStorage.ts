import { AppData, DatabaseProfile, SyncQueueOperation } from '../types';

const DB_NAME = 'SaleManagerSmart_IndexedDB';
const DB_VERSION = 2;
const APP_DATA_STORE = 'app_data';
const PROFILES_STORE = 'profiles';
const SYNC_QUEUE_STORE = 'sync_queue';
const SYNC_QUEUE_LS_KEY = 'SALEMANAGER_SYNC_QUEUE_FALLBACK';

let dbPromise: Promise<IDBDatabase> | null = null;

function getIDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in this environment'));
      return;
    }

    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(APP_DATA_STORE)) {
        db.createObjectStore(APP_DATA_STORE, { keyPath: 'databaseId' });
      }
      if (!db.objectStoreNames.contains(PROFILES_STORE)) {
        db.createObjectStore(PROFILES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SYNC_QUEUE_STORE)) {
        const qStore = db.createObjectStore(SYNC_QUEUE_STORE, { keyPath: 'opId' });
        qStore.createIndex('by_databaseId', 'databaseId', { unique: false });
        qStore.createIndex('by_createdAt', 'createdAt', { unique: false });
      }
    };

    req.onsuccess = () => {
      resolve(req.result);
    };

    req.onerror = () => {
      console.error('Failed to open IndexedDB:', req.error);
      reject(req.error);
    };
  });

  return dbPromise;
}

/**
 * Persists full AppData into IndexedDB without 5MB quota restrictions
 */
export async function idbSaveAppData(databaseId: string, data: AppData): Promise<void> {
  try {
    const db = await getIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(APP_DATA_STORE, 'readwrite');
      const store = tx.objectStore(APP_DATA_STORE);
      const record = {
        ...data,
        databaseId,
        _idbSavedAt: new Date().toISOString(),
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => {
        console.error(`IDB put error for ${databaseId}:`, req.error);
        reject(req.error);
      };
    });
  } catch (err) {
    console.debug('IndexedDB save failed, falling back:', err);
  }
}

/**
 * Loads full AppData from IndexedDB for a specific databaseId
 */
export async function idbGetAppData(databaseId: string): Promise<AppData | null> {
  try {
    const db = await getIDB();
    return new Promise((resolve) => {
      const tx = db.transaction(APP_DATA_STORE, 'readonly');
      const store = tx.objectStore(APP_DATA_STORE);
      const req = store.get(databaseId);
      req.onsuccess = () => {
        const val = req.result;
        if (val) {
          resolve(val as AppData);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        resolve(null);
      };
    });
  } catch (err) {
    console.debug('IndexedDB get error:', err);
    return null;
  }
}

/**
 * Deletes AppData from IndexedDB
 */
export async function idbDeleteAppData(databaseId: string): Promise<void> {
  try {
    const db = await getIDB();
    return new Promise((resolve) => {
      const tx = db.transaction(APP_DATA_STORE, 'readwrite');
      const store = tx.objectStore(APP_DATA_STORE);
      const req = store.delete(databaseId);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // Ignore error
  }
}

/**
 * Saves DatabaseProfile list to IndexedDB
 */
export async function idbSaveProfiles(profiles: DatabaseProfile[]): Promise<void> {
  try {
    const db = await getIDB();
    return new Promise((resolve) => {
      const tx = db.transaction(PROFILES_STORE, 'readwrite');
      const store = tx.objectStore(PROFILES_STORE);
      for (const p of profiles) {
        store.put(p);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

/**
 * Loads all DatabaseProfiles from IndexedDB
 */
export async function idbGetProfiles(): Promise<DatabaseProfile[] | null> {
  try {
    const db = await getIDB();
    return new Promise((resolve) => {
      const tx = db.transaction(PROFILES_STORE, 'readonly');
      const store = tx.objectStore(PROFILES_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        if (req.result && req.result.length > 0) {
          resolve(req.result as DatabaseProfile[]);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

function readSyncQueueFallback(): SyncQueueOperation[] {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSyncQueueFallback(ops: SyncQueueOperation[]): void {
  try {
    localStorage.setItem(SYNC_QUEUE_LS_KEY, JSON.stringify(ops));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Persists a single sync queue operation to IndexedDB (with localStorage mirror fallback)
 */
export async function idbSaveSyncQueueOp(op: SyncQueueOperation): Promise<void> {
  try {
    const db = await getIDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_QUEUE_STORE);
      const req = store.put(op);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = readSyncQueueFallback().filter((item) => item.opId !== op.opId);
    existing.push(op);
    writeSyncQueueFallback(existing);
  }
}

/**
 * Persists a batch of sync queue operations in a single transaction
 */
export async function idbSaveSyncQueueOps(ops: SyncQueueOperation[]): Promise<void> {
  if (!ops.length) return;
  try {
    const db = await getIDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_QUEUE_STORE);
      for (const op of ops) {
        store.put(op);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const opIds = new Set(ops.map((o) => o.opId));
    const existing = readSyncQueueFallback().filter((item) => !opIds.has(item.opId));
    writeSyncQueueFallback([...existing, ...ops]);
  }
}

/**
 * Loads all persisted sync queue operations sorted FIFO by createdAt
 */
export async function idbGetSyncQueue(databaseId?: string): Promise<SyncQueueOperation[]> {
  try {
    const db = await getIDB();
    const all = await new Promise<SyncQueueOperation[]>((resolve) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readonly');
      const store = tx.objectStore(SYNC_QUEUE_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []) as SyncQueueOperation[]);
      req.onerror = () => resolve([]);
    });
    const fallback = readSyncQueueFallback();
    const map = new Map<string, SyncQueueOperation>();
    for (const op of fallback) map.set(op.opId, op);
    for (const op of all) map.set(op.opId, op);
    const merged = Array.from(map.values()).filter((op) =>
      databaseId ? op.databaseId === databaseId : true
    );
    return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return readSyncQueueFallback()
      .filter((op) => (databaseId ? op.databaseId === databaseId : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

/**
 * Removes a completed sync queue operation from IndexedDB and fallback storage
 */
export async function idbDeleteSyncQueueOp(opId: string): Promise<void> {
  try {
    const db = await getIDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_QUEUE_STORE);
      const req = store.delete(opId);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  const fallback = readSyncQueueFallback();
  if (fallback.some((op) => op.opId === opId)) {
    writeSyncQueueFallback(fallback.filter((op) => op.opId !== opId));
  }
}

/**
 * Clears all sync queue operations for a given databaseId (used only on explicit DB deletion/reset)
 */
export async function idbClearSyncQueueForDb(databaseId: string): Promise<void> {
  try {
    const ops = await idbGetSyncQueue(databaseId);
    const db = await getIDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_QUEUE_STORE);
      for (const op of ops) {
        store.delete(op.opId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  const fallback = readSyncQueueFallback();
  writeSyncQueueFallback(fallback.filter((op) => op.databaseId !== databaseId));
}

