import React from 'react';
import {
  Cloud,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  Smartphone,
  Clock,
  Settings,
  Lock,
} from 'lucide-react';
import { formatDate } from '../../utils/formatters';
import { InitialSheetLoadStatus, UiTheme } from '../../types';

interface ManualSyncBarProps {
  isSyncing: boolean;
  isAutoSyncing: boolean;
  autoSyncEnabled: boolean;
  lastSyncedAt?: string;
  spreadsheetId?: string;
  companyName?: string;
  taxCode?: string;
  isDemo?: boolean;
  currentDeviceName?: string;
  uiTheme?: UiTheme;
  embedded?: boolean;
  variant?: 'bar' | 'sidebar';
  tone?: 'dark' | 'light';
  collapsed?: boolean;
  isPushBlocked?: boolean;
  initialSheetLoadStatus?: InitialSheetLoadStatus;
  onManualReset: () => void;
  onManualPush: () => void;
  onManualPull: () => void;
  onManualSync2Way: () => void;
  onOpenSyncModal: () => void;
}

export const ManualSyncBar: React.FC<ManualSyncBarProps> = ({
  isSyncing,
  isAutoSyncing,
  autoSyncEnabled,
  lastSyncedAt,
  spreadsheetId,
  isDemo = false,
  currentDeviceName = 'Thiết bị này',
  uiTheme = 'classic',
  embedded = false,
  variant = 'bar',
  tone = 'light',
  collapsed = false,
  isPushBlocked = false,
  initialSheetLoadStatus = 'idle',
  onManualReset,
  onManualPush,
  onManualPull,
  onManualSync2Way,
  onOpenSyncModal,
}) => {
  // Format last synced time
  const formattedSyncTime = React.useMemo(() => {
    if (!lastSyncedAt) return 'Chưa đồng bộ';
    try {
      const date = new Date(lastSyncedAt);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));

      if (diffMinutes < 1) return 'Vừa xong';
      if (diffMinutes < 60) return `${diffMinutes} phút trước`;
      return `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} • ${formatDate(lastSyncedAt.slice(0, 10))}`;
    } catch {
      return lastSyncedAt;
    }
  }, [lastSyncedAt]);

  const isBusy = isSyncing || isAutoSyncing;
  const pushDisabled = isBusy || isPushBlocked;
  const pushBlockedHint =
    initialSheetLoadStatus === 'loading'
      ? 'Đang nạp dữ liệu từ Google Sheets — tạm khóa đẩy dữ liệu lên cho đến khi nạp xong'
      : 'Chưa nạp xong dữ liệu từ Google Sheets — hãy bấm "Nhận từ Sheets" trước khi đẩy dữ liệu lên';

  if (variant === 'sidebar') {
    const isDark = tone === 'dark';
    const isWinForms = uiTheme === 'modern_saas';
    const isMacBook = uiTheme === 'enterprise_minimal';
    const btnRadius = isWinForms ? 'rounded-[3px]' : 'rounded-lg';

    if (collapsed) {
      return (
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onManualReset}
            disabled={isBusy}
            title="Làm mới dữ liệu"
            className={`w-9 h-8 ${btnRadius} flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
              isDark
                ? 'bg-slate-800/75 hover:bg-slate-700 text-slate-200 border border-slate-700/80'
                : isMacBook
                ? 'bg-white hover:bg-[#F2F2F7] text-[#007AFF] border border-[#D1D1D6] shadow-2xs'
                : 'bg-white hover:bg-[#E5F1FB] text-[#005A9E] border border-[#ADADAD]'
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isDark ? 'text-sky-400' : isMacBook ? 'text-[#007AFF]' : 'text-[#0078D7]'
              } ${isBusy ? 'animate-spin' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={onManualPush}
            disabled={pushDisabled}
            title={isPushBlocked ? pushBlockedHint : 'Đẩy lên Sheets'}
            className={`w-9 h-8 ${btnRadius} flex items-center justify-center text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isMacBook ? 'bg-[#007AFF] hover:bg-[#0066CC]' : 'bg-[#0078D7] hover:bg-[#005A9E]'
            }`}
          >
            {isPushBlocked ? <Lock className="w-3.5 h-3.5" /> : <UploadCloud className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onManualPull}
            disabled={isBusy}
            title="Nhận từ Sheets"
            className={`w-9 h-8 ${btnRadius} flex items-center justify-center text-white transition-colors cursor-pointer disabled:opacity-50 ${
              isMacBook ? 'bg-[#248A3D] hover:bg-[#1E7533]' : 'bg-[#059669] hover:bg-[#047857]'
            }`}
          >
            <DownloadCloud className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onManualSync2Way}
            disabled={pushDisabled}
            title={isPushBlocked ? pushBlockedHint : 'Đồng bộ 2 chiều'}
            className={`w-9 h-8 ${btnRadius} flex items-center justify-center text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isMacBook ? 'bg-[#5856D6] hover:bg-[#4745C4]' : 'bg-[#6D28D9] hover:bg-[#5B21B6]'
            }`}
          >
            {isPushBlocked ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSyncModal}
            title="Cấu hình Sheets"
            className={`w-9 h-8 ${btnRadius} flex items-center justify-center transition-colors cursor-pointer ${
              isDark
                ? 'bg-slate-800/75 hover:bg-slate-700 text-slate-300 border border-slate-700/80'
                : isMacBook
                ? 'bg-white hover:bg-[#F2F2F7] text-[#1D1D1F] border border-[#D1D1D6] shadow-2xs'
                : 'bg-white hover:bg-[#E5F1FB] text-slate-700 border border-[#ADADAD]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={onManualReset}
          disabled={isBusy}
          title="Tải lại dữ liệu từ bộ nhớ, lọc mã trùng lặp và tính toán lại tồn kho & công nợ"
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 ${btnRadius} border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
            isDark
              ? 'border-slate-700/80 bg-slate-800/70 hover:bg-slate-800 text-slate-100'
              : isWinForms
              ? 'border-[#ADADAD] bg-white hover:bg-[#E5F1FB] hover:border-[#0078D7] text-[#111827]'
              : isMacBook
              ? 'border-[#D1D1D6] bg-white hover:bg-[#F2F2F7] text-[#1D1D1F] shadow-2xs'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800 shadow-2xs'
          }`}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${
              isDark
                ? 'text-sky-400'
                : isWinForms
                ? 'text-[#0078D7]'
                : isMacBook
                ? 'text-[#007AFF]'
                : 'text-blue-600'
            } ${isBusy ? 'animate-spin' : ''}`}
          />
          <span className="truncate">Làm mới dữ liệu</span>
        </button>

        <button
          type="button"
          onClick={onManualPush}
          disabled={pushDisabled}
          title={
            isPushBlocked
              ? pushBlockedHint
              : 'Đẩy ngay các đơn hàng và dữ liệu vừa tạo trên máy này lên Google Sheets'
          }
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 ${btnRadius} text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            isWinForms
              ? 'bg-[#0078D7] hover:bg-[#005A9E] border border-[#005A9E]'
              : isMacBook
              ? 'bg-[#007AFF] hover:bg-[#0066CC] shadow-2xs'
              : isDark
              ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
              : 'bg-blue-600 hover:bg-blue-700 shadow-2xs'
          }`}
        >
          {isPushBlocked ? (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <UploadCloud className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate">
            {isPushBlocked ? 'Đẩy lên Sheets (Đang khóa)' : 'Đẩy lên Sheets'}
          </span>
        </button>

        <button
          type="button"
          onClick={onManualPull}
          disabled={isBusy}
          title="Tải ngay các đơn hàng và cập nhật mới nhất từ Google Sheets về máy này"
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 ${btnRadius} text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 ${
            isWinForms
              ? 'bg-[#107C10] hover:bg-[#0B5A0B] border border-[#0B5A0B]'
              : isMacBook
              ? 'bg-[#248A3D] hover:bg-[#1E7533] shadow-2xs'
              : isDark
              ? 'bg-[#059669] hover:bg-[#047857]'
              : 'bg-emerald-600 hover:bg-emerald-700 shadow-2xs'
          }`}
        >
          <DownloadCloud className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Nhận từ Sheets</span>
        </button>

        <button
          type="button"
          onClick={onManualSync2Way}
          disabled={pushDisabled}
          title={
            isPushBlocked
              ? pushBlockedHint
              : 'Nhận dữ liệu mới nhất từ Sheets rồi gộp và đẩy dữ liệu hoàn chỉnh 2 chiều'
          }
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 ${btnRadius} text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            isWinForms
              ? 'bg-[#5C2D91] hover:bg-[#4B2378] border border-[#4B2378]'
              : isMacBook
              ? 'bg-[#5856D6] hover:bg-[#4745C4] shadow-2xs'
              : isDark
              ? 'bg-[#6D28D9] hover:bg-[#5B21B6]'
              : 'bg-purple-600 hover:bg-purple-700 shadow-2xs'
          }`}
        >
          {isPushBlocked ? (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
          )}
          <span className="truncate">
            {isPushBlocked ? 'Đồng bộ 2 chiều (Đang khóa)' : 'Đồng bộ 2 chiều'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSyncModal}
          title="Mở bảng cài đặt chi tiết Google Drive & Sheets"
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 ${btnRadius} border text-xs font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'border-slate-700/80 bg-transparent hover:bg-slate-800/80 text-slate-300'
              : isWinForms
              ? 'border-[#ADADAD] bg-white hover:bg-[#E5F1FB] hover:border-[#0078D7] text-[#111827]'
              : isMacBook
              ? 'border-[#D1D1D6] bg-white hover:bg-[#F2F2F7] text-[#1D1D1F] shadow-2xs'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs'
          }`}
        >
          <Settings
            className={`w-3.5 h-3.5 shrink-0 ${
              isDark ? 'text-slate-400' : isMacBook ? 'text-[#6E6E73]' : 'text-slate-500'
            }`}
          />
          <span className="truncate">Cấu hình Sheets</span>
        </button>
      </div>
    );
  }

  if (uiTheme === 'enterprise_minimal') {
    const wrapperClass = embedded
      ? 'pt-3.5 border-t border-[#E5E5EA] space-y-3'
      : 'bg-white rounded-xl border border-[#E5E5EA] p-4 space-y-3 max-w-full overflow-hidden shadow-2xs';

    return (
      <div className={wrapperClass}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Status Pills */}
          <div className="flex items-center gap-2 min-w-0 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#0066CC] font-medium shrink-0">
              <Cloud className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
              <span className="truncate max-w-52 sm:max-w-xs">
                {isDemo
                  ? 'Dữ liệu Demo (Thử nghiệm)'
                  : spreadsheetId
                  ? 'Google Sheets · Đã kết nối'
                  : 'Lưu cục bộ (Chưa liên kết Sheets)'}
              </span>
            </span>

            {autoSyncEnabled && !isDemo && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#248A3D] text-[11px] font-semibold border border-[#A7F3D0] shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-[#248A3D]" />
                <span>Tự động 2 chiều</span>
              </span>
            )}

            {currentDeviceName && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F5F7] text-[#6E6E73] text-[11px] font-medium border border-[#E5E5EA] shrink-0">
                <Smartphone className="w-3 h-3 text-[#6E6E73]" />
                <span>{currentDeviceName}</span>
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 text-xs text-[#6E6E73] lg:ml-1">
              <Clock className="w-3.5 h-3.5 text-[#8E8E93]" />
              <span>Cập nhật:</span>
              <span className="font-medium text-[#1D1D1F] tabular-nums">
                {isBusy ? (
                  <span className="inline-flex items-center gap-1 text-[#248A3D]">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    Đang truyền dữ liệu...
                  </span>
                ) : (
                  formattedSyncTime
                )}
              </span>
            </span>
          </div>

          {/* MacBook Form Sync Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onManualReset}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D1D1D6] bg-white hover:bg-[#F2F2F7] text-[#1D1D1F] font-medium text-xs transition-colors cursor-pointer disabled:opacity-50"
              title="Tải lại dữ liệu từ bộ nhớ, lọc mã trùng lặp và tính toán lại tồn kho & công nợ"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#007AFF] shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              onClick={onManualPush}
              disabled={pushDisabled}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#007AFF] hover:bg-[#0066CC] text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              title={
                isPushBlocked
                  ? pushBlockedHint
                  : 'Đẩy ngay các đơn hàng và dữ liệu vừa tạo trên máy này lên Google Sheets'
              }
            >
              {isPushBlocked ? (
                <Lock className="w-3.5 h-3.5 text-white shrink-0" />
              ) : (
                <UploadCloud className="w-3.5 h-3.5 text-white shrink-0" />
              )}
              <span>{isPushBlocked ? 'Đẩy lên Sheets (Đang khóa)' : 'Đẩy lên Sheets'}</span>
            </button>

            <button
              type="button"
              onClick={onManualPull}
              disabled={isBusy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#248A3D] hover:bg-[#1E7533] text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              title="Tải ngay các đơn hàng và cập nhật mới nhất từ Google Sheets về máy này"
            >
              <DownloadCloud className="w-3.5 h-3.5 text-white shrink-0" />
              <span>Nhận từ Sheets</span>
            </button>

            <button
              type="button"
              onClick={onManualSync2Way}
              disabled={pushDisabled}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5856D6] hover:bg-[#4745C4] text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              title={
                isPushBlocked
                  ? pushBlockedHint
                  : 'Nhận dữ liệu mới nhất từ Sheets rồi gộp và đẩy dữ liệu hoàn chỉnh 2 chiều'
              }
            >
              {isPushBlocked ? (
                <Lock className="w-3.5 h-3.5 text-white shrink-0" />
              ) : (
                <RefreshCw className={`w-3.5 h-3.5 text-white shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
              )}
              <span>{isPushBlocked ? 'Đồng bộ 2 chiều (Đang khóa)' : 'Đồng bộ 2 chiều'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D1D1D6] bg-white hover:bg-[#F2F2F7] text-[#1D1D1F] font-medium text-xs transition-colors cursor-pointer"
              title="Mở bảng cài đặt chi tiết Google Drive & Sheets"
            >
              <Settings className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
              <span>Cấu hình Sheets</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4 space-y-3 max-w-full overflow-hidden">
      {/* Top Status Line: Connection info & Last synced timestamp */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 text-xs text-slate-600">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200/80 text-blue-800 font-semibold shrink-0">
            <Cloud className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="truncate max-w-44 sm:max-w-xs">
              {isDemo
                ? 'Dữ liệu Demo (Thử nghiệm)'
                : spreadsheetId
                ? 'Google Sheets (Đã kết nối)'
                : 'Lưu trên máy (Chưa liên kết Sheets)'}
            </span>
          </div>

          {autoSyncEnabled && !isDemo && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200 shrink-0">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>Tự động 2 chiều</span>
            </span>
          )}

          {currentDeviceName && (
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium shrink-0">
              <Smartphone className="w-3 h-3 text-slate-500" />
              <span>{currentDeviceName}</span>
            </span>
          )}
        </div>

        {/* Sync status & Last updated time */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          <span>Cập nhật:</span>
          <span className="font-semibold text-slate-800 font-mono">
            {isBusy ? (
              <span className="text-blue-600 flex items-center gap-1">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Đang truyền dữ liệu...
              </span>
            ) : (
              formattedSyncTime
            )}
          </span>
        </div>
      </div>

      {/* Manual Action Buttons Grid: Mobile & Desktop optimized */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-2.5">
        {/* 1. Nút Cập nhật / Làm mới tại chỗ */}
        <button
          type="button"
          onClick={onManualReset}
          disabled={isBusy}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 text-slate-800 font-bold text-xs transition-all cursor-pointer shadow-2xs disabled:opacity-50"
          title="Tải lại dữ liệu từ bộ nhớ, lọc mã trùng lặp và tính toán lại tồn kho & công nợ"
        >
          <RefreshCw className={`w-4 h-4 text-blue-600 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
          <span className="truncate">Làm mới dữ liệu</span>
        </button>

        {/* 2. Nút Đẩy dữ liệu lên Google Sheets (Push) */}
        <button
          type="button"
          onClick={onManualPush}
          disabled={pushDisabled}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-98 text-white font-bold text-xs transition-all cursor-pointer shadow-sm shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          title={
            isPushBlocked
              ? pushBlockedHint
              : 'Đẩy ngay các đơn hàng và dữ liệu vừa tạo trên máy này lên Google Sheets để các máy khác cùng thấy'
          }
        >
          {isPushBlocked ? (
            <Lock className="w-4 h-4 text-white shrink-0" />
          ) : (
            <UploadCloud className="w-4 h-4 text-white shrink-0" />
          )}
          <span className="truncate">{isPushBlocked ? 'Đẩy lên Sheets (Khóa)' : 'Đẩy lên Sheets'}</span>
        </button>

        {/* 3. Nút Nhận dữ liệu từ Google Sheets (Pull) */}
        <button
          type="button"
          onClick={onManualPull}
          disabled={isBusy}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-98 text-white font-bold text-xs transition-all cursor-pointer shadow-sm shadow-emerald-500/20 disabled:opacity-50"
          title="Tải ngay các đơn hàng và cập nhật mới nhất từ Google Sheets (do Admin hoặc máy khác tạo) về máy này"
        >
          <DownloadCloud className="w-4 h-4 text-white shrink-0" />
          <span className="truncate">Nhận từ Sheets</span>
        </button>

        {/* 4. Nút Đồng bộ 2 chiều (Sync 2 chiều) */}
        <button
          type="button"
          onClick={onManualSync2Way}
          disabled={pushDisabled}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-700 hover:from-purple-700 hover:to-indigo-800 active:scale-98 text-white font-bold text-xs transition-all cursor-pointer shadow-sm shadow-purple-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          title={
            isPushBlocked
              ? pushBlockedHint
              : 'Nhận dữ liệu mới nhất từ Sheets rồi gộp và đẩy dữ liệu hoàn chỉnh 2 chiều'
          }
        >
          {isPushBlocked ? (
            <Lock className="w-4 h-4 text-white shrink-0" />
          ) : (
            <RefreshCw className={`w-4 h-4 text-white shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
          )}
          <span className="truncate">{isPushBlocked ? 'Đồng bộ 2 chiều (Khóa)' : 'Đồng bộ 2 chiều'}</span>
        </button>

        {/* 5. Nút Cấu hình Google Sheets (Desktop & Mobile) */}
        <button
          type="button"
          onClick={onOpenSyncModal}
          className="col-span-2 sm:col-span-4 lg:col-span-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-all cursor-pointer shadow-2xs"
          title="Mở bảng cài đặt chi tiết Google Drive & Sheets (chọn file CSDL, kiểm tra mã số thuế...)"
        >
          <Settings className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="truncate">Cấu hình Sheets</span>
        </button>
      </div>
    </div>
  );
};
