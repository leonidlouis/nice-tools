'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Button } from '@/components/ui/button';
import { getTool } from '@/lib/catalog';
import { compatibleTools, passFileToTool } from '@/lib/tool-file-input';
import { formatBytes } from '@/lib/utils';

const inputId = 'start-with-file';

/** Opens the bay's file picker from elsewhere on the page (the hero's push plate). */
export function ChooseFileButton() {
  return (
    <Button size="lg" onClick={() => document.getElementById(inputId)?.click()}>
      Drop a file to start
    </Button>
  );
}

/** The hero's dark drop bay: pick or drop a file, then hand it to a compatible tool. */
export function StartWithFile() {
  const [file, setFile] = useState<File | null>(null);
  const router = useRouter();
  const tools = file ? compatibleTools(file).flatMap(slug => getTool(slug) ?? []) : [];

  return (
    <section aria-labelledby="start-with-file-title"
      className="flex min-w-0 flex-col gap-4 rounded-lg border-[1.5px] border-frame bg-chassis p-[clamp(18px,2.2vw,26px)] text-on-chassis shadow-plate">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-chassis-border pb-3">
        <h2 id="start-with-file-title" className="flex items-center gap-2.5 font-heading text-[17px] font-bold">
          <span className="size-2.25 shrink-0 rounded-full bg-[#3ee089]" aria-hidden="true" />
          Start with a file
        </h2>
        <span className="font-mono text-[13px] text-on-chassis-muted">Local only · stays on device</span>
      </div>

      <DropZone inputId={inputId} accept="*/*" validator={() => true} multiple={false}
        instructionText="Drop any file here"
        descriptionText="Images, PDFs, video, audio, ZIP, CSV, Markdown and encrypted files"
        onFilesAdded={([selected]) => setFile(selected ?? null)}
        className="min-h-40 rounded-md border-[1.5px]! border-[#525866]! bg-chassis-2 bg-[repeating-linear-gradient(-45deg,rgb(255_255_255/2%)_0_8px,transparent_8px_16px)] hover:border-primary! hover:bg-primary/10! [&_.rounded-full]:rounded-md [&_.rounded-full]:bg-primary/15 [&_.rounded-full]:p-2 [&_.rounded-full]:text-[#ff7e47] [&_h3]:text-base [&_h3]:text-on-chassis [&_p]:text-on-chassis-muted [&_svg]:size-5! [&>div]:gap-2.5! [&>div]:p-5!" />

      <div aria-live="polite" className="flex flex-col gap-2.5 border-t border-chassis-border pt-3.5">
        {file ? (
          <>
            <div className="flex items-center gap-2.5 text-sm">
              <span className="min-w-0 truncate font-mono font-semibold">{file.name}</span>
              <span className="ml-auto shrink-0 font-mono text-[13px] text-on-chassis-muted">{formatBytes(file.size, 1)}</span>
              <button type="button" aria-label="Remove selected file" onClick={() => setFile(null)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-on-chassis-muted hover:bg-chassis-2 hover:text-on-chassis focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <X className="size-4" />
              </button>
            </div>
            <p className="text-sm text-on-chassis-muted">Open it in one of these tools:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {tools.map(tool => (
                <button key={tool.slug} type="button" onClick={() => { passFileToTool(tool.href, file); router.push(tool.href); }}
                  className="flex flex-col gap-0.5 rounded-md border border-chassis-border bg-chassis-2 px-3.5 py-3 text-left transition-colors hover:border-primary hover:bg-[#272b33] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="text-[14.5px] font-semibold">{tool.title}</span>
                  <span className="text-[13.5px] leading-snug text-on-chassis-muted">{tool.description}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm leading-relaxed text-on-chassis-muted">
            The file stays in this tab. Pick one and the matching tools appear here; open a tool and the file goes
            straight into it.
          </p>
        )}
      </div>
    </section>
  );
}
