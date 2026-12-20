import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Generate strong, secure passwords with custom settings. Completely local, no data leaves your device.";

export const metadata: Metadata = toolMetadata("password-generator", {
    title: "Secure Password Generator",
    description,
    keywords: ["secure password generator", "high complexity passwords", "offline password creator"],
});

const jsonLd = toolJsonLd("password-generator");

export default function PasswordGeneratorLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="password-generator" />
            {children}
        </>
    );
}
