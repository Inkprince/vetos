import type { MetadataRoute } from 'next';

/** Only clinic pages are for search engines; everything else is somebody's private data. */
export default function robots(): MetadataRoute.Robots {
  const base = process.env['PORTAL_URL'] ?? 'http://localhost:3001';
  return {
    rules: { userAgent: '*', allow: ['/$', '/c/'], disallow: '/' },
    sitemap: `${base}/sitemap.xml`,
  };
}
