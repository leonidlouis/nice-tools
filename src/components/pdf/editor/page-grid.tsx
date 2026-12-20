"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Copy, PencilLine, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { normalizeRotation, type PageItem } from "@/lib/pdf/editor-pages";
import { PageImage, shownSize } from "./page-image";
import type { PdfSource } from "./sources";
import { stage } from "@/components/workbench";

const THUMB = 132;

export type GridActions = {
    rotate?: (id: string, by: number) => void;
    duplicate?: (id: string) => void;
    remove?: (id: string) => void;
    move?: (from: number, to: number) => void;
    edit?: (id: string) => void;
};

/**
 * Thumbnail grid of the output pages. Click selects, shift-click selects a
 * run, ⌘/Ctrl-click toggles. Pages can be dragged into a new position or
 * moved with the arrow buttons.
 */
export function PageGrid({ items, sources, selected, onSelect, actions = {}, dimmed, badge, showSource }: {
    items: PageItem[];
    sources: PdfSource[];
    selected: Set<string>;
    onSelect?: (id: string, mode: "single" | "toggle" | "range") => void;
    actions?: GridActions;
    /** Pages that will not be in the output. */
    dimmed?: (item: PageItem) => boolean;
    badge?: (item: PageItem) => ReactNode;
    showSource?: boolean;
}) {
    const [dragging, setDragging] = useState<number | null>(null);
    const [over, setOver] = useState<number | null>(null);

    if (!items.length) return <p className={cn(stage, "py-10 text-center text-sm text-on-chassis-muted")}>No pages left.</p>;

    return (
        <div className={cn(stage, "p-3 sm:p-4")}>
        <ol aria-label="Pages" className="dark grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            {items.map((item, i) => {
                const source = sources[item.source];
                if (!source) return null;
                const size = shownSize(source, item.index, item.rotation);
                const scale = THUMB / Math.max(size.width, size.height);
                const isSelected = selected.has(item.id);
                const out = dimmed?.(item);
                return (
                    <li
                        key={item.id}
                        draggable={!!actions.move}
                        onDragStart={(e) => {
                            setDragging(i);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", String(i));
                        }}
                        onDragOver={(e) => {
                            if (dragging === null) return;
                            e.preventDefault();
                            setOver(i);
                        }}
                        onDragLeave={() => setOver((o) => (o === i ? null : o))}
                        onDrop={(e) => {
                            e.preventDefault();
                            if (dragging !== null) actions.move?.(dragging, i);
                            setDragging(null);
                            setOver(null);
                        }}
                        onDragEnd={() => {
                            setDragging(null);
                            setOver(null);
                        }}
                        className={cn(
                            "group relative flex flex-col items-center gap-1.5 rounded-md border-[1.5px] p-2 transition-colors",
                            isSelected ? "border-primary bg-primary/10" : "border-transparent hover:bg-chassis-2",
                            over === i && dragging !== i && "border-dashed border-primary",
                            dragging === i && "opacity-40",
                        )}
                    >
                        <button
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={`Page ${i + 1}${out ? ", excluded" : ""}`}
                            className={cn("grid h-[140px] w-full place-items-center outline-none focus-visible:ring-2 focus-visible:ring-ring", out && "opacity-35")}
                            onClick={(e) => onSelect?.(item.id, e.shiftKey ? "range" : e.metaKey || e.ctrlKey ? "toggle" : "single")}
                            onDoubleClick={() => actions.edit?.(item.id)}
                        >
                            <PageImage source={source} index={item.index} rotation={item.rotation} width={size.width * scale} renderSize={180} />
                        </button>
                        <div className="flex w-full items-center justify-between gap-1 text-xs">
                            <span className="tabular-nums">
                                {i + 1}
                                {showSource && <span className="text-muted-foreground"> · {sourceLabel(sources, item)}</span>}
                            </span>
                            {badge?.(item)}
                        </div>
                        <div className="flex flex-wrap justify-center gap-0.5 opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                            {actions.move && (
                                <Button variant="ghost" size="icon-xs" aria-label={`Move page ${i + 1} earlier`} disabled={i === 0} onClick={() => actions.move!(i, i - 1)}>
                                    <ChevronLeft />
                                </Button>
                            )}
                            {actions.rotate && (
                                <>
                                    <Button variant="ghost" size="icon-xs" aria-label={`Rotate page ${i + 1} left`} onClick={() => actions.rotate!(item.id, -90)}>
                                        <RotateCcw />
                                    </Button>
                                    <Button variant="ghost" size="icon-xs" aria-label={`Rotate page ${i + 1} right`} onClick={() => actions.rotate!(item.id, 90)}>
                                        <RotateCw />
                                    </Button>
                                </>
                            )}
                            {actions.duplicate && (
                                <Button variant="ghost" size="icon-xs" aria-label={`Duplicate page ${i + 1}`} onClick={() => actions.duplicate!(item.id)}>
                                    <Copy />
                                </Button>
                            )}
                            {actions.edit && (
                                <Button variant="ghost" size="icon-xs" aria-label={`Edit page ${i + 1}`} onClick={() => actions.edit!(item.id)}>
                                    <PencilLine />
                                </Button>
                            )}
                            {actions.remove && (
                                <Button variant="ghost" size="icon-xs" aria-label={`Delete page ${i + 1}`} onClick={() => actions.remove!(item.id)}>
                                    <Trash2 />
                                </Button>
                            )}
                            {actions.move && (
                                <Button variant="ghost" size="icon-xs" aria-label={`Move page ${i + 1} later`} disabled={i === items.length - 1} onClick={() => actions.move!(i, i + 1)}>
                                    <ChevronRight />
                                </Button>
                            )}
                        </div>
                        {item.rotation !== 0 && (
                            <span className="absolute top-1 right-1 rounded-sm bg-chassis-2 px-1 font-mono text-[10px] text-muted-foreground">
                                {normalizeRotation(item.rotation)}°
                            </span>
                        )}
                    </li>
                );
            })}
        </ol>
        </div>
    );
}

function sourceLabel(sources: PdfSource[], item: PageItem) {
    const letter = sources.length > 1 ? String.fromCharCode(65 + (item.source % 26)) : "";
    return `${letter}${item.index + 1}`;
}
