'use client';

import { useEffect, useState } from 'react';
import {
  AccountRecord,
  PLATFORMS,
  Platform,
  generateVerificationCode,
  normalizeUsername,
} from '@/lib/rekap-utils';

const PENDING_STORAGE_KEY = 'rekapview_pending_account';

interface AccountManagerProps {
  connectedAccounts: AccountRecord[];
  onAccountConnected: (account: AccountRecord) => void;
  onAccountDeleted: (accountId: number) => void;
  onRefreshAccounts: () => Promise<void>;
}

export function AccountManager({
  connectedAccounts,
  onAccountConnected,
  onAccountDeleted,
  onRefreshAccounts,
}: AccountManagerProps) {
  const [platform, setPlatform] = useState<Platform>('YouTube');
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const [pendingAccount, setPendingAccount] = useState<AccountRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Hydrate pendingAccount from localStorage if present
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PENDING_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as AccountRecord;
        if (parsed && parsed.verification_code && parsed.username) {
          setPendingAccount(parsed);
        }
      }
    } catch {
      // ignore localStorage read errors
    }
  }, []);

  function persistPendingAccount(next: AccountRecord | null) {
    setPendingAccount(next);
    try {
      if (next) {
        window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(PENDING_STORAGE_KEY);
      }
    } catch {
      // ignore localStorage write errors
    }
  }

  async function handleCreateCode() {
    setFormError(null);
    setVerifyFeedback(null);
    setSuccessNotice(null);

    const normalized = normalizeUsername(platform, username);
    if (!normalized || normalized.length < 2) {
      setFormError('Masukkan username akun yang valid terlebih dahulu.');
      return;
    }

    const localCode = generateVerificationCode();
    const instantPending: AccountRecord = {
      id: Date.now(),
      platform,
      username: normalized,
      verification_code: localCode,
      status: 'pending',
      created_at: new Date().toISOString(),
    };

    // Show Verification Box immediately without waiting for network response
    persistPendingAccount(instantPending);
    setCopied(false);
    setUsername('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({
          action: 'create',
          platform,
          username: normalized,
          verification_code: localCode,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          account?: AccountRecord;
          message?: string;
        };
        if (data.account) {
          if (data.account.status === 'connected') {
            onAccountConnected(data.account);
            persistPendingAccount(null);
            setSuccessNotice(
              data.message ||
                `Akun ${data.account.platform} (${data.account.username}) sudah terhubung.`
            );
            await onRefreshAccounts();
            return;
          }
          // Sync DB id into pendingAccount only if user still has this same code active
          setPendingAccount((curr) => {
            if (!curr || curr.verification_code !== localCode) return curr;
            const synced = { ...curr, id: data.account!.id };
            try {
              window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(synced));
            } catch {
              // ignore storage errors
            }
            return synced;
          });
        }
      }
    } catch {
      // Verification box stays visible using local React state & localStorage
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyCode() {
    if (!pendingAccount) return;
    try {
      await navigator.clipboard.writeText(pendingAccount.verification_code);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleVerifyBio() {
    if (!pendingAccount) return;
    setVerifyFeedback(null);
    setSuccessNotice(null);
    setVerifying(true);

    try {
      const res = await fetch('/api/accounts/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({
          id: pendingAccount.id,
          platform: pendingAccount.platform,
          username: pendingAccount.username,
          verification_code: pendingAccount.verification_code,
        }),
      });

      const data = (await res.json()) as {
        connected?: boolean;
        account?: AccountRecord;
        message?: string;
      };

      if (data.connected) {
        const connectedAcc: AccountRecord = data.account ?? {
          ...pendingAccount,
          status: 'connected',
        };
        persistPendingAccount(null);
        onAccountConnected(connectedAcc);
        setSuccessNotice(
          data.message ||
            `Akun ${connectedAcc.platform} (${connectedAcc.username}) berhasil terhubung.`
        );
        await onRefreshAccounts();
      } else {
        setVerifyFeedback({
          type: 'error',
          text:
            data.message ||
            `Kode ${pendingAccount.verification_code} belum ditemukan di bio/deskripsi profil. Pastikan sudah disimpan lalu coba lagi.`,
        });
      }
    } catch {
      setVerifyFeedback({
        type: 'error',
        text: `Gagal memeriksa bio profil untuk ${pendingAccount.username}. Silakan coba lagi.`,
      });
    } finally {
      setVerifying(false);
    }
  }

  async function handleCancelPending() {
    if (!pendingAccount) return;
    const idToDelete = pendingAccount.id;
    persistPendingAccount(null);
    setVerifyFeedback(null);
    setFormError(null);

    try {
      await fetch(`/api/accounts?id=${idToDelete}`, {
        method: 'DELETE',
        headers: { 'X-Requested-With': 'RekapView' },
      });
      await onRefreshAccounts();
    } catch {
      // ignore cleanup error
    }
  }

  async function handleDeleteConnected(account: AccountRecord) {
    setDeletingId(account.id);
    setSuccessNotice(null);
    try {
      await fetch(`/api/accounts?id=${account.id}`, {
        method: 'DELETE',
        headers: { 'X-Requested-With': 'RekapView' },
      });
    } catch {
      // Continue deleting from local state + localStorage
    } finally {
      onAccountDeleted(account.id);
      setDeletingId(null);
      await onRefreshAccounts();
    }
  }

  return (
    <section id="akun" className="space-y-6">
      {/* Form Koneksi Akun + Kotak Verifikasi */}
      <div className="neu-extruded rounded-2xl p-6 md:p-8">
        <h2 className="text-xl font-bold text-[#0B162C]">
          Koneksi Akun Media Sosial
        </h2>
        <p className="mt-1.5 text-sm text-[#0B162C]/70">
          Verifikasi kepemilikan akun menggunakan kode singkat di bio atau deskripsi profil.
        </p>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
          <div className="sm:col-span-4">
            <label
              htmlFor="account-platform"
              className="block text-xs font-semibold text-[#0B162C] mb-2"
            >
              Platform
            </label>
            <select
              id="account-platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform)}
              className="neu-inset w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#0B162C] focus:outline-2 focus:outline-[#1F54DE]"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="account-username"
              className="block text-xs font-semibold text-[#0B162C] mb-2"
            >
              Username
            </label>
            <input
              id="account-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateCode();
                }
              }}
              placeholder="Contoh: @Insight_Cuan"
              className="neu-inset w-full h-11 px-4 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE]"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCreateCode}
              className="neu-btn-primary w-full h-11 px-4 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Membuat Kode...' : 'Buat Kode Bio'}
            </button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="mt-4 px-4 py-3 rounded-xl text-sm font-medium neu-inset text-[#B91C1C]"
          >
            {formError}
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="mt-4 px-4 py-3 rounded-xl text-sm font-medium neu-inset text-[#1F54DE]"
          >
            {successNotice}
          </div>
        )}

        {/* Kotak Verifikasi Neumorphism tepat di bawah form input username */}
        {pendingAccount && (
          <div
            data-testid="verification-box"
            className="mt-6 neu-inset rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0B162C]">
                <span>{pendingAccount.platform}</span>
                <span aria-hidden="true">·</span>
                <span>{pendingAccount.username}</span>
              </div>
              <span className="text-xs font-semibold text-[#1F54DE]">
                Menunggu Verifikasi Bio
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <code
                data-testid="bio-code-value"
                className="font-mono text-3xl font-bold tracking-widest text-[#0B162C]"
              >
                {pendingAccount.verification_code}
              </code>
              <button
                type="button"
                onClick={handleCopyCode}
                className="neu-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {copied ? 'Tersalin!' : 'Salin Kode'}
              </button>
            </div>

            <p className="text-sm text-[#0B162C]/75">
              Tempel kode ini di bio/deskripsi profil Anda, lalu klik tombol verifikasi di bawah.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={handleVerifyBio}
                className="neu-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                {verifying ? 'Memeriksa Bio...' : 'Cek Bio & Hubungkan'}
              </button>

              <button
                type="button"
                disabled={verifying}
                onClick={handleCancelPending}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#0B162C]/70 hover:text-[#0B162C] transition-colors disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
            </div>

            {verifyFeedback && (
              <div
                role="alert"
                className="pt-1 text-sm font-medium text-[#B91C1C]"
              >
                {verifyFeedback.text}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Kartu Akun Terhubung HANYA dirender jika connectedAccounts.length > 0 */}
      {connectedAccounts.length > 0 && (
        <div
          data-testid="connected-accounts-card"
          className="neu-extruded rounded-2xl p-6 md:p-8"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-[#0B162C]">
              Akun Terhubung
            </h3>
            <span className="text-xs font-semibold tabular-nums text-[#0B162C]/70">
              {connectedAccounts.length} akun
            </span>
          </div>

          <div className="neu-inset rounded-2xl p-4">
            <ul className="divide-y divide-[#D1D9E6]/70">
              {connectedAccounts.map((acc) => (
                <li
                  key={`${acc.platform}-${acc.username}`}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-semibold text-[#0B162C] truncate">
                        {acc.username}
                      </span>
                      <span className="inline-block px-2 py-0.5 rounded-md bg-[#1F54DE] text-white text-[11px] font-semibold whitespace-nowrap">
                        Terhubung
                      </span>
                    </div>
                    <p className="text-xs text-[#0B162C]/65 mt-0.5">
                      {acc.platform}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === acc.id}
                    onClick={() => handleDeleteConnected(acc)}
                    aria-label={`Hapus akun ${acc.platform} ${acc.username}`}
                    className="neu-btn-secondary px-3.5 py-1.5 rounded-lg text-xs font-semibold text-[#0B162C] whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    {deletingId === acc.id ? 'Menghapus...' : 'Hapus'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
