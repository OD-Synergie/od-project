/**
 * Message d'erreur transmis à la page `/error` via `sessionStorage` plutôt que
 * par l'URL : un message en query param permettrait à n'importe qui de forger
 * un lien de notre domaine affichant un texte arbitraire (usurpation de
 * contenu). `sessionStorage` est propre à l'onglet et inaccessible à un lien
 * externe. Le stockage peut être indisponible (navigation privée...) : tout est
 * protégé par try/catch, la page retombe alors sur son message générique.
 */
const KEY = 'flashError';

export function setFlashError(message: string): void {
  try {
    sessionStorage.setItem(KEY, message);
  } catch {
    // stockage indisponible : message générique affiché à la place
  }
}

export function readFlashError(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}
