"use client";

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { toolsByCategory, type Tool } from "@/lib/catalog";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { familyClasses } from "@/lib/category-family";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export type SearchState = { query: string; selected: string; category: string; input: string };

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

/** The search dialog's contents, loaded on first open so cmdk stays out of the startup bundle. */
export function SearchPanel({ state, update, go }: {
    state: SearchState;
    update: (patch: Partial<SearchState>) => void;
    go: (href: string) => void;
}) {
    const groups = useMemo(() => toolsByCategory(), []);
    const { query, selected, category, input } = state;

    return (
        <Command value={selected} onValueChange={selected => update({ selected })}>
            <CommandInput autoFocus placeholder="Search tools… e.g. jpeg to webp" value={query} onValueChange={query => update({ query })} />
            <div className="flex flex-wrap gap-2 px-2 pb-2">
                <SearchFilter label="Filter by category" value={category}
                    options={[{ value: "all", label: "All categories" }, ...groups.map(group => ({ value: group.id, label: group.label }))]}
                    change={category => update({ category, selected: "" })} />
                <SearchFilter label="Filter by input" value={input}
                    options={inputOptions.map(label => ({ label, value: label }))}
                    change={input => update({ input, selected: "" })} />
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
                                    onSelect={() => go(tool.href)}
                                >
                                    <Icon className={familyClasses(group.id).text} />
                                    <span className="truncate font-medium">{tool.title}</span>
                                    <span className="ml-auto hidden truncate pl-4 text-muted-foreground sm:block">{tool.description}</span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    );
                })}
            </CommandList>
        </Command>
    );
}
