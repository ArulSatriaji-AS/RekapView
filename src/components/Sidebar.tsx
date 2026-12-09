'use client';

import {
  Activity,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  UserCheck,
} from 'lucide-react';
import { RekapLogoIcon } from './RekapLogo';

export type SidebarTab = 'koneksi' | 'cari' | 'status';

interface SidebarProps {
  activeTab: SidebarTab;
  isSidebarCollapsed: boolean;
  onSelectTab: (tab: SidebarTab) => void;
  onToggleSidebar: () => void;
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
  onSelectTab,
  onToggleSidebar,
}: SidebarProps) {
  return (
    <>
      {/* Mobile compact top bar */}
      <div className="md:hidden sticky top-0 z-40 relative bg-[#0B162C] text-white px-4 h-14 flex items-center justify-between border-b border-slate-800">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={isSidebarCollapsed ? 'Buka menu navigasi' : 'Tutup menu navigasi'}
          className="relative z-40 inline-flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-[#F4F6FA] flex items-center justify-center shrink-0">
            <RekapLogoIcon className="h-5 w-auto" />
          </span>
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
          {/* Top Brand + Toggle */}
          <div
            className={`px-4 pt-5 pb-5 border-b border-slate-800/80 flex items-center ${
              isSidebarCollapsed ? 'justify-center' : 'justify-between gap-2'
            }`}
          >
            {isSidebarCollapsed ? (
              <button
                type="button"
                onClick={onToggleSidebar}
                title="Buka Sidebar"
                aria-label="Buka Sidebar"
                className="relative z-40 w-12 h-12 rounded-xl bg-[#F4F6FA] hover:bg-white flex items-center justify-center transition-colors shadow-sm cursor-pointer"
              >
                <RekapLogoIcon className="h-6 w-auto" />
              </button>
            ) : (
              <>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#F4F6FA] flex items-center justify-center shrink-0 shadow-sm">
                    <RekapLogoIcon className="h-6 w-auto" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold tracking-tight text-lg text-white leading-tight truncate">
                      RekapView
                    </p>
                    <p className="text-[11px] text-slate-400 leading-tight truncate">
                      Rekap Laporan Konten
                    </p>
                  </div>
                </div>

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

        {/* Bottom Status API Menu Item */}
        <div className="p-3 pb-16 md:pb-16 border-t border-slate-800">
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
        </div>
      </aside>
    </>
  );
}
