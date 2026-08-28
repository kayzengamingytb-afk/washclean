import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';

/**
 * Trajectoires Ken Burns alternees : zoom avant/arriere combine a un leger
 * panoramique. Alterner evite l effet repetitif d un zoom identique partout.
 */
const MOVES = [
  { fromScale: 1.04, toScale: 1.2, fromX: -1.5, toX: 1.5, fromY: 1, toY: -1 },
  { fromScale: 1.2, toScale: 1.04, fromX: 2, toX: -1, fromY: -1.5, toY: 1 },
  { fromScale: 1.06, toScale: 1.22, fromX: 1.5, toX: -2, fromY: -1, toY: 1.5 },
  { fromScale: 1.22, toScale: 1.06, fromX: -2, toX: 1, fromY: 1.5, toY: -1 },
] as const;

/** Duree du fondu d apparition, en images. */
const FADE_IN_FRAMES = 8;

interface Props {
  /** Chemin relatif au dossier `public/`, ou chaine vide pour le degrade de secours. */
  src: string;
  seed: number;
  durationInFrames: number;
}

export const KenBurnsImage: React.FC<Props> = ({ src, seed, durationInFrames }) => {
  const frame = useCurrentFrame();
  const move = MOVES[seed % MOVES.length] ?? MOVES[0];

  const progress = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const opacity = interpolate(frame, [0, FADE_IN_FRAMES], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const scale = move.fromScale + (move.toScale - move.fromScale) * progress;
  const translateX = move.fromX + (move.toX - move.fromX) * progress;
  const translateY = move.fromY + (move.toY - move.fromY) * progress;

  return (
    <AbsoluteFill style={{ opacity, overflow: 'hidden', backgroundColor: '#05060a' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${scale}) translate(${translateX}%, ${translateY}%)`,
          willChange: 'transform',
        }}
      >
        {src ? (
          <Img
            src={staticFile(src)}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <AbsoluteFill
            style={{
              background: `linear-gradient(${140 + seed * 35}deg, #1b2a4a 0%, #3d1f5c 55%, #0b0d18 100%)`,
            }}
          />
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
