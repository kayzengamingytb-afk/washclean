import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

import type { VideoManifest } from '../types';
import { KenBurnsImage } from './components/KenBurnsImage';
import { Subtitles } from './components/Subtitles';
import { SUBTITLE_FONT_FAMILY, SUBTITLE_STROKE } from './constants';

/** Duree d affichage du bandeau de titre, en secondes. */
const TITLE_DURATION_SECONDS = 2.6;

export const VerticalVideo: React.FC<VideoManifest> = ({
  title,
  audioSrc,
  scenes,
  words,
}) => {
  const { fps, durationInFrames } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: '#05060a' }}>
      {scenes.map((scene) => {
        const from = Math.max(0, Math.round(scene.start * fps));
        const end = Math.round(scene.end * fps);
        const sceneDuration = Math.max(1, Math.min(end, durationInFrames) - from);

        return (
          <Sequence
            key={scene.index}
            from={from}
            durationInFrames={sceneDuration}
            name={`Scene ${scene.index + 1}`}
          >
            <KenBurnsImage
              src={scene.imageSrc}
              seed={scene.index}
              durationInFrames={sceneDuration}
            />
          </Sequence>
        );
      })}

      {/* Assombrissement haut/bas : garantit la lisibilite du texte sur toute image. */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.1) 28%, rgba(0,0,0,0.1) 66%, rgba(0,0,0,0.6) 100%)',
        }}
      />

      {audioSrc ? <Audio src={staticFile(audioSrc)} /> : null}

      <Subtitles words={words} />

      <Sequence durationInFrames={Math.round(TITLE_DURATION_SECONDS * fps)} name="Titre">
        <TitleBanner title={title} />
      </Sequence>
    </AbsoluteFill>
  );
};

const TitleBanner: React.FC<{ title: string }> = ({ title }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = Math.round(TITLE_DURATION_SECONDS * fps);

  const opacity = interpolate(frame, [0, 8, total - 10, total], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  if (!title) return null;

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'flex-start',
        paddingTop: 220,
        paddingLeft: 80,
        paddingRight: 80,
        opacity,
      }}
    >
      <h1
        style={{
          margin: 0,
          fontFamily: SUBTITLE_FONT_FAMILY,
          fontWeight: 900,
          fontSize: 76,
          lineHeight: 1.1,
          textAlign: 'center',
          textTransform: 'uppercase',
          color: '#FFFFFF',
          WebkitTextStroke: `12px ${SUBTITLE_STROKE}`,
          paintOrder: 'stroke fill',
          textShadow: '0 10px 30px rgba(0,0,0,0.6)',
        }}
      >
        {title}
      </h1>
    </AbsoluteFill>
  );
};
