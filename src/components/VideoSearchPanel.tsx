'use client';

import { useState, FormEvent, SyntheticEvent } from 'react';
import {
  AccountRecord,
  MAX_TIKTOK_VIDEO_RESULTS,
  QuotaStatus,
  VideoItem,
  getDailyLimit,
  parseBulkVideoUrls,
} from '@/lib/rekap-utils';

export interface SearchResultMeta {
  needsManualLinks?: boolean;
  message?: string;
  username?: string;
  quota?: QuotaStatus;
}

interface VideoSearchPanelProps {
  connectedAccounts: AccountRecord[];
  guestLockedIds?: string[];
  searching: boolean;
  quotaStatus?: QuotaStatus | null;
  onQuotaUpdate?: (quota: QuotaStatus) => void;
  onSearchResults: (
    videos: VideoItem[],
    mode: 'replace' | 'append',
    note?: string,
    unfilteredVideos?: VideoItem[],
    meta?: SearchResultMeta
  ) => void;
  onSearchStart: () => void;
  onSearchError: (message: string) => void;
}

export function VideoSearchPanel({
  connectedAccounts,
  guestLockedIds = [],
  searching,
  quotaStatus,
  onQuotaUpdate,
  onSearchResults,
  onSearchStart,
  onSearchError,
}: VideoSearchPanelProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [keyword, setKeyword] = useState('');
  const [tagAccount, setTagAccount] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [addingDirect, setAddingDirect] = useState(false);

  const lockedPlatform = quotaStatus?.platform ?? null;
  const videosUsed = quotaStatus?.videosUsed ?? 0;
  const isQuotaActive = Boolean(lockedPlatform) || videosUsed > 0;

  const enabledAccounts = lockedPlatform
    ? connectedAccounts.filter((a) => a.platform === lockedPlatform)
    : connectedAccounts;

  const effectiveAccountId =
    selectedAccountId && enabledAccounts.some((a) => String(a.id) === selectedAccountId)
      ? selectedAccountId
      : enabledAccounts[0]
      ? String(enabledAccounts[0].id)
      : '';

  const selectedAccount =
    connectedAccounts.find((a) => String(a.id) === effectiveAccountId) ?? null;

  const dailyLimit = isQuotaActive
    ? quotaStatus?.limit ?? getDailyLimit(lockedPlatform)
    : getDailyLimit(selectedAccount?.platform);
  const remainingQuota = isQuotaActive
    ? Math.max(0, quotaStatus?.remaining ?? dailyLimit - videosUsed)
    : dailyLimit;
  const isQuotaExhausted = isQuotaActive && remainingQuota <= 0;
  const bulkLinkLimit = lockedPlatform
    ? getDailyLimit(lockedPlatform)
    : getDailyLimit(selectedAccount?.platform);
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((videosUsed / Math.max(1, dailyLimit)) * 100))
  );

  async function handleAccountSearch(e?: FormEvent | SyntheticEvent) {
    e?.preventDefault();
    if (isQuotaExhausted) {
      onSearchError(
        `Batas ${dailyLimit} video hari ini tercapai. Kuota akan direset pukul ${
          quotaStatus?.resetTimeLabel ?? '00:00 WITA'
        }.`
      );
      return;
    }

    if (!effectiveAccountId) {
      onSearchError(
        lockedPlatform
          ? `Kuota hari ini terkunci untuk platform ${lockedPlatform}. Hubungkan akun ${lockedPlatform} atau tunggu reset pukul 00:00 WITA.`
          : 'Hubungkan minimal satu akun terlebih dahulu untuk mencari video.'
      );
      return;
    }

    const trimmedKeyword = keyword.trim();
    const trimmedTagAccount = tagAccount.trim();

    onSearchStart();

    try {
      const res = await fetch('/api/videos/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({
          accountId: Number(effectiveAccountId),
          platform: selectedAccount?.platform,
          username: selectedAccount?.username,
          keyword: trimmedKeyword,
          tagAccount: trimmedTagAccount,
          guestLockedIds,
        }),
      });
      const serverData = (await res.json().catch(() => ({}))) as {
        videos?: VideoItem[];
        unfilteredVideos?: VideoItem[];
        note?: string;
        needsManualLinks?: boolean;
        message?: string;
        error?: string;
        quota?: QuotaStatus;
      };

      if (serverData.quota && onQuotaUpdate) {
        onQuotaUpdate(serverData.quota);
      }

      if (!res.ok || serverData.error) {
        onSearchError(serverData.error || `Gagal mencari video (HTTP ${res.status}).`);
        return;
      }

      const serverVideos = serverData.videos ?? [];
      const serverUnfiltered = serverData.unfilteredVideos ?? [];

      onSearchResults(
        serverVideos,
        'replace',
        serverData.note,
        serverUnfiltered.length > 0 ? serverUnfiltered : undefined,
        serverData.needsManualLinks || serverData.quota
          ? {
              needsManualLinks: serverData.needsManualLinks,
              message: serverData.message,
              username: selectedAccount?.username,
              quota: serverData.quota,
            }
          : undefined
      );
    } catch {
      onSearchError('Gagal menghubungi server saat mencari video.');
    }
  }

  async function handleDirectUrlSubmit(e?: FormEvent | SyntheticEvent) {
    e?.preventDefault();
    if (isQuotaExhausted) {
      onSearchError(
        `Batas ${dailyLimit} video hari ini tercapai. Kuota akan direset pukul ${
          quotaStatus?.resetTimeLabel ?? '00:00 WITA'
        }.`
      );
      return;
    }

    const rawText = directUrl.trim();
    if (!rawText) {
      onSearchError(
        'Tempelkan minimal satu link video (atau teks/page source) YouTube, TikTok, Instagram, atau Facebook.'
      );
      return;
    }

    const parsedUrls = parseBulkVideoUrls(rawText, MAX_TIKTOK_VIDEO_RESULTS);
    if (parsedUrls.length === 0) {
      onSearchError(
        'Tidak ditemukan link video yang valid (pastikan diawali http:// atau https://).'
      );
      return;
    }

    setAddingDirect(true);
    try {
      const res = await fetch('/api/videos/by-links', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({
          directUrls: parsedUrls,
          keyword: keyword.trim(),
          tagAccount: tagAccount.trim(),
          guestLockedIds,
        }),
      });
      const data = (await res.json()) as {
        videos?: VideoItem[];
        note?: string;
        error?: string;
        quota?: QuotaStatus;
      };

      if (data.quota && onQuotaUpdate) {
        onQuotaUpdate(data.quota);
      }

      if (!res.ok || data.error) {
        onSearchError(data.error || 'Gagal mengambil data dari link video.');
        return;
      }

      setDirectUrl('');
      onSearchResults(data.videos ?? [], 'append', data.note, undefined, {
        quota: data.quota,
      });
    } catch {
      onSearchError('Terjadi gangguan saat membaca link video.');
    } finally {
      setAddingDirect(false);
    }
  }

  return (
    <section id="pencarian" className="scroll-mt-24 space-y-5">
      {/* Indikator Kuota Harian (1 Hari, 1 Platform, TikTok 100 / Lainnya 50 Video) */}
      <div
        data-testid="daily-quota-banner"
        className="neu-extruded-sm rounded-2xl px-5 py-4 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs sm:text-sm font-semibold text-[#0B162C]">
            {isQuotaActive
              ? `Kuota Hari Ini: ${lockedPlatform ?? 'Aktif'} · ${videosUsed} / ${dailyLimit} video · Reset pukul ${
                  quotaStatus?.resetTimeLabel ?? '00:00 WITA'
                }`
              : 'Kuota Hari Ini: Belum digunakan · Pilih 1 platform (TikTok maks. 100 video · YT/IG/FB maks. 50 video/hari)'}
          </p>
          {isQuotaActive && (
            <span
              className={`text-xs font-bold ${
                isQuotaExhausted ? 'text-[#B91C1C]' : 'text-[#1F54DE]'
              }`}
            >
              Sisa {remainingQuota} video
            </span>
          )}
        </div>

        {isQuotaActive && (
          <div
            role="progressbar"
            aria-label="Penggunaan kuota video harian"
            aria-valuenow={videosUsed}
            aria-valuemin={0}
            aria-valuemax={dailyLimit}
            className="neu-inset h-2.5 w-full rounded-full overflow-hidden p-0.5"
          >
            <div
              className="h-full rounded-full bg-[#1F54DE] transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </div>

      <div className="neu-extruded rounded-2xl p-6 md:p-8">
        <h2 className="text-xl font-bold text-[#0B162C]">
          Pencarian &amp; Filter Video
        </h2>
        <p className="mt-1.5 text-sm text-[#0B162C]/70">
          Ambil daftar video terbaru dari akun terhubung dan saring berdasarkan hashtag atau tag akun pada deskripsi.
        </p>

        <form onSubmit={handleAccountSearch} className="mt-5 space-y-4">
          {/* Baris 1: Dropdown Pilih Akun Terhubung (Lebar Penuh) */}
          <div>
            <label
              htmlFor="search-account"
              className="block text-xs font-semibold text-[#0B162C] mb-2"
            >
              Pilih Akun Terhubung
            </label>
            <select
              id="search-account"
              value={effectiveAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              disabled={connectedAccounts.length === 0 || enabledAccounts.length === 0}
              className="neu-inset w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#0B162C] disabled:opacity-60 focus:outline-2 focus:outline-[#1F54DE]"
            >
              {connectedAccounts.length === 0 ? (
                <option value="">Belum ada akun terhubung</option>
              ) : enabledAccounts.length === 0 && lockedPlatform ? (
                <option value="">
                  Terkunci ke {lockedPlatform} hari ini (belum ada akun {lockedPlatform} terhubung)
                </option>
              ) : (
                connectedAccounts.map((acc) => {
                  const isLockedMatch = Boolean(lockedPlatform && acc.platform === lockedPlatform);
                  const isOtherDisabled = Boolean(lockedPlatform && acc.platform !== lockedPlatform);
                  return (
                    <option key={acc.id} value={acc.id} disabled={isOtherDisabled}>
                      {acc.platform} · {acc.username}
                      {isLockedMatch ? ' (Terkunci hari ini)' : ''}
                      {isOtherDisabled ? ` (Terkunci ke ${lockedPlatform})` : ''}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {/* Baris 2: 2 Kolom Sejajar (Hashtag & Tag Akun) + Tombol Cari Video */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className={isQuotaExhausted ? 'md:col-span-4' : 'md:col-span-5'}>
              <label
                htmlFor="search-keyword"
                className="block text-xs font-semibold text-[#0B162C] mb-2"
              >
                Hashtag (Opsional)
              </label>
              <input
                id="search-keyword"
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Contoh: #saham #podcast"
                className="neu-inset w-full h-11 px-4 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE]"
              />
            </div>

            <div className={isQuotaExhausted ? 'md:col-span-4' : 'md:col-span-5'}>
              <label
                htmlFor="search-tag-account"
                className="block text-xs font-semibold text-[#0B162C] mb-2"
              >
                Tag Akun (Opsional)
              </label>
              <input
                id="search-tag-account"
                type="text"
                value={tagAccount}
                onChange={(e) => setTagAccount(e.target.value)}
                placeholder="Contoh: @namaakun atau namaakun"
                className="neu-inset w-full h-11 px-4 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE]"
              />
            </div>

            <div className={isQuotaExhausted ? 'md:col-span-4' : 'md:col-span-2'}>
              <button
                type="button"
                onClick={handleAccountSearch}
                disabled={
                  searching ||
                  isQuotaExhausted ||
                  connectedAccounts.length === 0 ||
                  !effectiveAccountId
                }
                className={`neu-btn-primary w-full min-h-11 py-2.5 px-4 rounded-xl text-sm font-semibold text-center leading-snug disabled:opacity-55 cursor-pointer disabled:cursor-not-allowed ${
                  isQuotaExhausted ? '' : 'whitespace-nowrap'
                }`}
              >
                {searching
                  ? 'Mencari...'
                  : isQuotaExhausted
                  ? `Batas ${dailyLimit} video hari ini tercapai`
                  : 'Cari Video'}
              </button>
            </div>
          </div>
        </form>

        {/* Direct Multi-Link Video Input (Dynamic: 100 TikTok, 50 Others) */}
        <div className="mt-6 pt-5 border-t border-[#D1D9E6]/70">
          <form
            onSubmit={handleDirectUrlSubmit}
            className="flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 min-w-0">
              <label
                htmlFor="direct-video-url"
                className="block text-xs font-semibold text-[#0B162C] mb-2"
              >
                Tambah via Link Video (Hingga {bulkLinkLimit} link sekaligus)
              </label>
              <textarea
                id="direct-video-url"
                rows={2}
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder={
                  bulkLinkLimit === MAX_TIKTOK_VIDEO_RESULTS
                    ? 'Tempel link video atau teks/page source profil TikTok (hingga 100 link sekaligus)...'
                    : 'Tempel link video atau teks/page source (hingga 50 link sekaligus)...'
                }
                className="neu-inset w-full px-4 py-2.5 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE] resize-y min-h-[60px]"
              />
            </div>

            <button
              type="button"
              onClick={handleDirectUrlSubmit}
              disabled={addingDirect || isQuotaExhausted}
              className={`neu-btn-secondary min-h-11 py-2.5 px-5 rounded-xl text-sm font-semibold text-center leading-snug shrink-0 disabled:opacity-55 cursor-pointer disabled:cursor-not-allowed ${
                isQuotaExhausted ? '' : 'whitespace-nowrap'
              }`}
            >
              {addingDirect
                ? 'Menarik Data...'
                : isQuotaExhausted
                ? `Batas ${dailyLimit} video hari ini tercapai`
                : 'Tambah Video'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
