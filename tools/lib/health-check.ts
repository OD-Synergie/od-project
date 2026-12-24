export interface Probe {
  path: string;
  label: string;
  /** Message quand la sonde répond 200. */
  ok: string;
  /** Début du message d'échec, suivi du code HTTP. */
  failure: string;
  /** Afficher le corps de la réponse (sondes JSON de l'API). */
  showBody: boolean;
}

/** Sondes interrogées dans l'ordre ; la première en échec arrête le contrôle. */
export const PROBES: readonly Probe[] = [
  {
    path: '/api/health',
    label: 'Health check basique',
    ok: 'API répond (200 OK)',
    failure: 'API ne répond pas',
    showBody: true,
  },
  {
    path: '/api/health/ready',
    label: 'Readiness (base de données)',
    ok: 'Base de données accessible',
    failure: 'Base de données inaccessible',
    showBody: true,
  },
  {
    path: '/api/health/live',
    label: 'Liveness',
    ok: 'Application vivante',
    failure: 'Application non responsive',
    showBody: false,
  },
  {
    path: '/',
    label: 'Front-end',
    ok: 'Front-end accessible',
    failure: 'Front-end inaccessible',
    showBody: false,
  },
];

export interface ProbeResult {
  /** Code HTTP ; 0 si aucune réponse (réseau, délai dépassé). */
  status: number;
  body: string;
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** Interroge une URL ; une absence de réponse en `timeoutMs` rend le code 0. */
export async function probe(
  url: string,
  timeoutMs: number,
  fetchFn: Fetch = fetch,
): Promise<ProbeResult> {
  try {
    const response = await fetchFn(url, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await response.text() };
  } catch {
    return { status: 0, body: '' };
  }
}

/** URL de base sans barre finale, pour y accoler les chemins des sondes. */
export const baseUrlOf = (arg: string | undefined): string =>
  (arg ?? 'https://mondomain.com').replace(/\/+$/, '');
