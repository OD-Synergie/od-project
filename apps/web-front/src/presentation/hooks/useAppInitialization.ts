import { useEffect } from 'react';
import { fetchCsrfToken } from '@api/csrf.api';

export function useAppInitialization() {
  // Stryker disable ArrayDeclaration: tableau de dépendances constant dans les deux cas, une seule exécution
  useEffect(() => {
    // Initialiser le token CSRF au démarrage de l'app

    fetchCsrfToken().catch((err) => {
      console.error('Failed to initialize CSRF token:', err);
    });
  }, []);
  // Stryker restore ArrayDeclaration
}
