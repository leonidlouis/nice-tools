"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { toolsByCategory, type CategoryId } from "@/lib/catalog";

const groups = toolsByCategory();

/**
 * A category's tool cards on the home page. Rendered from the client catalog so the
 * flight payload carries one category id instead of every card's markup.
 */
export function CategoryToolGrid({ category }: { category: CategoryId }) {
    const tools = groups.find(group => group.id === category)?.tools ?? [];
    return (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tools.map((tool) => (
                <Link
                    key={tool.slug}
                    href={tool.href}
                    prefetch={false}
                    className="group flex flex-col gap-1 border bg-card p-3 transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <span className="flex items-center gap-2 text-sm font-semibold">
                        {tool.title}
                        <ArrowRight className="ml-auto size-3.5 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
                    </span>
                    <span className="text-xs leading-relaxed text-muted-foreground">{tool.description}</span>
                </Link>
            ))}
        </div>
    );
}
