import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { Env } from '../config/env';
import { HttpError, mapWithConcurrency, request, requestJson } from '../lib/http';
import { PipelineError, describeError } from '../lib/errors';
import { logger } from '../lib/logger';

const REPLICATE_API = 'https://api.replicate.com/v1';

/** Nombre de generations d images menees de front. */
const IMAGE_CONCURRENCY = 3;

/** Duree maximale d attente d une prediction, en millisecondes. */
const PREDICTION_TIMEOUT_MS = 300_000;

interface Prediction {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: unknown;
  error?: unknown;
  urls?: { get?: string };
}

export interface GeneratedImage {
  sceneIndex: number;
  /** Chemin absolu du fichier telecharge. */
  filePath: string;
}

/**
 * Etape C : une image verticale 9:16 par scene, generee sur Replicate puis
 * telechargee localement (Remotion ne doit dependre d aucune URL distante au
 * moment du rendu).
 */
export const generateSceneImages = async (
  env: Env,
  { prompts, outDir }: { prompts: string[]; outDir: string },
): Promise<GeneratedImage[]> => {
  await fs.mkdir(outDir, { recursive: true });
  logger.detail(`modele ${env.REPLICATE_MODEL}, ${prompts.length} images, ${IMAGE_CONCURRENCY} en parallele`);

  let completed = 0;
  const images = await mapWithConcurrency(prompts, IMAGE_CONCURRENCY, async (prompt, index) => {
    const filePath = await generateSingleImage(env, { prompt, index, outDir });
    completed += 1;
    logger.progress('   images', completed / prompts.length);
    return { sceneIndex: index, filePath } satisfies GeneratedImage;
  });
  logger.progressDone();

  return images;
};

const generateSingleImage = async (
  env: Env,
  { prompt, index, outDir }: { prompt: string; index: number; outDir: string },
): Promise<string> => {
  const label = `Replicate (scene ${index + 1})`;

  try {
    const prediction = await createPrediction(env, prompt, label);
    const finished = await waitForPrediction(env, prediction, label);
    const imageUrl = extractImageUrl(finished.output);

    if (!imageUrl) {
      throw new PipelineError('images', `${label} : aucune image dans la reponse.`, {
        hint: `Sortie recue : ${JSON.stringify(finished.output).slice(0, 200)}`,
      });
    }

    return await downloadImage(imageUrl, outDir, index, label);
  } catch (error) {
    throw toImagesError(error, label);
  }
};

const createPrediction = async (env: Env, prompt: string, label: string): Promise<Prediction> => {
  const [owner, name] = env.REPLICATE_MODEL.split('/');
  if (!owner || !name) {
    throw new PipelineError('images', `REPLICATE_MODEL doit avoir la forme "owner/name" (recu : "${env.REPLICATE_MODEL}").`);
  }

  return requestJson<Prediction>(
    `${REPLICATE_API}/models/${owner}/${name}/predictions`,
    {
      label,
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
        'content-type': 'application/json',
        // Demande une reponse synchrone : evite un aller-retour de polling
        // quand le modele est rapide (flux-schnell repond en quelques secondes).
        prefer: 'wait=55',
      },
      body: JSON.stringify({
        input: {
          prompt,
          aspect_ratio: '9:16',
          num_outputs: 1,
          output_format: 'jpg',
          output_quality: 95,
          go_fast: true,
        },
      }),
      timeoutMs: 90_000,
    },
  );
};

/** Poll jusqu a l etat terminal si `Prefer: wait` n a pas suffi. */
const waitForPrediction = async (
  env: Env,
  prediction: Prediction,
  label: string,
): Promise<Prediction> => {
  let current = prediction;
  const deadline = Date.now() + PREDICTION_TIMEOUT_MS;

  while (current.status === 'starting' || current.status === 'processing') {
    if (Date.now() > deadline) {
      throw new PipelineError('images', `${label} : la generation a depasse ${PREDICTION_TIMEOUT_MS / 1000}s.`);
    }
    await sleep(2_000);
    const pollUrl = current.urls?.get ?? `${REPLICATE_API}/predictions/${current.id}`;
    current = await requestJson<Prediction>(pollUrl, {
      label,
      headers: { authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
      timeoutMs: 30_000,
    });
  }

  if (current.status !== 'succeeded') {
    throw new PipelineError(
      'images',
      `${label} : generation ${current.status} (${describeError(current.error) || 'sans detail'}).`,
      { hint: 'Le prompt a peut-etre ete refuse par le filtre de securite du modele.' },
    );
  }

  return current;
};

/** Replicate renvoie selon les modeles une URL, un tableau d URL ou un objet. */
const extractImageUrl = (output: unknown): string | null => {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) {
    const first = output.find((item) => typeof item === 'string');
    return typeof first === 'string' ? first : null;
  }
  if (output && typeof output === 'object' && 'url' in output) {
    const { url } = output as { url: unknown };
    return typeof url === 'string' ? url : null;
  }
  return null;
};

const downloadImage = async (
  url: string,
  outDir: string,
  index: number,
  label: string,
): Promise<string> => {
  const response = await request(url, { label: `${label} (telechargement)`, timeoutMs: 120_000 });
  const contentType = response.headers.get('content-type') ?? '';
  const extension = contentType.includes('png') ? 'png' : 'jpg';
  const filePath = path.join(outDir, `scene-${String(index + 1).padStart(2, '0')}.${extension}`);
  await fs.writeFile(filePath, Buffer.from(await response.arrayBuffer()));
  return filePath;
};

const toImagesError = (error: unknown, label: string): PipelineError => {
  if (error instanceof PipelineError) return error;
  if (error instanceof HttpError) {
    if (error.status === 401) {
      return new PipelineError('images', 'Jeton Replicate refuse.', {
        cause: error,
        hint: 'Verifiez REPLICATE_API_TOKEN dans votre .env.',
      });
    }
    if (error.status === 402) {
      return new PipelineError('images', 'Credit Replicate insuffisant.', {
        cause: error,
        hint: 'Ajoutez un moyen de paiement sur replicate.com/account/billing.',
      });
    }
    if (error.status === 404) {
      return new PipelineError('images', 'Modele Replicate introuvable.', {
        cause: error,
        hint: 'Verifiez REPLICATE_MODEL (forme "owner/name", modele officiel).',
      });
    }
  }
  return new PipelineError('images', `${label} : ${describeError(error)}`, { cause: error });
};
