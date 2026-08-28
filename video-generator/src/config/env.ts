import path from 'node:path';

import dotenv from 'dotenv';
import { z } from 'zod';

import { PipelineError } from '../lib/errors';
import { PROJECT_ROOT } from './paths';

dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });

/** Variable facultative : une valeur absente ou vide retombe sur le defaut. */
const optionalString = (fallback: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : fallback));

const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().trim().min(1, 'ANTHROPIC_API_KEY est vide'),
  ELEVENLABS_API_KEY: z.string().trim().min(1, 'ELEVENLABS_API_KEY est vide'),
  REPLICATE_API_TOKEN: z.string().trim().min(1, 'REPLICATE_API_TOKEN est vide'),

  ANTHROPIC_MODEL: optionalString('claude-sonnet-5'),
  ELEVENLABS_VOICE_ID: optionalString('21m00Tcm4TlvDq8ikWAM'),
  ELEVENLABS_MODEL_ID: optionalString('eleven_multilingual_v2'),
  ELEVENLABS_OUTPUT_FORMAT: optionalString('mp3_44100_128'),
  REPLICATE_MODEL: optionalString('black-forest-labs/flux-schnell'),
  REMOTION_CONCURRENCY: z
    .string()
    .trim()
    .optional()
    .transform((value) => {
      if (!value) return null;
      const parsed = Number.parseInt(value, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }),
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * Valide l'environnement une seule fois, au demarrage du pipeline.
 * Echouer ici evite de bruler des appels API avant de decouvrir qu'une cle manque.
 */
export const loadEnv = (): Env => {
  const parsed = EnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')} : ${issue.message}`)
      .join('\n');
    throw new PipelineError('config', `Configuration invalide :\n${missing}`, {
      hint: 'Copiez .env.example vers .env puis renseignez vos cles API.',
    });
  }

  return parsed.data;
};
