import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Fast conversion for PX, REM, EM, VW, Colors, and Data Sizes. Private and local.";

export const metadata: Metadata = toolMetadata("unit-converter", {
    title: "Developer Unit Converter",
    description,
    keywords: ["unit converter", "px to rem", "hex to rgb", "data size converter", "developer tools"],
});

const jsonLd = toolJsonLd("unit-converter");

export default function UnitConverterLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="unit-converter" />
            {children}
        </>
    );
}
