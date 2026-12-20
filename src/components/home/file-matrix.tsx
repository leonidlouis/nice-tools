"use client";

import Link from "next/link";
import { getTool } from "@/lib/catalog";
import { compatibleTools } from "@/lib/tool-file-input";

// Extensions mirror compatibleTools(); the tool list comes from it, so the table can't drift from the drop bay.
const rows = [
    { label: "Images", extensions: ".jpg .png .webp .avif .heic .svg .gif .bmp", sample: "x.png" },
    { label: "PDF", extensions: ".pdf", sample: "x.pdf" },
    { label: "Video", extensions: ".mp4 .mov .webm .mkv .avi", sample: "x.mp4" },
    { label: "Audio", extensions: ".mp3 .wav .m4a .flac .ogg .aac", sample: "x.mp3" },
    { label: "ZIP archives", extensions: ".zip", sample: "x.zip" },
    { label: "Tables", extensions: ".csv .tsv", sample: "x.csv" },
    { label: "Markdown", extensions: ".md .markdown", sample: "x.md" },
    { label: "Encrypted files", extensions: ".ntenc", sample: "x.ntenc" },
    { label: "Anything else", extensions: "any other file", sample: "x.bin" },
].map(row => ({ ...row, tools: compatibleTools(new File([], row.sample)).flatMap(slug => getTool(slug) ?? []) }));

/** File type → tools table for the home page, built from the drop bay's real routing. */
export function FileMatrix() {
    return (
        <div className="overflow-hidden rounded-lg border-[1.5px] border-frame bg-card">
            <table className="w-full border-collapse text-left max-md:block">
                <thead className="max-md:hidden">
                    <tr className="border-b-[1.5px] border-frame bg-muted font-heading text-sm">
                        <th scope="col" className="px-4.5 py-3 font-bold">File type</th>
                        <th scope="col" className="px-4.5 py-3 font-bold">Recognized extensions</th>
                        <th scope="col" className="px-4.5 py-3 font-bold">Opens in</th>
                    </tr>
                </thead>
                <tbody className="max-md:block">
                    {rows.map(row => (
                        <tr key={row.label} className="border-b border-border align-top last:border-b-0 max-md:block max-md:px-4 max-md:py-3.5">
                            <th scope="row" className="px-4.5 py-3 text-sm font-bold max-md:block max-md:p-0">{row.label}</th>
                            <td className="px-4.5 py-3 font-mono text-[12.5px] text-muted-foreground max-md:mt-1.5 max-md:block max-md:p-0">{row.extensions}</td>
                            <td className="px-4.5 py-3 max-md:mt-2 max-md:block max-md:p-0">
                                <div className="flex flex-wrap gap-1.5">
                                    {row.tools.map(tool => (
                                        <Link key={tool.slug} href={tool.href} prefetch={false}
                                            className="rounded-[4px] border border-border bg-background px-2.25 py-0.75 text-[13px] font-medium transition-colors hover:border-frame hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                            {tool.title}
                                        </Link>
                                    ))}
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
