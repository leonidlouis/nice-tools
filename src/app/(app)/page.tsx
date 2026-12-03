import Link from "next/link";
import { ArrowRight } from "lucide-react";
import GradientText from "@/components/ui/gradient-text";
import { SearchButton } from "@/components/tool-search";
import { ToolLibrary } from "@/components/tool-library";
import { StartWithFile } from "@/components/start-with-file";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { getTool, toolsByCategory } from "@/lib/catalog";

export default function HomePage() {
    const groups = toolsByCategory();
    const workflows = ["release-pack", "web-images", "share-check", "screenshot-studio", "demo-clip-pack"].flatMap(slug => getTool(slug) ?? []);

    return (
        <div className="mx-auto w-full max-w-6xl space-y-10 px-4 py-6 sm:py-8 animate-in fade-in duration-500">
            <section className="flex flex-col gap-4">
                <h1 className="font-heading text-3xl font-bold tracking-tight">
                    <span>pleasant to use tools,&nbsp;</span>
                    <a href="https://bylouis.io" target="_blank" rel="noopener noreferrer">
                        <GradientText
                            colors={["#0d9488", "#22d3ee", "#34d399", "#22d3ee", "#0d9488"]}
                            animationSpeed={6}
                            className="inline-flex"
                        >
                            bylouis.io
                        </GradientText>
                    </a>
                </h1>
                <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    A curated set of carefully made, useful tools. Free, private, and everything runs on your
                    device — files, pasted text and results never leave your browser. No uploads, no accounts.
                </p>
                <SearchButton className="h-10 w-full max-w-md" />
                <StartWithFile />
                <nav aria-label="Categories" className="flex flex-wrap gap-2">
                    {groups.map((group) => {
                        const Icon = CATEGORY_ICONS[group.id];
                        return (
                            <a
                                key={group.id}
                                href={`#${group.id}`}
                                className="inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                <Icon className="size-3.5 text-primary" />
                                {group.label}
                                <span className="text-muted-foreground">{group.tools.length}</span>
                            </a>
                        );
                    })}
                </nav>
            </section>

            <ToolLibrary />

            <section className="space-y-3" aria-label="Workflows">
                <h2 className="text-lg font-semibold tracking-tight">Workflows</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                    {workflows.map(tool => {
                        const Icon = CATEGORY_ICONS[tool.category];
                        return (
                            <Link key={tool.slug} href={tool.href} prefetch={false}
                                className="group flex min-w-0 items-start gap-3 border border-primary/30 bg-primary/5 p-4 transition-colors hover:bg-primary/10 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none">
                                <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                                <div className="min-w-0 flex-1 space-y-1">
                                    <h3 className="text-sm font-semibold">{tool.title}</h3>
                                    <p className="text-xs leading-relaxed text-muted-foreground">{tool.description}</p>
                                </div>
                                <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                            </Link>
                        );
                    })}
                </div>
            </section>

            {groups.map((group) => {
                const Icon = CATEGORY_ICONS[group.id];
                return (
                    <section key={group.id} id={group.id} className="scroll-mt-16 space-y-3">
                        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                            <Icon className="size-4 text-primary" />
                            {group.label}
                        </h2>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {group.tools.map((tool) => (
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
                    </section>
                );
            })}
        </div>
    );
}
