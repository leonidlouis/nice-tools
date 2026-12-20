import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, TOOLS, getTool, type ToolEngine } from "@/lib/catalog";
import { TOOL_REFERENCES } from "@/lib/catalog-wave-5";
import { ToolWorkspace, type WorkspaceEngine } from "@/components/tool-workspace";
import { getActionFields, getActionModule } from "@/lib/tool-actions";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";
import { familyClasses } from "@/lib/category-family";
import { ToolHeader } from "@/components/tool-header";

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
    const inCategory = TOOLS.filter((t) => t.category === tool.category);
    const choices = printTools.includes(tool.slug) ? printTools.flatMap((slug) => getTool(slug) ?? []) : inCategory;
    const related = choices.filter((t) => t.slug !== tool.slug).slice(0, 8);
    const reference = TOOL_REFERENCES[tool.slug];

    return (
        <>
            <JsonLd data={toolJsonLd(tool.slug)} />
            <ToolHeader
                crumb={
                    <Link href={`/#${category.id}`} prefetch={false} className="group inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
                        <span aria-hidden className={`size-2 rounded-[2px] ${familyClasses(tool.category).swatch}`} />
                        <span className="group-hover:underline group-hover:underline-offset-2">{category.label}</span>
                        <span aria-hidden>·</span>
                        {inCategory.length} tools
                    </Link>
                }
                title={tool.title}
                description={`${tool.description} Runs locally — nothing is uploaded.`}
            />

            <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:py-6">
                <ToolWorkspace
                    engine={tool.engine}
                    slug={tool.slug}
                    action={actionModule && { fields: getActionFields(tool.slug), module: actionModule }}
                />

                {reference && (
                    <a href={reference.href} target="_blank" rel="noreferrer" className="inline-block text-xs font-medium text-accent-text underline underline-offset-2">
                        {reference.label}
                    </a>
                )}
            </div>

            {related.length > 0 && (
                <nav aria-label="Related tools" className="border-t-[1.5px] border-frame">
                    <div className="mx-auto w-full max-w-6xl space-y-3 px-4 py-6">
                        <h2 className="font-heading text-base font-bold">More {category.label.toLowerCase()} tools</h2>
                        <div className="flex flex-wrap gap-2">
                            {related.map((t) => (
                                <Link
                                    key={t.slug}
                                    href={t.href}
                                    prefetch={false}
                                    className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:border-frame hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {t.title}
                                </Link>
                            ))}
                        </div>
                    </div>
                </nav>
            )}
        </>
    );
}
