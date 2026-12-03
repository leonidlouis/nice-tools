'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, X } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Button } from '@/components/ui/button';
import { getTool } from '@/lib/catalog';
import { compatibleTools, passFileToTool } from '@/lib/tool-file-input';

export function StartWithFile() {
  const [file, setFile] = useState<File | null>(null);
  const router = useRouter();

  return (
    <section className="max-w-md space-y-2" aria-label="Start with a file">
      {!file ? (
        <DropZone inputId="start-with-file" accept="*/*" validator={() => true} multiple={false} className="min-h-24"
          instructionText="Start with a file" descriptionText="Drop a file to see compatible tools." onFilesAdded={([selected]) => setFile(selected ?? null)} />
      ) : (
        <div className="space-y-3 border p-3">
          <div className="flex items-center gap-2">
            <p className="min-w-0 truncate text-xs font-medium">{file.name}</p>
            <Button variant="ghost" size="icon-xs" className="ml-auto shrink-0" aria-label="Remove selected file" onClick={() => setFile(null)}><X /></Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {compatibleTools(file).map(slug => {
              const tool = getTool(slug);
              if (!tool) return null;
              return <Button key={slug} variant="outline" size="sm" onClick={() => { passFileToTool(tool.href, file); router.push(tool.href); }}>{tool.title}<ArrowRight /></Button>;
            })}
          </div>
        </div>
      )}
    </section>
  );
}
