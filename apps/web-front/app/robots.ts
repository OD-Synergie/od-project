import type { MetadataRoute } from 'next';
import { SITE_URL } from './layout';

// Règles crawler : on autorise le public, on interdit la zone authentifiée
// (contenu privé, non indexable) et l'API. Les pages publiques sans valeur SEO
// (/home, /login…) restent crawlables pour que leur `noindex` soit lu.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/user-infos', '/api'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
