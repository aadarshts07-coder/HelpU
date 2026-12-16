import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import Navbar from '@/components/Navbar';
import TopLoadingBar from '@/components/TopLoadingBar';
import CookieConsentBanner from '@/components/CookieConsentBanner';
import MobileFocusHelper from '@/components/MobileFocusHelper';
import AddToHomeScreenHint from '@/components/AddToHomeScreenHint';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'HELP U — Autonomous AI Job Application & Resume Agent',
  description:
    'AI-driven career assistant that builds your ATS resume, discovers matching jobs, applies automatically via Playwright, and tracks progress.',
  manifest: '/manifest.webmanifest',
  applicationName: 'HELP U',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'HELP U',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#4f46e5',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-[100dvh] bg-slate-50 antialiased text-slate-900 font-sans">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-indigo-600 focus:text-white focus:text-sm focus:font-bold focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>
        <TopLoadingBar />
        <MobileFocusHelper />
        <Navbar />
        <div id="main-content">{children}</div>
        <AddToHomeScreenHint />
        <CookieConsentBanner />
      </body>
    </html>
  );
}
