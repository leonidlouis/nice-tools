"use client";

import { useMemo, useState } from "react";
import { UnfoldVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { foldDiff, type DiffLine } from "@/lib/line-diff";
import { cn } from "@/lib/utils";

const PAGE = 1000;
const LONG_LINE = 2000;
const marks = { same: " ", added: "+", removed: "-" };

/** Matches each removed line with the added line that replaced it, when a block has as many of both. */
function pairChanges(lines: readonly DiffLine[]) {
    const pairs = new Map<DiffLine, string>();
    for (let start = 0; start < lines.length; start++) {
        const block: DiffLine[] = [];
        while (start < lines.length && lines[start].kind !== "same") block.push(lines[start++]);
        const removed = block.filter((line) => line.kind === "removed");
        const added = block.filter((line) => line.kind === "added");
        if (removed.length !== added.length) continue;
        removed.forEach((line, index) => {
            pairs.set(line, added[index].text);
            pairs.set(added[index], line.text);
        });
    }
    return pairs;
}

/** Splits a line into the text around its changed part, clipping very long lines near the change. */
function splitChange(text: string, other: string | undefined) {
    let head = 0;
    let tail = 0;
    if (other !== undefined) {
        const shared = Math.min(text.length, other.length);
        while (head < shared && text[head] === other[head]) head++;
        while (tail < shared - head && text[text.length - 1 - tail] === other[other.length - 1 - tail]) tail++;
    }
    const parts = head + tail === 0 ? ["", "", text] : [text.slice(0, head), text.slice(head, text.length - tail), text.slice(text.length - tail)];
    if (text.length <= LONG_LINE) return parts;
    const clip = (part: string, length: number) => part.length > length ? `${part.slice(0, length)}…` : part;
    return [parts[0].length > 300 ? `…${parts[0].slice(-300)}` : parts[0], clip(parts[1], 1000), clip(parts[2], 600)];
}

export function LineDiffView({ lines }: { lines: readonly DiffLine[] }) {
    const sections = useMemo(() => foldDiff(lines), [lines]);
    const pairs = useMemo(() => pairChanges(lines), [lines]);
    const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
    const [limit, setLimit] = useState(PAGE);

    // Only `limit` lines reach the page, so a huge rewrite does not stall it.
    const visible: typeof sections = [];
    let room = limit;
    for (const section of sections) {
        if (room <= 0) break;
        const folded = section.folded && !opened.has(section.start);
        const end = folded ? section.end : Math.min(section.end, section.start + room);
        visible.push({ ...section, end, folded });
        room -= folded ? 1 : end - section.start;
    }
    const remaining = lines.length - (visible.at(-1)?.end ?? 0);
    const digits = String(lines.length).length;

    return (
        <div role="region" aria-label="Line differences" tabIndex={0} className="max-h-[max(18rem,58vh)] overflow-y-auto py-2 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            {visible.map((section) => section.folded ? (
                <button
                    key={section.start}
                    type="button"
                    onClick={() => setOpened(new Set(opened).add(section.start))}
                    className="my-1 flex w-full items-center gap-2 bg-chassis-2 px-3 py-1.5 text-left text-on-chassis-muted outline-none hover:text-on-chassis focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                    <UnfoldVertical className="size-3.5" aria-hidden />
                    Show {(section.end - section.start).toLocaleString("en-US")} unchanged lines
                </button>
            ) : (
                <div key={section.start}>
                    {lines.slice(section.start, section.end).map((line, index) => {
                        const [head, changed, tail] = splitChange(line.text, pairs.get(line));
                        const added = line.kind === "added";
                        return (
                            <div key={index} className={cn("flex px-2", added && "bg-success/15", line.kind === "removed" && "bg-destructive/15")}>
                                {[line.before, line.after].map((number, side) => (
                                    <span key={side} className="shrink-0 pr-[1ch] text-right text-on-chassis-muted select-none" style={{ width: `${digits + 1}ch` }}>
                                        {number !== undefined && <span className="sr-only">{side ? "New line " : "Old line "}</span>}{number}
                                    </span>
                                ))}
                                <span className={cn("w-[2ch] shrink-0 font-bold select-none", added ? "text-success" : "text-destructive")}>
                                    <span aria-hidden>{marks[line.kind]}</span>
                                    {line.kind !== "same" && <span className="sr-only">{line.kind}: </span>}
                                </span>
                                <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                                    {head}{changed && <mark className={cn("rounded-[2px] text-chassis", added ? "bg-success" : "bg-destructive")}>{changed}</mark>}{tail}
                                </span>
                            </div>
                        );
                    })}
                </div>
            ))}
            {remaining > 0 && (
                <div className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>Show more lines</Button>
                    <span className="text-on-chassis-muted">{remaining.toLocaleString("en-US")} more lines</span>
                </div>
            )}
        </div>
    );
}
