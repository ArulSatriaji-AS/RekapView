'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AccountRecord,
  EnvStatus,
  ExportVideoPayload,
  QuotaStatus,
  VideoItem,
  VideoStatus,
  applyVideoLockState,
  normalizeVideoUrlKey,
} from '@/lib/rekap-utils';
import { Sidebar, SidebarTab } from './Sidebar';
import { AccountManager } from './AccountManager';
import { SearchResultMeta, VideoSearchPanel } from './VideoSearchPanel';
import { VideoResultsTable } from './VideoResultsTable';
import { LandingPage } from './LandingPage';
import { AuthModal, AuthUser } from './AuthModal';

const CONNECTED_STORAGE_KEY = 'rekapview_connected_accounts';
const GUEST_REPORTED_KEY = 'rekapview_guest_reported_videos';
const PENDING_STORAGE_KEY = 'rekapview_pending_account';

interface RekapDashboardProps {
  initialEnvStatus?: EnvStatus;
}

function mergeConnectedAccounts(
  dbAccounts: AccountRecord[],
  localAccounts: AccountRecord[]
): AccountRecord[] {
  const map = new Map<string, AccountRecord>();
  for (const acc of localAccounts) {
    if (acc.status === 'connected') {
      map.set(`${acc.platform}:${acc.username.toLowerCase()}`, acc);
    }
  }
  for (const acc of dbAccounts) {
    if (acc.status === 'connected') {
      map.set(`${acc.platform}:${acc.username.toLowerCase()}`, acc);
    }
  }
  return Array.from(map.values());
}

export function RekapDashboard({ initialEnvStatus }: RekapDashboardProps) {
  const [viewMode, setViewMode] = useState<'landing' | 'dashboard'>('landing');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [envStatus, setEnvStatus] = useState<EnvStatus>(
    initialEnvStatus ?? { tursoConfigured: false, youtubeConfigured: false }
  );
  const [envStatusLoaded, setEnvStatusLoaded] = useState(Boolean(initialEnvStatus));
  const [connectedAccounts, setConnectedAccounts] = useState<AccountRecord[]>([]);
  const [guestReported, setGuestReported] = useState<ExportVideoPayload[]>([]);

  const [activeTab, setActiveTab] = useState<SidebarTab>('koneksi');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus | null>(null);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [fallbackAllVideos, setFallbackAllVideos] = useState<VideoItem[]>([]);
  const [manualTikTokHelper, setManualTikTokHelper] = useState<{
    username: string;
    message?: string;
  } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [exportingType, setExportingType] = useState<'xlsx' | 'pdf' | null>(null);
  const [markingReported, setMarkingReported] = useState(false);
  const [unlockingVideoId, setUnlockingVideoId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resettingData, setResettingData] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  function readLocalConnected(): AccountRecord[] {
    try {
      const raw = window.localStorage.getItem(CONNECTED_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as AccountRecord[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalConnected(list: AccountRecord[]) {
    try {
      window.localStorage.setItem(CONNECTED_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore storage errors
    }
  }

  function readGuestReported(): ExportVideoPayload[] {
    try {
      const raw = window.localStorage.getItem(GUEST_REPORTED_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as ExportVideoPayload[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeGuestReported(list: ExportVideoPayload[]) {
    try {
      window.localStorage.setItem(GUEST_REPORTED_KEY, JSON.stringify(list));
    } catch {
      // ignore storage errors
    }
  }

  const refreshQuotaStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/quota/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as QuotaStatus;
        if (typeof data.limit === 'number' && typeof data.videosUsed === 'number') {
          setQuotaStatus(data);
        }
      }
    } catch {
      // Keep previous quota state if offline
    }
  }, []);

  const refreshEnvStatus = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const statusRes = await fetch('/api/status', { cache: 'no-store' });
      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as EnvStatus;
        setEnvStatus({
          tursoConfigured: Boolean(statusData.tursoConfigured),
          youtubeConfigured: Boolean(statusData.youtubeConfigured),
        });
        setEnvStatusLoaded(true);
      }
    } catch {
      setEnvStatusLoaded(true);
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  const loadAccountsForSession = useCallback(async (userOverride?: AuthUser | null) => {
    const activeUser = userOverride !== undefined ? userOverride : currentUser;

    if (!activeUser) {
      const localConnected = readLocalConnected();
      setConnectedAccounts(localConnected);
      setGuestReported(readGuestReported());
      return;
    }

    try {
      const accRes = await fetch('/api/accounts', { cache: 'no-store' });
      if (accRes.ok) {
        const data = (await accRes.json()) as {
          accounts?: AccountRecord[];
          guest?: boolean;
        };
        if (!data.guest) {
          const connected = (data.accounts ?? []).filter(
            (a) => a.status === 'connected'
          );
          setConnectedAccounts(connected);
        }
      }
    } catch {
      // Keep existing accounts if offline
    }
  }, [currentUser]);

  // Initial hydration-safe check of session, status, and guest localStorage
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const localGuestAccounts = readLocalConnected();
      const localGuestReported = readGuestReported();
      if (active) {
        setConnectedAccounts(localGuestAccounts);
        setGuestReported(localGuestReported);
      }

      try {
        const [authRes, statusRes, quotaRes] = await Promise.all([
          fetch('/api/auth', { cache: 'no-store' }),
          fetch('/api/status', { cache: 'no-store' }),
          fetch('/api/quota/status', { cache: 'no-store' }),
        ]);

        if (quotaRes.ok && active) {
          const qData = (await quotaRes.json()) as QuotaStatus;
          if (typeof qData.limit === 'number') {
            setQuotaStatus(qData);
          }
        }

        if (statusRes.ok && active) {
          const statusData = (await statusRes.json()) as EnvStatus;
          setEnvStatus({
            tursoConfigured: Boolean(statusData.tursoConfigured),
            youtubeConfigured: Boolean(statusData.youtubeConfigured),
          });
          setEnvStatusLoaded(true);
        }

        if (authRes.ok && active) {
          const authData = (await authRes.json()) as {
            authenticated?: boolean;
            user?: AuthUser | null;
          };

          if (authData.authenticated && authData.user) {
            setCurrentUser(authData.user);
            setViewMode('dashboard');

            const pendingSyncAccounts = localGuestAccounts.filter(
              (a) => a.status === 'connected'
            );
            if (pendingSyncAccounts.length > 0 || localGuestReported.length > 0) {
              const syncRes = await fetch('/api/auth', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'RekapView',
                },
                body: JSON.stringify({
                  action: 'sync',
                  guestAccounts: pendingSyncAccounts,
                  guestReported: localGuestReported,
                }),
              });

              if (syncRes.ok && active) {
                const syncData = (await syncRes.json()) as {
                  accounts?: AccountRecord[];
                };
                try {
                  window.localStorage.removeItem(CONNECTED_STORAGE_KEY);
                  window.localStorage.removeItem(GUEST_REPORTED_KEY);
                } catch {
                  // ignore storage errors
                }
                setGuestReported([]);
                if (Array.isArray(syncData.accounts)) {
                  setConnectedAccounts(
                    syncData.accounts.filter((a) => a.status === 'connected')
                  );
                  return;
                }
              }
            }

            const accRes = await fetch('/api/accounts', { cache: 'no-store' });
            if (accRes.ok && active) {
              const accData = (await accRes.json()) as { accounts?: AccountRecord[] };
              setConnectedAccounts(
                (accData.accounts ?? []).filter((a) => a.status === 'connected')
              );
            }
            return;
          }
        }
      } catch {
        if (active) setEnvStatusLoaded(true);
      }

      if (active) {
        setConnectedAccounts(localGuestAccounts);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  function handleAccountConnected(account: AccountRecord) {
    setConnectedAccounts((prev) => {
      const merged = mergeConnectedAccounts([account], prev);
      if (!currentUser) {
        writeLocalConnected(merged);
      }
      return merged;
    });
  }

  function handleAccountDeleted(accountId: number) {
    setConnectedAccounts((prev) => {
      const next = prev.filter((a) => a.id !== accountId);
      if (!currentUser) {
        writeLocalConnected(next);
      }
      return next;
    });
  }

  async function handleAuthSuccess(
    user: AuthUser,
    syncedCount: number,
    syncedAccounts?: AccountRecord[]
  ) {
    setCurrentUser(user);
    setAuthModalOpen(false);
    setViewMode('dashboard');

    if (Array.isArray(syncedAccounts)) {
      setConnectedAccounts(
        syncedAccounts.filter((a) => a.status === 'connected')
      );
    }

    // Clear temporary guest storage after automatic migration into user's Turso account
    try {
      window.localStorage.removeItem(CONNECTED_STORAGE_KEY);
      window.localStorage.removeItem(GUEST_REPORTED_KEY);
      window.localStorage.removeItem(PENDING_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setGuestReported([]);

    await Promise.all([loadAccountsForSession(user), refreshQuotaStatus()]);

    if (syncedCount > 0) {
      setStatusMessage({
        type: 'success',
        text: `Selamat datang, ${user.username}! ${syncedCount} akun terhubung dari Mode Tamu otomatis tersimpan ke akun Anda.`,
      });
    } else {
      setStatusMessage(null);
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch {
      // ignore network error on logout
    }

    try {
      window.localStorage.removeItem(PENDING_STORAGE_KEY);
    } catch {
      // ignore
    }

    setCurrentUser(null);
    setVideos([]);
    setFallbackAllVideos([]);
    setManualTikTokHelper(null);
    setSelectedIds(new Set());
    setStatusMessage(null);
    setActiveTab('koneksi');
    setConnectedAccounts(readLocalConnected());
    setGuestReported(readGuestReported());
    void refreshQuotaStatus();
    setViewMode('landing');
  }

  function handleOpenAuth(mode: 'login' | 'register') {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }

  function handleEnterGuestMode() {
    setConnectedAccounts(readLocalConnected());
    setGuestReported(readGuestReported());
    setViewMode('dashboard');
  }

  function handleSearchStart() {
    setSearching(true);
    setFallbackAllVideos([]);
    setManualTikTokHelper(null);
    setStatusMessage(null);
  }

  function handleSearchError(message: string) {
    setSearching(false);
    setFallbackAllVideos([]);
    setManualTikTokHelper(null);
    setStatusMessage({ type: 'error', text: message });
  }

  function handleSearchResults(
    incoming: VideoItem[],
    mode: 'replace' | 'append',
    note?: string,
    unfilteredVideos?: VideoItem[],
    meta?: SearchResultMeta
  ) {
    setSearching(false);
    if (meta?.quota) {
      setQuotaStatus(meta.quota);
    }
    if (mode === 'replace') {
      setVideos(incoming);
      setSelectedIds(new Set());
      setFallbackAllVideos(
        incoming.length === 0 && Array.isArray(unfilteredVideos) ? unfilteredVideos : []
      );
      if (meta?.needsManualLinks) {
        const cleanHandle = (meta.username ?? '').trim().replace(/^@+/, '') || 'tiktok';
        setManualTikTokHelper({
          username: cleanHandle,
          message: meta.message,
        });
        setStatusMessage(null);
        return;
      }
      setManualTikTokHelper(null);
    } else {
      setFallbackAllVideos([]);
      if (incoming.length > 0) {
        setManualTikTokHelper(null);
      }
      setVideos((prev) => {
        const existingMap = new Map(prev.map((v) => [v.video_id, v]));
        const existingUrls = new Set(prev.map((v) => normalizeVideoUrlKey(v.url)));
        for (const item of incoming) {
          const urlKey = normalizeVideoUrlKey(item.url);
          if (existingMap.has(item.video_id) || existingUrls.has(urlKey)) {
            continue;
          }
          existingMap.set(item.video_id, item);
          existingUrls.add(urlKey);
        }
        return Array.from(existingMap.values());
      });
    }

    if (note) {
      setStatusMessage({
        type: 'info',
        text: note,
      });
    } else if (incoming.length === 0 && mode === 'replace') {
      setStatusMessage({
        type: 'info',
        text: 'Tidak ada video yang sesuai dengan filter pencarian.',
      });
    } else {
      setStatusMessage(null);
    }
  }

  function handleShowAllFallbackVideos() {
    if (fallbackAllVideos.length === 0) return;
    const count = fallbackAllVideos.length;
    setVideos(fallbackAllVideos);
    setSelectedIds(new Set());
    setFallbackAllVideos([]);
    setStatusMessage({
      type: 'info',
      text: `Menampilkan seluruh ${count} video terbaru dari akun tersebut.`,
    });
  }

  function handleToggleSelect(videoId: string) {
    const target = videos.find((v) => v.video_id === videoId);
    if (!target || target.isLocked) return;

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function handleToggleSelectAll() {
    const unlocked = videos.filter((v) => !v.isLocked);
    if (unlocked.length === 0) return;
    const allSelected = unlocked.every((v) => selectedIds.has(v.video_id));

    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(unlocked.map((v) => v.video_id)));
    }
  }

  function handleUpdateVideoField(
    videoId: string,
    field: 'talent' | 'status',
    value: string
  ) {
    setVideos((prev) =>
      prev.map((v) => {
        if (v.video_id !== videoId || v.isLocked) return v;
        if (field === 'talent') {
          return { ...v, talent: value };
        }
        return {
          ...v,
          status: (value === 'Selesai' ? 'Selesai' : 'Tayang') as VideoStatus,
        };
      })
    );
  }

  function getSelectedPayloads(): ExportVideoPayload[] {
    return videos
      .filter((v) => !v.isLocked && selectedIds.has(v.video_id))
      .map((v) => ({
        video_id: v.video_id,
        platform: v.platform,
        date: v.date,
        url: v.url,
        talent: v.talent,
        views: v.views,
        caption: v.caption,
        status: v.status,
      }));
  }

  function lockExportedVideosInUi(
    lockedIds: string[],
    exportedPayloads: ExportVideoPayload[]
  ) {
    setVideos((prev) => applyVideoLockState(prev, lockedIds, true));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of lockedIds) next.delete(id);
      return next;
    });

    if (!currentUser) {
      setGuestReported((prev) => {
        const map = new Map(prev.map((p) => [p.video_id, p]));
        for (const item of exportedPayloads) {
          map.set(item.video_id, item);
        }
        const next = Array.from(map.values());
        writeGuestReported(next);
        return next;
      });
    }
  }

  async function handleExportExcel() {
    const payload = getSelectedPayloads();
    if (payload.length === 0) return;

    setExportingType('xlsx');
    setStatusMessage(null);
    try {
      const res = await fetch('/api/videos/export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({ videos: payload, format: 'xlsx' }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMessage({
          type: 'error',
          text: errData.error || 'Gagal mengekspor Excel.',
        });
        return;
      }

      const blob = await res.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      anchor.href = downloadUrl;
      anchor.download = `RekapView-${today}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(downloadUrl);

      setStatusMessage({
        type: 'success',
        text: `${payload.length} video berhasil diekspor ke Excel.`,
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal mengunduh file Excel.',
      });
    } finally {
      setExportingType(null);
    }
  }

  async function handleExportPdf() {
    const payload = getSelectedPayloads();
    if (payload.length === 0) return;

    setExportingType('pdf');
    setStatusMessage(null);
    try {
      const { generateRekapPdf } = await import('@/lib/pdf-export');
      await generateRekapPdf(payload);
      setStatusMessage({
        type: 'success',
        text: `${payload.length} video berhasil diekspor ke PDF.`,
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal membuat dokumen PDF.',
      });
    } finally {
      setExportingType(null);
    }
  }

  async function handleMarkReported() {
    const payload = getSelectedPayloads();
    if (payload.length === 0) return;

    setMarkingReported(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/videos/mark-reported', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({ videos: payload }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        lockedVideoIds?: string[];
        error?: string;
      };

      if (!res.ok || !data.success) {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Gagal menandai video sebagai Sudah Diinput.',
        });
        return;
      }

      lockExportedVideosInUi(
        data.lockedVideoIds ?? payload.map((p) => p.video_id),
        payload
      );
      setStatusMessage({
        type: 'success',
        text: `${payload.length} video berhasil ditandai Sudah Diinput.`,
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal menghubungi server saat menandai video.',
      });
    } finally {
      setMarkingReported(false);
    }
  }

  async function handleUnlockSingleVideo(videoId: string) {
    setUnlockingVideoId(videoId);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/videos/mark-reported', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({ videoId }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Gagal membuka kunci video.',
        });
        return;
      }

      if (!currentUser) {
        setGuestReported((prev) => {
          const next = prev.filter((item) => item.video_id !== videoId);
          writeGuestReported(next);
          return next;
        });
      }

      setVideos((prev) => applyVideoLockState(prev, [videoId], false));
      setStatusMessage({
        type: 'success',
        text: 'Kunci video berhasil dibuka. Video kini dapat dipilih kembali.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Terjadi gangguan saat membuka kunci video.',
      });
    } finally {
      setUnlockingVideoId(null);
    }
  }

  async function handleConfirmReset() {
    setResettingData(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/videos/reset', {
        method: 'DELETE',
        headers: {
          'X-Requested-With': 'RekapView',
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Gagal mereset data testing.',
        });
        setResetConfirmOpen(false);
        return;
      }

      try {
        window.localStorage.removeItem(GUEST_REPORTED_KEY);
      } catch {
        // ignore storage errors
      }
      setGuestReported([]);
      setVideos((prev) => prev.map((v) => ({ ...v, isLocked: false })));
      setResetConfirmOpen(false);
      void refreshQuotaStatus();
      setStatusMessage({
        type: 'success',
        text:
          data.message ||
          'Data testing berhasil direset. Semua video kini dapat dicentang kembali.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Terjadi gangguan saat mereset data testing.',
      });
      setResetConfirmOpen(false);
    } finally {
      setResettingData(false);
    }
  }

  const missingEnvNames: string[] = [];
  if (!envStatus.tursoConfigured) missingEnvNames.push('TURSO_DATABASE_URL');
  if (!envStatus.youtubeConfigured) missingEnvNames.push('YOUTUBE_API_KEY');

  const sectionMeta: Record<SidebarTab, { title: string; subtitle: string }> = {
    koneksi: {
      title: 'Koneksi Akun',
      subtitle:
        'Hubungkan akun media sosial menggunakan kode verifikasi bio sebelum menarik daftar video.',
    },
    cari: {
      title: 'Cari Video',
      subtitle:
        'Ambil daftar video terbaru dari akun terhubung, saring berdasarkan hashtag/kata kunci, lalu pilih dan ekspor rekap views.',
    },
    status: {
      title: 'Status API',
      subtitle:
        'Pantau status koneksi database Turso dan YouTube Data API v3 pada environment server.',
    },
  };

  const guestLockedIds = guestReported.map((item) => item.video_id);

  return (
    <>
      {viewMode === 'landing' ? (
        <LandingPage
          currentUser={currentUser}
          onEnterGuestMode={handleEnterGuestMode}
          onEnterDashboard={() => setViewMode('dashboard')}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      ) : (
        <div className="min-h-screen bg-[#F4F6FA] text-[#0B162C] flex flex-col md:block overflow-x-clip">
          <Sidebar
            activeTab={activeTab}
            isSidebarCollapsed={isSidebarCollapsed}
            currentUser={currentUser}
            onSelectTab={(tab) => setActiveTab(tab)}
            onToggleSidebar={() => setIsSidebarCollapsed((prev) => !prev)}
            onGoLanding={() => setViewMode('landing')}
            onOpenAuth={() => handleOpenAuth('login')}
            onLogout={handleLogout}
          />

          <main
            className={`relative z-10 min-w-0 px-4 sm:px-6 lg:px-10 pt-6 md:py-8 pb-24 md:pb-8 transition-all duration-300 ${
              isSidebarCollapsed ? 'md:ml-[80px]' : 'md:ml-[260px]'
            }`}
          >
            <div className="max-w-6xl mx-auto space-y-6">
              {/* Guest Mode Information Bar */}
              {!currentUser && (
                <div
                  data-testid="guest-mode-banner"
                  role="status"
                  className="neu-inset rounded-2xl px-5 py-3.5 text-sm text-[#0B162C] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <p className="leading-snug">
                    <span className="font-semibold text-[#1F54DE]">Mode Tamu: </span>
                    Data tersimpan sementara di browser ini. Masuk atau Daftar agar akun terhubung tersimpan permanen di database.
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenAuth('login')}
                      className="neu-btn-secondary px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Masuk
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAuth('register')}
                      className="neu-btn-primary px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Daftar
                    </button>
                  </div>
                </div>
              )}

              {/* Missing Environment Variables Notice */}
              {envStatusLoaded && missingEnvNames.length > 0 && (
                <div
                  role="status"
                  className="neu-inset rounded-2xl px-5 py-3.5 text-sm text-[#0B162C]"
                >
                  <span className="font-semibold text-[#1F54DE]">Informasi Pengaturan: </span>
                  Environment Variable{' '}
                  <span className="font-mono font-semibold">
                    {missingEnvNames.join(' & ')}
                  </span>{' '}
                  belum diatur. Lengkapi di pengaturan Vercel/server untuk koneksi Turso dan YouTube Data API penuh.
                </div>
              )}

              {/* Active Section Header */}
              <header className="pt-1">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0B162C]">
                  {sectionMeta[activeTab].title}
                </h1>
                <p className="mt-1.5 text-sm sm:text-base text-[#0B162C]/70 max-w-2xl">
                  {sectionMeta[activeTab].subtitle}
                </p>
              </header>

              {/* Active Section Content */}
              {activeTab === 'koneksi' && (
                <div className="space-y-6">
                  {statusMessage && (
                    <div
                      data-testid="koneksi-status-banner"
                      role="status"
                      className={`neu-extruded-sm rounded-2xl px-5 py-3.5 text-sm font-medium ${
                        statusMessage.type === 'error'
                          ? 'text-[#B91C1C]'
                          : statusMessage.type === 'success'
                          ? 'text-[#1F54DE]'
                          : 'text-[#0B162C]'
                      }`}
                    >
                      {statusMessage.text}
                    </div>
                  )}
                  <AccountManager
                    connectedAccounts={connectedAccounts}
                    onAccountConnected={handleAccountConnected}
                    onAccountDeleted={handleAccountDeleted}
                    onRefreshAccounts={() => loadAccountsForSession()}
                  />
                </div>
              )}

              {activeTab === 'cari' && (
                <div className="space-y-6">
                  <VideoSearchPanel
                    connectedAccounts={connectedAccounts}
                    guestLockedIds={currentUser ? [] : guestLockedIds}
                    searching={searching}
                    quotaStatus={quotaStatus}
                    onQuotaUpdate={setQuotaStatus}
                    onSearchStart={handleSearchStart}
                    onSearchError={handleSearchError}
                    onSearchResults={handleSearchResults}
                  />
                  <VideoResultsTable
                    videos={videos}
                    selectedIds={selectedIds}
                    searching={searching}
                    exportingType={exportingType}
                    markingReported={markingReported}
                    unlockingVideoId={unlockingVideoId}
                    resetting={resettingData}
                    statusMessage={statusMessage}
                    fallbackAllVideos={fallbackAllVideos}
                    manualTikTokHelper={manualTikTokHelper}
                    onShowAllFallbackVideos={handleShowAllFallbackVideos}
                    onToggleSelect={handleToggleSelect}
                    onToggleSelectAll={handleToggleSelectAll}
                    onUpdateVideoField={handleUpdateVideoField}
                    onExportExcel={handleExportExcel}
                    onExportPdf={handleExportPdf}
                    onMarkReported={handleMarkReported}
                    onUnlockVideo={handleUnlockSingleVideo}
                    onRequestReset={() => setResetConfirmOpen(true)}
                  />
                </div>
              )}

              {activeTab === 'status' && (
                <section
                  aria-label="Status Koneksi API"
                  className="neu-extruded rounded-2xl p-6 md:p-8 space-y-6"
                >
                  {statusMessage && (
                    <div
                      role="status"
                      className={`neu-extruded-sm rounded-2xl px-5 py-3.5 text-sm font-medium ${
                        statusMessage.type === 'error'
                          ? 'text-[#B91C1C]'
                          : statusMessage.type === 'success'
                          ? 'text-[#1F54DE]'
                          : 'text-[#0B162C]'
                      }`}
                    >
                      {statusMessage.text}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-[#0B162C]">
                        Status Koneksi API &amp; Database
                      </h2>
                      <p className="text-sm text-[#0B162C]/70 mt-1">
                        Pemeriksaan konfigurasi Environment Variables pada server secara langsung.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={resettingData}
                        onClick={() => setResetConfirmOpen(true)}
                        className="neu-btn-secondary px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {resettingData ? 'Mereset...' : 'Reset Data Testing'}
                      </button>

                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={refreshEnvStatus}
                        className="neu-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {checkingStatus ? 'Memeriksa...' : 'Periksa Ulang'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="neu-inset rounded-2xl p-5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-[#0B162C]">
                          Database Turso
                        </p>
                        <p className="text-xs font-mono text-[#0B162C]/65 mt-1">
                          TURSO_DATABASE_URL
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                          envStatus.tursoConfigured
                            ? 'bg-[#1F54DE] text-white'
                            : 'bg-[#E4E9F2] text-[#0B162C]'
                        }`}
                      >
                        {envStatus.tursoConfigured ? 'Aktif' : 'Belum Diatur'}
                      </span>
                    </div>

                    <div className="neu-inset rounded-2xl p-5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-[#0B162C]">
                          YouTube Data API v3
                        </p>
                        <p className="text-xs font-mono text-[#0B162C]/65 mt-1">
                          YOUTUBE_API_KEY
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                          envStatus.youtubeConfigured
                            ? 'bg-[#1F54DE] text-white'
                            : 'bg-[#E4E9F2] text-[#0B162C]'
                        }`}
                      >
                        {envStatus.youtubeConfigured ? 'Aktif' : 'Belum Diatur'}
                      </span>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </main>
        </div>
      )}

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        guestAccounts={!currentUser ? connectedAccounts : []}
        guestReported={guestReported}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      {resetConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B162C]/45 backdrop-blur-xs p-4"
        >
          <div className="neu-extruded w-full max-w-md rounded-2xl p-6 space-y-4">
            <h2
              id="reset-confirm-title"
              className="text-lg font-bold text-[#0B162C]"
            >
              Reset Data Testing?
            </h2>
            <p className="text-sm text-[#0B162C]/75 leading-relaxed">
              Seluruh riwayat video yang sudah diekspor/dikunci akan dihapus agar semua video dapat dicentang ulang untuk keperluan testing.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={resettingData}
                onClick={() => setResetConfirmOpen(false)}
                className="neu-btn-secondary px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resettingData}
                onClick={handleConfirmReset}
                className="neu-btn-primary px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {resettingData ? 'Mereset...' : 'Ya, Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
