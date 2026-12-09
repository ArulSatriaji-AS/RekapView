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
    'Rekap views video media sosial otomatis, anti-duplikat, dan siap ekspor ke Excel maupun PDF.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/logo.png', type: 'image/png' },
    ],
    shortcut: '/icon.svg',
    apple: '/logo.png',
  },
  openGraph: {
    title: 'RekapView',
    description:
      'Rekap views video media sosial otomatis, anti-duplikat, dan siap ekspor ke Excel maupun PDF.',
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
