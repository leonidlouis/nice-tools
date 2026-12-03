'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { DownloadCloud, Loader2, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toolAtPath } from '@/lib/tool-library';
import { offlineStatus, prepareOffline } from '@/lib/tool-offline';

export function OfflineTool() {
  const path = usePathname();
  const [state, setState] = useState<{ path: string; status: 'working' | 'ready' | 'error' } | null>(null);
  useEffect(() => {
    if (!toolAtPath(path)) return;
    let active = true;
    void offlineStatus(path).then(result => {
      if (active) setState(current => result.ready
        ? { path, status: 'ready' }
        : current?.path === path && current.status === 'ready' ? null : current);
    }).catch(() => {});
    return () => { active = false; };
  }, [path]);
  if (!toolAtPath(path)) return null;

  const current = state?.path === path ? state.status : undefined;
  const label = current === 'ready' ? 'Available offline' : 'Prepare for offline use';
  async function prepare() {
    setState({ path, status: 'working' });
    try {
      const result = await prepareOffline(path);
      setState({ path, status: result.ready ? 'ready' : 'error' });
    } catch {
      setState({ path, status: 'error' });
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} disabled={current === 'working'} onClick={() => void prepare()}>
          {current === 'ready' ? <WifiOff className="text-primary" /> : current === 'working' ? <Loader2 className="animate-spin" /> : <DownloadCloud />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{current === 'error' ? 'Could not prepare. Reconnect and try again.' : current === 'ready' ? 'Available offline. Click to refresh the cached copy.' : 'Use the tool online first, then prepare it for offline use.'}</TooltipContent>
    </Tooltip>
  );
}
