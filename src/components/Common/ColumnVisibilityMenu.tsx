import React, { useState, useEffect, useRef } from 'react';
import { Columns3, CheckSquare, Square, RotateCcw, ChevronDown } from 'lucide-react';

export interface ColumnOption {
  key: string;
  label: string;
  required?: boolean;
}

interface ColumnVisibilityMenuProps {
  columns: ColumnOption[];
  visibleKeys: Set<string>;
  onToggleColumn: (key: string) => void;
  onShowAll: () => void;
  onResetDefault?: () => void;
  isEnterprise?: boolean;
  align?: 'left' | 'right';
}

export const ColumnVisibilityMenu: React.FC<ColumnVisibilityMenuProps> = ({
  columns,
  visibleKeys,
  onToggleColumn,
  onShowAll,
  onResetDefault,
  isEnterprise = false,
  align = 'right',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const visibleCount = columns.filter((c) => c.required || visibleKeys.has(c.key)).length;
  const allVisible = visibleCount === columns.length;

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
          isEnterprise
            ? isOpen
              ? 'rounded-lg bg-[#E5F1FF] border-[#007AFF] text-[#0066CC]'
              : 'rounded-lg bg-white hover:bg-[#F2F2F7] border-[#D1D1D6] text-[#1D1D1F] shadow-2xs'
            : isOpen
            ? 'rounded-xl bg-blue-50 border-blue-400 text-blue-800 shadow-xs'
            : 'rounded-xl bg-white hover:bg-slate-50 border-slate-300 text-slate-700 shadow-2xs'
        }`}
        title="Tích chọn các cột muốn hiển thị trong bảng"
        aria-expanded={isOpen}
      >
        <Columns3 className={`w-3.5 h-3.5 ${isEnterprise ? 'text-[#007AFF]' : 'text-blue-600'}`} />
        <span>Hiển thị cột ({visibleCount}/{columns.length})</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 w-72 sm:w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden`}
        >
          <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">Tích chọn cột hiển thị</span>
            <div className="flex items-center gap-2">
              {!allVisible && (
                <button
                  type="button"
                  onClick={onShowAll}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                >
                  Hiện tất cả
                </button>
              )}
              {onResetDefault && (
                <button
                  type="button"
                  onClick={onResetDefault}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Khôi phục hiển thị toàn bộ cột mặc định"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Mặc định</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5 table-scrollbar">
            {columns.map((col) => {
              const checked = col.required || visibleKeys.has(col.key);
              return (
                <button
                  key={col.key}
                  type="button"
                  disabled={col.required}
                  onClick={() => !col.required && onToggleColumn(col.key)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                    col.required
                      ? 'text-slate-400 cursor-not-allowed bg-slate-50/50'
                      : checked
                      ? 'text-slate-800 hover:bg-blue-50/60 font-medium cursor-pointer'
                      : 'text-slate-500 hover:bg-slate-100 cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {checked ? (
                      <CheckSquare className={`w-4 h-4 shrink-0 ${col.required ? 'text-slate-300' : 'text-blue-600'}`} />
                    ) : (
                      <Square className="w-4 h-4 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">{col.label}</span>
                  </span>
                  {col.required && (
                    <span className="text-[10px] text-slate-400 shrink-0">Cố định</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
