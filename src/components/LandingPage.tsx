'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
      'Setiap video yang sudah ditandai langsung dikunci agar tidak pernah masuk hitungan ganda di laporan berikutnya.',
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
  const sliderRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const activeSlideRef = useRef(0);
  const isPausedRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);

  const scrollToSlide = useCallback((index: number) => {
    const container = sliderRef.current;
    const card = cardRefs.current[index];
    if (!container || !card) return;
    if (container.scrollWidth <= container.clientWidth + 4) return;

    const targetLeft =
      card.offsetLeft - (container.clientWidth - card.clientWidth) / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (isPausedRef.current) return;
      const container = sliderRef.current;
      if (!container || container.scrollWidth <= container.clientWidth + 4) {
        return;
      }
      const nextIndex = (activeSlideRef.current + 1) % FEATURES.length;
      activeSlideRef.current = nextIndex;
      setActiveSlide(nextIndex);
      scrollToSlide(nextIndex);
    }, 3000);

    return () => {
      window.clearInterval(intervalId);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, [scrollToSlide]);

  function handlePauseInteraction() {
    isPausedRef.current = true;
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }

  function handleResumeInteraction() {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      isPausedRef.current = false;
    }, 2500);
  }

  function handleSliderScroll() {
    const container = sliderRef.current;
    if (!container || container.scrollWidth <= container.clientWidth + 4) return;

    const viewportCenter = container.scrollLeft + container.clientWidth / 2;
    let closestIdx = 0;
    let closestDist = Infinity;

    cardRefs.current.forEach((card, idx) => {
      if (!card) return;
      const cardCenter = card.offsetLeft + card.clientWidth / 2;
      const dist = Math.abs(cardCenter - viewportCenter);
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = idx;
      }
    });

    if (closestIdx !== activeSlideRef.current) {
      activeSlideRef.current = closestIdx;
      setActiveSlide(closestIdx);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0B162C] flex flex-col overflow-x-hidden w-full max-w-full">
      {/* Header Landing Page */}
      <header className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-5 flex items-center justify-between gap-2">
        <RekapLogo
          theme="light"
          iconClassName="h-6 sm:h-8 w-auto"
          textClassName="text-base sm:text-xl"
        />

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {currentUser ? (
            <>
              <span className="hidden sm:inline-block text-sm font-semibold text-[#0B162C]/80 mr-1">
                {currentUser.username}
              </span>
              <button
                type="button"
                onClick={onEnterDashboard}
                className="neu-btn-primary px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buka Dashboard
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="neu-btn-secondary px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Keluar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="neu-btn-secondary px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="neu-btn-primary px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Daftar
              </button>
            </>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-0 sm:px-6 pt-5 pb-12 sm:pt-12 sm:pb-24 flex flex-col justify-center">
        <div className="px-4 sm:px-0 w-full">
          <section className="neu-extruded rounded-2xl p-6 sm:p-12 lg:p-14 text-center max-w-4xl mx-auto w-full">
            <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#0B162C] leading-[1.18]">
              Rekap Views Video Media Sosial Otomatis &amp; Anti-Duplikat.
            </h1>
            <p className="mt-4 sm:mt-5 text-sm sm:text-lg text-[#0B162C]/75 max-w-2xl mx-auto leading-relaxed">
              Tarik data views berdasarkan hashtag, kunci video yang sudah dilaporkan agar tidak terhitung ganda, dan ekspor ke Excel maupun PDF dalam satu klik.
            </p>

            <div className="mt-7 sm:mt-9 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
              {currentUser ? (
                <button
                  type="button"
                  onClick={onEnterDashboard}
                  className="neu-btn-primary w-full sm:w-auto px-6 py-3 sm:px-7 sm:py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
                >
                  Lanjutkan ke Dashboard
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onEnterGuestMode}
                    className="neu-btn-primary w-full sm:w-auto px-5 py-3 sm:px-7 sm:py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Coba Langsung Tanpa Daftar
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="neu-btn-secondary w-full sm:w-auto px-5 py-3 sm:px-7 sm:py-3.5 rounded-xl text-sm sm:text-base font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Daftar untuk Simpan Akun
                  </button>
                </>
              )}
            </div>
          </section>
        </div>

        {/* 3 Kartu Keunggulan: Auto-Slide & Swipe Slider di HP, 3 Kolom Sejajar di Desktop */}
        <section
          ref={sliderRef}
          aria-label="Keunggulan RekapView"
          onScroll={handleSliderScroll}
          onTouchStart={handlePauseInteraction}
          onTouchEnd={handleResumeInteraction}
          onTouchCancel={handleResumeInteraction}
          onMouseEnter={handlePauseInteraction}
          onMouseLeave={handleResumeInteraction}
          className="mt-8 sm:mt-12 flex flex-row md:grid md:grid-cols-3 overflow-x-auto md:overflow-visible snap-x snap-mandatory gap-4 px-4 md:px-0 pb-4 w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {FEATURES.map((feat, idx) => (
            <div
              key={feat.title}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className="neu-extruded rounded-2xl p-6 sm:p-7 flex flex-col justify-between w-[82vw] max-w-[320px] md:w-auto md:max-w-none shrink-0 snap-center"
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

        {/* Indikator Slide Mobile */}
        <div
          className="flex md:hidden items-center justify-center gap-2 mt-1"
          aria-label="Indikator slide keunggulan"
        >
          {FEATURES.map((feat, idx) => {
            const isActive = idx === activeSlide;
            return (
              <button
                key={feat.title}
                type="button"
                aria-label={`Tampilkan keunggulan 0${idx + 1}: ${feat.title}`}
                aria-current={isActive ? 'true' : 'false'}
                onClick={() => {
                  activeSlideRef.current = idx;
                  setActiveSlide(idx);
                  scrollToSlide(idx);
                }}
                className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                  isActive ? 'w-6 bg-[#1F54DE]' : 'w-2 bg-[#0B162C]/20'
                }`}
              />
            );
          })}
        </div>
      </main>
    </div>
  );
}
