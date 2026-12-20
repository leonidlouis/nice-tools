import type { Metadata } from 'next';
import Link from 'next/link';

// No canonical: the root layout's "./" would otherwise point 404s at /_not-found.
export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
  alternates: { canonical: null },
};

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-3 px-4 py-6">
      <h1 className="font-heading text-[clamp(1.65rem,2.8vw,2.35rem)] leading-[1.08] font-extrabold tracking-[-0.025em]">Page not found</h1>
      <p className="text-sm text-muted-foreground">This page doesn&apos;t exist. Search the tools from the homepage.</p>
      <Link href="/" className="self-start text-sm font-semibold text-accent-text underline underline-offset-2">Go to all tools</Link>
    </main>
  );
}
