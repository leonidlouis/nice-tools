import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Compress JPEG, PNG, and WebP images directly in your browser. No uploads, 100% private and fast.";

export const metadata: Metadata = toolMetadata("image-compressor", {
    title: "Free Private Image Compressor",
    description,
    keywords: ["private image compressor", "browser-based image compression", "bulk image optimizer"],
});

const jsonLd = toolJsonLd("image-compressor", {
    name: "Image Compressor",
    description,
    featureList: [
        "Bulk image compression",
        "Browser-based processing",
        "Privacy-focused, no uploads",
        "Support for JPEG, PNG, and WebP",
    ],
});

export default function ImageCompressorLayout({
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
