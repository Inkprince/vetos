import type { MetadataRoute } from 'next';

/** Only public pages are for search engines; everything else is somebody's private data. */
export default function robots(): MetadataRoute.Robots {
  const base = process.env['PORTAL_URL'] ?? 'http://localhost:3001';
  return {
    rules: { userAgent: '*', allow: ['/$', '/c/', '/for-clinics', '/marketing/'], disallow: '/' },
    sitemap: `${base}/sitemap.xml`,
  };
}
