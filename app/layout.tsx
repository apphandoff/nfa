import type { Metadata, Viewport } from 'next';
import { Cormorant_Upright, Geist_Mono, Maven_Pro, Shantell_Sans } from 'next/font/google';
import './globals.css';

const cormorantUpright = Cormorant_Upright({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-cormorant',
  display: 'swap',
  preload: true,
});

const mavenPro = Maven_Pro({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-maven',
  display: 'swap',
  preload: true,
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-geist-mono',
  display: 'swap',
  preload: true,
});

const shantellSans = Shantell_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-shantell',
  display: 'swap',
  preload: false,
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#000000',
};

export const metadata: Metadata = {
  title: 'nfa',
  description:
    'next first action — quiet personal task focus and infinite agenda canvases.',
  openGraph: {
    title: 'nfa',
    description:
      'next first action — quiet personal task focus and infinite agenda canvases.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'nfa',
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('nfa-theme')||'space';var r=p==='auto'?(window.matchMedia('(prefers-color-scheme: light)').matches?'paper':'space'):(p==='paper'?'paper':'space');document.documentElement.dataset.theme=r;var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute('content',r==='paper'?'#F5F5F5':'#000000');}}catch(e){document.documentElement.dataset.theme='space';}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="space"
      suppressHydrationWarning
      className={`${cormorantUpright.variable} ${mavenPro.variable} ${geistMono.variable} ${shantellSans.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text-1)] antialiased">
        {children}
      </body>
    </html>
  );
}
