import type { MetadataRoute } from 'next';
import { publicHrefs } from '@/lib/catalog';
import { SITE_URL } from '@/lib/seo';

// Canonical URLs only. No lastmod: the build date isn't when a page changed, and
// Google ignores changefreq and priority.
export default function sitemap(): MetadataRoute.Sitemap {
    return ['', ...publicHrefs()].map((route) => ({ url: `${SITE_URL}${route}` }));
}
