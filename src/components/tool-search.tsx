"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { SearchPanel as SearchPanelType, SearchState } from "@/components/search-panel";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Panel = typeof SearchPanelType;

const SearchContext = createContext<{ open: () => void; preload: () => void } | null>(null);

// cmdk and the search UI load on first intent (hover/focus of a search button) or open.
let panelModule: Promise<Panel> | undefined;
const loadPanel = () => panelModule ??= import("@/components/search-panel").then(m => m.SearchPanel);

/**
 * ⌘K / Ctrl+K command search over the catalog. The query and filters
 * survive closing, so reopening returns to the previous results.
 */
export function ToolSearchProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [state, setState] = useState<SearchState>({ query: "", selected: "", category: "all", input: "All inputs" });
    const [SearchPanel, setSearchPanel] = useState<ComponentType<React.ComponentProps<Panel>> | null>(null);
    const update = useCallback((patch: Partial<SearchState>) => setState(s => ({ ...s, ...patch })), []);
    const preload = useCallback(() => {
        loadPanel().then(panel => setSearchPanel(() => panel), () => { panelModule = undefined; });
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((o) => !o);
            } else if (e.key === "/" && !isTyping(e.target)) {
                e.preventDefault();
                setOpen(true);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    useEffect(() => { if (open) preload(); }, [open, preload]);

    const go = useCallback((href: string) => {
        setOpen(false);
        router.push(href);
    }, [router]);

    const search = useMemo(() => ({ open: () => setOpen(true), preload }), [preload]);

    return (
        <SearchContext.Provider value={search}>
            {children}
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="top-[15vh] translate-y-0 overflow-hidden rounded-lg p-0 sm:max-w-2xl" showCloseButton={false}>
                    <DialogHeader className="sr-only">
                        <DialogTitle>Search tools</DialogTitle>
                        <DialogDescription>Find a tool by name, format or task</DialogDescription>
                    </DialogHeader>
                    {SearchPanel
                        ? <SearchPanel state={state} update={update} go={go} />
                        : <PendingInput value={state.query} change={query => update({ query })} />}
                </DialogContent>
            </Dialog>
        </SearchContext.Provider>
    );
}

/** Same look as the cmdk input; holds keystrokes typed while the panel chunk loads. */
function PendingInput({ value, change }: { value: string; change: (value: string) => void }) {
    return (
        <div className="flex h-11 items-center gap-2 border-b bg-muted/60 pl-2 text-popover-foreground">
            <Search className="size-4 shrink-0 text-muted-foreground opacity-50" />
            <input autoFocus aria-label="Search tools" placeholder="Search tools… e.g. jpeg to webp" value={value}
                onChange={e => change(e.target.value)} className="w-full text-sm outline-hidden" />
        </div>
    );
}

function isTyping(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function SearchButton({ className }: { className?: string }) {
    const search = useContext(SearchContext);
    return (
        <Button
            variant="outline"
            onClick={() => search?.open()}
            onPointerEnter={search?.preload}
            onFocus={search?.preload}
            className={cn("justify-start gap-2.5 bg-card px-3 text-sm font-normal text-muted-foreground shadow-none active:translate-0", className)}
        >
            <Search />
            <span className="min-w-0 flex-1 truncate text-left">Search all tools…</span>
            <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
        </Button>
    );
}
