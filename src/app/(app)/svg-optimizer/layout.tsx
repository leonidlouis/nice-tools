import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Aggressively minify SVGs while keeping visual quality. Fast, browser-based, and private.";

export const metadata: Metadata = toolMetadata("svg-optimizer", {
    title: "SVG Nano-Optimizer",
    description,
    keywords: ["svg optimizer", "svg minifier", "minify svg", "svgo browser"],
});

const jsonLd = toolJsonLd("svg-optimizer", {
    name: "SVG Optimizer",
    description,
    featureList: [
        "SVGO-powered optimization",
        "Visual side-by-side comparison",
        "Configurable optimization plugins",
        "Privacy-focused, no uploads",
    ],
});

export default function SvgOptimizerLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            {children}
        </>
    );
}
