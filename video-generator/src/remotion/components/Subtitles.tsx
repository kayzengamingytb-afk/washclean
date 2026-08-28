import React, { useMemo } from 'react';
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';

import type { WordTiming } from '../../types';
import {
  SUBTITLE_ACTIVE_COLOR,
  SUBTITLE_COLOR,
  SUBTITLE_FONT_FAMILY,
  SUBTITLE_STROKE,
} from '../constants';

/** Un groupe de mots affiche simultanement a l ecran. */
interface Chunk {
  words: WordTiming[];
  start: number;
  end: number;
}

const MAX_WORDS_PER_CHUNK = 4;
const MAX_CHARS_PER_CHUNK = 26;
/** Un silence plus long que ce seuil coupe le groupe : on suit la respiration. */
const PAUSE_THRESHOLD_SECONDS = 0.45;

/**
 * Regroupe les mots en courtes lignes lisibles. Une coupure survient quand la
 * ligne devient trop longue, quand une ponctuation forte termine un mot, ou
 * quand le narrateur marque une pause.
 */
const buildChunks = (words: WordTiming[]): Chunk[] => {
  const chunks: Chunk[] = [];
  let current: WordTiming[] = [];

  const flush = () => {
    if (current.length === 0) return;
    chunks.push({
      words: current,
      start: current[0]?.start ?? 0,
      end: current[current.length - 1]?.end ?? 0,
    });
    current = [];
  };

  words.forEach((word, index) => {
    current.push(word);

    const next = words[index + 1];
    const chars = current.reduce((sum, item) => sum + item.text.length + 1, 0);
    const endsSentence = /[.!?…:]$/.test(word.text);
    const pause = next ? next.start - word.end > PAUSE_THRESHOLD_SECONDS : true;
    const sceneChange = next ? next.sceneIndex !== word.sceneIndex : true;

    if (
      current.length >= MAX_WORDS_PER_CHUNK ||
      chars >= MAX_CHARS_PER_CHUNK ||
      endsSentence ||
      pause ||
      sceneChange
    ) {
      flush();
    }
  });

  flush();
  return chunks;
};

/**
 * Sous-titres dynamiques : le groupe de mots courant est affiche au centre,
 * le mot prononce a l instant t est mis en valeur en jaune avec un leger pop.
 */
export const Subtitles: React.FC<{ words: WordTiming[] }> = ({ words }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const chunks = useMemo(() => buildChunks(words), [words]);

  const chunk =
    chunks.find((item) => time >= item.start && time <= item.end) ??
    // Entre deux groupes, on garde le precedent affiche : evite le clignotement.
    [...chunks].reverse().find((item) => time > item.end);

  if (!chunk) return null;

  const appear = spring({
    frame: frame - Math.round(chunk.start * fps),
    fps,
    config: { damping: 200, mass: 0.5 },
    durationInFrames: 8,
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0 90px',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '6px 40px',
          fontFamily: SUBTITLE_FONT_FAMILY,
          fontWeight: 900,
          fontSize: 96,
          lineHeight: 1.12,
          textAlign: 'center',
          textTransform: 'uppercase',
          letterSpacing: '-0.01em',
          transform: `scale(${0.9 + appear * 0.1})`,
        }}
      >
        {chunk.words.map((word, index) => (
          <Word
            key={`${word.start}-${index}`}
            word={word}
            active={time >= word.start && time < word.end}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};

const Word: React.FC<{ word: WordTiming; active: boolean }> = ({ word, active }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = active
    ? spring({
        frame: frame - Math.round(word.start * fps),
        fps,
        config: { damping: 12, mass: 0.35, stiffness: 220 },
        durationInFrames: 10,
      })
    : 0;

  return (
    <span
      style={{
        display: 'inline-block',
        color: active ? SUBTITLE_ACTIVE_COLOR : SUBTITLE_COLOR,
        // Contour epais peint sous le remplissage : lisible sur n importe quelle image.
        WebkitTextStroke: `14px ${SUBTITLE_STROKE}`,
        paintOrder: 'stroke fill',
        textShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
        transform: `scale(${1 + pop * 0.12}) translateY(${-pop * 6}px)`,
        willChange: 'transform',
      }}
    >
      {word.text}
    </span>
  );
};
