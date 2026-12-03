"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { toolsByCategory } from "@/lib/catalog";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";

const SearchContext = createContext<(() => void) | null>(null);

/**
 * ⌘K / Ctrl+K command search over the catalog. The query and highlighted item
 * survive closing, so reopening returns to the previous results.
 */
export function ToolSearchProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState("");
    const groups = useMemo(() => toolsByCategory(), []);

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

    const openSearch = useCallback(() => setOpen(true), []);

    return (
        <SearchContext.Provider value={openSearch}>
            {children}
            <CommandDialog open={open} onOpenChange={setOpen} title="Search tools" description="Find a tool by name, format or task">
                <Command value={selected} onValueChange={setSelected}>
                    <CommandInput placeholder="Search tools… e.g. jpeg to webp" value={query} onValueChange={setQuery} />
                    <CommandList className="max-h-[60vh]">
                        <CommandEmpty>No tool matches that search.</CommandEmpty>
                        {groups.map((group) => {
                            const Icon = CATEGORY_ICONS[group.id];
                            return (
                                <CommandGroup key={group.id} heading={group.label}>
                                    {group.tools.map((tool) => (
                                        <CommandItem
                                            key={tool.slug}
                                            value={tool.slug}
                                            keywords={[tool.title, tool.description, ...tool.keywords, ...tool.covers]}
                                            onSelect={() => {
                                                setOpen(false);
                                                router.push(tool.href);
                                            }}
                                        >
                                            <Icon className="text-muted-foreground" />
                                            <span className="truncate">{tool.title}</span>
                                            <span className="ml-auto hidden truncate pl-4 text-muted-foreground sm:block">{tool.description}</span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            );
                        })}
                    </CommandList>
                </Command>
            </CommandDialog>
        </SearchContext.Provider>
    );
}

function isTyping(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function SearchButton({ className }: { className?: string }) {
    const openSearch = useContext(SearchContext);
    return (
        <Button
            variant="outline"
            onClick={() => openSearch?.()}
            className={cn("justify-start gap-2 text-muted-foreground", className)}
        >
            <Search />
            <span className="min-w-0 flex-1 truncate text-left">Search tools…</span>
            <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
        </Button>
    );
}
