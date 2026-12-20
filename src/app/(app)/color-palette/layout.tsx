import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Generate accessible color palettes with WCAG AA/AAA contrast checks. Hex, RGB, and Tailwind export.";

export const metadata: Metadata = toolMetadata("color-palette", {
    title: "Accessibility-First Color Palette Generator",
    description,
    keywords: ["color palette generator", "accessible colors", "wcag contrast checker", "tailwind color generator"],
});

const jsonLd = toolJsonLd("color-palette");

export default function ColorPaletteLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="color-palette" />
            {children}
        </>
    );
}
