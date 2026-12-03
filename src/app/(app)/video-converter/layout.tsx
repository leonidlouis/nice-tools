import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd, toolMetadata } from "@/lib/seo";

const description = "Convert videos to WebM, WebP, GIF, or GIFV in your browser. Fast, private, and no file uploads required.";

export const metadata: Metadata = toolMetadata("video-converter", {
    title: "Online Video to WebM/GIF/GIFV Converter",
    description,
    keywords: ["browser video converter", "mp4 to webm", "mp4 to gif", "private video conversion"],
});

const jsonLd = toolJsonLd("video-converter", {
    name: "Video Converter",
    description,
    featureList: [
        "In-browser video conversion",
        "Privacy-focused, no uploads",
        "Convert to WebM, WebP, GIF, or GIFV",
        "Multi-threaded processing",
    ],
});

export default function VideoConverterLayout({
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
