import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  CloudUpload,
  KeyRound,
  LogOut,
  Shield,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { UserRole } from '../types/harvest';
import { PWAInstallButton } from './PWAInstallButton';
import { SitebuLogo } from './SitebuLogo';

export type AppTab = 'dashboard' | 'input' | 'report' | 'admin';

interface HeaderBarProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  effectiveRole: UserRole;
  isOnline: boolean;
  pendingCount: number;
  userName: string;
  canChangePin: boolean;
  onOpenChangePin: () => void;
  onSignOut: () => void;
  isSimulatingRole?: boolean;
  onExitSimulation?: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onTabChange,
  effectiveRole,
  isOnline,
  pendingCount,
  userName,
  canChangePin,
  onOpenChangePin,
  onSignOut,
  isSimulatingRole = false,
  onExitSimulation,
}) => {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!canChangePin) {
      setProfileMenuOpen(false);
    }
  }, [canChangePin]);

  const canInput =
    effectiveRole === 'pengawas' ||
    effectiveRole === 'mandor' ||
    effectiveRole === 'admin';
  const canReportStaff = effectiveRole === 'staff';
  const canAdmin = effectiveRole === 'admin';

  return (
    <header className="sticky top-0 z-30 border-b-2 border-slate-900 bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Zona 1: Logo + Nama Aplikasi */}
        <button
          type="button"
          onClick={() => onTabChange('dashboard')}
          className="flex items-center gap-2.5 sm:gap-3 text-left min-w-0 cursor-pointer"
        >
          <SitebuLogo className="h-8 sm:h-10 w-auto shrink-0" />
          <span
            className="hidden sm:inline-block h-7 w-0.5 bg-slate-300 shrink-0"
            aria-hidden="true"
          />
          <span className="text-[11px] sm:text-sm lg:text-base font-extrabold tracking-tight text-slate-950 leading-[1.15] max-w-[115px] sm:max-w-[200px] lg:max-w-none">
            Sistem Informasi Tebang Tebu
          </span>
        </button>

        {/* Zona 2: Navigasi desktop satu baris */}
        <nav className="hidden md:flex items-center gap-6">
          <button
            type="button"
            onClick={() => onTabChange('dashboard')}
            className={`min-h-[44px] px-1 text-sm font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'dashboard'
                ? 'border-emerald-700 text-emerald-900'
                : 'border-transparent text-slate-600 hover:text-slate-950'
            }`}
          >
            Dashboard
          </button>

          {canInput && (
            <button
              type="button"
              onClick={() => onTabChange('input')}
              className={`min-h-[44px] px-1 text-sm font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'input'
                  ? 'border-emerald-700 text-emerald-900'
                  : 'border-transparent text-slate-600 hover:text-slate-950'
            }`}
            >
              Input Tebang
            </button>
          )}

          {canReportStaff && (
            <button
              type="button"
              onClick={() => onTabChange('report')}
              className={`min-h-[44px] px-1 text-sm font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'report'
                  ? 'border-emerald-700 text-emerald-900'
                  : 'border-transparent text-slate-600 hover:text-slate-950'
              }`}
            >
              Laporan CSV
            </button>
          )}

          {canAdmin && (
            <button
              type="button"
              onClick={() => onTabChange('admin')}
              className={`min-h-[44px] px-1 text-sm font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'admin'
                  ? 'border-emerald-700 text-emerald-900'
                  : 'border-transparent text-slate-600 hover:text-slate-950'
              }`}
            >
              Kelola &amp; CSV
            </button>
          )}
        </nav>

        {/* Zona 3: Menu Profil + Tombol Keluar Simulasi + Status Koneksi + PWA Install + Keluar */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {isSimulatingRole && onExitSimulation && (
            <button
              type="button"
              onClick={onExitSimulation}
              title="Kembali ke Tampilan Role Admin"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-amber-100 px-2.5 sm:px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-800 shrink-0" />
              <span className="sm:hidden">Admin</span>
              <span className="hidden sm:inline">Mode Admin</span>
            </button>
          )}
          {canChangePin ? (
            <div ref={profileMenuRef} className="hidden sm:block relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                title="Menu Profil"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-slate-900 bg-slate-50 px-3 py-1.5 max-w-[260px] hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <span className="text-xs font-extrabold text-slate-950 truncate">
                  {userName}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
                    effectiveRole === 'admin'
                      ? 'bg-slate-950 text-white'
                      : 'bg-slate-300 text-slate-950'
                  }`}
                >
                  {effectiveRole}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-700 shrink-0 transition-transform ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu Profil"
                  className="absolute right-0 mt-2 w-60 rounded-2xl border-2 border-slate-900 bg-white p-2 shadow-xl z-50"
                >
                  <div className="px-3 py-2 border-b border-slate-200">
                    <p className="text-xs font-extrabold text-slate-950 truncate">
                      {userName}
                    </p>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                      {effectiveRole}
                    </p>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenChangePin();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-50 hover:text-emerald-950 cursor-pointer transition-colors"
                    >
                      <KeyRound className="h-4 w-4 text-emerald-800 shrink-0" />
                      <span>Ubah PIN</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-extrabold text-red-900 hover:bg-red-50 cursor-pointer transition-colors"
                    >
                      <LogOut className="h-4 w-4 shrink-0" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2 rounded-xl border-2 border-slate-900 bg-slate-50 px-3 py-1.5 max-w-[260px]">
              <span className="text-xs font-extrabold text-slate-950 truncate" title={userName}>
                {userName}
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
                  effectiveRole === 'pengawas'
                    ? 'bg-emerald-700 text-white'
                    : effectiveRole === 'mandor'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-300 text-slate-950'
                }`}
              >
                {effectiveRole}
              </span>
            </div>
          )}

          <div
            role="status"
            aria-live="polite"
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 ${
              isOnline
                ? pendingCount > 0
                  ? 'border-amber-700 bg-amber-100 text-amber-950'
                  : 'border-emerald-700 bg-emerald-100 text-emerald-950'
                : 'border-amber-800 bg-amber-300 text-slate-950'
            }`}
          >
            {isOnline ? (
              pendingCount > 0 ? (
                <>
                  <CloudUpload className="h-4 w-4 shrink-0" />
                  <span className="tabular-nums">Sinkron ({pendingCount})</span>
                </>
              ) : (
                <>
                  <Wifi className="h-4 w-4 shrink-0" />
                  <span>Online</span>
                </>
              )
            ) : (
              <>
                <WifiOff className="h-4 w-4 shrink-0" />
                <span className="tabular-nums">
                  Offline{pendingCount > 0 ? ` · ${pendingCount}` : ''}
                </span>
              </>
            )}
          </div>

          <div className="hidden sm:block">
            <PWAInstallButton />
          </div>

          <button
            type="button"
            onClick={onSignOut}
            title={`Keluar (${userName})`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">Keluar</span>
          </button>
        </div>
      </div>

      {/* Strip Nama Pekerja, Aksi Ubah PIN (staff/admin) & Role pada layar ponsel sempit */}
      <div className="sm:hidden border-t border-slate-200 bg-slate-50 px-4 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-extrabold text-slate-950 truncate">{userName}</span>
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
              effectiveRole === 'admin'
                ? 'bg-slate-950 text-white'
                : effectiveRole === 'pengawas'
                  ? 'bg-emerald-700 text-white'
                  : effectiveRole === 'mandor'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-300 text-slate-950'
            }`}
          >
            {effectiveRole}
          </span>
        </div>

        {canChangePin && (
          <button
            type="button"
            onClick={onOpenChangePin}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5 text-emerald-800 shrink-0" />
            <span>Ubah PIN</span>
          </button>
        )}
      </div>
    </header>
  );
};
