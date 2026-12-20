import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { RouteToolHeader } from "@/components/route-tool-header";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Build and understand crontab expressions visually. Human-readable descriptions and next execution times.";

export const metadata: Metadata = toolMetadata("cron-visualizer", {
    title: "Interactive Cron Visualizer & Generator",
    description,
    keywords: ["cron visualizer", "cron generator", "crontab helper", "cron schedule"],
});

const jsonLd = toolJsonLd("cron-visualizer");

export default function CronVisualizerLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <>
            <JsonLd data={jsonLd} />
            <RouteToolHeader slug="cron-visualizer" />
            {children}
        </>
    );
}
