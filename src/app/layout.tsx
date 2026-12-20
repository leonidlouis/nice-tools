import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import SiteAnalytics from "@/components/site-analytics";
import { ThemeProvider } from "@/components/theme-provider";
import { pageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo";

const figtree = Figtree({
  variable: "--font-sans",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  ...pageMetadata({
    title: SITE_NAME,
    description: "Free, private browser tools for images, PDFs, video, audio, code, and everyday tasks.",
    path: "/",
  }),
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  keywords: ['tools', 'browser tools', 'privacy', 'free', 'image compression', 'bylouis'],
  metadataBase: new URL(SITE_URL),

  icons: {
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.json',

  authors: [{ name: 'Louis', url: 'https://bylouis.io' }],
  creator: 'Louis',
  publisher: 'Louis',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ebebe4' },
    { media: '(prefers-color-scheme: dark)', color: '#111316' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${figtree.variable} ${bricolage.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <SiteAnalytics />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
