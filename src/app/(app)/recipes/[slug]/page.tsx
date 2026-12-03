import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Sparkles } from "lucide-react";
import { TOOLS, getTool } from "@/lib/catalog";
import { toolJsonLd, toolMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { WebImagesRecipe } from "@/components/recipe/web-images-recipe";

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
        <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:py-8">
            <JsonLd data={toolJsonLd(tool.slug)} />
            <header className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-primary">
                    <Sparkles className="size-3.5" /> Recipe
                </p>
                <h1 className="font-heading text-2xl font-bold tracking-tight">{tool.title}</h1>
                <p className="max-w-3xl text-sm text-muted-foreground">
                    Resize and convert photos, sanitize and optimize SVGs, then download one ZIP. Save the settings once and
                    rerun them on next week&apos;s batch. Every file is processed on this device; failed files are listed in the
                    ZIP&apos;s manifest.json instead of stopping the batch.
                </p>
            </header>
            <WebImagesRecipe />
        </div>
    );
}
