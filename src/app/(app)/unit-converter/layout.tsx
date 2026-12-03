import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Fast conversion for PX, REM, EM, VW, Colors, and Data Sizes. Private and local.";

export const metadata: Metadata = toolMetadata("unit-converter", {
    title: "Developer Unit Converter",
    description,
    keywords: ["unit converter", "px to rem", "hex to rgb", "data size converter", "developer tools"],
});

const jsonLd = toolJsonLd("unit-converter", {
    name: "Unit Converter",
    description,
    featureList: [
        "Typography unit conversion (PX, REM, EM, VW)",
        "Color space conversion (HEX, RGB, HSL)",
        "Data size conversion (Bits, Bytes, KiB, MiB, GiB)",
        "Bidirectional sync",
    ],
});

export default function UnitConverterLayout({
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
