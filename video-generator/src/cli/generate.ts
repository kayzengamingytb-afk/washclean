#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import { loadEnv } from '../config/env';
import { DIST_DIR, PROJECT_ROOT, jobDir, toStaticPath } from '../config/paths';
import { PipelineError, describeError } from '../lib/errors';
import { logger } from '../lib/logger';
import { generateSceneImages } from '../services/images';
import { renderVideo } from '../services/render';
import { generateStoryboard } from '../services/script';
import { synthesizeVoiceover } from '../services/voice';
import type { TimedScene, VideoManifest } from '../types';
import { USAGE, parseArgs } from './args';

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }

  const options = parseArgs(argv);
  const env = loadEnv();

  const workDir = jobDir(options.jobId);
  await fs.mkdir(workDir, { recursive: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  logger.info(`Sujet : "${options.topic}"`);
  logger.detail(`assets : ${path.relative(PROJECT_ROOT, workDir)}`);

  // --- Etape A : script et storyboard ---------------------------------------
  logger.step('[A]', 'Script et storyboard (Claude)');
  const storyboard = await generateStoryboard(env, {
    topic: options.topic,
    sceneCount: options.sceneCount,
    language: options.language,
  });
  logger.success(`"${storyboard.title}" - ${storyboard.scenes.length} scenes`);
  storyboard.scenes.forEach((scene, index) => {
    logger.detail(`${index + 1}. ${scene.voiceover_text}`);
  });

  // --- Etape B : voix off et timestamps mot a mot ---------------------------
  logger.step('[B]', 'Voix off et alignement mot a mot (ElevenLabs)');
  const voiceover = await synthesizeVoiceover(env, {
    sceneTexts: storyboard.scenes.map((scene) => scene.voiceover_text),
    outDir: workDir,
  });
  logger.success(`voix off : ${voiceover.durationInSeconds.toFixed(1)}s, ${voiceover.words.length} mots`);

  // --- Etape C : visuels ----------------------------------------------------
  logger.step('[C]', 'Generation des visuels 9:16 (Replicate)');
  const images = await generateSceneImages(env, {
    prompts: storyboard.scenes.map((scene) => scene.image_prompt),
    outDir: workDir,
  });
  logger.success(`${images.length} images telechargees`);

  // --- Manifest : contrat unique entre le pipeline et Remotion --------------
  const scenes: TimedScene[] = storyboard.scenes.map((scene, index) => {
    const timing = voiceover.sceneTimings[index];
    const image = images.find((item) => item.sceneIndex === index);

    if (!timing || !image) {
      throw new PipelineError('render', `Scene ${index + 1} incomplete : timing ou image manquant.`);
    }

    return {
      index,
      voiceoverText: scene.voiceover_text,
      imagePrompt: scene.image_prompt,
      imageSrc: toStaticPath(image.filePath),
      start: timing.start,
      end: timing.end,
    };
  });

  const manifest: VideoManifest = {
    jobId: options.jobId,
    topic: options.topic,
    title: storyboard.title,
    audioSrc: toStaticPath(voiceover.audioPath),
    durationInSeconds: voiceover.durationInSeconds,
    scenes,
    words: voiceover.words,
  };

  const manifestPath = path.join(workDir, 'manifest.json');
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  logger.detail(`manifest : ${path.relative(PROJECT_ROOT, manifestPath)}`);

  if (options.skipRender) {
    logger.warn('--skip-render : assets prets, rendu non lance.');
    logger.info(`Previsualisation : npm run studio -- --props=${path.relative(PROJECT_ROOT, manifestPath)}`);
    return;
  }

  // --- Etapes D et E : montage et rendu -------------------------------------
  logger.step('[D/E]', 'Montage Remotion et rendu final');
  const outputPath = path.isAbsolute(options.outputPath)
    ? options.outputPath
    : path.join(PROJECT_ROOT, options.outputPath);
  await renderVideo({ manifest, outputPath, concurrency: env.REMOTION_CONCURRENCY });

  const { size } = await fs.stat(outputPath);
  logger.success(
    `video prete : ${path.relative(PROJECT_ROOT, outputPath)} (${(size / 1024 / 1024).toFixed(1)} Mo)`,
  );
};

main().catch((error: unknown) => {
  if (error instanceof PipelineError) {
    logger.error(`[${error.step}] ${error.message}`);
    if (error.hint) logger.detail(`-> ${error.hint}`);
  } else {
    logger.error(describeError(error));
    if (error instanceof Error && error.stack) {
      logger.detail(error.stack.split('\n').slice(1, 4).join('\n'));
    }
  }
  process.exitCode = 1;
});
