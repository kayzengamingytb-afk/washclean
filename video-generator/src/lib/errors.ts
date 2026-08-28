/** Etapes du pipeline, utilisees pour contextualiser les erreurs. */
export type PipelineStep = 'config' | 'script' | 'voiceover' | 'images' | 'render';

/**
 * Erreur metier du pipeline : porte l'etape fautive et un conseil de resolution.
 * Toute erreur remontee a la CLI est convertie en `PipelineError`.
 */
export class PipelineError extends Error {
  readonly step: PipelineStep;
  readonly hint?: string;

  constructor(
    step: PipelineStep,
    message: string,
    options: { cause?: unknown; hint?: string } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'PipelineError';
    this.step = step;
    this.hint = options.hint;
  }
}

/** Extrait un message lisible de n'importe quelle valeur levee. */
export const describeError = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
};
