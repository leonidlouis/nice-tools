// Per-page metadata and JSON-LD for every public page. Each page gets a
// self-canonical URL and its own Open Graph and Twitter tags; without these,
// Next.js keeps the root layout's homepage og:url and og:title on every page.

import type { Metadata } from "next";
import { getTool, type CategoryId, type Tool } from "./catalog";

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
    return pageMetadata({
        title: seo.title ?? tool.title,
        description: seo.description ?? toolDescription(tool),
        path: tool.href,
        keywords: seo.keywords,
    });
}

// Values from schema.org's applicationCategory list that Google documents.
const APPLICATION_CATEGORY: Record<CategoryId, string> = {
    images: "MultimediaApplication",
    design: "DesignApplication",
    pdf: "BusinessApplication",
    files: "UtilitiesApplication",
    data: "DeveloperApplication",
    developer: "DeveloperApplication",
    text: "UtilitiesApplication",
    security: "SecurityApplication",
    media: "MultimediaApplication",
    business: "BusinessApplication",
    social: "UtilitiesApplication",
    utilities: "UtilitiesApplication",
};

const AUTHOR = { "@type": "Person", name: "Louis", url: "https://bylouis.io" };

/**
 * WebApplication for one tool page. It states only what the page shows: a
 * free in-browser tool. No ratings or reviews, since the site collects none.
 */
export function toolJsonLd(slug: string, extra: { name?: string; description?: string; featureList?: string[] } = {}) {
    const tool = requireTool(slug);
    return {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: extra.name ?? tool.title,
        description: extra.description ?? toolDescription(tool),
        url: `${SITE_URL}${tool.href}`,
        applicationCategory: APPLICATION_CATEGORY[tool.category],
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript and a modern web browser.",
        isAccessibleForFree: true,
        ...(extra.featureList && { featureList: extra.featureList }),
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        author: AUTHOR,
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
