// Per-page metadata and JSON-LD for every public page. Each page gets a
// self-canonical URL and its own Open Graph and Twitter tags; without these,
// Next.js keeps the root layout's homepage og:url and og:title on every page.

import type { Metadata } from "next";
import { getTool, type Tool } from "./catalog";
import { TOOL_GUIDES } from "./tool-guides";

export const SITE_URL = "https://tools.bylouis.io";
export const SITE_NAME = "Tools | bylouis.io";
const OG_IMAGE = { url: "/og-image.png", width: 1200, height: 630, alt: SITE_NAME };

type PageSeo = {
    title: string;
    description: string;
    path: string;
    /** false adds noindex, follow. */
    index?: boolean;
    keywords?: string[];
};

export function pageMetadata({ title, description, path, index = true, keywords }: PageSeo): Metadata {
    return {
        title,
        description,
        ...(keywords && { keywords }),
        alternates: { canonical: path },
        openGraph: {
            title,
            description,
            url: path,
            siteName: SITE_NAME,
            locale: "en_US",
            type: "website",
            images: [OG_IMAGE],
        },
        twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
        ...(!index && { robots: { index: false, follow: true } }),
    };
}

/** Title and description a tool's page uses. Legacy routes override them with their own copy. */
export type ToolSeo = { title?: string; description?: string; keywords?: string[] };

function toolDescription(tool: Tool) {
    return tool.engine === "recipe" ? tool.description : `${tool.description} Runs locally in your browser.`;
}

export function toolMetadata(slug: string, seo: ToolSeo = {}): Metadata {
    const tool = requireTool(slug);
    const guide = TOOL_GUIDES[slug];
    return pageMetadata({
        title: seo.title ?? guide?.title ?? tool.title,
        description: seo.description ?? guide?.description ?? toolDescription(tool),
        path: tool.href,
        keywords: seo.keywords,
    });
}

const AUTHOR = { "@type": "Person", name: "Louis", url: "https://bylouis.io" };

export function toolJsonLd(slug: string) {
    const tool = requireTool(slug);
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
            { "@type": "ListItem", position: 1, name: "Tools", item: SITE_URL },
            { "@type": "ListItem", position: 2, name: tool.title, item: SITE_URL + tool.href },
        ],
    };
}

/** WebSite entity for the homepage. */
export const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    author: AUTHOR,
};

/** Serializes JSON-LD for a <script> tag; escapes "<" so data can't close the tag. */
export function jsonLdHtml(data: object) {
    return JSON.stringify(data).replace(/</g, "\\u003c");
}

function requireTool(slug: string): Tool {
    const tool = getTool(slug);
    if (!tool) throw new Error(`Unknown tool slug: ${slug}`);
    return tool;
}
