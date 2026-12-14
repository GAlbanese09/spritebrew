import type { MetadataRoute } from 'next';
import { SITE_URL, SITEMAP_PATHS } from '@/lib/seo';
import { latestReleaseDay } from '@/lib/changelog';

// The public pages search engines are asked to list (HQ 2026-11-15-098 item 2,
// 2026-11-17-101; /editor and /export since 2026-12-14-016). /preview stays
// out, and out of search: it holds a person's own draft. Each page is dated
// with the newest release's day, the last time the site as a whole changed.
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = latestReleaseDay();
  return SITEMAP_PATHS.map((path) => ({ url: path === '/' ? SITE_URL : SITE_URL + path, lastModified }));
}
