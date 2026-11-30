import { PublicClinicsDocument } from '@vetos/graphql-schema';
import type { MetadataRoute } from 'next';
import { serverRequest } from '@/lib/server';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env['PORTAL_URL'] ?? 'http://localhost:3001';
  const clinics = await serverRequest(PublicClinicsDocument, {})
    .then((d) => d.publicClinics)
    .catch(() => []);
  return [
    { url: base },
    { url: `${base}/for-clinics` },
    ...clinics.map((c) => ({ url: `${base}/c/${c.slug}` })),
  ];
}
