import fs from 'node:fs/promises';
import path from 'node:path';

import { bundle } from '@remotion/bundler';
import { ensureBrowser, renderMedia, selectComposition } from '@remotion/renderer';

import { PUBLIC_DIR, REMOTION_ENTRY } from '../config/paths';
import { PipelineError, describeError } from '../lib/errors';
import { logger } from '../lib/logger';
import { COMPOSITION_ID } from '../remotion/constants';
import type { VideoManifest } from '../types';

/**
 * Etape E : bundle la composition Remotion puis rend le MP4 final.
 * Les assets sont lus depuis `public/`, jamais depuis le reseau : le rendu est
 * reproductible et fonctionne hors ligne.
 */
export interface RenderOptions {
  manifest: VideoManifest;
  outputPath: string;
  /** Onglets Chrome en parallele ; `null` laisse Remotion decider. */
  concurrency?: number | null;
}

export const renderVideo = async ({
  manifest,
  outputPath,
  concurrency = null,
}: RenderOptions): Promise<string> => {
  try {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });

    // Telecharge Chrome Headless Shell au premier lancement uniquement.
    await ensureBrowser();

    logger.detail('bundling de la composition...');
    const serveUrl = await bundle({
      entryPoint: REMOTION_ENTRY,
      publicDir: PUBLIC_DIR,
      onProgress: (percent) => logger.progress('   bundle', percent / 100),
    });
    logger.progressDone();

    const composition = await selectComposition({
      serveUrl,
      id: COMPOSITION_ID,
      inputProps: manifest,
    });

    logger.detail(
      `${composition.width}x${composition.height} @ ${composition.fps}fps, ${composition.durationInFrames} images`,
    );

    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: outputPath,
      inputProps: manifest,
      concurrency,
      overwrite: true,
      onProgress: ({ progress }) => logger.progress('   rendu ', progress),
    });
    logger.progressDone();

    return outputPath;
  } catch (error) {
    logger.progressDone();
    throw new PipelineError('render', `Rendu Remotion impossible : ${describeError(error)}`, {
      cause: error,
      hint: 'Sur Linux, installez les dependances systeme de Chrome (libnss3, libatk1.0-0, libgbm1, ...).',
    });
  }
};
