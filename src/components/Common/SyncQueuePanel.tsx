import React, { useState } from 'react';
import {
  Cloud,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  X,
  Trash2,
  Clock,
  ChevronRight,
} from 'lucide-react';
import { SyncQueueOperation } from '../../types';
import { SyncQueueSnapshot } from '../../services/syncEngine';

interface SyncQueuePanelProps {
  snapshot: SyncQueueSnapshot;
  isDemo?: boolean;
  onRetryAll: () => void;
  onDismissOp: (opId: string) => void;
}

const ENTITY_LABELS: Record<string, string> = {
  order: 'Đơn hàng',
  purchase: 'Phiếu nhập',
  customer: 'Khách hàng',
  supplier: 'Nhà cung cấp',
  product: 'Sản phẩm',
  debtPayment: 'Phiếu thu/chi',
};

const ACTION_LABELS: Record<string, string> = {
  create: 'Tạo mới',
  update: 'Cập nhật',
  delete: 'Xóa',
};

const TRANSIENT_PAUSE_RE =
  /giới hạn|tạm giãn nhịp|đang bận|đang chờ kết nối|Chưa kết nối Google Drive|HTTP 429|HTTP 503|Apps Script URL/i;

function formatPendingNote(msg: string): string {
  if (/Chưa kết nối Google Drive|đang chờ kết nối|Apps Script URL/i.test(msg)) {
    return 'Đang chờ kết nối Google Drive để tự động đồng bộ tiếp...';
  }
  if (/giới hạn|tạm giãn nhịp|đang bận|HTTP 429|HTTP 503/i.test(msg)) {
    return 'Đang tạm giãn nhịp để tránh giới hạn tần suất Google Sheets (tự động gửi tiếp)...';
  }
  return msg;
}

export const SyncQueuePanel: React.FC<SyncQueuePanelProps> = ({
  snapshot,
  isDemo = false,
  onRetryAll,
  onDismissOp,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  if (isDemo) return null;

  const totalCount = snapshot.pendingCount + snapshot.syncingCount + snapshot.failedCount;
  if (totalCount === 0 && !isOpen) {
    return null;
  }

  const hasErrors = snapshot.failedCount > 0;
  const isBusy = snapshot.syncingCount > 0 || snapshot.isProcessing;

  return (
    <>
      {/* Compact floating pill indicator (only visible when queue has items) */}
      {totalCount > 0 && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className={`fixed bottom-18 md:bottom-4 right-4 z-40 flex items-center gap-2 px-3 py-2 rounded-full shadow-lg border text-xs font-semibold transition-all cursor-pointer ${
            hasErrors
              ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-500'
              : isBusy
              ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500'
              : 'bg-amber-500 hover:bg-amber-600 text-white border-amber-400'
          }`}
          title="Xem hàng đợi đồng bộ delta (Multi-user Safe)"
        >
          {hasErrors ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : isBusy ? (
            <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
          ) : (
            <Clock className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {hasErrors
              ? `Lỗi đồng bộ (${snapshot.failedCount})`
              : isBusy
              ? `Đang gửi (${totalCount})`
              : `Chờ đồng bộ (${totalCount})`}
          </span>
          <ChevronRight className="w-3.5 h-3.5 opacity-80" />
        </button>
      )}

      {/* Detailed Queue Drawer / Modal */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[82vh] flex flex-col border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Cloud className="w-5 h-5 text-sky-400" />
                <div>
                  <h3 className="font-bold text-sm">Hàng đợi đồng bộ Delta (Multi-user)</h3>
                  <p className="text-[11px] text-slate-300">
                    Gom lô thông minh · Tự động giãn nhịp tránh giới hạn Google Sheets API
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-3">
                <span className="text-amber-700 font-semibold">
                  Chờ: {snapshot.pendingCount}
                </span>
                <span className="text-blue-700 font-semibold">
                  Đang gửi: {snapshot.syncingCount}
                </span>
                <span className="text-rose-700 font-semibold">
                  Lỗi: {snapshot.failedCount}
                </span>
              </div>
              <button
                type="button"
                onClick={onRetryAll}
                disabled={isBusy || totalCount === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                <span>Thử lại ngay</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {snapshot.ops.length === 0 ? (
                <div className="py-10 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                  <p className="font-semibold text-slate-700">Tất cả bản ghi đã được đồng bộ an toàn!</p>
                </div>
              ) : (
                snapshot.ops.map((op: SyncQueueOperation) => {
                  const codeLabel =
                    op.payload?.orderCode ||
                    op.payload?.billNo ||
                    op.payload?.code ||
                    op.recordId;
                  return (
                    <div
                      key={op.opId}
                      className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                        op.status === 'failed'
                          ? 'bg-rose-50 border-rose-200'
                          : op.status === 'syncing'
                          ? 'bg-blue-50 border-blue-200'
                          : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {ENTITY_LABELS[op.entity] || op.entity}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700">
                            {ACTION_LABELS[op.action] || op.action}
                          </span>
                          <span className="font-mono text-[11px] text-slate-700 truncate max-w-44">
                            {codeLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          ID: {op.clientId.slice(0, 12)}…
                          {op.retryCount > 0 ? ` · Thử lại: ${op.retryCount} lần` : ''} ·{' '}
                          {new Date(op.updatedAt).toLocaleTimeString('vi-VN')}
                        </div>
                        {op.lastError && (() => {
                          const isCalmWait =
                            op.status === 'pending' && TRANSIENT_PAUSE_RE.test(op.lastError);
                          return (
                            <div
                              className={`text-[11px] font-medium break-words ${
                                isCalmWait ? 'text-amber-800' : 'text-rose-700'
                              }`}
                            >
                              {isCalmWait ? formatPendingNote(op.lastError) : op.lastError}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {op.status === 'syncing' && (
                          <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />
                        )}
                        {op.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => onDismissOp(op.opId)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer"
                            title="Bỏ qua thao tác lỗi này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
