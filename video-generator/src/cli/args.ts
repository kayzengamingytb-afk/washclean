import { PipelineError } from '../lib/errors';

export interface CliOptions {
  topic: string;
  sceneCount: number;
  language: string;
  outputPath: string;
  jobId: string;
  skipRender: boolean;
}

export const USAGE = `
Generateur de videos verticales 9:16 (TikTok / Shorts)

Usage :
  npm run generate -- --topic="Mon sujet"

Options :
  --topic="..."     Sujet de la video (obligatoire)
  --scenes=6        Nombre de scenes, entre 3 et 10 (defaut : 6)
  --lang=francais   Langue de la voix off (defaut : francais)
  --out=chemin.mp4  Fichier de sortie (defaut : dist/<slug>.mp4)
  --job=nom         Identifiant du dossier d assets (defaut : <slug>-<horodatage>)
  --skip-render     S arrete apres la generation des assets, sans rendre la video
  --help            Affiche cette aide
`.trim();

/** Transforme un sujet libre en identifiant de fichier sur. */
export const slugify = (input: string): string =>
  input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'video';

/** Accepte `--cle=valeur` comme `--cle valeur`. */
const readFlags = (argv: string[]): Map<string, string> => {
  const flags = new Map<string, string>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;

    const [key, ...rest] = token.slice(2).split('=');
    if (!key) continue;

    if (rest.length > 0) {
      flags.set(key, rest.join('='));
      continue;
    }

    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      flags.set(key, next);
      i += 1;
    } else {
      flags.set(key, 'true');
    }
  }

  return flags;
};

export const parseArgs = (argv: string[]): CliOptions => {
  const flags = readFlags(argv);

  const topic = flags.get('topic')?.trim();
  if (!topic || topic === 'true') {
    throw new PipelineError('config', 'Le sujet de la video est obligatoire.', {
      hint: 'Exemple : npm run generate -- --topic="Les secrets du sommeil profond"',
    });
  }

  const sceneCount = Number.parseInt(flags.get('scenes') ?? '6', 10);
  if (!Number.isFinite(sceneCount) || sceneCount < 3 || sceneCount > 10) {
    throw new PipelineError('config', `--scenes doit etre un entier entre 3 et 10 (recu : "${flags.get('scenes')}").`);
  }

  const slug = slugify(topic);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  return {
    topic,
    sceneCount,
    language: flags.get('lang')?.trim() || 'francais',
    outputPath: flags.get('out')?.trim() || `dist/${slug}.mp4`,
    jobId: flags.get('job')?.trim() || `${slug}-${stamp}`,
    skipRender: flags.get('skip-render') === 'true',
  };
};
