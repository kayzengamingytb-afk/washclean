import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import type { Env } from '../config/env';
import { PipelineError, describeError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { Storyboard } from '../types';

/**
 * Budget de caracteres pour l'ensemble de la narration.
 * ElevenLabs plafonne une requete de synthese ; garder tout le script dans un
 * seul appel garantit un alignement audio sans derive entre les scenes.
 */
export const MAX_SCRIPT_CHARS = 2_800;

const StoryboardSchema = z.object({
  title: z
    .string()
    .describe('Titre accrocheur de la video, 60 caracteres maximum, sans hashtag.'),
  scenes: z
    .array(
      z.object({
        voiceover_text: z
          .string()
          .describe(
            'Texte narre de la scene. Une a deux phrases courtes, orales et percutantes. Aucune didascalie, aucun emoji, aucun marqueur de scene.',
          ),
        image_prompt: z
          .string()
          .describe(
            'Prompt en anglais pour un modele de diffusion : sujet, action, decor, lumiere, objectif, ambiance. Style cinematique, cadrage vertical 9:16. Pas de texte ni de logo dans l image.',
          ),
      }),
    )
    .describe('Les scenes de la video, dans l ordre de lecture.'),
});

const buildSystemPrompt = (sceneCount: number, language: string) => `
Tu es un scenariste specialise dans les videos verticales courtes (TikTok, Reels, Shorts).
Tu ecris des scripts qui retiennent l attention des la premiere seconde.

Regles imperatives :
- Exactement ${sceneCount} scenes.
- La scene 1 est un hook : une accroche qui cree une tension ou une curiosite immediate.
- La derniere scene conclut par une chute memorable ou un appel a l action naturel.
- Chaque "voiceover_text" est ecrit en ${language}, a l oral, en phrases courtes. 12 a 30 mots.
- Le script complet (somme des voiceover_text) doit rester sous ${MAX_SCRIPT_CHARS} caracteres.
- Aucun emoji, aucun hashtag, aucune indication de mise en scene dans le texte narre :
  il est lu tel quel par une synthese vocale.
- Chaque "image_prompt" est ecrit en anglais, tres visuel, et decrit une image differente
  des autres scenes. Il illustre litteralement la scene narree.
`.trim();

const buildUserPrompt = (topic: string) => `
Sujet de la video : "${topic}"

Ecris le script et le storyboard complet.
`.trim();

export interface GenerateStoryboardOptions {
  topic: string;
  sceneCount: number;
  language: string;
}

/**
 * Etape A : demande a Claude un storyboard structure (titre + scenes narrees
 * et illustrees). Le format est contraint par un schema : la reponse est
 * validee par le SDK, il n y a pas de JSON a parser a la main.
 */
export const generateStoryboard = async (
  env: Env,
  { topic, sceneCount, language }: GenerateStoryboardOptions,
): Promise<Storyboard> => {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 3 });

  logger.detail(`modele ${env.ANTHROPIC_MODEL}, ${sceneCount} scenes, langue : ${language}`);

  let storyboard: Storyboard;
  try {
    const message = await client.messages.parse({
      model: env.ANTHROPIC_MODEL,
      max_tokens: 8_000,
      system: buildSystemPrompt(sceneCount, language),
      messages: [{ role: 'user', content: buildUserPrompt(topic) }],
      output_config: {
        effort: 'medium',
        format: zodOutputFormat(StoryboardSchema),
      },
    });

    if (message.stop_reason === 'refusal') {
      throw new PipelineError('script', 'Claude a refuse de traiter ce sujet.', {
        hint: 'Reformulez le sujet ou choisissez un angle different.',
      });
    }

    if (!message.parsed_output) {
      throw new PipelineError('script', 'Claude n a pas renvoye de storyboard exploitable.', {
        hint: `stop_reason = ${message.stop_reason ?? 'inconnu'}`,
      });
    }

    storyboard = message.parsed_output;
  } catch (error) {
    if (error instanceof PipelineError) throw error;
    if (error instanceof Anthropic.AuthenticationError) {
      throw new PipelineError('script', 'Cle Anthropic refusee.', {
        cause: error,
        hint: 'Verifiez ANTHROPIC_API_KEY dans votre .env.',
      });
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new PipelineError('script', 'Quota Anthropic atteint.', {
        cause: error,
        hint: 'Attendez quelques minutes ou augmentez vos limites sur console.anthropic.com.',
      });
    }
    if (error instanceof Anthropic.NotFoundError) {
      throw new PipelineError('script', `Modele "${env.ANTHROPIC_MODEL}" introuvable.`, {
        cause: error,
        hint: 'Corrigez ANTHROPIC_MODEL dans votre .env.',
      });
    }
    throw new PipelineError('script', `Generation du script impossible : ${describeError(error)}`, {
      cause: error,
    });
  }

  return validateStoryboard(storyboard);
};

/** Garde-fous sur le contenu renvoye : le schema garantit la forme, pas le fond. */
const validateStoryboard = (storyboard: Storyboard): Storyboard => {
  const scenes = storyboard.scenes
    .map((scene) => ({
      voiceover_text: scene.voiceover_text.trim(),
      image_prompt: scene.image_prompt.trim(),
    }))
    .filter((scene) => scene.voiceover_text.length > 0 && scene.image_prompt.length > 0);

  if (scenes.length < 3) {
    throw new PipelineError(
      'script',
      `Storyboard inutilisable : ${scenes.length} scene(s) exploitable(s).`,
      { hint: 'Relancez la commande, ou precisez davantage le sujet.' },
    );
  }

  const totalChars = scenes.reduce((sum, scene) => sum + scene.voiceover_text.length, 0);
  if (totalChars > MAX_SCRIPT_CHARS) {
    throw new PipelineError(
      'script',
      `Script trop long pour une synthese vocale en un appel : ${totalChars} caracteres (max ${MAX_SCRIPT_CHARS}).`,
      { hint: 'Relancez avec moins de scenes : --scenes=5.' },
    );
  }

  return { title: storyboard.title.trim(), scenes };
};
