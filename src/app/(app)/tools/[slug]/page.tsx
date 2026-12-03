import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, TOOLS, getTool, type ToolEngine } from "@/lib/catalog";
import { TOOL_REFERENCES } from "@/lib/catalog-wave-5";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { ToolWorkspace, type WorkspaceEngine } from "@/components/tool-workspace";
import { getActionFields, getActionModule } from "@/lib/tool-actions";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

/** Engines served by this route; ToolWorkspace code-splits each one. */
const workspaceEngines: Record<WorkspaceEngine, true> = {
    action: true,
    "business-document": true,
    clip: true,
    codes: true,
    csv: true,
    design: true,
    encryption: true,
    files: true,
    icon: true,
    image: true,
    "image-composition": true,
    "image-sharing": true,
    markdown: true,
    media: true,
    "pdf-conversion": true,
    "pdf-editor": true,
    "pdf-imposition": true,
    "pdf-layout": true,
    "pdf-preflight": true,
    "pdf-redaction": true,
    photo: true,
    "quick-image": true,
    "release-pack": true,
    screenshot: true,
    "social-image": true,
    subtitles: true,
};

const printTools = ["pdf-preflight", "pdf-booklet", "pdf-n-up", "pdf-margins"];

function isWorkspace(engine: ToolEngine): engine is WorkspaceEngine {
    return Object.hasOwn(workspaceEngines, engine);
}

export const dynamicParams = false;

export function generateStaticParams() {
    return TOOLS.filter((tool) => isWorkspace(tool.engine)).map((tool) => ({ slug: tool.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const tool = getTool((await params).slug);
    if (!tool) return {};
    return toolMetadata(tool.slug);
}

export default async function ToolPage({ params }: Props) {
    const tool = getTool((await params).slug);
    if (!tool || !isWorkspace(tool.engine)) notFound();
    const actionModule = tool.engine === "action" ? getActionModule(tool.slug) : undefined;
    if (tool.engine === "action" && !actionModule) notFound();

    const category = CATEGORIES.find((c) => c.id === tool.category)!;
    const Icon = CATEGORY_ICONS[tool.category];
    const choices = printTools.includes(tool.slug)
        ? printTools.flatMap(slug => getTool(slug) ?? [])
        : TOOLS.filter(t => t.category === tool.category);
    const related = choices.filter(t => t.slug !== tool.slug).slice(0, 8);
    const reference = TOOL_REFERENCES[tool.slug];

    return (
        <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:py-8">
            <JsonLd data={toolJsonLd(tool.slug)} />
            <header className="space-y-1">
                <Link
                    href={`/#${category.id}`}
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                    <Icon className="size-3.5 text-primary" />
                    {category.label}
                </Link>
                <h1 className="font-heading text-2xl font-bold tracking-tight">{tool.title}</h1>
                <p className="text-sm text-muted-foreground">{tool.description} Runs locally — nothing is uploaded.</p>
            </header>

            <ToolWorkspace
                engine={tool.engine}
                slug={tool.slug}
                action={actionModule && { fields: getActionFields(tool.slug), module: actionModule }}
            />

            {reference && (
                <a href={reference.href} target="_blank" rel="noreferrer" className="inline-block text-xs text-primary underline underline-offset-2">
                    {reference.label}
                </a>
            )}

            <nav aria-label="Related tools" className="space-y-2 border-t pt-6">
                <h2 className="text-xs font-medium text-muted-foreground">More {category.label.toLowerCase()} tools</h2>
                <div className="flex flex-wrap gap-2">
                    {related.map((t) => (
                        <Link key={t.slug} href={t.href} prefetch={false} className="border px-2.5 py-1 text-xs hover:bg-muted">
                            {t.title}
                        </Link>
                    ))}
                </div>
            </nav>
        </div>
    );
}
