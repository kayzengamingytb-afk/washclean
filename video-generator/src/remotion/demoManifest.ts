import type { VideoManifest } from '../types';

/**
 * Manifest de secours : sert de `defaultProps` a la composition.
 * Il permet d ouvrir `npm run studio` et de retoucher le design des
 * sous-titres ou du Ken Burns sans avoir a generer une video complete.
 * Les scenes n ont volontairement pas d image : la composition retombe alors
 * sur un degrade anime.
 */
export const demoManifest: VideoManifest = {
  jobId: 'demo',
  topic: 'Apercu de la composition',
  title: 'Apercu du montage',
  audioSrc: '',
  durationInSeconds: 6,
  scenes: [
    {
      index: 0,
      voiceoverText: 'Voici a quoi ressemble une scene.',
      imagePrompt: 'demo',
      imageSrc: '',
      start: 0,
      end: 3,
    },
    {
      index: 1,
      voiceoverText: 'Les sous-titres suivent la voix mot par mot.',
      imagePrompt: 'demo',
      imageSrc: '',
      start: 3,
      end: 6,
    },
  ],
  words: [
    { text: 'Voici', start: 0.2, end: 0.6, sceneIndex: 0 },
    { text: 'a', start: 0.6, end: 0.75, sceneIndex: 0 },
    { text: 'quoi', start: 0.75, end: 1.1, sceneIndex: 0 },
    { text: 'ressemble', start: 1.1, end: 1.7, sceneIndex: 0 },
    { text: 'une', start: 1.7, end: 1.95, sceneIndex: 0 },
    { text: 'scene.', start: 1.95, end: 2.5, sceneIndex: 0 },
    { text: 'Les', start: 3.1, end: 3.3, sceneIndex: 1 },
    { text: 'sous-titres', start: 3.3, end: 3.9, sceneIndex: 1 },
    { text: 'suivent', start: 3.9, end: 4.3, sceneIndex: 1 },
    { text: 'la', start: 4.3, end: 4.45, sceneIndex: 1 },
    { text: 'voix', start: 4.45, end: 4.8, sceneIndex: 1 },
    { text: 'mot', start: 4.8, end: 5.1, sceneIndex: 1 },
    { text: 'par', start: 5.1, end: 5.3, sceneIndex: 1 },
    { text: 'mot.', start: 5.3, end: 5.8, sceneIndex: 1 },
  ],
};
