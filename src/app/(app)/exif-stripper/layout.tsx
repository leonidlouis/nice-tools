import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Remove sensitive EXIF data, GPS coordinates, and camera info from your images directly in your browser. 100% private, no uploads.";

export const metadata: Metadata = toolMetadata("exif-stripper", {
    title: "Free Private EXIF & Metadata Stripper",
    description,
    keywords: ["private exif stripper", "browser-based metadata removal", "bulk exif cleaner", "image privacy tool"],
});

const jsonLd = toolJsonLd("exif-stripper", {
    name: "EXIF & Metadata Stripper",
    description,
    featureList: [
        "Bulk metadata stripping",
        "Browser-based local processing",
        "Privacy-focused, no uploads",
        "Support for JPEG, PNG, and WebP",
    ],
});

export default function ExifStripperLayout({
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
