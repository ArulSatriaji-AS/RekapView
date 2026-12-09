'use client';

import { RekapLogo } from './RekapLogo';

interface LandingUser {
  id: number;
  username: string;
}

interface LandingPageProps {
  currentUser: LandingUser | null;
  onEnterGuestMode: () => void;
  onEnterDashboard: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onLogout: () => void;
}

const FEATURES = [
  {
    title: 'Filter Hashtag Otomatis',
    description:
      'Tarik daftar video terbaru dari akun terhubung dan saring langsung berdasarkan hashtag atau kata kunci deskripsi.',
  },
  {
    title: 'Kunci Anti-Duplikat',
    description:
      'Setiap video yang sudah diekspor langsung dikunci otomatis agar tidak pernah masuk hitungan ganda di laporan berikutnya.',
  },
  {
    title: 'Export Excel & PDF Siap Kirim',
    description:
      'Unduh tabel laporan lengkap berisi link video aktif, nama talent, status tayang, dan total views dalam satu klik.',
  },
];

export function LandingPage({
  currentUser,
  onEnterGuestMode,
  onEnterDashboard,
  onOpenAuth,
  onLogout,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0B162C] flex flex-col">
      {/* Header Landing Page */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 py-6 flex items-center justify-between gap-4">
        <RekapLogo theme="light" />

        <div className="flex items-center gap-3">
          {currentUser ? (
            <>
              <span className="hidden sm:inline-block text-sm font-semibold text-[#0B162C]/80 mr-1">
                {currentUser.username}
              </span>
              <button
                type="button"
                onClick={onEnterDashboard}
                className="neu-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                Buka Dashboard
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="neu-btn-secondary px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                Keluar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="neu-btn-secondary px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="neu-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                Daftar
              </button>
            </>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 pt-8 pb-16 sm:pt-14 sm:pb-24 flex flex-col justify-center">
        <section className="neu-extruded rounded-2xl p-7 sm:p-12 lg:p-14 text-center max-w-4xl mx-auto w-full">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#0B162C] leading-[1.15]">
            Rekap Views Video Media Sosial Otomatis &amp; Anti-Duplikat.
          </h1>
          <p className="mt-5 text-base sm:text-lg text-[#0B162C]/75 max-w-2xl mx-auto leading-relaxed">
            Tarik data views berdasarkan hashtag, kunci video yang sudah dilaporkan agar tidak terhitung ganda, dan ekspor ke Excel maupun PDF dalam satu klik.
          </p>

          <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
            {currentUser ? (
              <button
                type="button"
                onClick={onEnterDashboard}
                className="neu-btn-primary w-full sm:w-auto px-7 py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
              >
                Lanjutkan ke Dashboard
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onEnterGuestMode}
                  className="neu-btn-primary w-full sm:w-auto px-7 py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
                >
                  Coba Langsung Tanpa Daftar
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="neu-btn-secondary w-full sm:w-auto px-7 py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
                >
                  Daftar untuk Simpan Akun
                </button>
              </>
            )}
          </div>
        </section>

        {/* 3 Kartu Keunggulan Singkat */}
        <section
          aria-label="Keunggulan RekapView"
          className="mt-10 sm:mt-12 grid grid-cols-1 md:grid-cols-3 gap-6"
        >
          {FEATURES.map((feat, idx) => (
            <div
              key={feat.title}
              className="neu-extruded rounded-2xl p-6 sm:p-7 flex flex-col justify-between"
            >
              <div>
                <div className="neu-inset w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold text-[#1F54DE] mb-4">
                  0{idx + 1}
                </div>
                <h2 className="text-lg font-bold text-[#0B162C]">
                  {feat.title}
                </h2>
                <p className="mt-2 text-sm text-[#0B162C]/72 leading-relaxed">
                  {feat.description}
                </p>
              </div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
