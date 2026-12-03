'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  emptyLibrarySnapshot, librarySnapshot, onLibraryChange, recordToolVisit, togglePinnedTool, toolAtPath,
} from '@/lib/tool-library';

const useToolLibrary = () => useSyncExternalStore(onLibraryChange, librarySnapshot, emptyLibrarySnapshot);

export function CurrentToolPin() {
  const pathname = usePathname();
  const { pinned } = useToolLibrary();
  const [failedPath, setFailedPath] = useState('');
  useEffect(() => { recordToolVisit(pathname); }, [pathname]);

  if (!toolAtPath(pathname)) return null;
  const saved = pinned.includes(pathname);
  const label = saved ? 'Unpin tool' : 'Pin tool';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={saved} onClick={() => setFailedPath(togglePinnedTool(pathname) ? '' : pathname)}>
          <Star className={saved ? 'fill-current text-primary' : undefined} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{failedPath === pathname ? 'Could not save this pin. The limit is 20 tools.' : label}</TooltipContent>
    </Tooltip>
  );
}

export function ToolLibrary() {
  const { pinned, recent } = useToolLibrary();
  if (!pinned.length && !recent.length) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {[
        { heading: 'Pinned tools', paths: pinned },
        { heading: 'Recently used', paths: recent.filter(path => !pinned.includes(path)) },
      ].map(({ heading, paths }) => paths.length > 0 && (
        <section key={heading} aria-label={heading} className="space-y-2">
          <h2 className="text-sm font-semibold">{heading}</h2>
          <div className="flex flex-wrap gap-1.5">
            {paths.map(path => {
              const tool = toolAtPath(path);
              return tool && <Link key={path} href={path} prefetch={false} className="border px-2.5 py-1 text-xs hover:bg-muted">{tool.title}</Link>;
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
