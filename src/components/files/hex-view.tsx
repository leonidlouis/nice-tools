"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { stage, stageBar } from "@/components/workbench";
import { findBytes, parseHexBytes } from "@/lib/file-tools";
import { cn } from "@/lib/utils";
import { ErrorNote, errorText } from "./shared";

const ROW_HEIGHT = 22;
/** Browsers stop laying out elements somewhere past 16 million px, so taller files scroll in proportion instead. */
const MAX_HEIGHT = 8_000_000;
/** Wheel, touch and page keys move less than this per event; on a capped view, more means the scrollbar was dragged. */
const JUMP = 5000;
const OVERSCAN = 12;
const CHUNK = 64 * 1024;
const CHARACTER_NAMES: Record<number, string> = { 0: "Null", 9: "Tab", 10: "Line feed", 13: "Carriage return", 27: "Escape", 32: "Space", 127: "Delete" };

const printable = (byte: number) => byte >= 32 && byte <= 126;
const hex = (value: number, length: number) => value.toString(16).toUpperCase().padStart(length, "0");

function parseOffset(text: string) {
    return /^0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : /^\d+$/.test(text) ? Number(text) : NaN;
}

/** Scrolling hex and ASCII view that reads only the bytes near the visible rows. `highlight` marks where two compared files differ. */
export function HexView({ file, highlight }: { file: File; highlight?: number }) {
    const id = useId();
    const marked = highlight !== undefined && highlight < file.size ? highlight : null;
    const scroller = useRef<HTMLDivElement>(null);
    const scroll = useRef({ real: 0, shift: 0 });
    const topOffset = useRef(Math.min(highlight ?? 0, file.size));
    const search = useRef<AbortController | null>(null);
    const [box, setBox] = useState({ width: 0, height: 0 });
    const [view, setView] = useState({ top: 0, shift: 0 });
    const [loaded, setLoaded] = useState<{ start: number; bytes: Uint8Array } | null>(null);
    const [cursor, setCursor] = useState<number | null>(marked);
    const [match, setMatch] = useState<{ start: number; length: number } | null>(null);
    const [query, setQuery] = useState("");
    const [mode, setMode] = useState<"text" | "hex">("text");
    const [searching, setSearching] = useState(false);
    const [message, setMessage] = useState("");
    const [draft, setDraft] = useState("");
    const [error, setError] = useState("");

    const digits = Math.max(6, (file.size - 1).toString(16).length);
    const fits = (columns: number, fontSize: number) => box.width >= (digits + 3 + columns * 4) * fontSize * 0.6 + 16;
    const columns = fits(16, 12) ? 16 : 8;
    const large = fits(columns, 13);
    const rowCount = Math.ceil(file.size / columns);
    const fullHeight = rowCount * ROW_HEIGHT;
    const height = Math.min(fullHeight, MAX_HEIGHT);
    const maxTop = Math.max(0, fullHeight - box.height);
    const ratio = height > box.height ? maxTop / (height - box.height) : 1;
    const firstRow = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN);
    const lastRow = box.width ? Math.min(rowCount, Math.ceil((view.top + box.height) / ROW_HEIGHT) + OVERSCAN) : 0;
    const chunk = Math.floor((firstRow * columns) / CHUNK);

    useEffect(() => {
        const element = scroller.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setBox({ width: element.clientWidth, height: element.clientHeight }));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => () => search.current?.abort(), []);

    useEffect(() => {
        let live = true;
        const start = Math.max(0, chunk - 1) * CHUNK;
        file.slice(start, (chunk + 2) * CHUNK).arrayBuffer().then(
            (buffer) => { if (live) setLoaded({ start, bytes: new Uint8Array(buffer) }); },
            (cause) => { if (live) setError(errorText(cause, "The bytes could not be read.")); },
        );
        return () => { live = false; };
    }, [file, chunk]);

    function scrollTo(next: number) {
        const element = scroller.current;
        if (!element) return;
        const top = Math.max(0, Math.min(next, maxTop));
        element.scrollTop = top / ratio;
        scroll.current = { real: element.scrollTop, shift: ratio === 1 ? 0 : top - element.scrollTop };
        topOffset.current = Math.floor(top / ROW_HEIGHT) * columns;
        setView({ top, shift: scroll.current.shift });
    }

    // Rows hold a different number of bytes after a width change, so keep the same bytes in view.
    const measured = box.width > 0;
    useEffect(() => {
        if (measured) scrollTo((Math.floor(topOffset.current / columns) - (topOffset.current === highlight ? 3 : 0)) * ROW_HEIGHT);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the row length changes
    }, [columns, measured]);

    function onScroll() {
        const real = scroller.current!.scrollTop;
        const jumped = Math.abs(real - scroll.current.real) > JUMP;
        const top = jumped || ratio === 1 ? real * ratio : real + scroll.current.shift;
        const stuck = (real <= 0 && top > 0) || (real >= height - box.height - 1 && top < maxTop);
        if (ratio !== 1 && (stuck || top < 0 || top > maxTop)) return scrollTo(top);
        scroll.current = { real, shift: ratio === 1 ? 0 : top - real };
        topOffset.current = Math.max(0, Math.floor(top / ROW_HEIGHT)) * columns;
        setView({ top, shift: scroll.current.shift });
    }

    /** Selects a byte, scrolling only when its row is out of view. */
    function select(offset: number, context = 0) {
        setCursor(offset);
        const row = Math.floor(offset / columns) * ROW_HEIGHT;
        if (row < view.top) scrollTo(row - context * ROW_HEIGHT);
        else if (row + ROW_HEIGHT > view.top + box.height) scrollTo(context ? row - context * ROW_HEIGHT : row + ROW_HEIGHT - box.height);
    }

    function onKeyDown(event: React.KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const page = Math.max(1, Math.floor(box.height / ROW_HEIGHT) - 1) * columns;
        const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, PageUp: -page, PageDown: page, Home: -file.size, End: file.size };
        const step = steps[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const isEdge = event.key === "Home" || event.key === "End";
        const next = cursor === null && !isEdge ? topOffset.current : (cursor ?? 0) + step;
        select(Math.max(0, Math.min(next, file.size - 1)));
    }

    function resetSearch() {
        search.current?.abort();
        setSearching(false);
        setMatch(null);
        setMessage("");
        setError("");
    }

    async function find(backwards: boolean) {
        resetSearch();
        const needle = mode === "hex" ? parseHexBytes(query) : new TextEncoder().encode(query);
        if (!needle?.length) {
            setError(mode === "hex" ? "Enter whole hex bytes, for example FF D8 or 0xFFD8." : "Enter the text to find.");
            return;
        }
        const controller = new AbortController();
        search.current = controller;
        setSearching(true);
        const { signal } = controller;
        const atMatch = match !== null && cursor === match.start;
        const from = (cursor ?? topOffset.current) + (atMatch ? (backwards ? -1 : 1) : 0);
        try {
            let start = await findBytes(file, needle, from, { backwards, signal });
            const wrapped = start === null;
            if (wrapped) start = await findBytes(file, needle, backwards ? file.size : 0, { backwards, signal });
            if (start === null) {
                setMessage(mode === "text" && parseHexBytes(query) ? "No match as text. Switch to Hex to search for these bytes." : "No match in this file.");
            } else {
                setMatch({ start, length: needle.length });
                setMessage(`Found at ${start.toLocaleString("en-US")} (0x${hex(start, 1)})${wrapped ? `, continued from the ${backwards ? "end" : "start"}` : ""}.`);
                select(start, 3);
            }
        } catch (cause) {
            if (!signal.aborted) setError(errorText(cause, "The file could not be searched."));
        }
        if (!signal.aborted) setSearching(false);
    }

    function jump(event: React.FormEvent) {
        event.preventDefault();
        const offset = parseOffset(draft.trim());
        if (!(offset < file.size)) {
            setError(`Enter a byte offset from 0 to ${(file.size - 1).toLocaleString("en-US")}, in decimal or 0x hex.`);
            return;
        }
        setError("");
        select(offset, 3);
    }

    if (file.size === 0) return <p role="status" className="rounded-md border bg-card p-3 text-sm">This file is empty. There are no bytes to show.</p>;

    const byteAt = (offset: number) => loaded?.bytes[offset - loaded.start];
    const cellClass = (offset: number, byte: number | undefined) => {
        const found = match && offset >= match.start && offset < match.start + match.length;
        return cn(
            "inline-block cursor-pointer text-center",
            (byte === undefined || !printable(byte)) && "text-on-chassis-muted/75",
            found && "bg-fam-sec text-chassis",
            offset === marked && "bg-destructive text-chassis",
            offset === cursor && "outline-2 -outline-offset-1 outline-primary",
            offset === cursor && !found && offset !== marked && "bg-primary/30 text-on-chassis",
        );
    };
    const current = cursor === null ? undefined : byteAt(cursor);

    return (
        <div className="flex min-w-0 flex-col gap-2">
            <div className={cn(stage, "dark min-w-0 overflow-hidden")}>
                <div className={cn(stageBar, "gap-y-2 px-2 sm:px-3")}>
                    <form role="search" onSubmit={(event) => { event.preventDefault(); find(false); }} className="flex min-w-0 flex-[1_1_18rem] items-center gap-1.5">
                        <Input
                            aria-label={mode === "hex" ? "Find hex bytes" : "Find text (case-sensitive)"}
                            placeholder={mode === "hex" ? "FF D8" : "Find text"}
                            value={query}
                            onChange={(event) => { setQuery(event.target.value); resetSearch(); }}
                            onKeyDown={(event) => { if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); find(true); } }}
                            className="flex-1 font-mono text-foreground"
                            spellCheck={false}
                            autoCapitalize="off"
                            autoComplete="off"
                        />
                        <ToggleGroup type="single" value={mode} onValueChange={(next) => { if (next) { setMode(next as typeof mode); resetSearch(); } }} variant="outline" size="lg" spacing={1} aria-label="Search for">
                            <ToggleGroupItem value="text">Text</ToggleGroupItem>
                            <ToggleGroupItem value="hex">Hex</ToggleGroupItem>
                        </ToggleGroup>
                        {searching ? (
                            <Button variant="outline" onClick={resetSearch}><X /> Cancel</Button>
                        ) : (
                            <>
                                <Button variant="outline" size="icon" aria-label="Previous match" onClick={() => find(true)}><ChevronUp /></Button>
                                <Button variant="outline" size="icon" type="submit" aria-label="Next match"><ChevronDown /></Button>
                            </>
                        )}
                    </form>
                    <form onSubmit={jump} className="flex items-center gap-1.5">
                        <Input aria-label="Go to byte offset, decimal or 0x hex" placeholder="Offset or 0x…" value={draft} onChange={(event) => setDraft(event.target.value)} className="w-32 font-mono text-foreground pointer-coarse:w-40" spellCheck={false} autoComplete="off" />
                        <Button type="submit" variant="outline">Go</Button>
                    </form>
                </div>
                <div
                    ref={scroller}
                    role="grid"
                    tabIndex={0}
                    aria-label={`Bytes of ${file.name}`}
                    aria-rowcount={rowCount}
                    aria-colcount={columns + 1}
                    aria-activedescendant={cursor === null ? undefined : `${id}-${cursor}`}
                    onScroll={onScroll}
                    onKeyDown={onKeyDown}
                    onClick={(event) => {
                        const cell = (event.target as Element).closest<HTMLElement>("[data-offset]");
                        if (cell) setCursor(Number(cell.dataset.offset));
                    }}
                    className={cn(highlight === undefined ? "max-h-[max(16rem,46vh)]" : "max-h-[max(14rem,34vh)]", "overflow-x-hidden overflow-y-auto font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", large ? "text-[13px]" : "text-[12px]")}
                >
                    <div role="rowgroup" className="relative" style={{ height }}>
                        {Array.from({ length: Math.max(0, lastRow - firstRow) }, (_, index) => {
                            const row = firstRow + index;
                            const start = row * columns;
                            const offsets = Array.from({ length: Math.min(columns, file.size - start) }, (_, column) => start + column);
                            return (
                                <div key={row} role="row" aria-rowindex={row + 1} className="absolute left-2 flex whitespace-pre" style={{ top: row * ROW_HEIGHT - view.shift, height: ROW_HEIGHT, lineHeight: `${ROW_HEIGHT}px` }}>
                                    <span role="rowheader" className="mr-[1ch] text-on-chassis-muted">{hex(start, digits)}</span>
                                    <span role="presentation" style={{ width: `${columns * 3 + 1}ch` }}>
                                        {offsets.map((offset, column) => {
                                            const byte = byteAt(offset);
                                            return (
                                                <span key={offset} id={`${id}-${offset}`} role="gridcell" aria-selected={offset === cursor} data-offset={offset} className={cn("w-[3ch]", column === 8 && "ml-[1ch]", cellClass(offset, byte))}>
                                                    {byte === undefined ? "··" : hex(byte, 2)}
                                                </span>
                                            );
                                        })}
                                    </span>
                                    <span aria-hidden className="ml-[1ch]">
                                        {offsets.map((offset) => {
                                            const byte = byteAt(offset);
                                            return <span key={offset} data-offset={offset} className={cn("w-[1ch]", cellClass(offset, byte))}>{byte !== undefined && printable(byte) ? String.fromCharCode(byte) : "·"}</span>;
                                        })}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-chassis-border bg-chassis-2 px-3 py-2 font-mono text-xs">
                    <p role="status" className="flex flex-wrap gap-x-4 gap-y-1">
                        {cursor === null ? <span className="text-on-chassis-muted">Select a byte to see its value.</span> : (
                            [
                                ["Offset", `${cursor.toLocaleString("en-US")} (0x${hex(cursor, 1)})`],
                                ...(current === undefined ? [] : [
                                    ["Hex", hex(current, 2)],
                                    ["Dec", String(current)],
                                    ["Bin", current.toString(2).padStart(8, "0")],
                                    ["Char", CHARACTER_NAMES[current] ?? (printable(current) ? String.fromCharCode(current) : "Not printable")],
                                ]),
                            ].map(([label, value]) => <span key={label}><span className="text-on-chassis-muted">{label}</span> {value}</span>)
                        )}
                    </p>
                    <p role="status" className="text-on-chassis-muted">{searching ? "Searching…" : message}</p>
                </div>
            </div>
            <ErrorNote message={error} />
        </div>
    );
}
