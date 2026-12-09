'use client';

import {
  Activity,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  UserCheck,
} from 'lucide-react';
import { RekapLogoIcon } from './RekapLogo';
import type { AuthUser } from './AuthModal';

export type SidebarTab = 'koneksi' | 'cari' | 'status';

interface SidebarProps {
  activeTab: SidebarTab;
  isSidebarCollapsed: boolean;
  currentUser: AuthUser | null;
  onSelectTab: (tab: SidebarTab) => void;
  onToggleSidebar: () => void;
  onGoLanding: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

const MENU_ITEMS: Array<{
  id: Exclude<SidebarTab, 'status'>;
  label: string;
  icon: typeof UserCheck;
}> = [
  { id: 'koneksi', label: 'Koneksi Akun', icon: UserCheck },
  { id: 'cari', label: 'Cari Video', icon: Search },
];

export function Sidebar({
  activeTab,
  isSidebarCollapsed,
  currentUser,
  onSelectTab,
  onToggleSidebar,
  onGoLanding,
  onOpenAuth,
  onLogout,
}: SidebarProps) {
  return (
    <>
      {/* Mobile compact top bar */}
      <div className="md:hidden sticky top-0 z-40 relative bg-[#0B162C] text-white px-4 h-14 flex items-center justify-between border-b border-slate-800">
        <button
          type="button"
          onClick={onGoLanding}
          aria-label="Kembali ke Landing Page RekapView"
          className="relative z-40 inline-flex items-center gap-2.5 text-left cursor-pointer"
        >
          <RekapLogoIcon theme="dark" className="h-6 w-auto" />
          <span className="font-bold tracking-tight text-lg text-white">
            RekapView
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Menu Navigasi"
          className="relative z-40 w-9 h-9 rounded-xl bg-[#101E38] text-[#CBD5E1] hover:text-white flex items-center justify-center cursor-pointer"
        >
          {isSidebarCollapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Collapsible Fixed Full-Height Left Sidebar */}
      <aside
        aria-label="Sidebar Navigasi RekapView"
        className={`z-40 bg-[#0B162C] text-white transition-all duration-300 shrink-0 flex flex-col justify-between border-r border-slate-800/80 ${
          isSidebarCollapsed
            ? 'hidden md:flex md:fixed md:top-0 md:left-0 md:h-screen md:w-[80px]'
            : 'flex w-full md:fixed md:top-0 md:left-0 md:h-screen md:w-[260px]'
        }`}
      >
        <div>
          {/* Top Brand (no background box) + Toggle */}
          <div
            className={`px-4 pt-5 pb-5 border-b border-slate-800/80 ${
              isSidebarCollapsed
                ? 'flex flex-col items-center gap-3'
                : 'flex items-center justify-between gap-2'
            }`}
          >
            {isSidebarCollapsed ? (
              <>
                <button
                  type="button"
                  onClick={onGoLanding}
                  title="Kembali ke Landing Page"
                  aria-label="Kembali ke Landing Page"
                  className="relative z-40 p-1.5 flex items-center justify-center transition-opacity hover:opacity-85 cursor-pointer"
                >
                  <RekapLogoIcon theme="dark" className="h-6 w-auto" />
                </button>
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  title="Buka Sidebar"
                  aria-label="Buka Sidebar"
                  className="relative z-40 w-10 h-9 rounded-lg bg-[#11213E] text-slate-300 hover:text-white hover:bg-[#172B50] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onGoLanding}
                  title="Kembali ke Landing Page"
                  aria-label="Kembali ke Landing Page"
                  className="relative z-40 flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <RekapLogoIcon theme="dark" className="h-7 w-auto" />
                  <div className="min-w-0">
                    <p className="font-bold tracking-tight text-lg text-white leading-tight truncate">
                      RekapView
                    </p>
                    <p className="text-[11px] text-slate-400 leading-tight truncate">
                      Rekap Laporan Konten
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onToggleSidebar}
                  title="Kecilkan Sidebar"
                  aria-label="Kecilkan Sidebar"
                  className="relative z-40 w-8 h-8 rounded-lg bg-[#11213E] text-slate-300 hover:text-white hover:bg-[#172B50] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Top Navigation Items: Koneksi Akun & Cari Video */}
          <nav aria-label="Menu Utama" className="p-3 space-y-2.5">
            {MENU_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  title={isSidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative z-40 transition-all duration-200 cursor-pointer flex items-center ${
                    isSidebarCollapsed
                      ? 'w-12 h-12 rounded-xl mx-auto justify-center'
                      : 'w-full rounded-xl px-4 py-3 gap-3 text-sm font-medium'
                  } ${
                    isActive
                      ? 'bg-[#1F54DE] text-white shadow-[0_6px_16px_rgba(31,84,222,0.35)]'
                      : 'bg-[#101E38] text-[#CBD5E1] hover:bg-[#11213E] hover:text-white shadow-[inset_1px_1px_2px_rgba(255,255,255,0.04)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!isSidebarCollapsed && (
                    <span className="whitespace-nowrap truncate">{item.label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Status API + User Session / Logout */}
        <div className="p-3 pb-16 md:pb-16 border-t border-slate-800 space-y-2.5">
          <button
            type="button"
            onClick={() => onSelectTab('status')}
            title={isSidebarCollapsed ? 'Status API' : undefined}
            aria-label="Status API"
            aria-current={activeTab === 'status' ? 'page' : undefined}
            className={`relative z-40 transition-all duration-200 cursor-pointer flex items-center ${
              isSidebarCollapsed
                ? 'w-12 h-12 rounded-xl mx-auto justify-center'
                : 'w-full rounded-xl px-4 py-3 gap-3 text-sm font-medium'
            } ${
              activeTab === 'status'
                ? 'bg-[#1F54DE] text-white shadow-[0_6px_16px_rgba(31,84,222,0.35)]'
                : 'bg-[#101E38] text-[#CBD5E1] hover:bg-[#11213E] hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4 shrink-0" />
            {!isSidebarCollapsed && (
              <span className="whitespace-nowrap">Status API</span>
            )}
          </button>

          {currentUser ? (
            isSidebarCollapsed ? (
              <button
                type="button"
                onClick={onLogout}
                title={`Keluar (${currentUser.username})`}
                aria-label="Keluar"
                className="relative z-40 w-12 h-12 rounded-xl mx-auto flex items-center justify-center bg-[#101E38] text-[#CBD5E1] hover:bg-[#172B50] hover:text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <div className="rounded-xl bg-[#101E38] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-400 leading-tight">
                    Pengguna
                  </p>
                  <p className="text-xs font-semibold text-white truncate">
                    {currentUser.username}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="relative z-40 px-2.5 py-1.5 rounded-lg bg-[#172B50] hover:bg-[#1F54DE] text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  Keluar
                </button>
              </div>
            )
          ) : (
            !isSidebarCollapsed && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="relative z-40 w-full rounded-xl px-4 py-2.5 bg-[#101E38] hover:bg-[#172B50] text-xs font-semibold text-[#CBD5E1] hover:text-white text-center transition-colors cursor-pointer"
              >
                Masuk / Daftar
              </button>
            )
          )}
        </div>
      </aside>
    </>
  );
}
