import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'RekapView',
  description:
    'Aplikasi rekapitulasi views video media sosial dengan verifikasi bio akun, kunci anti-duplikat, dan ekspor Excel serta PDF.',
  openGraph: {
    title: 'RekapView',
    description:
      'Aplikasi rekapitulasi views video media sosial dengan verifikasi bio akun, kunci anti-duplikat, dan ekspor Excel serta PDF.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#F4F6FA] text-[#0B162C] antialiased">
        {children}
      </body>
    </html>
  );
}
