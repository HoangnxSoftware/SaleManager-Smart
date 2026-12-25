import React, { useState } from 'react';
import { AppUser, AppSettings, InitialSheetLoadStatus, UiTheme } from '../../types';
import {
  ShoppingCart,
  Package,
  Boxes,
  Wallet,
  BarChart3,
  Users,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Cloud,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronRight,
  Contact,
} from 'lucide-react';
import { ManualSyncBar } from '../Common/ManualSyncBar';

export type MainTab =
  | 'sales'
  | 'inventory'
  | 'partners'
  | 'products'
  | 'debts'
  | 'reports'
  | 'users'
  | 'settings';

export const TAB_LABELS: Record<MainTab, string> = {
  sales: 'Bán hàng (Đầu ra)',
  inventory: 'Nhập hàng (Đầu vào)',
  partners: 'Danh mục Khách hàng/NCC',
  products: 'Danh mục sản phẩm',
  debts: 'Công nợ',
  reports: 'Báo cáo & Phân tích',
  users: 'Phân quyền & Người dùng',
  settings: 'Cài đặt & Drive/Sheets',
};

interface SidebarProps {
  currentTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  currentUser: AppUser;
  ordersCount: number;
  purchasesCount: number;
  settings?: AppSettings;
  uiTheme?: UiTheme;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  // Google Sheets sync controls in sidebar
  isSyncing?: boolean;
  isAutoSyncing?: boolean;
  autoSyncEnabled?: boolean;
  lastSyncedAt?: string;
  spreadsheetId?: string;
  isDemo?: boolean;
  currentDeviceName?: string;
  isPushBlocked?: boolean;
  initialSheetLoadStatus?: InitialSheetLoadStatus;
  onManualReset?: () => void;
  onManualPush?: () => void;
  onManualPull?: () => void;
  onManualSync2Way?: () => void;
  onOpenSyncModal?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  currentUser,
  ordersCount,
  purchasesCount,
  settings,
  uiTheme = 'classic',
  isCollapsed = false,
  onToggleCollapse,
  isSyncing = false,
  isAutoSyncing = false,
  autoSyncEnabled = true,
  lastSyncedAt,
  spreadsheetId,
  isDemo = false,
  currentDeviceName = 'Thiết bị này',
  isPushBlocked = false,
  initialSheetLoadStatus = 'idle',
  onManualReset = () => {},
  onManualPush = () => {},
  onManualPull = () => {},
  onManualSync2Way = () => {},
  onOpenSyncModal = () => {},
}) => {
  // Default collapsed: only reveal Google Sheets action buttons when user checks/clicks the card
  const [isSheetsActionsOpen, setIsSheetsActionsOpen] = useState(false);

  const navItems = [
    {
      id: 'sales' as MainTab,
      label: 'Bán hàng (Đầu ra)',
      sublabel: 'Tạo đơn & Quản lý đơn hàng',
      icon: ShoppingCart,
      badge: ordersCount > 0 ? ordersCount : undefined,
      allowed: true,
    },
    {
      id: 'inventory' as MainTab,
      label: 'Nhập hàng (Đầu vào)',
      sublabel: 'Phiếu nhập & Chi tiết nhập',
      icon: Package,
      badge: purchasesCount > 0 ? purchasesCount : undefined,
      allowed: currentUser.role !== 'salesperson',
    },
    {
      id: 'partners' as MainTab,
      label: 'Danh mục Khách hàng/NCC',
      sublabel: 'Khách hàng & Đơn vị cung cấp',
      icon: Contact,
      allowed: true,
    },
    {
      id: 'products' as MainTab,
      label: 'Danh mục sản phẩm',
      sublabel: 'Hàng hóa, ĐVT, Tỷ suất LN',
      icon: Boxes,
      allowed: true,
    },
    {
      id: 'debts' as MainTab,
      label: 'Công nợ',
      sublabel: 'Khách hàng & Nhà cung cấp',
      icon: Wallet,
      allowed: currentUser.role !== 'salesperson',
    },
    {
      id: 'reports' as MainTab,
      label: 'Báo cáo',
      sublabel: 'Xuất nhập kho & Lợi nhuận FIFO',
      icon: BarChart3,
      allowed: currentUser.role !== 'salesperson',
    },
    {
      id: 'users' as MainTab,
      label: 'Phân quyền & Người dùng',
      sublabel: 'Admin, Quản lý, Bán hàng',
      icon: Users,
      allowed: currentUser.role === 'admin',
    },
    {
      id: 'settings' as MainTab,
      label: 'Cài đặt & Drive/Sheets',
      sublabel: 'Giao diện, Số thập phân & Sao lưu',
      icon: Settings,
      allowed: currentUser.role === 'admin' || currentUser.role === 'manager',
    },
  ];

  // Theme 3: MacBook Form (macOS Frosted Finder Sidebar + Traffic Lights + System Blue #007AFF)
  if (uiTheme === 'enterprise_minimal') {
    return (
      <aside
        className={`hidden md:flex flex-col shrink-0 self-start bg-[#ECECEF]/95 backdrop-blur-xl text-[#1D1D1F] border-r border-[#D1D1D6] transition-all duration-200 select-none md:sticky md:top-0 md:h-screen ${
          isCollapsed ? 'w-[72px]' : 'w-[254px]'
        }`}
      >
        {/* macOS Traffic Light Window Controls + Brand Block */}
        <div className="px-3.5 pt-3 pb-3 border-b border-[#D8D8DD] space-y-2.5">
          <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-3 h-3 rounded-full bg-[#FF5F56] border border-[#E0443E]" />
              <span className="w-3 h-3 rounded-full bg-[#FFBD2E] border border-[#DEA123]" />
              <span className="w-3 h-3 rounded-full bg-[#27C93F] border border-[#1AAB29]" />
            </div>

            {onToggleCollapse && !isCollapsed && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="p-1 rounded-md text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                title="Thu gọn thanh điều hướng"
                aria-label="Thu gọn sidebar"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {!isCollapsed ? (
            <div className="min-w-0">
              <div className="text-[14.5px] font-bold text-[#1D1D1F] tracking-tight truncate">
                SaleManager
              </div>
              {settings?.companyName && (
                <div
                  className="text-[11px] text-[#6E6E73] truncate mt-0.5 leading-snug"
                  title={settings.companyName}
                >
                  {settings.companyName}
                </div>
              )}
              {settings?.taxCode && (
                <div className="text-[10.5px] text-[#8E8E93] font-mono truncate mt-0.5">
                  MST: {settings.taxCode}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <span className="text-xs font-black text-[#007AFF] tracking-tight">SM</span>
              {onToggleCollapse && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  className="p-1 rounded-md text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 transition-colors cursor-pointer"
                  title="Mở rộng thanh điều hướng"
                  aria-label="Mở rộng sidebar"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* macOS Finder-Style Sidebar Navigation */}
        <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto min-h-0">
          {navItems.map((item) => {
            if (!item.allowed) return null;
            const isActive = currentTab === item.id;
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={isCollapsed ? item.label : undefined}
                className={`w-full flex items-center rounded-lg transition-colors cursor-pointer relative ${
                  isCollapsed ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2 text-left'
                } ${
                  isActive
                    ? 'bg-[#007AFF] text-white font-semibold shadow-2xs'
                    : 'text-[#1D1D1F]/90 hover:bg-black/[0.06] font-medium'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-[#007AFF]'
                    }`}
                  />
                  {!isCollapsed && (
                    <span className="text-[13px] leading-snug truncate whitespace-nowrap">
                      {item.label}
                    </span>
                  )}
                </div>

                {item.badge !== undefined && !isCollapsed && (
                  <span
                    className={`text-[11px] tabular-nums shrink-0 ml-2 px-1.5 py-0.5 rounded-md ${
                      isActive
                        ? 'bg-white/25 text-white font-semibold'
                        : 'bg-black/[0.06] text-[#6E6E73] font-medium'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          {/* Checkable Card: Nút chức năng Google Sheets (bên dưới Cài đặt & Drive/Sheets) */}
          <div className="pt-2 mt-2 border-t border-[#D8D8DD]">
            <div
              className={`rounded-[10px] border transition-colors ${
                isSheetsActionsOpen
                  ? 'bg-white/95 border-[#007AFF]/45 shadow-2xs'
                  : 'bg-white/60 border-[#D1D1D6] hover:bg-white/90'
              }`}
            >
              <button
                type="button"
                onClick={() => setIsSheetsActionsOpen((prev) => !prev)}
                aria-expanded={isSheetsActionsOpen}
                title="Tích chọn để hiển thị / ẩn các nút chức năng Google Sheets"
                className={`w-full flex items-center cursor-pointer transition-colors ${
                  isCollapsed ? 'justify-center p-2.5 relative' : 'justify-between px-2.5 py-2 text-left'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2'}`}>
                  {isSheetsActionsOpen ? (
                    <CheckSquare className="w-4 h-4 text-[#007AFF] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-[#8E8E93] shrink-0" />
                  )}
                  {!isCollapsed && (
                    <span className="text-[12.5px] font-semibold text-[#1D1D1F] leading-snug truncate">
                      Nút chức năng Google Sheets
                    </span>
                  )}
                </div>
                {!isCollapsed && (
                  isSheetsActionsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#007AFF] shrink-0 ml-1" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#8E8E93] shrink-0 ml-1" />
                  )
                )}
              </button>

              {isSheetsActionsOpen && (
                <div className={`${isCollapsed ? 'px-1 pb-2' : 'px-2 pb-2 pt-1.5 border-t border-[#E5E5EA]'}`}>
                  <ManualSyncBar
                    variant="sidebar"
                    tone="light"
                    collapsed={isCollapsed}
                    isSyncing={isSyncing}
                    isAutoSyncing={isAutoSyncing}
                    autoSyncEnabled={autoSyncEnabled}
                    lastSyncedAt={lastSyncedAt}
                    spreadsheetId={spreadsheetId}
                    isDemo={isDemo}
                    currentDeviceName={currentDeviceName}
                    uiTheme={uiTheme}
                    isPushBlocked={isPushBlocked}
                    initialSheetLoadStatus={initialSheetLoadStatus}
                    onManualReset={onManualReset}
                    onManualPush={onManualPush}
                    onManualPull={onManualPull}
                    onManualSync2Way={onManualSync2Way}
                    onOpenSyncModal={onOpenSyncModal}
                  />
                </div>
              )}
            </div>
          </div>
        </nav>
      </aside>
    );
  }

  // Theme 2: Windown Form (Desktop Explorer Panel + Windows Blue #0078D7 Selection)
  if (uiTheme === 'modern_saas') {
    return (
      <aside
        className={`hidden md:flex flex-col shrink-0 self-start bg-[#F4F6F9] text-slate-800 border-r border-[#C5C8CE] transition-all duration-200 select-none md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] ${
          isCollapsed ? 'w-[64px]' : 'w-[254px]'
        }`}
      >
        {/* Top Control Row with Collapse Toggle */}
        <div
          className={`flex items-center bg-[#E6ECF5] border-b border-[#C5C8CE] h-10 px-2.5 ${
            isCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isCollapsed && (
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#1F2937] px-1 whitespace-nowrap">
              Danh mục chức năng
            </span>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-1 rounded-[3px] text-slate-600 hover:text-[#004C8A] hover:bg-[#CCE4F7] border border-transparent hover:border-[#0078D7]/40 transition-colors cursor-pointer shrink-0"
              title={isCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              aria-label={isCollapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
            >
              {isCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* WinForms Explorer Navigation Links */}
        <nav className="flex-1 p-2 space-y-1 overflow-y-auto min-h-0">
          {navItems.map((item) => {
            if (!item.allowed) return null;
            const isActive = currentTab === item.id;
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={isCollapsed ? `${item.label} — ${item.sublabel}` : undefined}
                className={`w-full flex items-center rounded-[3px] transition-colors cursor-pointer relative ${
                  isCollapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-2 text-left'
                } ${
                  isActive
                    ? 'bg-[#CCE4F7] border border-[#0078D7] text-[#003E73] font-bold'
                    : 'text-[#1E293B] border border-transparent hover:bg-[#E5F1FB] hover:border-[#B3D7F2] font-medium'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                  <div
                    className={`p-1 rounded-[2px] shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[#0078D7] text-white'
                        : 'bg-white text-[#005A9E] border border-[#D1D5DB]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  {!isCollapsed && (
                    <div className="min-w-0">
                      <div className="text-[12.5px] leading-snug truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-[10.5px] truncate ${
                          isActive ? 'text-[#005A9E]' : 'text-slate-500'
                        }`}
                      >
                        {item.sublabel}
                      </div>
                    </div>
                  )}
                </div>

                {item.badge !== undefined && !isCollapsed && (
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded-[2px] font-bold tabular-nums shrink-0 ml-2 ${
                      isActive
                        ? 'bg-[#0078D7] text-white'
                        : 'bg-white text-slate-700 border border-[#C5C8CE]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}

                {item.badge !== undefined && isCollapsed && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#0078D7] ring-2 ring-[#F4F6F9]" />
                )}
              </button>
            );
          })}

          {/* Checkable Card: Nút chức năng Google Sheets (bên dưới Cài đặt & Drive/Sheets) */}
          <div className="pt-2 mt-2 border-t border-[#C5C8CE]">
            <div
              className={`rounded-[3px] border transition-colors ${
                isSheetsActionsOpen
                  ? 'bg-white border-[#0078D7]'
                  : 'bg-[#EAEEF5] border-[#C5C8CE] hover:bg-[#E5F1FB] hover:border-[#0078D7]'
              }`}
            >
              <button
                type="button"
                onClick={() => setIsSheetsActionsOpen((prev) => !prev)}
                aria-expanded={isSheetsActionsOpen}
                title="Tích chọn để hiển thị / ẩn các nút chức năng Google Sheets"
                className={`w-full flex items-center cursor-pointer ${
                  isCollapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-2 text-left'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2'}`}>
                  {isSheetsActionsOpen ? (
                    <CheckSquare className="w-4 h-4 text-[#0078D7] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  {!isCollapsed && (
                    <span className="text-[12px] font-bold text-[#1E293B] truncate">
                      Nút chức năng Google Sheets
                    </span>
                  )}
                </div>
                {!isCollapsed && (
                  isSheetsActionsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#0078D7] shrink-0 ml-1" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0 ml-1" />
                  )
                )}
              </button>

              {isSheetsActionsOpen && (
                <div className={`${isCollapsed ? 'px-1 pb-2' : 'p-2 border-t border-[#C5C8CE] bg-[#F8FAFC]'}`}>
                  <ManualSyncBar
                    variant="sidebar"
                    tone="light"
                    collapsed={isCollapsed}
                    isSyncing={isSyncing}
                    isAutoSyncing={isAutoSyncing}
                    autoSyncEnabled={autoSyncEnabled}
                    lastSyncedAt={lastSyncedAt}
                    spreadsheetId={spreadsheetId}
                    isDemo={isDemo}
                    currentDeviceName={currentDeviceName}
                    uiTheme={uiTheme}
                    isPushBlocked={isPushBlocked}
                    initialSheetLoadStatus={initialSheetLoadStatus}
                    onManualReset={onManualReset}
                    onManualPush={onManualPush}
                    onManualPull={onManualPull}
                    onManualSync2Way={onManualSync2Way}
                    onOpenSyncModal={onOpenSyncModal}
                  />
                </div>
              )}
            </div>
          </div>
        </nav>
      </aside>
    );
  }

  // Theme 1: Classic Theme (Giao diện 1 - Cổ điển Xanh dương)
  return (
    <aside
      className={`hidden md:flex flex-col shrink-0 self-start py-3 sm:py-6 md:sticky md:top-16 md:h-[calc(100vh-4rem)] transition-all duration-200 select-none ${
        isCollapsed ? 'w-[72px]' : 'w-[254px]'
      }`}
    >
      <div className="flex flex-col flex-1 min-h-0 bg-white/95 rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Top Header: Danh mục chức năng + Collapse Button */}
        <div
          className={`flex items-center bg-blue-50/75 border-b border-slate-200/90 h-11 px-3 shrink-0 ${
            isCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isCollapsed && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900 whitespace-nowrap">
              Danh mục chức năng
            </span>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-1.5 rounded-lg text-blue-700 hover:text-blue-900 hover:bg-blue-100/80 transition-colors cursor-pointer shrink-0"
              title={isCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              aria-label={isCollapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
            >
              {isCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-2 space-y-1.5 overflow-y-auto min-h-0">
          {navItems.map((item) => {
            if (!item.allowed) return null;
            const isActive = currentTab === item.id;
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={isCollapsed ? `${item.label} — ${item.sublabel}` : undefined}
                className={`w-full flex items-center rounded-xl transition-all cursor-pointer relative ${
                  isCollapsed ? 'justify-center p-2.5' : 'justify-between p-2.5 text-left'
                } ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20 font-bold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  {!isCollapsed && (
                    <div className="min-w-0">
                      <div className="text-xs sm:text-[13px] tracking-tight leading-snug truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-[10.5px] truncate ${
                          isActive ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {item.sublabel}
                      </div>
                    </div>
                  )}
                </div>

                {item.badge !== undefined && !isCollapsed && (
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ml-1 tabular-nums ${
                      isActive
                        ? 'bg-white text-blue-700'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}

                {item.badge !== undefined && isCollapsed && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white" />
                )}
              </button>
            );
          })}

          {/* Checkable Card: Nút chức năng Google Sheets (bên dưới Cài đặt & Drive/Sheets) */}
          <div className="pt-2 mt-2 border-t border-slate-200/80">
            <div
              className={`rounded-xl border transition-all ${
                isSheetsActionsOpen
                  ? 'bg-blue-50/35 border-blue-300 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200 hover:border-blue-300 hover:bg-white'
              }`}
            >
              <button
                type="button"
                onClick={() => setIsSheetsActionsOpen((prev) => !prev)}
                aria-expanded={isSheetsActionsOpen}
                className={`w-full flex items-center cursor-pointer ${
                  isCollapsed ? 'justify-center p-2.5' : 'justify-between p-2.5 text-left'
                }`}
                title="Tích chọn để hiển thị / ẩn các nút chức năng Google Sheets"
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-2'}`}>
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      isSheetsActionsOpen ? 'bg-blue-100 text-blue-600' : 'bg-white text-slate-500 border border-slate-200'
                    }`}
                  >
                    {isSheetsActionsOpen ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </div>
                  {!isCollapsed && (
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">
                        Nút chức năng Google Sheets
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate flex items-center gap-1">
                        <Cloud className="w-3 h-3 shrink-0" />
                        <span>{isSheetsActionsOpen ? 'Đang hiện các nút' : 'Tích vào để hiện nút'}</span>
                      </div>
                    </div>
                  )}
                </div>
                {!isCollapsed && (
                  isSheetsActionsOpen ? (
                    <ChevronDown className="w-4 h-4 text-blue-600 shrink-0 ml-1" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                  )
                )}
              </button>

              {isSheetsActionsOpen && (
                <div className={isCollapsed ? 'px-1 pb-2' : 'px-2.5 pb-2.5 pt-2 border-t border-slate-200/80 bg-white'}>
                  <ManualSyncBar
                    variant="sidebar"
                    tone="light"
                    collapsed={isCollapsed}
                    isSyncing={isSyncing}
                    isAutoSyncing={isAutoSyncing}
                    autoSyncEnabled={autoSyncEnabled}
                    lastSyncedAt={lastSyncedAt}
                    spreadsheetId={spreadsheetId}
                    isDemo={isDemo}
                    currentDeviceName={currentDeviceName}
                    uiTheme={uiTheme}
                    isPushBlocked={isPushBlocked}
                    initialSheetLoadStatus={initialSheetLoadStatus}
                    onManualReset={onManualReset}
                    onManualPush={onManualPush}
                    onManualPull={onManualPull}
                    onManualSync2Way={onManualSync2Way}
                    onOpenSyncModal={onOpenSyncModal}
                  />
                </div>
              )}
            </div>
          </div>
        </nav>
      </div>
    </aside>
  );
};
