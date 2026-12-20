import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Generate UUID v4 and the new v7 (time-ordered) identifiers in bulk. Fast, browser-based, and private.";

export const metadata: Metadata = toolMetadata("uuid-generator", {
    title: "Bulk UUID v4 & v7 Generator",
    description,
    keywords: ["uuid v7 generator", "bulk uuid creator", "random uuid v4"],
});

const jsonLd = toolJsonLd("uuid-generator");

export default function UuidGeneratorLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="uuid-generator" />
            {children}
        </>
    );
}
