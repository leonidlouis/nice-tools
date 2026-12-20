'use client';

import { useState } from 'react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { clearRecipes } from '@/lib/recipes';
import { SCREENSHOT_SLUGS, storageKey } from '@/lib/screenshot-kit';
import { RELEASE_PACK_STORAGE_KEY } from '@/lib/release-pack';
import { clearToolLibrary } from '@/lib/tool-library';
import { clearOffline } from '@/lib/tool-offline';
import { panel } from '@/components/workbench';

export function LocalSettings() {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const { setTheme } = useTheme();

  function clearProjects() {
    try {
      clearRecipes();
      SCREENSHOT_SLUGS.forEach(slug => localStorage.removeItem(storageKey(slug)));
      localStorage.removeItem(RELEASE_PACK_STORAGE_KEY);
      setStatus('Saved recipes and workflow settings cleared.');
    } catch {
      setStatus('The browser did not allow these settings to be cleared.');
    }
  }

  async function removeOffline() {
    setBusy(true);
    try {
      const response = await clearOffline();
      setStatus(response.ok ? 'Offline copies cleared.' : 'The browser did not allow offline copies to be cleared.');
    } catch {
      setStatus('The browser did not allow offline copies to be cleared.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`space-y-4 ${panel}`}>
      <p className="text-sm text-muted-foreground">Run a tool while online, then use its offline button in the header to keep a copy with the assets it loaded.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setStatus(clearToolLibrary() ? 'Pinned and recent tools cleared.' : 'The browser did not allow the tool library to be cleared.')}>
          Clear pinned and recent tools
        </Button>
        <Button variant="outline" size="sm" onClick={clearProjects}>Clear saved recipe and workflow settings</Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void removeOffline()}>Clear offline copies</Button>
        <Button variant="outline" size="sm" onClick={() => { setTheme('system'); setStatus('System theme selected.'); }}>Use system theme</Button>
      </div>
      <p className="text-xs text-muted-foreground empty:sr-only" aria-live="polite">{status}</p>
    </div>
  );
}
