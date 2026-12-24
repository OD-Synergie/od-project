import { createHash } from 'node:crypto';

/**
 * Une demande par minute et par clé (adresse mail cible ou compte) : base des
 * limiteurs de renvoi des packages (code de vérification, mot de passe oublié,
 * récupération de connexion, second facteur).
 *
 * Complète le `@Throttle` global par IP : un attaquant qui change d'IP reste
 * bloqué par cette borne par clé. Elle évite aussi d'épuiser le crédit d'envoi
 * et de remplir la boîte mail d'une victime.
 *
 * En mémoire (une seule instance, faible volume). En multi-instance, passer
 * sur un stockage partagé (Redis SETEX, ou table dédiée).
 */
export class PerKeyRateLimiter {
  private readonly WINDOW_MS = 60 * 1000;

  private readonly lastByKey = new Map<string, number>();

  /**
   * `keyOf` : clé de comptage tirée de la valeur reçue (telle quelle par
   * défaut). `maxEntries` : nombre de clés gardées au plus (10 000).
   */
  constructor(
    private readonly keyOf: (value: string) => string = (value) => value,
    private readonly maxEntries = 10_000,
  ) {}

  /**
   * Renvoie `true` si la requête est autorisée (et pose le compteur), `false`
   * si throttle (sans modifier le compteur — un client qui spamme ne décale
   * pas sa propre fenêtre).
   */
  tryAcquire(value: string): boolean {
    const now = Date.now();
    this.evictExpired(now);

    // Les entrées expirées viennent d'être retirées : une clé encore présente
    // est dans sa fenêtre.
    const key = this.keyOf(value);
    if (this.lastByKey.has(key)) return false;

    this.evictOldestIfAtCapacity();
    this.lastByKey.set(key, now);
    return true;
  }

  reset(): void {
    this.lastByKey.clear();
  }

  /**
   * La Map est ordonnée par insertion et une clé n'est (ré)insérée que si elle
   * est absente (une entrée non expirée renvoie `false` avant le `set`) : les
   * timestamps sont donc croissants. On s'arrête à la première entrée vivante
   * plutôt que de parcourir toute la Map à chaque appel.
   */
  private evictExpired(now: number): void {
    for (const [key, timestamp] of this.lastByKey) {
      if (now - timestamp < this.WINDOW_MS) return;
      this.lastByKey.delete(key);
    }
  }

  /** Plafond atteint : la plus ancienne clé (première de la Map) laisse sa place. */
  private evictOldestIfAtCapacity(): void {
    if (this.lastByKey.size < this.maxEntries) return;
    this.lastByKey.delete(this.lastByKey.keys().next().value as string);
  }
}

/**
 * Clé d'une adresse mail : SHA-256 de l'adresse en minuscules et sans espaces
 * autour. Aucune adresse en clair dans la mémoire du processus.
 */
export function hashedEmailKey(email: string): string {
  return createHash('sha256').update(email.toLowerCase().trim()).digest('hex');
}
