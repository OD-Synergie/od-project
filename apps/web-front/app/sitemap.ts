import type { MetadataRoute } from 'next';
import { SITE_URL } from './layout';

// Sitemap des pages publiques *indexables*. Pour l'instant la seule page à
// valeur SEO est la landing : login/signup/verify-email/error sont des pages
// utilitaires (thin content) volontairement en `noindex` et hors sitemap (cf.
// le `metadata.robots` de chaque page). Quand des pages dynamiques publiques
// existeront (ex: pages entreprise), on les ajoutera ici en fetchant l'API.
export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [''];
  return routes.map((path) => ({
    url: `${SITE_URL}${path || '/'}`,
    changeFrequency: 'monthly',
    priority: path === '' ? 1 : 0.5,
  }));
}
