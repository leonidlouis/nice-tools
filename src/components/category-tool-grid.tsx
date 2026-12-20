"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { familyClasses } from "@/lib/category-family";
import { TOOLS, toolsByCategory, type CategoryId } from "@/lib/catalog";
import { cn } from "@/lib/utils";

// Rendered from the client catalog so the flight payload carries no tool markup.
const groups = toolsByCategory();
const defaultCategory = groups[0].id;

// The open drawer lives in the URL hash, so /#pdf (tool breadcrumbs) opens the PDF drawer.
const onHashChange = (notify: () => void) => {
    window.addEventListener("hashchange", notify);
    return () => window.removeEventListener("hashchange", notify);
};
const hashCategory = (): CategoryId => groups.find(group => `#${group.id}` === window.location.hash)?.id ?? defaultCategory;

function openDrawer(id: CategoryId) {
    window.history.replaceState(null, "", `#${id}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** The home page's drawer explorer: twelve category buttons and the open drawer's full tool list. */
export function CategoryExplorer() {
    const selected = useSyncExternalStore(onHashChange, hashCategory, () => defaultCategory);
    const [filter, setFilter] = useState({ category: selected, text: "" });
    const group = groups.find(g => g.id === selected) ?? groups[0];
    const query = filter.category === selected ? filter.text.trim().toLowerCase() : "";
    const tools = query
        ? group.tools.filter(tool => `${tool.title} ${tool.description} ${tool.keywords.join(" ")}`.toLowerCase().includes(query))
        : group.tools;

    return (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
            <div className="grid grid-cols-2 gap-2">
                {groups.map(g => {
                    const active = g.id === selected;
                    return (
                        <button key={g.id} type="button" aria-expanded={active} aria-controls="category-drawer" onClick={() => openDrawer(g.id)}
                            className={cn(
                                "flex flex-col items-start gap-1.5 rounded-md border-[1.5px] px-3.5 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background focus-visible:outline-none",
                                active ? "border-frame bg-chassis text-on-chassis shadow-plate-sm" : "border-border bg-card hover:border-frame hover:bg-surface-alt",
                            )}>
                            <span className="flex w-full items-center justify-between gap-2">
                                <span className={cn("size-2.5 rounded-[2px]", familyClasses(g.id).swatch)} aria-hidden="true" />
                                <span className={cn("font-mono text-[12.5px] font-semibold tabular-nums", active ? "text-[#ff824d]" : "text-muted-foreground")}>
                                    {g.tools.length}<span className="sr-only"> tools</span>
                                </span>
                            </span>
                            <span className="font-heading text-[15.5px] leading-tight font-bold">{g.label}</span>
                        </button>
                    );
                })}
            </div>

            <div id="category-drawer" role="region" aria-labelledby="category-drawer-title"
                className="flex min-w-0 flex-col gap-4 rounded-lg border-[1.5px] border-frame bg-card p-[clamp(18px,2.2vw,26px)] shadow-plate">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b-[1.5px] border-border pb-3.5">
                    <div className="flex items-baseline gap-2.5">
                        <h3 id="category-drawer-title" className="font-heading text-2xl font-extrabold">{group.label}</h3>
                        <span className={cn("font-mono text-[13px]", familyClasses(group.id).text)}>{group.tools.length} tools</span>
                    </div>
                    <Input type="search" placeholder="Filter this drawer…" aria-label={`Filter ${group.label} tools`}
                        value={query ? filter.text : ""} onChange={e => setFilter({ category: selected, text: e.target.value })}
                        className="h-9.5 w-full border-border bg-background text-sm md:w-56 md:text-sm" />
                </div>
                {/* Closed drawers stay in the HTML (hidden) so every tool link is still on the home page. */}
                <div>
                    {groups.map(g => (
                        <ul key={g.id} data-category={g.id} hidden={g.id !== group.id}
                            className="-mr-2 grid max-h-[34rem] gap-x-2.5 gap-y-1.5 overflow-y-auto pr-2 sm:grid-cols-2">
                            {(g.id === group.id ? tools : g.tools).map(tool => (
                                <li key={tool.slug} className="min-w-0">
                                    <Link href={tool.href} prefetch={false}
                                        className="flex flex-col gap-0.5 rounded-md border border-border bg-background px-3 py-2 transition-colors hover:border-frame hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset">
                                        <span className="text-sm font-bold">{tool.title}</span>
                                        <span className="truncate text-[13px] text-muted-foreground">{tool.description}</span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ))}
                </div>
                {tools.length === 0 && <p className="text-sm text-muted-foreground">No {group.label} tools match “{filter.text.trim()}”.</p>}
                <p className="border-t border-border pt-3 text-[13.5px] text-muted-foreground" aria-live="polite">
                    Showing {tools.length} of {group.tools.length} {group.label} tools. Press ⌘K to search all {TOOLS.length}.
                </p>
            </div>
        </div>
    );
}
