"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Search } from "lucide-react";
import { toolsByCategory, type Tool } from "@/lib/catalog";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
const inputOptions = ["All inputs", "Text", "Image", "PDF", "Video", "Audio", "CSV", "File"];

function toolInputs(tool: Tool): string[] {
    if (tool.slug === "images-to-pdf") return ["Image"];
    if (["text-to-pdf", "markdown-to-pdf", "text-favicon"].includes(tool.slug)) return ["Text"];
    if (tool.slug === "placeholder-image") return [];
    if (tool.slug === "qr-scanner") return ["Image"];
    if (tool.slug.startsWith("gif-maker")) return ["Image"];
    if (tool.slug === "gif-frames") return ["Image"];
    if (tool.slug === "release-pack") return ["Image", "Video"];
    if (tool.slug === "normalize-audio") return ["Audio"];
    if (tool.engine === "subtitles") return ["Text", "File", "Video"];
    if (tool.category === "pdf") return ["PDF"];
    if (tool.category === "media" && tool.engine !== "action") return [tool.slug.startsWith("audio-") ? "Audio" : "Video"];
    if (["image", "image-composition", "image-sharing", "photo", "icon", "screenshot", "quick-image", "social-image", "recipe"].includes(tool.engine) ||
        ["image-compressor", "svg-optimizer", "exif-stripper", "color-palette", "image-color-blindness"].includes(tool.slug)) return ["Image"];
    if (tool.engine === "csv" || /^(csv-|tsv-)/.test(tool.slug)) return ["CSV", "Text"];
    if (tool.engine === "files" || ["file-hash", "encrypt-file", "decrypt-file"].includes(tool.slug)) return ["File"];
    return tool.slug === "base64" ? ["Text", "File"] : ["Text"];
}

function SearchFilter({ label, value, options, change }: { label: string; value: string; options: { value: string; label: string }[]; change: (value: string) => void }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" aria-label={label}>{options.find(option => option.value === value)?.label}<ChevronDown /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={value} onValueChange={change}>
                    {options.map(option => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/**
 * ⌘K / Ctrl+K command search over the catalog. The query and highlighted item
 * survive closing, so reopening returns to the previous results.
 */
export function ToolSearchProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState("");
    const [category, setCategory] = useState("all");
    const [input, setInput] = useState("All inputs");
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
                    <div className="flex flex-wrap gap-2 px-2 pb-2">
                        <SearchFilter label="Filter by category" value={category}
                            options={[{ value: "all", label: "All categories" }, ...groups.map(group => ({ value: group.id, label: group.label }))]}
                            change={value => { setCategory(value); setSelected(""); }} />
                        <SearchFilter label="Filter by input" value={input}
                            options={inputOptions.map(label => ({ label, value: label }))}
                            change={value => { setInput(value); setSelected(""); }} />
                    </div>
                    <CommandList className="max-h-[60vh]">
                        <CommandEmpty>No tool matches that search.</CommandEmpty>
                        {groups.filter(group => category === "all" || group.id === category).map((group) => {
                            const Icon = CATEGORY_ICONS[group.id];
                            const tools = group.tools.filter(tool => input === "All inputs" || toolInputs(tool).includes(input));
                            if (!tools.length) return null;
                            return (
                                <CommandGroup key={group.id} heading={group.label}>
                                    {tools.map((tool) => (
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
