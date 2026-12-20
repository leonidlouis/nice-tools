import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Decode and analyze JSON Web Tokens locally in your browser. Fast, secure, and zero-upload.";

export const metadata: Metadata = toolMetadata("jwt-debugger", {
    title: "Local JWT Debugger & Visualizer",
    description,
    keywords: ["jwt debugger", "jwt visualizer", "decode jwt", "local jwt analysis"],
});

const jsonLd = toolJsonLd("jwt-debugger");

export default function JwtDebuggerLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="jwt-debugger" />
            {children}
        </>
    );
}
