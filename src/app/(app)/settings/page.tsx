import type { Metadata } from 'next';
import { LocalSettings } from '@/components/local-settings';
import { pageMetadata } from '@/lib/seo';

// Per-browser preferences: no search value, so keep it out of the index but let crawlers follow links.
export const metadata: Metadata = pageMetadata({
  title: 'Settings',
  description: 'Manage preferences and local data on this browser.',
  path: '/settings',
  index: false,
});

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:py-8">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Manage preferences and local data on this browser.</p>
      </div>
      <LocalSettings />
      <section className="space-y-2 border-t pt-4" aria-label="Privacy">
        <h2 className="text-sm font-semibold">Privacy</h2>
        <p className="text-sm text-muted-foreground">Files, pasted text, and results stay on your device. Site analytics use the public page path, basic actions, and page performance timings. Analytics respect Do Not Track and Global Privacy Control.</p>
      </section>
    </div>
  );
}
