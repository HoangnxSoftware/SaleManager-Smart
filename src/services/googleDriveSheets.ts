import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  AppData,
  Order,
  DeletedOrderRecord,
  Customer,
  Supplier,
  Product,
  PurchaseBill,
  PurchaseItem,
  DebtPayment,
} from '../types';
import {
  DEFAULT_ORDER_CODE_RULES,
  ensureOrdersHaveRootCode,
  mergeOrdersByRootCode,
  deduplicateOrders,
  mergeDeletedOrders,
  filterDeletedOrders,
} from './orderCodeService';
import { createDefaultOfficialAdminUser, DEFAULT_SETTINGS } from './storage';
import { buildOrderDetailsMatrix, buildPurchaseDetailsMatrix } from './excelService';
import { parsePaymentMethod, parseVietnameseNumber } from '../utils/formatters';

// Initialize Firebase if not already initialized
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/drive.file');
provider.addScope('https://www.googleapis.com/auth/spreadsheets');
provider.setCustomParameters({ prompt: 'select_account' });

export type GoogleDriveConnectionStatus = 'disconnected' | 'connected' | 'expired' | 'interrupted';

export interface GoogleUserInfo {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface GoogleDriveConnectionState {
  isConnected: boolean;
  hasToken: boolean;
  status: GoogleDriveConnectionStatus;
  user: GoogleUserInfo | null;
  errorMessage: string | null;
  tokenObtainedAt: number | null;
}

export class GoogleDriveConnectionError extends Error {
  status: 'expired' | 'interrupted';
  constructor(status: 'expired' | 'interrupted', message: string) {
    super(message);
    this.name = 'GoogleDriveConnectionError';
    this.status = status;
  }
}

let cachedAccessToken: string | null = null;
let cachedGoogleUser: GoogleUserInfo | null = null;
let tokenObtainedAt: number | null = null;
let connectionStatus: GoogleDriveConnectionStatus = 'disconnected';
let lastConnectionError: string | null = null;
let isSigningIn = false;

const authStateListeners = new Set<(hasToken: boolean, state: GoogleDriveConnectionState) => void>();

export const getGoogleDriveConnectionState = (): GoogleDriveConnectionState => ({
  isConnected: Boolean(cachedAccessToken) && connectionStatus === 'connected',
  hasToken: Boolean(cachedAccessToken),
  status: cachedAccessToken ? connectionStatus : (connectionStatus === 'expired' ? 'expired' : 'disconnected'),
  user: cachedGoogleUser,
  errorMessage: lastConnectionError,
  tokenObtainedAt,
});

function notifyAuthStateListeners() {
  const state = getGoogleDriveConnectionState();
  const hasToken = state.isConnected;
  authStateListeners.forEach((listener) => {
    try {
      listener(hasToken, state);
    } catch (err) {
      console.error('Auth state listener error:', err);
    }
  });
}

export const hasGoogleAccessToken = (): boolean => Boolean(cachedAccessToken);

export const markGoogleConnectionExpired = (
  message = 'Phiên kết nối Google Drive đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại để tiếp tục đồng bộ.'
) => {
  const changed =
    cachedAccessToken !== null ||
    connectionStatus !== 'expired' ||
    lastConnectionError !== message;
  cachedAccessToken = null;
  tokenObtainedAt = null;
  connectionStatus = 'expired';
  lastConnectionError = message;
  if (changed) {
    notifyAuthStateListeners();
  }
};

export const markGoogleConnectionInterrupted = (
  message = 'Kết nối Google Drive đang bị gián đoạn (mất mạng hoặc sự cố đường truyền). Vui lòng kiểm tra kết nối hoặc kết nối lại.'
) => {
  const changed = connectionStatus !== 'interrupted' || lastConnectionError !== message;
  connectionStatus = 'interrupted';
  lastConnectionError = message;
  if (changed) {
    notifyAuthStateListeners();
  }
};

function markGoogleConnectionHealthy() {
  if (!cachedAccessToken) return;
  const changed = connectionStatus !== 'connected' || lastConnectionError !== null;
  connectionStatus = 'connected';
  lastConnectionError = null;
  if (changed) {
    notifyAuthStateListeners();
  }
}

export const subscribeGoogleAuthState = (
  listener: (hasToken: boolean, state: GoogleDriveConnectionState) => void
): (() => void) => {
  authStateListeners.add(listener);
  return () => {
    authStateListeners.delete(listener);
  };
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user && cachedAccessToken) {
      cachedGoogleUser = {
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
      };
      notifyAuthStateListeners();
      if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
    } else {
      if (!isSigningIn) {
        const hadToken = Boolean(cachedAccessToken);
        cachedAccessToken = null;
        tokenObtainedAt = null;
        if (!user) {
          cachedGoogleUser = null;
          connectionStatus = hadToken ? 'expired' : 'disconnected';
        } else if (hadToken) {
          connectionStatus = 'expired';
        }
        notifyAuthStateListeners();
      }
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Không lấy được quyền truy cập Google Drive từ phiên đăng nhập Google.');
    }
    cachedAccessToken = credential.accessToken;
    cachedGoogleUser = {
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
    };
    tokenObtainedAt = Date.now();
    connectionStatus = 'connected';
    lastConnectionError = null;
    notifyAuthStateListeners();
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.error('Google sign in error:', error);
    const code = error?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất kết nối Google Drive.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Trình duyệt đã chặn cửa sổ bật lên Google. Vui lòng cho phép popup và thử lại.');
    }
    if (code === 'auth/network-request-failed') {
      markGoogleConnectionInterrupted('Không thể kết nối tới Google do lỗi mạng. Vui lòng kiểm tra Internet.');
      throw new Error('Lỗi kết nối mạng khi đăng nhập Google. Vui lòng kiểm tra kết nối Internet.');
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const googleSignOut = async () => {
  await signOut(auth);
  cachedAccessToken = null;
  cachedGoogleUser = null;
  tokenObtainedAt = null;
  connectionStatus = 'disconnected';
  lastConnectionError = null;
  notifyAuthStateListeners();
};

/**
 * Central fetch wrapper for Google Drive & Google Sheets APIs.
 * Automatically detects network interruptions and expired/revoked OAuth sessions (401/403 auth errors).
 */
export async function googleApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const msg = 'Mất kết nối Internet. Kết nối Google Drive đang bị gián đoạn.';
    markGoogleConnectionInterrupted(msg);
    throw new GoogleDriveConnectionError('interrupted', msg);
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    const msg = 'Kết nối tới Google Drive bị gián đoạn. Vui lòng kiểm tra mạng hoặc kết nối lại.';
    markGoogleConnectionInterrupted(msg);
    throw new GoogleDriveConnectionError('interrupted', msg);
  }

  if (res.status === 401) {
    const msg = 'Phiên kết nối Google Drive đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại để tiếp tục đồng bộ.';
    markGoogleConnectionExpired(msg);
    throw new GoogleDriveConnectionError('expired', msg);
  }

  if (res.status === 403) {
    try {
      const cloned = res.clone();
      const bodyText = await cloned.text();
      if (/UNAUTHENTICATED|Invalid Credentials|invalid_token|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|authError/i.test(bodyText)) {
        const msg = 'Phiên kết nối Google Drive không còn đủ quyền hoặc đã hết hạn. Vui lòng kết nối lại Google Drive.';
        markGoogleConnectionExpired(msg);
        throw new GoogleDriveConnectionError('expired', msg);
      }
    } catch (e) {
      if (e instanceof GoogleDriveConnectionError) throw e;
    }
  }

  if (res.ok) {
    markGoogleConnectionHealthy();
  }

  return res;
}

/**
 * Verifies live connectivity and token validity against Google Drive API.
 */
export async function verifyGoogleDriveConnection(): Promise<GoogleDriveConnectionState> {
  if (!cachedAccessToken) {
    if (connectionStatus === 'connected') {
      markGoogleConnectionExpired();
    }
    return getGoogleDriveConnectionState();
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markGoogleConnectionInterrupted('Mất kết nối mạng. Kết nối Google Drive đang bị gián đoạn.');
    return getGoogleDriveConnectionState();
  }

  try {
    const res = await googleApiFetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,photoLink)',
      {
        headers: { Authorization: `Bearer ${cachedAccessToken}` },
      }
    );
    if (res.ok) {
      try {
        const info = await res.json();
        if (info?.user) {
          cachedGoogleUser = {
            email: info.user.emailAddress || cachedGoogleUser?.email || null,
            displayName: info.user.displayName || cachedGoogleUser?.displayName || null,
            photoURL: info.user.photoLink || cachedGoogleUser?.photoURL || null,
          };
        }
      } catch {
        // ignore JSON parse issues
      }
      markGoogleConnectionHealthy();
    }
  } catch (err) {
    if (!(err instanceof GoogleDriveConnectionError)) {
      markGoogleConnectionInterrupted('Không thể xác minh kết nối Google Drive. Vui lòng kiểm tra kết nối.');
    }
  }

  return getGoogleDriveConnectionState();
}

export const DRIVE_FOLDER_NAME = 'SaleManager-Smart';
const DEFAULT_SPREADSHEET_NAME = 'SaleManager_Smart_Database';

/**
 * Finds or automatically creates the folder 'SaleManager-Smart' on Google Drive
 */
export async function getOrCreateDriveFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${DRIVE_FOLDER_NAME}' and trashed=false`);
  const listRes = await googleApiFetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Lỗi kiểm tra thư mục Google Drive: ${errText}`);
  }

  const listData = await listRes.json();
  if (listData.files && listData.files.length > 0) {
    return listData.files[0].id;
  }

  // Create folder if not yet existing
  const createRes = await googleApiFetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Lỗi tạo thư mục '${DRIVE_FOLDER_NAME}': ${errText}`);
  }

  const createData = await createRes.json();
  return createData.id;
}

/**
 * Lists all Google Sheets database files inside the 'SaleManager-Smart' folder
 */
export async function listSpreadsheetsInFolder(
  accessToken: string
): Promise<Array<{ id: string; name: string; webViewLink?: string; modifiedTime?: string }>> {
  const folderId = await getOrCreateDriveFolder(accessToken);
  const query = encodeURIComponent(`'${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);

  const listRes = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink,modifiedTime)&orderBy=modifiedTime desc`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!listRes.ok) {
    return [];
  }

  const data = await listRes.json();
  return data.files || [];
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  appName?: string;
  version?: string;
  databaseId?: string;
  databaseName?: string;
  companyName?: string;
  taxCode?: string;
  address?: string;
  lastSyncedAt?: string;
  driveModifiedTime?: string;
  totalCustomers?: number;
  totalSuppliers?: number;
  totalProducts?: number;
  totalOrders?: number;
  totalPurchases?: number;
  totalDebtPayments?: number;
}

/**
 * Reads Metadata sheet from Google Spreadsheet to inspect companyName, taxCode, lastSyncedAt etc.
 */
export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata | null> {
  try {
    const [metaRes, driveRes] = await Promise.all([
      googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Metadata!A1:B200`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      ),
      googleApiFetch(
        `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?fields=modifiedTime`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      ).catch(() => null),
    ]);

    if (!metaRes.ok) {
      return null;
    }

    const json = await metaRes.json();
    const rows: string[][] = json.values || [];
    const meta: SpreadsheetMetadata = { spreadsheetId };

    for (const row of rows) {
      if (!row || row.length < 2) continue;
      const key = (row[0] || '').trim();
      const val = (row[1] || '').trim();

      if (key === 'appName') meta.appName = val;
      if (key === 'version') meta.version = val;
      if (key === 'databaseId') meta.databaseId = val;
      if (key === 'databaseName') meta.databaseName = val;
      if (key === 'companyName') meta.companyName = val;
      if (key === 'taxCode') meta.taxCode = val;
      if (key === 'address') meta.address = val;
      if (key === 'lastSyncedAt') meta.lastSyncedAt = val;
      if (key === 'totalCustomers') meta.totalCustomers = parseInt(val, 10) || 0;
      if (key === 'totalSuppliers') meta.totalSuppliers = parseInt(val, 10) || 0;
      if (key === 'totalProducts') meta.totalProducts = parseInt(val, 10) || 0;
      if (key === 'totalOrders') meta.totalOrders = parseInt(val, 10) || 0;
      if (key === 'totalPurchases') meta.totalPurchases = parseInt(val, 10) || 0;
      if (key === 'totalDebtPayments') meta.totalDebtPayments = parseInt(val, 10) || 0;
    }

    if (driveRes && driveRes.ok) {
      try {
        const driveJson = await driveRes.json();
        if (driveJson?.modifiedTime) {
          meta.driveModifiedTime = String(driveJson.modifiedTime);
        }
      } catch {
        // Non-fatal Drive metadata parse error
      }
    }

    return meta;
  } catch (e) {
    if (e instanceof GoogleDriveConnectionError) {
      throw e;
    }
    console.error('Error fetching spreadsheet metadata:', e);
    return null;
  }
}

/**
 * Creates a dedicated isolated Google Spreadsheet inside 'SaleManager-Smart' folder for a new database
 */
export async function createDatabaseSpreadsheetOnDrive(
  accessToken: string,
  databaseName: string,
  companyName: string
): Promise<{ spreadsheetId: string; webUrl: string }> {
  const folderId = await getOrCreateDriveFolder(accessToken);
  const cleanTitle = `SaleManager_Smart_${databaseName || companyName || 'Database'}`.replace(/[\/\\?%*:|"<>]/g, '_');

  const sheetCreateRes = await googleApiFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: cleanTitle,
      },
      sheets: [
        { properties: { title: 'Metadata' } },
        { properties: { title: 'Customers' } },
        { properties: { title: 'Suppliers' } },
        { properties: { title: 'Products' } },
        { properties: { title: 'Orders' } },
        { properties: { title: 'OrderDetails' } },
        { properties: { title: 'Purchases' } },
        { properties: { title: 'PurchaseDetails' } },
        { properties: { title: 'DebtPayments' } },
      ],
    }),
  });

  if (!sheetCreateRes.ok) {
    const err = await sheetCreateRes.text();
    throw new Error(`Lỗi tạo Google Sheets mới: ${err}`);
  }

  const sheetData = await sheetCreateRes.json();
  const fileId = sheetData.spreadsheetId;

  // Move file into the SaleManager-Smart folder
  await googleApiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?addParents=${folderId}&fields=id,parents`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const webUrl = `https://docs.google.com/spreadsheets/d/${fileId}/edit`;
  return { spreadsheetId: fileId, webUrl };
}

/**
 * Finds or creates the spreadsheet inside 'SaleManager-Smart' folder
 */
export async function getOrCreateSpreadsheet(
  accessToken: string,
  folderId: string,
  customTitle?: string
): Promise<string> {
  const title = customTitle || DEFAULT_SPREADSHEET_NAME;
  const query = encodeURIComponent(`'${folderId}' in parents and name='${title}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const listRes = await googleApiFetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Lỗi tìm file Google Sheets: ${errText}`);
  }

  const listData = await listRes.json();
  if (listData.files && listData.files.length > 0) {
    return listData.files[0].id;
  }

  // Create new spreadsheet
  const sheetCreateRes = await googleApiFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        { properties: { title: 'Metadata' } },
        { properties: { title: 'Customers' } },
        { properties: { title: 'Suppliers' } },
        { properties: { title: 'Products' } },
        { properties: { title: 'Orders' } },
        { properties: { title: 'OrderDetails' } },
        { properties: { title: 'Purchases' } },
        { properties: { title: 'PurchaseDetails' } },
        { properties: { title: 'DebtPayments' } },
      ],
    }),
  });

  if (!sheetCreateRes.ok) {
    const err = await sheetCreateRes.text();
    throw new Error(`Lỗi tạo Google Sheets mới: ${err}`);
  }

  const sheetData = await sheetCreateRes.json();
  const fileId = sheetData.spreadsheetId;

  // Move file into the SaleManager-Smart folder
  await googleApiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?addParents=${folderId}&fields=id,parents`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  return fileId;
}

/**
 * Converts all cells to String and enforces Google Sheets 50,000 char limit per cell
 */
function toTextRow(row: any[]): string[] {
  return row.map((v) => {
    if (v === null || v === undefined) return '';
    const str = String(v);
    // Google Sheets strictly allows at most 50,000 chars per single cell.
    // Truncate safely at 45,000 to prevent API 400 error.
    if (str.length > 45000) {
      return str.substring(0, 45000);
    }
    return str;
  });
}

function toRawSheetRow(row: (string | number)[]): (string | number)[] {
  return row.map((v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') {
      return isNaN(v) || !isFinite(v) ? 0 : v;
    }
    const str = String(v);
    return str.length > 45000 ? str.substring(0, 45000) : str;
  });
}

export function getColumnLetter(colIndex: number): string {
  let temp = colIndex;
  let letter = '';
  while (temp > 0) {
    const mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter || 'A';
}

function getSheetRange(tabName: string, rows: (string | number)[][], minRows = 1): string {
  const colCount = Math.max(1, rows[0]?.length || 1);
  const colLetter = getColumnLetter(colCount);
  const rowCount = Math.max(minRows, rows.length);
  const escapedTab = tabName.replace(/'/g, "''");
  return `'${escapedTab}'!A1:${colLetter}${rowCount}`;
}

function fitDeletedOrdersJson(deletedOrders: DeletedOrderRecord[], maxChars = 40000): string {
  if (!deletedOrders || deletedOrders.length === 0) return '[]';
  let limit = deletedOrders.length;
  while (limit > 0) {
    const candidate = JSON.stringify(deletedOrders.slice(0, limit));
    if (candidate.length <= maxChars) return candidate;
    limit = Math.floor(limit * 0.75);
  }
  return '[]';
}

interface SheetGridInfo {
  sheetId?: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

const SHADOW_ENTITY_TAB_REGEX =
  /order|đơn hàng|don hang|donhang|bán hàng|ban hang|bán|danh sách đơn|meta|customer|khách hàng|khach hang|khachhang|supplier|nhà cung cấp|nha cung cap|nhacungcap|product|hàng hóa|hang hoa|hanghoa|san pham|sản phẩm|sanpham|purchase|nhập kho|nhap kho|nhapkho|debt|công nợ|cong no|congno/i;

/**
 * Clears all cells across target tabs using their exact grid limits so Google Sheets
 * never rejects batchClear with "exceeds grid limits", and verifies success.
 */
async function clearTabsOnSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  tabs: SheetGridInfo[],
  requiredTabSet: Set<string>
): Promise<void> {
  if (tabs.length === 0) return;

  const ranges = tabs.map((tab) => {
    const escapedTab = tab.title.replace(/'/g, "''");
    const lastCol = getColumnLetter(Math.max(1, tab.columnCount || 26));
    const lastRow = Math.max(1, tab.rowCount || 1000);
    return `'${escapedTab}'!A1:${lastCol}${lastRow}`;
  });

  const clearRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ranges }),
    }
  );

  if (clearRes.ok) {
    return;
  }

  const batchErrText = await clearRes.text();
  console.warn('values:batchClear fallback to per-tab clear:', batchErrText);

  // Fallback: clear each tab individually using bare tab title (valid for entire sheet)
  for (const tab of tabs) {
    const escapedTab = `'${tab.title.replace(/'/g, "''")}'`;
    const singleRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(escapedTab)}:clear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );
    if (!singleRes.ok && requiredTabSet.has(tab.title)) {
      const singleErr = await singleRes.text();
      throw new Error(`Không thể xóa dữ liệu cũ trên sheet '${tab.title}': ${singleErr}`);
    }
  }
}

/**
 * Backup / Sync local AppData to Google Sheets inside 'SaleManager-Smart'
 * All data is formatted as Text to prevent losing leading zeros or precision.
 * CRITICAL RULE: If data.isDemo is true, block syncing to prevent overwriting real user data!
 */
export async function syncDataToGoogleSheets(
  data: AppData,
  accessToken: string,
  targetSpreadsheetId?: string
): Promise<{ spreadsheetId: string; webUrl: string; lastSyncedAt: string }> {
  // Requirement: "nếu sử dụng dữ liệu mẫu thì không cho phép đồng bộ dữ liệu lên google sheet"
  if (data.isDemo) {
    throw new Error(
      'CẢNH BÁO: Bạn đang sử dụng dữ liệu mẫu Demo! Hệ thống không cho phép đồng bộ dữ liệu mẫu lên Google Sheets để tránh ghi đè dữ liệu kinh doanh thực tế. Vui lòng tạo cơ sở dữ liệu mới hoặc kết nối cơ sở dữ liệu thực.'
    );
  }

  const folderId = await getOrCreateDriveFolder(accessToken);
  const title = `SaleManager_Smart_${data.databaseName || data.settings.companyName || 'Database'}`.replace(/[\/\\?%*:|"<>]/g, '_');
  const spreadsheetId = targetSpreadsheetId || data.spreadsheetId || await getOrCreateSpreadsheet(accessToken, folderId, title);

  // Prepare sheets text payloads
  const now = new Date().toISOString();

  // Chunk serialized JSON backup (max 40,000 chars per chunk) to stay well under Google Sheets 50,000 character limit
  const cleanDeletedOrders = mergeDeletedOrders(data.deletedOrders || [], []);
  const cleanOrdersForSync = deduplicateOrders(
    ensureOrdersHaveRootCode(filterDeletedOrders(data.orders || [], cleanDeletedOrders), cleanDeletedOrders),
    cleanDeletedOrders
  );
  const dataToSerialize: AppData = {
    ...data,
    orders: cleanOrdersForSync,
    deletedOrders: cleanDeletedOrders,
    lastSyncedAt: now,
  };
  const serialized = JSON.stringify(dataToSerialize);
  const CHUNK_SIZE = 40000;
  const backupChunks: string[] = [];
  for (let i = 0; i < serialized.length; i += CHUNK_SIZE) {
    backupChunks.push(serialized.substring(i, i + CHUNK_SIZE));
  }

  const deletedOrdersCompact = fitDeletedOrdersJson(cleanDeletedOrders, 40000);

  // 1. Metadata
  const metadataRows: string[][] = [
    ['Key', 'Value', 'Description'],
    ['appName', 'SaleManager-Smart', 'Tên phần mềm'],
    ['version', '1.0.0', 'Phiên bản'],
    ['databaseId', data.databaseId || '', 'Mã CSDL'],
    ['databaseName', data.databaseName || data.settings.companyName || '', 'Tên CSDL'],
    ['companyName', data.settings.companyName, 'Tên đơn vị'],
    ['taxCode', data.settings.taxCode, 'Mã số thuế'],
    ['address', data.settings.address, 'Địa chỉ'],
    ['lastSyncedAt', now, 'Thời gian đồng bộ'],
    ['totalCustomers', String(data.customers.length), 'Số khách hàng'],
    ['totalSuppliers', String(data.suppliers.length), 'Số NCC'],
    ['totalProducts', String(data.products.length), 'Số hàng hóa'],
    ['totalOrders', String(cleanOrdersForSync.length), 'Số đơn hàng'],
    ['totalPurchases', String(data.purchases.length), 'Số phiếu nhập'],
    ['totalDebtPayments', String(data.debtPayments.length), 'Số phiếu thu chi nợ'],
    ['deletedOrdersJson', deletedOrdersCompact, 'Danh sách đơn hàng đã xóa'],
    ['serializedBackupChunks', String(backupChunks.length), 'Số phần lưu trữ JSON backup'],
    ...backupChunks.map((chunk, idx) => [
      `serializedBackup_${idx}`,
      chunk,
      `Phần ${idx + 1}/${backupChunks.length} của dữ liệu JSON backup`
    ])
  ];

  // 2. Customers
  const customerRows: string[][] = [
    ['Mã KH', 'Tên khách hàng', 'Tên gợi nhớ', 'Mã số thuế', 'Số điện thoại', 'Địa chỉ', 'Loại KH', 'Số CCCD', 'Ghi chú', 'Ngày tạo', 'Mã Phần Mềm', 'Tên Đối Chiếu', 'Là ĐVCC', 'clientId', 'updatedAt', 'createdBy', 'recordId'],
    ...data.customers.map(c => [
      c.code, c.name, c.shortName, c.taxCode, c.phone, c.address, c.type, c.idCard, c.notes, c.createdAt, c.softwareCode || '', c.reconciliationName || '', c.isSupplier ? '1' : '0', c.clientId || c.id || '', c.updatedAt || c.createdAt || '', c.createdBy || '', c.id || ''
    ])
  ];

  // 3. Suppliers
  const supplierRows: string[][] = [
    ['Mã NCC', 'Tên nhà cung cấp', 'Tên gợi nhớ', 'Mã số thuế', 'Số điện thoại', 'Địa chỉ', 'Ghi chú', 'Ngày tạo', 'Mã Phần Mềm', 'Tên Đối Chiếu', 'clientId', 'updatedAt', 'createdBy', 'recordId'],
    ...data.suppliers.map(s => [
      s.code, s.name, s.shortName, s.taxCode, s.phone, s.address, s.notes, s.createdAt, s.softwareCode || '', s.reconciliationName || '', s.clientId || s.id || '', s.updatedAt || s.createdAt || '', s.createdBy || '', s.id || ''
    ])
  ];

  // 4. Products
  const productRows: string[][] = [
    [
      'Mã HH',
      'Tên hàng hóa',
      'ĐVT Mua',
      'Thuế suất (%)',
      'SL quy đổi',
      'ĐVT Bán',
      'Nhóm hàng',
      'Tỷ suất lợi nhuận (%)',
      'Ghi chú',
      'Mã đối chiếu',
      'Giá bán mặc định',
      'Biên độ (+/-)',
      'clientId',
      'updatedAt',
      'createdBy',
      'recordId',
    ],
    ...data.products.map((p) => [
      p.code,
      p.name,
      p.purchaseUnit,
      String(p.vatRate),
      String(p.conversionRate),
      p.saleUnit,
      p.category,
      String(p.profitMargin),
      p.notes || '',
      p.reconciliationCode || '',
      p.defaultSalePrice !== undefined && p.defaultSalePrice !== null && !isNaN(p.defaultSalePrice)
        ? String(p.defaultSalePrice)
        : '',
      p.priceVariance !== undefined && p.priceVariance !== null && !isNaN(p.priceVariance)
        ? String(p.priceVariance)
        : '',
      p.clientId || p.id || '',
      p.updatedAt || '',
      p.createdBy || '',
      p.id || '',
    ]),
  ];

  // 5. Orders - Lưu trữ đầy đủ Mã gốc quy chiếu và Người tạo đơn ban đầu, khử trùng tuyệt đối
  const processedOrders = cleanOrdersForSync;
  const orderRows: string[][] = [
    [
      'Mã đơn',
      'Mã gốc quy chiếu',
      'Ngày',
      'Mã KH',
      'Tên KH',
      'MST',
      'CCCD',
      'Địa chỉ',
      'Tổng trước thuế',
      'Chiết khấu đơn',
      'Thuế GTGT',
      'Tổng thanh toán',
      'Đã trả',
      'Còn nợ',
      'PT thanh toán',
      'Trạng thái giao',
      'Người tạo đơn / Bán hàng',
      'Mã người tạo',
      'Người sửa gần nhất',
      'Ghi chú',
      'Chi tiết mặt hàng (JSON)',
      'clientId',
      'updatedAt',
      'createdBy',
      'recordId',
    ],
    ...processedOrders.map((o) => [
      o.orderCode,
      o.rootCode || '',
      o.orderDate,
      o.customerCode,
      o.customerName,
      o.customerTaxCode,
      o.customerIdCard,
      o.customerAddress,
      String(o.totalPreTax),
      String(o.orderDiscount),
      String(o.totalVat),
      String(o.totalAmount),
      String(o.paidAmount),
      String(o.debtAmount),
      o.paymentMethod,
      o.deliveryStatus,
      o.createdByName || '',
      o.createdById || '',
      o.updatedByName || '',
      o.notes || '',
      JSON.stringify(o.items),
      o.clientId || o.id || '',
      o.updatedAt || o.createdAt || '',
      o.createdBy || o.createdByName || '',
      o.id || '',
    ]),
  ];

  // 5b. OrderDetails - Chi tiết đơn hàng đầy đủ các cột giống file xuất Excel chi tiết đơn hàng (sắp xếp theo ngày tăng dần)
  const normalizeOrderDateForSort = (rawDate?: string): string => {
    const trimmed = String(rawDate || '').trim();
    if (!trimmed) return '9999-12-31';
    const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }
    const vnMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (vnMatch) {
      return `${vnMatch[3]}-${vnMatch[2].padStart(2, '0')}-${vnMatch[1].padStart(2, '0')}`;
    }
    return trimmed;
  };

  const sortedOrdersForDetails = [...processedOrders].sort((a, b) => {
    const dateCmp = normalizeOrderDateForSort(a.orderDate).localeCompare(
      normalizeOrderDateForSort(b.orderDate)
    );
    if (dateCmp !== 0) return dateCmp;

    const codeCmp = String(a.orderCode || '').localeCompare(String(b.orderCode || ''), 'vi', {
      numeric: true,
      sensitivity: 'base',
    });
    if (codeCmp !== 0) return codeCmp;

    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  const rawOrderDetailsRows = buildOrderDetailsMatrix(sortedOrdersForDetails);
  const orderDetailsMetaPerRow: (string | number)[][] = [];
  for (const o of sortedOrdersForDetails) {
    if (!o.items || o.items.length === 0) continue;
    const metaTuple = [
      o.rootCode || '',
      o.clientId || o.id || '',
      o.id || '',
      o.updatedAt || o.createdAt || '',
    ];
    for (let i = 0; i < o.items.length; i++) {
      orderDetailsMetaPerRow.push(metaTuple);
    }
  }
  const orderDetailsRows: (string | number)[][] = rawOrderDetailsRows.map((row, idx) =>
    idx === 0
      ? [...row, 'Mã gốc quy chiếu', 'clientId', 'recordId', 'updatedAt']
      : [...row, ...(orderDetailsMetaPerRow[idx - 1] || ['', '', '', ''])]
  );

  // 6. Purchases
  const purchaseRows: string[][] = [
    ['Mã phiếu (Bill No)', 'Ngày nhập', 'Mã NCC', 'MST NCC', 'Tên NCC', 'Thành tiền', 'Tổng thuế', 'Tổng thanh toán', 'Đã trả', 'Trạng thái TT', 'Chi tiết mặt hàng (JSON)', 'clientId', 'updatedAt', 'createdBy', 'recordId'],
    ...data.purchases.map(b => [
      b.billNo, b.purchaseDate, b.supplierCode, b.supplierTaxCode, b.supplierName,
      String(b.subtotal), String(b.totalVat), String(b.totalAmount), String(b.paidAmount), b.paymentStatus,
      (() => {
        const raw = JSON.stringify(b.items || []);
        return raw.length > 48000 ? '' : raw;
      })(),
      b.clientId || b.id || '', b.updatedAt || b.createdAt || '', b.createdBy || b.createdByName || '', b.id || ''
    ])
  ];

  // 6b. PurchaseDetails - Bảng Quản lý nhập hàng đầy đủ các cột và SL nhập lũy kế
  const purchaseDecimals = data.settings?.purchasePriceDecimals ?? 10;
  const rawPurchaseDetailsRows = buildPurchaseDetailsMatrix(data.purchases || [], purchaseDecimals);
  const displayBillsForMeta = [...(data.purchases || [])].sort(
    (a, b) =>
      (b.purchaseDate || '').localeCompare(a.purchaseDate || '') ||
      (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  const purchaseDetailsMetaPerRow: string[][] = [];
  for (const bill of displayBillsForMeta) {
    const rowCount = bill.items && bill.items.length > 0 ? bill.items.length : 1;
    const metaTuple = [
      bill.clientId || bill.id || '',
      bill.id || '',
      bill.updatedAt || bill.createdAt || '',
    ];
    for (let i = 0; i < rowCount; i++) {
      purchaseDetailsMetaPerRow.push(metaTuple);
    }
  }
  const purchaseDetailsRows: (string | number)[][] = rawPurchaseDetailsRows.map((row, idx) =>
    idx === 0
      ? [...row, 'clientId', 'recordId', 'updatedAt']
      : [...row, ...(purchaseDetailsMetaPerRow[idx - 1] || ['', '', ''])]
  );

  // 7. DebtPayments
  const debtRows: string[][] = [
    ['Mã phiếu', 'Loại', 'Mã đối tượng', 'Tên đối tượng', 'Ngày trả nợ', 'Số tiền', 'PT thanh toán', 'Ghi chú', 'clientId', 'updatedAt', 'createdBy', 'recordId'],
    ...data.debtPayments.map(d => [
      d.code, d.type, d.entityCode, d.entityName, d.date, String(d.amount), d.paymentMethod, d.notes,
      d.clientId || d.id || '', d.updatedAt || d.createdAt || '', d.createdBy || d.createdByName || '', d.id || ''
    ])
  ];

  // Ensure all required sheet tabs exist, resize if needed, and clear ALL stale rows before writing
  const tabPayloads: Array<{ title: string; rows: (string | number)[][]; preserveNumbers?: boolean }> = [
    { title: 'Metadata', rows: metadataRows },
    { title: 'Customers', rows: customerRows },
    { title: 'Suppliers', rows: supplierRows },
    { title: 'Products', rows: productRows },
    { title: 'Orders', rows: orderRows },
    { title: 'OrderDetails', rows: orderDetailsRows, preserveNumbers: true },
    { title: 'Purchases', rows: purchaseRows },
    { title: 'PurchaseDetails', rows: purchaseDetailsRows, preserveNumbers: true },
    { title: 'DebtPayments', rows: debtRows },
  ];
  const requiredTabs = tabPayloads.map((t) => t.title);
  const requiredTabSet = new Set(requiredTabs);

  const metaRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!metaRes.ok) {
    const metaErr = await metaRes.text();
    throw new Error(`Lỗi đọc cấu trúc bảng tính Google Sheets: ${metaErr}`);
  }

  const metaJson = await metaRes.json();
  const sheetMap = new Map<string, SheetGridInfo>();
  for (const s of metaJson.sheets || []) {
    const props = s.properties;
    if (props?.title) {
      sheetMap.set(props.title, {
        sheetId: props.sheetId,
        title: props.title,
        rowCount: props.gridProperties?.rowCount || 1000,
        columnCount: props.gridProperties?.columnCount || 26,
      });
    }
  }

  const missingTabs = tabPayloads.filter((t) => !sheetMap.has(t.title));
  if (missingTabs.length > 0) {
    const addRes = await googleApiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: missingTabs.map((t) => ({
          addSheet: {
            properties: {
              title: t.title,
              gridProperties: {
                rowCount: Math.max(1000, t.rows.length + 50),
                columnCount: Math.max(26, t.rows[0]?.length || 1),
              },
            },
          },
        })),
      }),
    });
    if (!addRes.ok) {
      const addErr = await addRes.text();
      throw new Error(`Lỗi khởi tạo sheet mới trên Google Sheets: ${addErr}`);
    }
    const addJson = await addRes.json();
    (addJson.replies || []).forEach((reply: any, idx: number) => {
      const addedProps = reply?.addSheet?.properties;
      const fallbackTitle = missingTabs[idx]?.title;
      const tName = addedProps?.title || fallbackTitle;
      if (tName) {
        sheetMap.set(tName, {
          sheetId: addedProps?.sheetId,
          title: tName,
          rowCount: addedProps?.gridProperties?.rowCount || Math.max(1000, missingTabs[idx].rows.length + 50),
          columnCount: addedProps?.gridProperties?.columnCount || Math.max(26, missingTabs[idx].rows[0]?.length || 1),
        });
      }
    });
  }

  // Auto-expand any required sheet whose grid size is smaller than the data to write
  const resizeRequests: any[] = [];
  for (const tp of tabPayloads) {
    const info = sheetMap.get(tp.title);
    if (!info || info.sheetId === undefined) continue;
    const neededRows = Math.max(info.rowCount, tp.rows.length + 10);
    const neededCols = Math.max(info.columnCount, tp.rows[0]?.length || 1);
    if (neededRows > info.rowCount || neededCols > info.columnCount) {
      resizeRequests.push({
        updateSheetProperties: {
          properties: {
            sheetId: info.sheetId,
            gridProperties: {
              rowCount: neededRows,
              columnCount: neededCols,
            },
          },
          fields: 'gridProperties(rowCount,columnCount)',
        },
      });
      info.rowCount = neededRows;
      info.columnCount = neededCols;
    }
  }
  if (resizeRequests.length > 0) {
    const resizeRes = await googleApiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: resizeRequests }),
    });
    if (!resizeRes.ok) {
      const resizeErr = await resizeRes.text();
      throw new Error(`Lỗi mở rộng vùng lưu trữ trên Google Sheets: ${resizeErr}`);
    }
  }

  // Clear ALL required tabs AND any shadow/localized entity tabs (e.g. 'Đơn hàng') so deleted orders can never linger
  const tabsToClear: SheetGridInfo[] = [];
  for (const [tTitle, info] of sheetMap.entries()) {
    if (requiredTabSet.has(tTitle) || SHADOW_ENTITY_TAB_REGEX.test(tTitle)) {
      tabsToClear.push(info);
    }
  }
  await clearTabsOnSpreadsheet(accessToken, spreadsheetId, tabsToClear, requiredTabSet);

  // Send batch write to spreadsheet formatted entirely as text
  // Range uses exact rows.length (guaranteed cleared above) to stay strictly inside grid bounds
  const payload = {
    valueInputOption: 'RAW',
    data: tabPayloads.map((tp) => ({
      range: getSheetRange(tp.title, tp.rows, tp.rows.length),
      values: tp.preserveNumbers ? tp.rows.map(toRawSheetRow) : tp.rows.map(toTextRow),
    })),
  };

  const updateRes = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Lỗi cập nhật dữ liệu Google Sheets: ${errText}`);
  }

  const webUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  return { spreadsheetId, webUrl, lastSyncedAt: now };
}

/**
/**
 * Safely fetches values from an individual sheet tab
 */
async function fetchTabValuesSafe(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  range: string
): Promise<string[][]> {
  try {
    const escapedTab = `'${tabName.replace(/'/g, "''")}'!${range}`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(escapedTab)}`;
    const res = await googleApiFetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      return (data.values || []) as string[][];
    }
  } catch (err) {
    if (err instanceof GoogleDriveConnectionError) {
      throw err;
    }
    console.debug(`Failed to fetch tab ${tabName}:`, err);
  }
  return [];
}

/**
 * Loads and restores data from a specific Google Spreadsheet in 'SaleManager-Smart'.
 * Guaranteed to parse human-readable rows from the 'Orders', 'Customers', 'Suppliers',
 * 'Products', 'Purchases', 'DebtPayments' sheets, as well as chunked serialized JSON backups.
 */
export async function loadDataFromGoogleSheets(
  accessToken: string,
  spreadsheetId?: string
): Promise<AppData | null> {
  let targetId = spreadsheetId;

  if (!targetId) {
    const folderId = await getOrCreateDriveFolder(accessToken);
    targetId = await getOrCreateSpreadsheet(accessToken, folderId);
  }

  // 1. Inspect sheet tabs & exact gridProperties to avoid 400 grid limit errors on batchGet
  let sheetTitles: string[] = [];
  const sheetGridMap = new Map<string, { rowCount: number; columnCount: number }>();
  try {
    const sheetMetaRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${targetId}?fields=sheets.properties(title,gridProperties(rowCount,columnCount))`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (sheetMetaRes.ok) {
      const sJson = await sheetMetaRes.json();
      if (sJson.sheets && Array.isArray(sJson.sheets)) {
        for (const s of sJson.sheets) {
          const t = s.properties?.title;
          if (t) {
            sheetTitles.push(t);
            sheetGridMap.set(t, {
              rowCount: s.properties?.gridProperties?.rowCount || 5000,
              columnCount: s.properties?.gridProperties?.columnCount || 26,
            });
          }
        }
      }
    } else {
      const status = sheetMetaRes.status;
      if (status === 404) {
        throw new Error('Không tìm thấy file Google Sheets đã liên kết trên Google Drive.');
      }
      if (status === 403) {
        throw new Error('Không có quyền đọc file Google Sheets đã liên kết.');
      }
      throw new Error(`Không thể tải dữ liệu từ Google Sheets (mã lỗi ${status}).`);
    }
  } catch (err) {
    if (err instanceof GoogleDriveConnectionError) {
      throw err;
    }
    if (err instanceof Error && /Google Sheets|quyền đọc/i.test(err.message)) {
      throw err;
    }
    console.debug('Error checking sheet titles:', err);
  }

  const findTab = (regex: RegExp): string | null => {
    return sheetTitles.find((t) => regex.test(t)) || null;
  };

  const metaTab = sheetTitles.includes('Metadata') ? 'Metadata' : findTab(/meta/i);
  let ordersTab = sheetTitles.includes('Orders')
    ? 'Orders'
    : findTab(/^(?!.*(?:orderdetails|chi\s*tiết)).*(?:order|đơn hàng|don hang|donhang|bán hàng|ban hang|bán|danh sách đơn)/i);
  const customersTab = sheetTitles.includes('Customers')
    ? 'Customers'
    : findTab(/customer|khách hàng|khach hang|khachhang/i);
  const suppliersTab = sheetTitles.includes('Suppliers')
    ? 'Suppliers'
    : findTab(/supplier|nhà cung cấp|nha cung cap|nhacungcap/i);
  const productsTab = sheetTitles.includes('Products')
    ? 'Products'
    : findTab(/product|hàng hóa|hang hoa|hanghoa|san pham|sản phẩm|sanpham/i);
  const purchasesTab = sheetTitles.includes('Purchases')
    ? 'Purchases'
    : findTab(/^(?!.*(?:purchasedetails|chi\s*tiết)).*(?:purchase|nhập kho|nhap kho|nhapkho)/i);
  const purchaseDetailsTab = sheetTitles.includes('PurchaseDetails')
    ? 'PurchaseDetails'
    : findTab(/purchasedetails|chi\s*tiết\s*nhập/i);
  const debtsTab = sheetTitles.includes('DebtPayments')
    ? 'DebtPayments'
    : findTab(/debt|công nợ|cong no|congno/i);

  // If ordersTab not found but sheet has a non-meta sheet, pick it
  if (!ordersTab && sheetTitles.length > 0) {
    const candidate = sheetTitles.find((t) => !/meta/i.test(t));
    ordersTab = candidate || sheetTitles[0];
  } else if (!ordersTab) {
    ordersTab = 'Orders';
  }

  const getReadRange = (tabTitle: string, defaultCols: number, maxRows: number): string => {
    const grid = sheetGridMap.get(tabTitle);
    const cols = Math.max(1, grid ? grid.columnCount : defaultCols);
    const rows = Math.max(1, Math.min(grid ? grid.rowCount : maxRows, maxRows));
    return `A1:${getColumnLetter(cols)}${rows}`;
  };

  // 2. Query tabs safely using each tab's actual grid bounds
  const tabQueries: Array<{ key: string; title: string; range: string }> = [];
  if (metaTab) tabQueries.push({ key: 'meta', title: metaTab, range: getReadRange(metaTab, 3, 2000) });
  if (ordersTab) tabQueries.push({ key: 'orders', title: ordersTab, range: getReadRange(ordersTab, 26, 20000) });
  if (customersTab) tabQueries.push({ key: 'customers', title: customersTab, range: getReadRange(customersTab, 18, 5000) });
  if (suppliersTab) tabQueries.push({ key: 'suppliers', title: suppliersTab, range: getReadRange(suppliersTab, 16, 5000) });
  if (productsTab) tabQueries.push({ key: 'products', title: productsTab, range: getReadRange(productsTab, 17, 5000) });
  if (purchasesTab) tabQueries.push({ key: 'purchases', title: purchasesTab, range: getReadRange(purchasesTab, 16, 10000) });
  if (purchaseDetailsTab) tabQueries.push({ key: 'purchaseDetails', title: purchaseDetailsTab, range: getReadRange(purchaseDetailsTab, 22, 30000) });
  if (debtsTab) tabQueries.push({ key: 'debts', title: debtsTab, range: getReadRange(debtsTab, 13, 5000) });

  let metaRows: string[][] = [];
  let orderRows: string[][] = [];
  let customerRows: string[][] = [];
  let supplierRows: string[][] = [];
  let productRows: string[][] = [];
  let purchaseRows: string[][] = [];
  let purchaseDetailsRows: string[][] = [];
  let debtRows: string[][] = [];

  let batchSucceeded = false;
  if (tabQueries.length > 0) {
    try {
      const batchRanges = tabQueries.map((q) => encodeURIComponent(`'${q.title.replace(/'/g, "''")}'!${q.range}`));
      const batchQuery = batchRanges.map((r) => `ranges=${r}`).join('&');
      const batchRes = await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${targetId}/values:batchGet?${batchQuery}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (batchRes.ok) {
        const batchData = await batchRes.json();
        const valRanges = (batchData.valueRanges || []) as Array<{ range: string; values?: string[][] }>;
        tabQueries.forEach((q, idx) => {
          const vals = valRanges[idx]?.values || [];
          if (q.key === 'meta') metaRows = vals;
          else if (q.key === 'orders') orderRows = vals;
          else if (q.key === 'customers') customerRows = vals;
          else if (q.key === 'suppliers') supplierRows = vals;
          else if (q.key === 'products') productRows = vals;
          else if (q.key === 'purchases') purchaseRows = vals;
          else if (q.key === 'purchaseDetails') purchaseDetailsRows = vals;
          else if (q.key === 'debts') debtRows = vals;
        });
        batchSucceeded = true;
      }
    } catch (e) {
      if (e instanceof GoogleDriveConnectionError) {
        throw e;
      }
      console.debug('Batch get error, falling back to individual tab queries:', e);
    }
  }

  // Fallback: If batchGet failed, fetch individual tabs safely
  if (!batchSucceeded) {
    const queriesToRun = tabQueries.length > 0 ? tabQueries : [
      { key: 'orders', title: ordersTab, range: 'A1:U5000' },
      { key: 'meta', title: 'Metadata', range: 'A1:C2000' },
    ];
    const results = await Promise.all(
      queriesToRun.map(async (q) => ({
        key: q.key,
        values: await fetchTabValuesSafe(accessToken, targetId!, q.title, q.range),
      }))
    );
    results.forEach(({ key, values }) => {
      if (key === 'meta') metaRows = values;
      else if (key === 'orders') orderRows = values;
      else if (key === 'customers') customerRows = values;
      else if (key === 'suppliers') supplierRows = values;
      else if (key === 'products') productRows = values;
      else if (key === 'purchases') purchaseRows = values;
      else if (key === 'purchaseDetails') purchaseDetailsRows = values;
      else if (key === 'debts') debtRows = values;
    });
  }

  // 3. Parse Metadata Key-Value pairs
  const metaObj: Record<string, string> = {};
  for (const row of metaRows) {
    if (row && row[0] && row[1] !== undefined) {
      metaObj[row[0].trim()] = String(row[1]).trim();
    }
  }

  // 4. Try parsing serialized backup from Metadata if available
  let parsedFromJson: AppData | null = null;
  const totalChunks = parseInt(metaObj['serializedBackupChunks'] || '0', 10);
  if (totalChunks > 0) {
    const chunkMap = new Map<number, string>();
    for (const row of metaRows) {
      if (row[0] && row[0].startsWith('serializedBackup_') && row[1] !== undefined) {
        const idx = parseInt(row[0].replace('serializedBackup_', ''), 10);
        if (!isNaN(idx)) {
          chunkMap.set(idx, row[1]);
        }
      }
    }
    const hasAllChunks = Array.from({ length: totalChunks }, (_, i) => i).every((i) => chunkMap.has(i));
    if (hasAllChunks) {
      let combined = '';
      for (let i = 0; i < totalChunks; i++) {
        combined += chunkMap.get(i) || '';
      }
      try {
        parsedFromJson = JSON.parse(combined) as AppData;
      } catch (e) {
        console.error('Failed to parse chunked serialized backup:', e);
      }
    }
  }

  if (!parsedFromJson && metaObj['serializedBackup']) {
    try {
      parsedFromJson = JSON.parse(metaObj['serializedBackup']) as AppData;
    } catch (e) {
      console.error('Failed to parse single-cell serialized backup:', e);
    }
  }

  // 5. Parse human-readable Orders from the 'Orders' sheet tab with flexible column header mapping
  const parsedSheetOrders: Order[] = [];
  if (orderRows.length > 0) {
    const headerRow = orderRows[0] || [];
    const colMap: Record<string, number> = {};
    headerRow.forEach((c, idx) => {
      const clean = String(c || '').trim().toLowerCase();
      colMap[clean] = idx;
    });

    const getColIdx = (aliases: string[], fallbackIdx: number): number => {
      // 1. Exact header match first (avoids accidental substring collision)
      for (const a of aliases) {
        const lower = a.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(colMap, lower)) {
          return colMap[lower];
        }
      }
      // 2. Partial match fallback
      for (const a of aliases) {
        const lower = a.toLowerCase();
        for (const [header, idx] of Object.entries(colMap)) {
          if (header.includes(lower)) {
            return idx;
          }
        }
      }
      return fallbackIdx;
    };

    const isFirstRowHeader = headerRow.some((h) =>
      /mã đơn|mã kh|tên kh|mã gốc|ngày|mst|cccd|địa chỉ|ordercode/i.test(String(h || '').trim())
    );

    const resolveCol = (aliases: string[], legacyIdx: number): number =>
      getColIdx(aliases, isFirstRowHeader ? -1 : legacyIdx);

    const idxCode = resolveCol(['mã đơn', 'mã đơn hàng', 'số đơn', 'số chứng từ', 'ordercode', 'code'], 0);
    const idxRootCode = resolveCol(['mã gốc quy chiếu', 'mã gốc', 'rootcode', 'root_code', 'root'], -1);
    const idxDate = resolveCol(['ngày', 'ngày đơn', 'orderdate', 'date'], 1);
    const idxCustCode = resolveCol(['mã kh', 'mã khách hàng', 'mã khách', 'customercode'], 2);
    const idxCustName = resolveCol(['tên kh', 'tên khách hàng', 'tên khách', 'customername'], 3);
    const idxTax = resolveCol(['mst', 'mã số thuế', 'tax'], 4);
    const idxIdCard = resolveCol(['cccd', 'cmnd'], 5);
    const idxAddr = resolveCol(['địa chỉ', 'address'], 6);
    const idxPreTax = resolveCol(['tổng trước thuế', 'tiền hàng', 'trước thuế', 'tiền trước thuế', 'subtotal'], 7);
    const idxDisc = resolveCol(['chiết khấu đơn', 'chiết khấu', 'giảm giá', 'discount'], 8);
    const idxVat = resolveCol(['thuế gtgt', 'tiền thuế', 'vat'], 9);
    const idxTotal = resolveCol(['tổng thanh toán', 'tổng tiền', 'thành tiền', 'total'], 10);
    const idxPaid = resolveCol(['đã trả', 'đã thanh toán', 'paid'], 11);
    const idxDebt = resolveCol(['còn nợ', 'nợ', 'debt'], 12);
    const idxMethod = resolveCol(['pt thanh toán', 'phương thức', 'hình thức', 'payment'], 13);
    const idxStatus = resolveCol(['trạng thái giao', 'trạng thái', 'tình trạng', 'status'], 14);
    const idxCreatedByName = resolveCol(['người tạo đơn / bán hàng', 'người tạo đơn', 'người bán hàng', 'nhân viên bán hàng', 'người tạo', 'createdbyname'], -1);
    const idxCreatedById = resolveCol(['mã người tạo', 'id người tạo', 'createdbyid'], -1);
    const idxUpdatedByName = resolveCol(['người sửa gần nhất', 'người sửa', 'updatedbyname'], -1);
    const idxNotes = resolveCol(['ghi chú', 'notes'], 15);
    const idxItems = resolveCol(['chi tiết mặt hàng (json)', 'chi tiết mặt hàng', 'chi tiết', 'items'], 16);
    const idxClientId = resolveCol(['clientid'], -1);
    const idxUpdatedAt = resolveCol(['updatedat'], -1);
    const idxCreatedBy = resolveCol(['createdby'], -1);
    const idxRecordId = resolveCol(['recordid'], -1);

    const startRowIdx = isFirstRowHeader ? 1 : 0;

    for (let i = startRowIdx; i < orderRows.length; i++) {
      const r = orderRows[i];
      if (!r || r.length === 0) continue;

      const readStr = (idx: number): string => (idx >= 0 ? String(r[idx] ?? '').trim() : '');
      const readRaw = (idx: number): any => (idx >= 0 ? r[idx] : undefined);

      let code = readStr(idxCode);
      // If code is empty or literally the header
      if (!code || /^(mã đơn|mã đơn hàng|stt|code)$/i.test(code)) {
        if (!isFirstRowHeader && r[1] && !/^(mã đơn|stt)$/i.test(String(r[1]))) {
          code = String(r[1]).trim();
        } else {
          continue;
        }
      }

      // Strictly read each cell from its matched column — NEVER fall back to an adjacent column when empty!
      const ordDate = readStr(idxDate) || new Date().toISOString().slice(0, 10);
      const rootCode = readStr(idxRootCode);
      const custCode = readStr(idxCustCode);
      const custName = readStr(idxCustName);
      const custTax = readStr(idxTax);
      const custCard = readStr(idxIdCard);
      const custAddr = readStr(idxAddr);
      const preTax = Number(readRaw(idxPreTax)) || 0;
      const ordDisc = Number(readRaw(idxDisc)) || 0;
      const vat = Number(readRaw(idxVat)) || 0;
      const tot = Number(readRaw(idxTotal)) || 0;
      const paid = Number(readRaw(idxPaid)) || 0;
      const debt = Number(readRaw(idxDebt)) || 0;
      const pMethod = parsePaymentMethod(readRaw(idxMethod));
      const rawStatusStr = (readStr(idxStatus) || 'pending').toLowerCase();
      const dStatus: any =
        rawStatusStr === 'undeliverable' || rawStatusStr.includes('không giao được') || rawStatusStr.includes('kgd')
          ? 'undeliverable'
          : rawStatusStr === 'cancelled' || rawStatusStr.includes('đã hủy') || rawStatusStr.includes('hủy')
          ? 'cancelled'
          : rawStatusStr === 'completed' || rawStatusStr.includes('hoàn thành')
          ? 'completed'
          : rawStatusStr === 'delivering' || rawStatusStr.includes('đang giao')
          ? 'delivering'
          : 'pending';
      const createdByName = readStr(idxCreatedByName);
      const createdById = readStr(idxCreatedById);
      const updatedByName = readStr(idxUpdatedByName);
      const notes = idxNotes >= 0 ? String(r[idxNotes] ?? '') : '';

      let items: any[] = [];
      const itemsRaw = readRaw(idxItems);
      if (itemsRaw) {
        try {
          const parsedItems = JSON.parse(itemsRaw);
          if (Array.isArray(parsedItems) && parsedItems.length > 0) {
            items = parsedItems;
          }
        } catch {
          // Ignore json parse error and fallback
        }
      }

      if (items.length === 0) {
        items = [
          {
            id: `oi-${code}-1`,
            productCode: 'PROD',
            productName: `Mặt hàng theo đơn ${code}`,
            saleUnit: 'Cái',
            quantity: 1,
            preTaxPrice: preTax,
            postTaxPrice: tot,
            itemDiscount: 0,
            vatRate: preTax > 0 ? Math.round((vat / preTax) * 100) : 0,
            vatAmount: vat,
            subtotal: preTax,
            totalAmount: tot,
          },
        ];
      }

      const rowClientId = idxClientId !== -1 && r[idxClientId] ? String(r[idxClientId]).trim() : undefined;
      const rowUpdatedAt = idxUpdatedAt !== -1 && r[idxUpdatedAt] ? String(r[idxUpdatedAt]).trim() : undefined;
      const rowCreatedBy = idxCreatedBy !== -1 && r[idxCreatedBy] ? String(r[idxCreatedBy]).trim() : undefined;
      const rowRecordId = idxRecordId !== -1 && r[idxRecordId] ? String(r[idxRecordId]).trim() : undefined;

      parsedSheetOrders.push({
        id: rowRecordId || rowClientId || `ord-${code}`,
        clientId: rowClientId || rowRecordId || undefined,
        rootCode: rootCode || undefined,
        orderCode: code,
        orderDate: ordDate,
        customerId: `cust-${custCode || 'unknown'}`,
        customerCode: custCode,
        customerName: custName || 'Khách hàng',
        customerTaxCode: custTax,
        customerIdCard: custCard,
        customerAddress: custAddr,
        items,
        itemDiscountTotal: 0,
        orderDiscount: ordDisc,
        orderDiscountPercent: 0,
        totalPreTax: preTax,
        totalVat: vat,
        totalAmount: tot,
        paymentMethod: pMethod,
        paidAmount: paid,
        debtAmount: debt,
        deliveryStatus: dStatus,
        notes,
        createdById: createdById || '',
        createdByName: createdByName || '',
        createdBy: rowCreatedBy || createdByName || undefined,
        updatedByName: updatedByName || '',
        createdAt: ordDate + 'T08:00:00.000Z',
        updatedAt: rowUpdatedAt || ordDate + 'T08:00:00.000Z',
        syncStatus: 'synced',
      });
    }
  }

  // 6. Parse human-readable Customers
  const parsedSheetCustomers: Customer[] = [];
  if (customerRows.length > 1) {
    const cHdr = (customerRows[0] || []).map((h) => String(h || '').trim().toLowerCase());
    const cIdx = (name: string) => cHdr.indexOf(name);
    const iCid = cIdx('clientid');
    const iUpd = cIdx('updatedat');
    const iBy = cIdx('createdby');
    const iRid = cIdx('recordid');

    for (let i = 1; i < customerRows.length; i++) {
      const r = customerRows[i];
      if (!r || !r[0] || !String(r[0]).trim()) continue;
      const code = String(r[0]).trim();
      if (code === 'Mã KH') continue;
      const rawIsSupplier = String(r[12] || '').trim().toLowerCase();
      const isSupplier = ['1', 'true', 'có', 'co', 'yes', 'x'].includes(rawIsSupplier);
      const cid = iCid !== -1 && r[iCid] ? String(r[iCid]).trim() : undefined;
      const rid = iRid !== -1 && r[iRid] ? String(r[iRid]).trim() : undefined;
      parsedSheetCustomers.push({
        id: rid || cid || `cust-${code}`,
        clientId: cid || rid || undefined,
        updatedAt: iUpd !== -1 && r[iUpd] ? String(r[iUpd]).trim() : undefined,
        createdBy: iBy !== -1 && r[iBy] ? String(r[iBy]).trim() : undefined,
        syncStatus: 'synced',
        code,
        name: String(r[1] || code).toUpperCase(),
        shortName: String(r[2] || ''),
        softwareCode: String(r[10] || ''),
        reconciliationName: String(r[11] || ''),
        taxCode: String(r[3] || ''),
        phone: String(r[4] || ''),
        address: String(r[5] || ''),
        type: (r[6] || 'corporate') as any,
        idCard: String(r[7] || ''),
        isSupplier,
        notes: String(r[8] || ''),
        createdAt: String(r[9] || new Date().toISOString().slice(0, 10)),
      });
    }
  }

  // Link parsed orders to exact Customer IDs from the Customers tab (by customerCode)
  if (parsedSheetCustomers.length > 0 && parsedSheetOrders.length > 0) {
    const custByCode = new Map<string, Customer>();
    for (const c of parsedSheetCustomers) {
      const k = String(c.code || '').trim().toUpperCase();
      if (k && !custByCode.has(k)) custByCode.set(k, c);
    }
    for (const ord of parsedSheetOrders) {
      const k = String(ord.customerCode || '').trim().toUpperCase();
      const matched = k ? custByCode.get(k) : undefined;
      if (matched) {
        ord.customerId = matched.id;
      }
    }
  }

  // 7. Parse human-readable Suppliers
  const parsedSheetSuppliers: Supplier[] = [];
  if (supplierRows.length > 1) {
    const sHdr = (supplierRows[0] || []).map((h) => String(h || '').trim().toLowerCase());
    const sIdx = (name: string) => sHdr.indexOf(name);
    const iCid = sIdx('clientid');
    const iUpd = sIdx('updatedat');
    const iBy = sIdx('createdby');
    const iRid = sIdx('recordid');

    for (let i = 1; i < supplierRows.length; i++) {
      const r = supplierRows[i];
      if (!r || !r[0] || !String(r[0]).trim()) continue;
      const code = String(r[0]).trim();
      if (code === 'Mã NCC') continue;
      const cid = iCid !== -1 && r[iCid] ? String(r[iCid]).trim() : undefined;
      const rid = iRid !== -1 && r[iRid] ? String(r[iRid]).trim() : undefined;
      parsedSheetSuppliers.push({
        id: rid || cid || `sup-${code}`,
        clientId: cid || rid || undefined,
        updatedAt: iUpd !== -1 && r[iUpd] ? String(r[iUpd]).trim() : undefined,
        createdBy: iBy !== -1 && r[iBy] ? String(r[iBy]).trim() : undefined,
        syncStatus: 'synced',
        code,
        name: String(r[1] || code).toUpperCase(),
        shortName: String(r[2] || ''),
        softwareCode: String(r[8] || ''),
        reconciliationName: String(r[9] || ''),
        taxCode: String(r[3] || ''),
        phone: String(r[4] || ''),
        address: String(r[5] || ''),
        notes: String(r[6] || ''),
        createdAt: String(r[7] || new Date().toISOString().slice(0, 10)),
      });
    }
  }

  // 8. Parse human-readable Products
  const parsedSheetProducts: Product[] = [];
  if (productRows.length > 1) {
    const pHeader = productRows[0] || [];
    const pColMap: Record<string, number> = {};
    pHeader.forEach((h, idx) => {
      pColMap[String(h || '').trim().toLowerCase()] = idx;
    });
    const findProdCol = (aliases: string[], fallback: number): number => {
      for (const a of aliases) {
        for (const [hdr, idx] of Object.entries(pColMap)) {
          if (hdr === a || hdr.includes(a)) return idx;
        }
      }
      return fallback;
    };
    const idxDefaultPrice = findProdCol(['giá bán mặc định', 'default sale price'], 10);
    const idxVariance = findProdCol(['biên độ', 'variance'], 11);
    const idxProdCid = pColMap['clientid'] ?? -1;
    const idxProdUpd = pColMap['updatedat'] ?? -1;
    const idxProdBy = pColMap['createdby'] ?? -1;
    const idxProdRid = pColMap['recordid'] ?? -1;

    for (let i = 1; i < productRows.length; i++) {
      const r = productRows[i];
      if (!r || !r[0] || !String(r[0]).trim()) continue;
      const code = String(r[0]).trim();
      if (code === 'Mã HH') continue;

      const rawProfitMargin = r[7];
      const parsedProfitMargin =
        rawProfitMargin !== undefined && String(rawProfitMargin).trim() !== '' && !isNaN(Number(rawProfitMargin))
          ? Number(rawProfitMargin)
          : 15;

      const rawDefaultPrice = r[idxDefaultPrice];
      const cleanedDefault =
        rawDefaultPrice !== undefined && rawDefaultPrice !== null
          ? String(rawDefaultPrice).replace(/,/g, '').trim()
          : '';
      const defaultSalePrice =
        cleanedDefault !== '' && !isNaN(Number(cleanedDefault)) ? Number(cleanedDefault) : undefined;

      const rawVariance = r[idxVariance];
      const cleanedVariance =
        rawVariance !== undefined && rawVariance !== null
          ? String(rawVariance).replace(/,/g, '').trim()
          : '';
      const priceVariance =
        cleanedVariance !== '' && !isNaN(Number(cleanedVariance)) ? Number(cleanedVariance) : undefined;

      const cid = idxProdCid !== -1 && r[idxProdCid] ? String(r[idxProdCid]).trim() : undefined;
      const rid = idxProdRid !== -1 && r[idxProdRid] ? String(r[idxProdRid]).trim() : undefined;

      parsedSheetProducts.push({
        id: rid || cid || `prod-${code}`,
        clientId: cid || rid || undefined,
        updatedAt: idxProdUpd !== -1 && r[idxProdUpd] ? String(r[idxProdUpd]).trim() : undefined,
        createdBy: idxProdBy !== -1 && r[idxProdBy] ? String(r[idxProdBy]).trim() : undefined,
        syncStatus: 'synced',
        code,
        name: String(r[1] || code),
        purchaseUnit: String(r[2] || 'Cái'),
        vatRate: Number(r[3]) || 0,
        conversionRate: Number(r[4]) || 1,
        saleUnit: String(r[5] || 'Cái'),
        category: String(r[6] || 'Hàng hóa'),
        profitMargin: parsedProfitMargin,
        defaultSalePrice,
        priceVariance,
        notes: String(r[8] || ''),
        reconciliationCode: String(r[9] || ''),
      });
    }
  }

  // 9a. Parse human-readable PurchaseDetails tab into lookup maps by clientId / recordId / billNo
  //     (Crucial fallback whenever Purchases JSON cell is empty or truncated past 50,000 chars!)
  const detailItemsByKey = new Map<string, PurchaseItem[]>();
  const registerDetailItem = (key: string, item: PurchaseItem) => {
    const arr = detailItemsByKey.get(key) || [];
    arr.push(item);
    detailItemsByKey.set(key, arr);
  };
  if (purchaseDetailsRows.length > 1) {
    const pdHdr = (purchaseDetailsRows[0] || []).map((h) => String(h || '').trim().toLowerCase());
    const findPdCol = (aliases: string[], fallback: number): number => {
      for (const a of aliases) {
        const idx = pdHdr.findIndex((h) => h === a);
        if (idx !== -1) return idx;
      }
      for (const a of aliases) {
        const idx = pdHdr.findIndex((h) => h.includes(a));
        if (idx !== -1) return idx;
      }
      return fallback;
    };
    const pdBillNo = findPdCol(['mã phiếu (bill no)', 'mã phiếu', 'bill no', 'billno'], 1);
    const pdProdCode = findPdCol(['mã hh', 'mã hàng hóa', 'productcode'], 6);
    const pdProdName = findPdCol(['tên hàng hóa', 'tên hh', 'productname'], 7);
    const pdUnit = findPdCol(['đvt_mua', 'đvt mua', 'đvt', 'unit'], 8);
    const pdQty = findPdCol(['số lượng', 'sl', 'quantity'], 9);
    const pdUnitPrice = findPdCol(['đơn giá nhập', 'đơn giá', 'unitprice'], 10);
    const pdAmount = findPdCol(['thành tiền', 'amount'], 11);
    const pdVatRate = findPdCol(['thuế %', 'thuế suất', 'vatrate'], 12);
    const pdVatAmount = findPdCol(['tiền thuế gtgt', 'thuế gtgt', 'vatamount'], 13);
    const pdCumQty = findPdCol(['sl nhập lũy kế', 'lũy kế'], 17);
    const pdCid = pdHdr.indexOf('clientid');
    const pdRid = pdHdr.indexOf('recordid');

    let hasActiveBill = false;
    let activeCid = '';
    let activeRid = '';
    let activeBillNo = '';
    let itemSeq = 0;

    for (let i = 1; i < purchaseDetailsRows.length; i++) {
      const r = purchaseDetailsRows[i] || [];
      const rowBillNo = pdBillNo !== -1 ? String(r[pdBillNo] || '').trim() : '';
      const rowCid = pdCid !== -1 ? String(r[pdCid] || '').trim() : '';
      const rowRid = pdRid !== -1 ? String(r[pdRid] || '').trim() : '';
      const prodCode = pdProdCode !== -1 ? String(r[pdProdCode] || '').trim() : '';
      const prodName = pdProdName !== -1 ? String(r[pdProdName] || '').trim() : '';

      // Skip repeated header row if any
      if (rowBillNo === 'Mã phiếu (Bill No)' || prodCode === 'Mã HH') continue;

      if (rowBillNo || rowCid || rowRid) {
        if (rowBillNo && !rowCid && !rowRid) {
          activeCid = '';
          activeRid = '';
          activeBillNo = rowBillNo;
        } else {
          const samePrevBill =
            hasActiveBill &&
            ((Boolean(rowCid) && activeCid === rowCid) || (Boolean(rowRid) && activeRid === rowRid));
          activeCid = rowCid;
          activeRid = rowRid;
          activeBillNo = rowBillNo || (samePrevBill ? activeBillNo : '');
        }
        hasActiveBill = true;
      }

      if (!hasActiveBill) continue;
      // Skip empty placeholder rows emitted for zero-item bills
      if (!prodCode && (!prodName || prodName === '(Phiếu chưa có mặt hàng nào)')) continue;

      const quantity = pdQty !== -1 ? parseVietnameseNumber(r[pdQty]) : 0;
      const unitPrice = pdUnitPrice !== -1 ? parseVietnameseNumber(r[pdUnitPrice]) : 0;
      const rawAmount = pdAmount !== -1 ? parseVietnameseNumber(r[pdAmount]) : 0;
      const amount = rawAmount !== 0 ? rawAmount : quantity * unitPrice;
      const vatRate = pdVatRate !== -1 ? parseVietnameseNumber(r[pdVatRate]) : 0;
      const rawVatAmount = pdVatAmount !== -1 ? parseVietnameseNumber(r[pdVatAmount]) : 0;
      const vatAmount = rawVatAmount !== 0 ? rawVatAmount : (amount * vatRate) / 100;
      const cumulativeQuantity = pdCumQty !== -1 ? parseVietnameseNumber(r[pdCumQty]) : 0;

      itemSeq += 1;
      const item: PurchaseItem = {
        id: `pitem-${activeRid || activeCid || activeBillNo || 'bill'}-${itemSeq}`,
        productCode: prodCode,
        productName: prodName || prodCode,
        purchaseUnit: pdUnit !== -1 ? String(r[pdUnit] || '').trim() || 'Cái' : 'Cái',
        quantity,
        unitPrice,
        amount,
        vatRate,
        vatAmount,
        totalAmount: amount + vatAmount,
        ...(cumulativeQuantity > 0 ? { cumulativeQuantity } : {}),
      };

      if (activeCid) registerDetailItem(`cid:${activeCid.toLowerCase()}`, item);
      if (activeRid) registerDetailItem(`rid:${activeRid.toLowerCase()}`, item);
      if (activeBillNo) registerDetailItem(`bill:${activeBillNo.toLowerCase()}`, item);
    }
  }

  const resolvePurchaseDetailItems = (bill: {
    clientId?: string;
    id?: string;
    billNo?: string;
  }): PurchaseItem[] => {
    if (bill.clientId) {
      const byCid = detailItemsByKey.get(`cid:${bill.clientId.trim().toLowerCase()}`);
      if (byCid && byCid.length > 0) return byCid;
    }
    if (bill.id) {
      const byRid = detailItemsByKey.get(`rid:${bill.id.trim().toLowerCase()}`);
      if (byRid && byRid.length > 0) return byRid;
    }
    if (bill.billNo) {
      const byBill = detailItemsByKey.get(`bill:${bill.billNo.trim().toLowerCase()}`);
      if (byBill && byBill.length > 0) return byBill;
    }
    return [];
  };

  // 9. Parse human-readable Purchases (recover items from PurchaseDetails when JSON is missing/truncated)
  const parsedSheetPurchases: PurchaseBill[] = [];
  if (purchaseRows.length > 1) {
    const purHdr = (purchaseRows[0] || []).map((h) => String(h || '').trim().toLowerCase());
    const iCid = purHdr.indexOf('clientid');
    const iUpd = purHdr.indexOf('updatedat');
    const iBy = purHdr.indexOf('createdby');
    const iRid = purHdr.indexOf('recordid');

    for (let i = 1; i < purchaseRows.length; i++) {
      const r = purchaseRows[i];
      if (!r || !r[0] || !String(r[0]).trim()) continue;
      const billNo = String(r[0]).trim();
      if (billNo === 'Mã phiếu (Bill No)' || billNo === 'Mã phiếu') continue;

      const pDate = String(r[1] || '').trim() || new Date().toISOString().slice(0, 10);
      const sCode = String(r[2] || '').trim();
      const sTax = String(r[3] || '').trim();
      const sName = String(r[4] || '').trim();
      const sub = Number(r[5]) || 0;
      const vat = Number(r[6]) || 0;
      const tot = Number(r[7]) || 0;
      const paid = Number(r[8]) || 0;
      const pStatus = (r[9] || 'paid') as any;

      const cid = iCid !== -1 && r[iCid] ? String(r[iCid]).trim() : undefined;
      const rid = iRid !== -1 && r[iRid] ? String(r[iRid]).trim() : undefined;
      const upd = iUpd !== -1 && r[iUpd] ? String(r[iUpd]).trim() : undefined;
      const by = iBy !== -1 && r[iBy] ? String(r[iBy]).trim() : undefined;
      const billId = rid || cid || `pur-${billNo}`;

      let items: PurchaseItem[] = [];
      if (r[10]) {
        try {
          const pItems = JSON.parse(r[10]);
          if (Array.isArray(pItems)) items = pItems;
        } catch {
          // Truncated or invalid JSON — will recover from PurchaseDetails below
        }
      }

      const detailItems = resolvePurchaseDetailItems({ clientId: cid, id: billId, billNo });
      if (detailItems.length > 0 && (items.length === 0 || detailItems.length > items.length)) {
        items = detailItems;
      }

      const calcSub = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      const calcVat = items.reduce((s, it) => s + (Number(it.vatAmount) || 0), 0);

      parsedSheetPurchases.push({
        id: billId,
        clientId: cid || rid || undefined,
        createdBy: by || undefined,
        syncStatus: 'synced',
        billNo,
        purchaseDate: pDate,
        supplierCode: sCode,
        supplierName: sName || 'Nhà cung cấp',
        supplierTaxCode: sTax,
        items,
        subtotal: sub || calcSub,
        totalVat: vat || calcVat,
        totalAmount: tot || calcSub + calcVat,
        paidAmount: paid,
        paymentStatus: pStatus,
        createdById: 'admin-1',
        createdAt: pDate + 'T08:00:00.000Z',
        updatedAt: upd || pDate + 'T08:00:00.000Z',
      });
    }
  }

  // 10. Parse human-readable DebtPayments
  const parsedSheetDebts: DebtPayment[] = [];
  if (debtRows.length > 1) {
    const dHdr = (debtRows[0] || []).map((h) => String(h || '').trim().toLowerCase());
    const iCid = dHdr.indexOf('clientid');
    const iUpd = dHdr.indexOf('updatedat');
    const iBy = dHdr.indexOf('createdby');
    const iRid = dHdr.indexOf('recordid');

    for (let i = 1; i < debtRows.length; i++) {
      const r = debtRows[i];
      if (!r || !r[0] || !String(r[0]).trim()) continue;
      const code = String(r[0]).trim();
      if (code === 'Mã phiếu') continue;
      const cid = iCid !== -1 && r[iCid] ? String(r[iCid]).trim() : undefined;
      const rid = iRid !== -1 && r[iRid] ? String(r[iRid]).trim() : undefined;
      parsedSheetDebts.push({
        id: rid || cid || `debt-${code}`,
        clientId: cid || rid || undefined,
        updatedAt: iUpd !== -1 && r[iUpd] ? String(r[iUpd]).trim() : undefined,
        createdBy: iBy !== -1 && r[iBy] ? String(r[iBy]).trim() : undefined,
        syncStatus: 'synced',
        code,
        type: (r[1] === 'supplier' || r[1] === 'Chi trả nợ NCC' ? 'supplier' : 'customer') as any,
        entityId: `ent-${r[2] || ''}`,
        entityCode: String(r[2] || ''),
        entityName: String(r[3] || ''),
        date: String(r[4] || new Date().toISOString().slice(0, 10)),
        amount: Number(r[5]) || 0,
        paymentMethod: (r[6] || 'cash') as any,
        notes: String(r[7] || ''),
        createdAt: String(r[4] || new Date().toISOString().slice(0, 10)) + 'T08:00:00.000Z',
      });
    }
  }

  // 11. Synthesize final AppData
  let metaDeletedOrders: any[] = [];
  if (metaObj['deletedOrdersJson']) {
    try {
      const parsedDel = JSON.parse(metaObj['deletedOrdersJson']);
      if (Array.isArray(parsedDel)) metaDeletedOrders = parsedDel;
    } catch {
      // ignore
    }
  }

  let finalResult: AppData;

  if (parsedFromJson) {
    finalResult = parsedFromJson;
    const combinedDeleted = mergeDeletedOrders(finalResult.deletedOrders || [], metaDeletedOrders);
    finalResult.deletedOrders = combinedDeleted;

    // Multi-user delta sync rule: LIVE sheet tab rows are the authoritative source when present,
    // because record-level upserts/deletes modify individual tab rows directly without rewriting
    // stale serializedBackup_* chunks!
    const hasDeltaColumns = (rows: string[][]) =>
      rows.length > 0 && rows[0].some((h) => String(h || '').trim().toLowerCase() === 'clientid');

    const preferLiveOrders = hasDeltaColumns(orderRows) || parsedSheetOrders.length > 0;
    if (preferLiveOrders && (hasDeltaColumns(orderRows) || orderRows.length > 1)) {
      finalResult.orders = deduplicateOrders(
        ensureOrdersHaveRootCode(filterDeletedOrders(parsedSheetOrders, combinedDeleted), combinedDeleted),
        combinedDeleted
      );
    } else if (Array.isArray(finalResult.orders)) {
      finalResult.orders = deduplicateOrders(
        ensureOrdersHaveRootCode(filterDeletedOrders(finalResult.orders, combinedDeleted), combinedDeleted),
        combinedDeleted
      );
    }

    if (hasDeltaColumns(purchaseRows) || purchaseRows.length > 1) {
      finalResult.purchases = parsedSheetPurchases;
    }
    if (hasDeltaColumns(customerRows) || customerRows.length > 1) {
      finalResult.customers = parsedSheetCustomers;
    }
    if (hasDeltaColumns(supplierRows) || supplierRows.length > 1) {
      finalResult.suppliers = parsedSheetSuppliers;
    }
    if (hasDeltaColumns(productRows) || productRows.length > 1) {
      finalResult.products = parsedSheetProducts;
    }
    if (hasDeltaColumns(debtRows) || debtRows.length > 1) {
      finalResult.debtPayments = parsedSheetDebts;
    }
  } else {
    // Reconstruct full AppData entirely from sheet tabs
    const filteredOrders = filterDeletedOrders(parsedSheetOrders, metaDeletedOrders);
    finalResult = {
      databaseId: metaObj.databaseId || targetId,
      databaseName: metaObj.databaseName || metaObj.companyName || 'CSDL Google Sheets',
      settings: {
        ...DEFAULT_SETTINGS,
        companyName: metaObj.companyName || DEFAULT_SETTINGS.companyName,
        taxCode: metaObj.taxCode || '',
        address: metaObj.address || '',
        orderCodeRules: DEFAULT_ORDER_CODE_RULES,
        defaultOrderCodeRuleId: 'rule-dh',
      },
      customers: parsedSheetCustomers,
      suppliers: parsedSheetSuppliers,
      products: parsedSheetProducts,
      orders: deduplicateOrders(ensureOrdersHaveRootCode(filteredOrders, metaDeletedOrders), metaDeletedOrders),
      deletedOrders: metaDeletedOrders,
      purchases: parsedSheetPurchases,
      debtPayments: parsedSheetDebts,
      users: [createDefaultOfficialAdminUser()],
      isDemo: false,
      spreadsheetId: targetId,
      syncSource: 'google_drive',
      lastSyncedAt: metaObj['lastSyncedAt'] || new Date().toISOString(),
    };
  }

  finalResult.deletedOrders = mergeDeletedOrders(finalResult.deletedOrders || [], metaDeletedOrders);
  finalResult.orders = deduplicateOrders(
    ensureOrdersHaveRootCode(
      filterDeletedOrders(finalResult.orders || [], finalResult.deletedOrders),
      finalResult.deletedOrders
    ),
    finalResult.deletedOrders
  );
  finalResult.lastSyncedAt = metaObj['lastSyncedAt'] || new Date().toISOString();
  finalResult.syncSource = 'google_drive';
  finalResult.spreadsheetId = targetId;
  return finalResult;
}
