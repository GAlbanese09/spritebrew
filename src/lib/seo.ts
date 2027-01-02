import type { Metadata } from 'next';

// Search and share words for the site's pages: HQ room 2026-11-17-101
// approved DESIGN's drafts (room/attachments/2026-11-17-099_design_to_build.seo.md)
// word for word. Every page shares one picture, and its og: and twitter:
// title and description follow the page's own words.

export const SITE_URL = 'https://spritebrew.com';

export const SHARE_IMAGE = {
  url: '/og-share.png',
  width: 1200,
  height: 630,
  alt: 'SpriteBrew: a 16-frame pixel art wizard walk sheet, beside the words AI sprite sheet generator for pixel art.',
};

export const HOME_TITLE = 'SpriteBrew: AI Sprite Sheet Generator for Pixel Art';
export const HOME_DESCRIPTION =
  'Describe a character and get pixel art sprites and animated sprite sheets for your game. Slice, edit and export for Unity, Godot or GameMaker. Start free.';

/** The public pages search engines are asked to list (`/sitemap.xml`).
 *  /editor and /export joined with HQ 2026-12-14-016 ruling 3: the free
 *  tools are kept in search. */
export const SITEMAP_PATHS = ['/', '/upload', '/generate', '/resize', '/updates', '/terms', '/privacy', '/refund-policy', '/editor', '/export', '/help', '/ai-mark', '/lpc-to-godot'];

/** A page's title and description, with its share card in the same words.
 *  With no description, the page keeps the home description. */
export function pageMetadata(title: string, description: string = HOME_DESCRIPTION): Metadata {
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'SpriteBrew', url: './', title, description, images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

/** A page that holds a person's own work or account: kept out of search. */
export const NOINDEX: Metadata['robots'] = { index: false, follow: true };

/** The home page's structured data: what SpriteBrew is, with no rating and
 *  no price line (AUDIT search-basics-r1, L1). */
export const HOME_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'SpriteBrew',
  url: SITE_URL,
  applicationCategory: 'DesignApplication',
  operatingSystem: 'Web browser',
  description: HOME_DESCRIPTION,
  image: SITE_URL + SHARE_IMAGE.url,
};

/** Who SpriteBrew is, for search engines' name and logo (HQ 2026-12-14-016
 *  ruling 3): the Organization, with the app icon as its logo and the public
 *  GitHub repo as its only other profile, and the WebSite it publishes. No
 *  search box: the site has no search. */
export const SITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': SITE_URL + '/#organization',
      name: 'SpriteBrew',
      url: SITE_URL,
      logo: SITE_URL + '/apple-icon.png',
      sameAs: ['https://github.com/GAlbanese09/spritebrew'],
    },
    {
      '@type': 'WebSite',
      '@id': SITE_URL + '/#website',
      name: 'SpriteBrew',
      url: SITE_URL,
      publisher: { '@id': SITE_URL + '/#organization' },
    },
  ],
};
