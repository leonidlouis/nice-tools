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
import { familyClasses } from '@/lib/category-family';
import { cn } from '@/lib/utils';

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
    <section aria-label="Your tools" className="border-b-[1.5px] border-frame bg-card py-6.5">
      <div className="mx-auto grid w-full max-w-[1320px] items-start gap-6 px-4 sm:px-6 md:grid-cols-2 lg:px-10">
        {[
          { heading: 'Pinned tools', note: 'Stored in this browser · limit 20', paths: pinned },
          { heading: 'Recently used', note: 'Stored in this browser', paths: recent.filter(path => !pinned.includes(path)) },
        ].map(({ heading, note, paths }) => paths.length > 0 && (
          <div key={heading} className="min-w-0">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-2.5">
              <h2 className="font-heading text-[17px] font-bold">{heading}</h2>
              <span className="font-mono text-[11.5px] text-muted-foreground">{note}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {paths.map(path => {
                const tool = toolAtPath(path);
                return tool && (
                  <Link key={path} href={path} prefetch={false}
                    className="inline-flex items-center gap-2 rounded-md border-[1.5px] border-border bg-background px-3 py-1.5 text-[13.5px] font-semibold transition-colors hover:border-frame hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className={cn('size-2 shrink-0 rounded-[2px]', familyClasses(tool.category).swatch)} aria-hidden="true" />
                    {tool.title}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
