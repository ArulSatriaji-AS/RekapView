'use client';

import { useEffect, useState } from 'react';
import { AccountRecord, ExportVideoPayload } from '@/lib/rekap-utils';
import { RekapLogo } from './RekapLogo';

export interface AuthUser {
  id: number;
  username: string;
}

interface AuthModalProps {
  isOpen: boolean;
  initialMode: 'login' | 'register';
  guestAccounts: AccountRecord[];
  guestReported: ExportVideoPayload[];
  onClose: () => void;
  onSuccess: (user: AuthUser, syncedCount: number) => void;
}

export function AuthModal({
  isOpen,
  initialMode,
  guestAccounts,
  guestReported,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  async function handleSubmit() {
    setError(null);
    const trimmedUser = username.trim();
    if (trimmedUser.length < 3) {
      setError('Nama / Username minimal 3 karakter.');
      return;
    }
    if (password.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RekapView',
        },
        body: JSON.stringify({
          action: mode,
          username: trimmedUser,
          password,
          guestAccounts,
          guestReported,
        }),
      });

      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: AuthUser;
        syncedCount?: number;
        error?: string;
      };

      if (!res.ok || !data.authenticated || !data.user) {
        setError(data.error || 'Gagal memproses autentikasi.');
        return;
      }

      setUsername('');
      setPassword('');
      onSuccess(data.user, data.syncedCount ?? 0);
    } catch {
      setError('Gagal menghubungi server. Periksa koneksi Anda lalu coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B162C]/45 backdrop-blur-[2px]"
    >
      <div className="neu-extruded rounded-2xl w-full max-w-md p-6 sm:p-8 space-y-5 relative">
        <div className="flex items-center justify-between gap-3">
          <RekapLogo theme="light" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form"
            className="neu-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            Tutup
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="neu-inset rounded-xl p-1.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              mode === 'login'
                ? 'bg-[#1F54DE] text-white shadow-sm'
                : 'text-[#0B162C]/75 hover:text-[#0B162C]'
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              mode === 'register'
                ? 'bg-[#1F54DE] text-white shadow-sm'
                : 'text-[#0B162C]/75 hover:text-[#0B162C]'
            }`}
          >
            Daftar
          </button>
        </div>

        <div>
          <h2 id="auth-modal-title" className="text-xl font-bold text-[#0B162C]">
            {mode === 'register' ? 'Buat Akun Baru' : 'Masuk ke RekapView'}
          </h2>
          <p className="mt-1 text-xs text-[#0B162C]/70">
            {mode === 'register'
              ? 'Simpan akun terhubung dan riwayat laporan video Anda secara permanen.'
              : 'Masuk dengan Nama / Username dan Password yang sudah terdaftar.'}
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="auth-username"
              className="block text-xs font-semibold text-[#0B162C] mb-1.5"
            >
              Nama / Username
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="Contoh: tim_konten"
              className="neu-inset w-full h-11 px-4 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE]"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold text-[#0B162C] mb-1.5"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="Minimal 6 karakter"
              className="neu-inset w-full h-11 px-4 rounded-xl text-sm text-[#0B162C] placeholder:text-[#0B162C]/40 focus:outline-2 focus:outline-[#1F54DE]"
            />
            {mode === 'register' && (
              <p className="mt-1.5 text-[11px] text-[#0B162C]/65">
                Simpan password Anda karena pendaftaran tidak menggunakan email
              </p>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="neu-inset rounded-xl px-4 py-2.5 text-xs font-medium text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="neu-btn-primary w-full h-11 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
        >
          {submitting
            ? 'Memproses...'
            : mode === 'register'
            ? 'Daftar Sekarang'
            : 'Masuk'}
        </button>
      </div>
    </div>
  );
}
