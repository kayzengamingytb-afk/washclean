import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Racine du projet (le dossier qui contient package.json). */
export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

/** Dossier statique servi par Remotion : tout asset reference doit vivre ici. */
export const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
export const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');
export const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
export const REMOTION_ENTRY = path.join(PROJECT_ROOT, 'src', 'remotion', 'index.ts');

/** Dossier de travail d'un job (images + audio + manifest). */
export const jobDir = (jobId: string): string => path.join(ASSETS_DIR, jobId);

/** Convertit un chemin absolu en chemin relatif a `public/`, pour `staticFile()`. */
export const toStaticPath = (absolutePath: string): string =>
  path.relative(PUBLIC_DIR, absolutePath).split(path.sep).join('/');
