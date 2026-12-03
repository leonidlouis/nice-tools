import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import GradientText from "@/components/ui/gradient-text";
import { SearchButton } from "@/components/tool-search";
import { ToolLibrary } from "@/components/tool-library";
import { StartWithFile } from "@/components/start-with-file";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { getTool, toolsByCategory } from "@/lib/catalog";

export default function HomePage() {
    const groups = toolsByCategory();
    const recipe = getTool("web-images")!;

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

            <Link
                href={recipe.href}
                className="group flex flex-col gap-2 border border-primary/40 bg-primary/5 p-5 transition-colors hover:bg-primary/10 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none sm:flex-row sm:items-center sm:gap-4"
            >
                <div className="flex size-10 shrink-0 items-center justify-center bg-primary text-primary-foreground">
                    <Sparkles className="size-5" />
                </div>
                <div className="flex-1">
                    <p className="text-xs font-medium uppercase tracking-wide text-primary">Recipe</p>
                    <h2 className="text-base font-semibold">{recipe.title}</h2>
                    <p className="text-sm text-muted-foreground">{recipe.description}</p>
                </div>
                <ArrowRight className="hidden size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" />
            </Link>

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
