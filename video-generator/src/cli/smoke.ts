#!/usr/bin/env node
/**
 * Rendu de fumee : valide la chaine Remotion (bundle -> composition -> MP4)
 * avec des assets fabriques localement, sans appeler la moindre API payante.
 *
 *   npm run smoke
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { DIST_DIR, PROJECT_ROOT, jobDir, toStaticPath } from '../config/paths';
import { describeError } from '../lib/errors';
import { logger } from '../lib/logger';
import { encodePng } from '../lib/png';
import { renderVideo } from '../services/render';
import type { VideoManifest, WordTiming } from '../types';

const SCENE_TEXTS = [
  'Ceci est un rendu de fumee.',
  'Les sous-titres suivent le temps.',
  'La chaine complete fonctionne.',
];

const SECONDS_PER_SCENE = 2;

/** Fabrique un degrade different par scene, pour verifier le chargement des images. */
const writePlaceholderImage = async (dir: string, index: number): Promise<string> => {
  const filePath = path.join(dir, `scene-${String(index + 1).padStart(2, '0')}.png`);
  const hue = index * 70;
  const png = encodePng(540, 960, (x, y) => [
    Math.round(40 + (x / 540) * 120 + hue) % 256,
    Math.round(30 + (y / 960) * 140) % 256,
    Math.round(90 + ((x + y) / 1500) * 120) % 256,
  ]);
  await fs.writeFile(filePath, png);
  return filePath;
};

/** Repartit les mots d une phrase uniformement sur la duree de sa scene. */
const buildWords = (text: string, sceneIndex: number, start: number): WordTiming[] => {
  const tokens = text.split(' ');
  const step = SECONDS_PER_SCENE / tokens.length;
  return tokens.map((token, i) => ({
    text: token,
    start: Number((start + i * step).toFixed(3)),
    end: Number((start + (i + 1) * step).toFixed(3)),
    sceneIndex,
  }));
};

const main = async (): Promise<void> => {
  const workDir = jobDir('smoke');
  await fs.mkdir(workDir, { recursive: true });

  const scenes = await Promise.all(
    SCENE_TEXTS.map(async (text, index) => ({
      index,
      voiceoverText: text,
      imagePrompt: 'placeholder',
      imageSrc: toStaticPath(await writePlaceholderImage(workDir, index)),
      start: index * SECONDS_PER_SCENE,
      end: (index + 1) * SECONDS_PER_SCENE,
    })),
  );

  const manifest: VideoManifest = {
    jobId: 'smoke',
    topic: 'smoke test',
    title: 'Rendu de fumee',
    audioSrc: '',
    durationInSeconds: SCENE_TEXTS.length * SECONDS_PER_SCENE,
    scenes,
    words: SCENE_TEXTS.flatMap((text, index) =>
      buildWords(text, index, index * SECONDS_PER_SCENE),
    ),
  };

  const outputPath = path.join(DIST_DIR, 'smoke.mp4');
  logger.step('[smoke]', 'rendu Remotion sans appel API');
  await renderVideo({ manifest, outputPath });

  const { size } = await fs.stat(outputPath);
  logger.success(
    `${path.relative(PROJECT_ROOT, outputPath)} (${(size / 1024).toFixed(0)} Ko)`,
  );
};

main().catch((error: unknown) => {
  logger.error(describeError(error));
  process.exitCode = 1;
});
