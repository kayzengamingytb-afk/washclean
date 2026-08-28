/**
 * Types partages entre le pipeline d'orchestration (Node) et la composition
 * Remotion (React). Le `VideoManifest` est l'unique contrat entre les deux :
 * il est serialise en JSON puis injecte comme `inputProps` du rendu.
 */

/** Une scene telle que produite par Claude a l'etape A. */
export interface Scene {
  /** Texte narre, percutant, dans la langue demandee. */
  voiceover_text: string;
  /** Prompt detaille en anglais pour le modele de diffusion (cinematique, 9:16). */
  image_prompt: string;
}

export interface Storyboard {
  title: string;
  scenes: Scene[];
}

/** Timing d'un mot, derive de l'alignement caractere par caractere d'ElevenLabs. */
export interface WordTiming {
  text: string;
  /** Secondes depuis le debut de la piste audio. */
  start: number;
  end: number;
  /** Index de la scene a laquelle ce mot appartient. */
  sceneIndex: number;
}

/** Une scene resolue : visuel telecharge + fenetre temporelle mesuree sur l'audio. */
export interface TimedScene {
  index: number;
  voiceoverText: string;
  imagePrompt: string;
  /** Chemin relatif au dossier `public/` de Remotion (utilisable via `staticFile`). */
  imageSrc: string;
  start: number;
  end: number;
}

/**
 * Payload complet passe a la composition Remotion.
 * Tout est relatif au dossier `public/` : le manifest reste portable.
 */
export type VideoManifest = {
  jobId: string;
  topic: string;
  title: string;
  /** Chemin relatif au dossier `public/`. */
  audioSrc: string;
  durationInSeconds: number;
  scenes: TimedScene[];
  words: WordTiming[];
};
