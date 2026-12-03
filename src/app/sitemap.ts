import { MetadataRoute } from 'next';
import { publicHrefs } from '@/lib/catalog';

export default function sitemap(): MetadataRoute.Sitemap {
    const baseUrl = 'https://tools.bylouis.io';
    const lastModified = new Date();

    return ['', ...publicHrefs()].map((route) => ({
        url: `${baseUrl}${route}`,
        lastModified,
        changeFrequency: 'monthly',
        priority: route === '' ? 1 : 0.8,
    }));
}
