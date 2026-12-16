import type { NextConfig } from "next";

const extraAllowedOrigins: string[] = [];
if (process.env.APP_URL) {
  try {
    const parsed = new URL(process.env.APP_URL);
    if (parsed.hostname) {
      extraAllowedOrigins.push(parsed.hostname);
    }
  } catch {
    // Ignore invalid APP_URL
  }
}

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "@tobyg74/tiktok-api-dl",
    "btch-downloader",
    "playwright",
    "exceljs",
  ],
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "**.localhost",
    "**.run.app",
    "**.google.com",
    "**.corp.google.com",
    "**.vercel.app",
    ...extraAllowedOrigins,
  ],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
