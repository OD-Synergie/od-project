import type { Exec } from './exec.ts';

export interface Port {
  port: number;
  name: string;
}

/** Ports de la stack de développement (cf. docker-compose.yml et Metro). */
export const STACK_PORTS: readonly Port[] = [
  { port: 3000, name: 'web-back (NestJS)' },
  { port: 3001, name: 'mobile-back (NestJS, profile mobile)' },
  { port: 5432, name: 'PostgreSQL' },
  { port: 80, name: 'Traefik HTTP' },
  { port: 443, name: 'Traefik HTTPS' },
  { port: 8180, name: 'Traefik Dashboard' },
  { port: 8081, name: 'Metro (mobile-front)' },
];

/** Identifiants de processus d'une sortie de `lsof -t`, un par ligne. */
export function parsePids(output: string): number[] {
  return output
    .split('\n')
    .map((line) => Number.parseInt(line.trim(), 10))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

/**
 * Processus qui écoutent sur le port (vide s'il est libre). Seulement les
 * sockets en écoute (`-sTCP:LISTEN`) : `lsof -i:<port>` seul compterait aussi
 * les connexions sortantes vers ce port d'un serveur distant (un navigateur
 * connecté en HTTPS « occuperait » le 443), ou les clients connectés à Metro.
 */
export async function processesOnPort(
  port: number,
  exec: Exec,
): Promise<number[]> {
  const { stdout } = await exec.capture('lsof', [
    '-nP',
    `-iTCP:${port}`,
    '-sTCP:LISTEN',
    '-t',
  ]);
  return parsePids(stdout);
}

/** Ligne `pid commande arguments` d'un processus, sans l'en-tête de `ps`. */
export async function describeProcess(
  pid: number,
  exec: Exec,
): Promise<string> {
  const { stdout } = await exec.capture('ps', [
    '-p',
    String(pid),
    '-o',
    'pid=,comm=,args=',
  ]);
  return stdout.trim();
}
