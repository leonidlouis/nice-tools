import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Decode and analyze JSON Web Tokens locally in your browser. Fast, secure, and zero-upload.";

export const metadata: Metadata = toolMetadata("jwt-debugger", {
    title: "Local JWT Debugger & Visualizer",
    description,
    keywords: ["jwt debugger", "jwt visualizer", "decode jwt", "local jwt analysis"],
});

const jsonLd = toolJsonLd("jwt-debugger", {
    name: "JWT Debugger",
    description,
    featureList: [
        "Live JWT decoding",
        "Human-readable timestamps",
        "Privacy-focused, no uploads",
        "Header and Payload visualization",
    ],
});

export default function JwtDebuggerLayout({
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
