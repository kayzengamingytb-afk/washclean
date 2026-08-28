import { setTimeout as sleep } from 'node:timers/promises';

import { describeError } from './errors';
import { logger } from './logger';

export interface RequestOptions extends RequestInit {
  /** Libelle utilise dans les logs et les messages d'erreur. */
  label: string;
  /** Nombre de tentatives supplementaires apres un echec transitoire. */
  retries?: number;
  /** Delai maximal d'une tentative, en millisecondes. */
  timeoutMs?: number;
}

/** Statuts HTTP qu'il vaut la peine de rejouer. */
const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export class HttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(label: string, status: number, body: string) {
    super(`${label} a repondu ${status}: ${truncate(body, 400)}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}...` : text;

/**
 * `fetch` avec timeout, backoff exponentiel et messages d'erreur exploitables.
 * Rejoue les erreurs reseau et les statuts transitoires (429 / 5xx) ; les
 * erreurs 4xx (cle invalide, quota, prompt refuse) remontent immediatement.
 */
export const request = async (url: string, options: RequestOptions): Promise<Response> => {
  const { label, retries = 3, timeoutMs = 120_000, ...init } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) return response;

      const body = await response.text().catch(() => '');
      const error = new HttpError(label, response.status, body);
      if (!RETRYABLE_STATUS.has(response.status)) throw error;
      lastError = error;
    } catch (error) {
      // Une 4xx definitive ne doit jamais etre rejouee.
      if (error instanceof HttpError && !RETRYABLE_STATUS.has(error.status)) throw error;
      lastError = error;
    }

    if (attempt < retries) {
      const delayMs = 1_000 * 2 ** attempt;
      logger.warn(
        `${label} : tentative ${attempt + 1}/${retries + 1} echouee (${describeError(lastError)}). Nouvel essai dans ${delayMs / 1000}s.`,
      );
      await sleep(delayMs);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`${label} : echec apres ${retries + 1} tentatives.`);
};

/** Variante JSON typee de `request`. */
export const requestJson = async <T>(url: string, options: RequestOptions): Promise<T> => {
  const response = await request(url, options);
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new Error(
      `${options.label} : reponse JSON invalide (${truncate(text, 200)})`,
      { cause: error },
    );
  }
};

/**
 * Execute des taches en parallele avec une limite de concurrence.
 * Les resultats conservent l'ordre des entrees.
 */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index] as T, index);
    }
  });

  await Promise.all(runners);
  return results;
};
