import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Sparkles } from "lucide-react";
import { TOOLS, getTool } from "@/lib/catalog";
import { toolJsonLd, toolMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { WebImagesRecipe } from "@/components/recipe/web-images-recipe";
import { ToolHeader } from "@/components/tool-header";

export const dynamicParams = false;

export function generateStaticParams() {
    return TOOLS.filter((t) => t.engine === "recipe").map((t) => ({ slug: t.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const tool = getTool((await params).slug);
    if (!tool) return {};
    return toolMetadata(tool.slug);
}

export default async function RecipePage({ params }: Props) {
    const tool = getTool((await params).slug);
    if (!tool || tool.engine !== "recipe") notFound();

    return (
        <>
            <JsonLd data={toolJsonLd(tool.slug)} />
            <ToolHeader
                crumb={
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text">
                        <Sparkles className="size-3.5" /> Recipe
                    </p>
                }
                title={tool.title}
                description={
                    <>
                        Resize and convert photos, sanitize and optimize SVGs, then download one ZIP. Save the settings once and
                        rerun them on next week&apos;s batch. Every file is processed on this device; failed files are listed in the
                        ZIP&apos;s manifest.json instead of stopping the batch.
                    </>
                }
            />
            <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:py-6">
                <WebImagesRecipe />
            </div>
        </>
    );
}
