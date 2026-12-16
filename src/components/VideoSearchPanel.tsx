'use client';

import { useState, FormEvent, SyntheticEvent } from 'react';
import {
  AccountRecord,
  MAX_VIDEO_RESULTS,
  VideoItem,
  parseBulkVideoUrls,
} from '@/lib/rekap-utils';

interface VideoSearchPanelProps {
  connectedAccounts: AccountRecord[];
  guestLockedIds?: string[];
  searching: boolean;
  onSearchResults: (
    videos: VideoItem[],
    mode: 'replace' | 'append',
    note?: string,
    unfilteredVideos?: VideoItem[]
  ) => void;
  onSearchStart: () => void;
  onSearchError: (message: string) => void;
}

export function VideoSearchPanel({
  connectedAccounts,
  guestLockedIds = [],
  searching,
  onSearchResults,
  onSearchStart,
  onSearchError,
}: VideoSearchPanelProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [keyword, setKeyword] = useState('');
  const [tagAccount, setTagAccount] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [addingDirect, setAddingDirect] = useState(false);

  const effectiveAccountId =
    selectedAccountId && connectedAccounts.some((a) => String(a.id) === selectedAccountId)
      ? selectedAccountId
      : connectedAccounts[0]
      ? String(connectedAccounts[0].id)
      : '';

  async function handleAccountSearch(e?: FormEvent | SyntheticEvent) {
    e?.preventDefault();
    if (!effectiveAccountId) {
      onSearchError('Hubungkan minimal satu akun terlebih dahulu untuk mencari video.');
      return;
    }

    const selectedAccount = connectedAccounts.find(
      (a) => String(a.id) === effectiveAccountId
    );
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
        error?: string;
      };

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
        serverUnfiltered.length > 0 ? serverUnfiltered : undefined
      );
    } catch {
      onSearchError('Gagal menghubungi server saat mencari video.');
    }
  }

  async function handleDirectUrlSubmit(e?: FormEvent | SyntheticEvent) {
    e?.preventDefault();
    const rawText = directUrl.trim();
    if (!rawText) {
      onSearchError(
        'Tempelkan minimal satu link video (atau teks/page source) YouTube, TikTok, Instagram, atau Facebook.'
      );
      return;
    }

    const parsedUrls = parseBulkVideoUrls(rawText, MAX_VIDEO_RESULTS);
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
      };

      if (!res.ok || data.error) {
        onSearchError(data.error || 'Gagal mengambil data dari link video.');
        return;
      }

      setDirectUrl('');
      onSearchResults(data.videos ?? [], 'append', data.note);
    } catch {
      onSearchError('Terjadi gangguan saat membaca link video.');
    } finally {
      setAddingDirect(false);
    }
  }

  return (
    <section id="pencarian" className="scroll-mt-24">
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
              disabled={connectedAccounts.length === 0}
              className="neu-inset w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#0B162C] disabled:opacity-60 focus:outline-2 focus:outline-[#1F54DE]"
            >
              {connectedAccounts.length === 0 ? (
                <option value="">Belum ada akun terhubung</option>
              ) : (
                connectedAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.platform} · {acc.username}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Baris 2: 2 Kolom Sejajar (Hashtag & Tag Akun) + Tombol Cari Video */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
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

            <div className="md:col-span-5">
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

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleAccountSearch}
                disabled={searching || connectedAccounts.length === 0}
                className="neu-btn-primary w-full h-11 px-5 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-55 cursor-pointer"
              >
                {searching ? 'Mencari...' : 'Cari Video'}
              </button>
            </div>
          </div>
        </form>

        {/* Direct Multi-Link Video Input (Up to 50 Links) */}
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
                Tambah via Link Video (Hingga {MAX_VIDEO_RESULTS} link sekaligus)
              </label>
              <textarea
                id="direct-video-url"
                rows={2}
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="Tempel link video atau teks/page source profil TikTok (hingga 50 link sekaligus)..."
                className="neu-inset w-full px-4 py-2.5 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE] resize-y min-h-[60px]"
              />
            </div>

            <button
              type="button"
              onClick={handleDirectUrlSubmit}
              disabled={addingDirect}
              className="neu-btn-secondary h-11 px-5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-55 cursor-pointer"
            >
              {addingDirect ? 'Menarik Data...' : 'Tambah Video'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
