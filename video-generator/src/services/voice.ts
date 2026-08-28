import fs from 'node:fs/promises';
import path from 'node:path';

import type { Env } from '../config/env';
import { HttpError, requestJson } from '../lib/http';
import { PipelineError, describeError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { WordTiming } from '../types';

const ELEVENLABS_API = 'https://api.elevenlabs.io/v1';

/** Silence ajoute apres le dernier mot pour ne pas couper la video au ras. */
const TAIL_PADDING_SECONDS = 0.5;

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

interface TimestampedSpeechResponse {
  audio_base64: string;
  alignment: Alignment | null;
  normalized_alignment: Alignment | null;
}

export interface VoiceoverResult {
  /** Chemin absolu du MP3 ecrit sur le disque. */
  audioPath: string;
  durationInSeconds: number;
  words: WordTiming[];
  /** Fenetres temporelles contigues, une par scene. */
  sceneTimings: { start: number; end: number }[];
}

/**
 * Etape B : synthese vocale du script complet en un seul appel.
 *
 * Un appel unique est volontaire : ElevenLabs renvoie l alignement temporel
 * caractere par caractere de *toute* la piste, ce qui permet de deduire a la
 * fois les mots (sous-titres) et les frontieres de scenes sans jamais
 * concatener plusieurs MP3 (source classique de derive de synchronisation).
 */
export const synthesizeVoiceover = async (
  env: Env,
  { sceneTexts, outDir }: { sceneTexts: string[]; outDir: string },
): Promise<VoiceoverResult> => {
  const { fullText, ranges } = buildScript(sceneTexts);
  logger.detail(
    `voix ${env.ELEVENLABS_VOICE_ID}, modele ${env.ELEVENLABS_MODEL_ID}, ${fullText.length} caracteres`,
  );

  let payload: TimestampedSpeechResponse;
  try {
    payload = await requestJson<TimestampedSpeechResponse>(
      `${ELEVENLABS_API}/text-to-speech/${encodeURIComponent(env.ELEVENLABS_VOICE_ID)}/with-timestamps?output_format=${encodeURIComponent(env.ELEVENLABS_OUTPUT_FORMAT)}`,
      {
        label: 'ElevenLabs (text-to-speech)',
        method: 'POST',
        headers: {
          'xi-api-key': env.ELEVENLABS_API_KEY,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          text: fullText,
          model_id: env.ELEVENLABS_MODEL_ID,
          voice_settings: {
            stability: 0.4,
            similarity_boost: 0.8,
            style: 0.35,
            use_speaker_boost: true,
          },
        }),
        timeoutMs: 180_000,
      },
    );
  } catch (error) {
    throw toVoiceoverError(error);
  }

  if (!payload.audio_base64) {
    throw new PipelineError('voiceover', 'ElevenLabs n a renvoye aucun audio.');
  }

  const alignment = payload.alignment ?? payload.normalized_alignment;
  if (!alignment || alignment.characters.length === 0) {
    throw new PipelineError(
      'voiceover',
      'ElevenLabs n a renvoye aucun alignement temporel : les sous-titres ne peuvent pas etre synchronises.',
      { hint: 'Verifiez que ELEVENLABS_MODEL_ID supporte les timestamps (eleven_multilingual_v2, eleven_turbo_v2_5, ...).' },
    );
  }

  await fs.mkdir(outDir, { recursive: true });
  const audioPath = path.join(outDir, 'voiceover.mp3');
  await fs.writeFile(audioPath, Buffer.from(payload.audio_base64, 'base64'));

  const sourceIndexes = mapCharactersToSource(fullText, alignment.characters);
  const words = buildWords(alignment, sourceIndexes, ranges);
  const spokenEnd = alignment.character_end_times_seconds.at(-1) ?? 0;
  const durationInSeconds = Number((spokenEnd + TAIL_PADDING_SECONDS).toFixed(3));
  const sceneTimings = buildSceneTimings(alignment, sourceIndexes, ranges, durationInSeconds);

  logger.detail(`${words.length} mots alignes, duree ${durationInSeconds.toFixed(1)}s`);

  return { audioPath, durationInSeconds, words, sceneTimings };
};

/**
 * Assemble le script complet et memorise l intervalle de caracteres de chaque
 * scene : c est ce qui permet de retrouver les frontieres de scenes dans l audio.
 */
const buildScript = (sceneTexts: string[]) => {
  const separator = ' ';
  const ranges: { start: number; end: number }[] = [];
  let fullText = '';

  for (const rawText of sceneTexts) {
    const text = ensureSentenceEnd(rawText.trim().replace(/\s+/g, ' '));
    if (fullText.length > 0) fullText += separator;
    ranges.push({ start: fullText.length, end: fullText.length + text.length });
    fullText += text;
  }

  return { fullText, ranges };
};

/** Une ponctuation finale garantit une respiration naturelle entre les scenes. */
const ensureSentenceEnd = (text: string) =>
  /[.!?:…]$/.test(text) ? text : `${text}.`;

/**
 * Reconcilie les caracteres renvoyes par ElevenLabs avec le texte source.
 * L API peut normaliser certains caracteres ; on avance donc en fenetre
 * glissante plutot qu en supposant une correspondance 1:1.
 *
 * @returns pour chaque caractere renvoye, son index dans `sourceText` (-1 si introuvable).
 */
const mapCharactersToSource = (sourceText: string, characters: string[]): number[] => {
  const LOOKAHEAD = 48;
  const indexes = new Array<number>(characters.length).fill(-1);
  let cursor = 0;

  characters.forEach((character, i) => {
    const limit = Math.min(sourceText.length, cursor + LOOKAHEAD);
    for (let j = cursor; j < limit; j += 1) {
      if (sourceText[j] === character) {
        indexes[i] = j;
        cursor = j + 1;
        return;
      }
    }
  });

  return indexes;
};

/** Retrouve l index de scene d un caractere a partir de sa position source. */
const sceneOf = (sourceIndex: number, ranges: { start: number; end: number }[]): number =>
  ranges.findIndex((range) => sourceIndex >= range.start && sourceIndex < range.end);

/** Regroupe les caracteres alignes en mots, avec leur scene d origine. */
const buildWords = (
  alignment: Alignment,
  sourceIndexes: number[],
  ranges: { start: number; end: number }[],
): WordTiming[] => {
  const words: WordTiming[] = [];
  let current: { chars: string[]; start: number; end: number; sceneIndex: number } | null = null;
  let lastKnownScene = 0;

  const flush = () => {
    if (!current) return;
    const text = current.chars.join('').trim();
    if (text.length > 0) {
      words.push({
        text,
        start: Number(current.start.toFixed(3)),
        end: Number(Math.max(current.end, current.start + 0.05).toFixed(3)),
        sceneIndex: current.sceneIndex,
      });
    }
    current = null;
  };

  alignment.characters.forEach((character, i) => {
    if (/\s/.test(character)) {
      flush();
      return;
    }

    const sourceIndex = sourceIndexes[i] ?? -1;
    const scene = sourceIndex >= 0 ? sceneOf(sourceIndex, ranges) : -1;
    if (scene >= 0) lastKnownScene = scene;

    const start = alignment.character_start_times_seconds[i] ?? 0;
    const end = alignment.character_end_times_seconds[i] ?? start;

    if (!current) {
      current = { chars: [character], start, end, sceneIndex: lastKnownScene };
      return;
    }

    current.chars.push(character);
    current.end = Math.max(current.end, end);
  });

  flush();
  return words;
};

/**
 * Deduit une fenetre temporelle par scene, puis rend ces fenetres contigues :
 * chaque image reste a l ecran jusqu a l apparition de la suivante, sans trou noir.
 */
const buildSceneTimings = (
  alignment: Alignment,
  sourceIndexes: number[],
  ranges: { start: number; end: number }[],
  durationInSeconds: number,
): { start: number; end: number }[] => {
  const measuredStarts = ranges.map(() => Number.POSITIVE_INFINITY);

  alignment.characters.forEach((_, i) => {
    const sourceIndex = sourceIndexes[i] ?? -1;
    if (sourceIndex < 0) return;
    const scene = sceneOf(sourceIndex, ranges);
    if (scene < 0) return;
    const start = alignment.character_start_times_seconds[i] ?? 0;
    measuredStarts[scene] = Math.min(measuredStarts[scene] as number, start);
  });

  // Repli proportionnel si une scene n a pu etre localisee dans l audio.
  const totalChars = ranges.at(-1)?.end ?? 1;
  const starts = measuredStarts.map((start, index) =>
    Number.isFinite(start)
      ? (start as number)
      : ((ranges[index]?.start ?? 0) / totalChars) * durationInSeconds,
  );

  starts[0] = 0;
  // Les timings doivent rester strictement croissants pour Remotion.
  for (let i = 1; i < starts.length; i += 1) {
    starts[i] = Math.max(starts[i] as number, (starts[i - 1] as number) + 0.4);
  }

  return starts.map((start, index) => ({
    start: Number(start.toFixed(3)),
    end: Number((starts[index + 1] ?? durationInSeconds).toFixed(3)),
  }));
};

const toVoiceoverError = (error: unknown): PipelineError => {
  if (error instanceof HttpError) {
    if (error.status === 401) {
      return new PipelineError('voiceover', 'Cle ElevenLabs refusee.', {
        cause: error,
        hint: 'Verifiez ELEVENLABS_API_KEY dans votre .env.',
      });
    }
    if (error.status === 404) {
      return new PipelineError('voiceover', 'Voix ElevenLabs introuvable.', {
        cause: error,
        hint: 'Verifiez ELEVENLABS_VOICE_ID (onglet Voices de votre compte).',
      });
    }
    if (error.status === 422) {
      return new PipelineError('voiceover', 'Requete ElevenLabs invalide.', {
        cause: error,
        hint: 'Le modele choisi ne supporte peut-etre pas cette voix ou ce format de sortie.',
      });
    }
    if (error.status === 429) {
      return new PipelineError('voiceover', 'Quota ElevenLabs atteint.', {
        cause: error,
        hint: 'Attendez la reinitialisation de votre quota ou changez de plan.',
      });
    }
  }
  return new PipelineError('voiceover', `Synthese vocale impossible : ${describeError(error)}`, {
    cause: error,
  });
};
