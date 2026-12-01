import React from 'react';
import { ClipboardList, FileSpreadsheet, PlusCircle } from 'lucide-react';
import { UserRole } from '../types/harvest';
import { AppTab } from './HeaderBar';

interface MobileBottomNavProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  effectiveRole: UserRole;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onTabChange,
  effectiveRole,
}) => {
  const canInput =
    effectiveRole === 'pengawas' ||
    effectiveRole === 'mandor' ||
    effectiveRole === 'admin';
  const canReportStaff = effectiveRole === 'staff';
  const canAdmin = effectiveRole === 'admin';

  const colCount = canAdmin
    ? 'grid-cols-3'
    : canInput || canReportStaff
      ? 'grid-cols-2'
      : 'grid-cols-1';

  return (
    <nav
      aria-label="Navigasi Utama Mobile"
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t-2 border-slate-900 bg-white grid ${colCount}`}
    >
      <button
        type="button"
        onClick={() => onTabChange('dashboard')}
        className={`flex flex-col items-center justify-center gap-0.5 text-xs font-extrabold cursor-pointer transition-colors duration-150 ${
          activeTab === 'dashboard'
            ? 'bg-emerald-950 text-white'
            : 'text-slate-700 hover:bg-slate-100'
        }`}
      >
        <ClipboardList className="h-5 w-5" />
        <span>Dashboard</span>
      </button>

      {canInput && (
        <button
          type="button"
          onClick={() => onTabChange('input')}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-extrabold cursor-pointer transition-colors duration-150 ${
            activeTab === 'input'
              ? 'bg-emerald-950 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <PlusCircle className="h-5 w-5" />
          <span>Input Tebang</span>
        </button>
      )}

      {canReportStaff && (
        <button
          type="button"
          onClick={() => onTabChange('report')}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-extrabold cursor-pointer transition-colors duration-150 ${
            activeTab === 'report'
              ? 'bg-emerald-950 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileSpreadsheet className="h-5 w-5" />
          <span>Laporan CSV</span>
        </button>
      )}

      {canAdmin && (
        <button
          type="button"
          onClick={() => onTabChange('admin')}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-extrabold cursor-pointer transition-colors duration-150 ${
            activeTab === 'admin'
              ? 'bg-emerald-950 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileSpreadsheet className="h-5 w-5" />
          <span>Admin &amp; CSV</span>
        </button>
      )}
    </nav>
  );
};
