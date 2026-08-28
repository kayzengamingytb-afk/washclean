import React from 'react';
import { Composition } from 'remotion';

import type { VideoManifest } from '../types';
import { COMPOSITION_ID, FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from './constants';
import { demoManifest } from './demoManifest';
import { VerticalVideo } from './VerticalVideo';

const toFrames = (seconds: number) => Math.max(1, Math.ceil(seconds * FPS));

export const RemotionRoot: React.FC = () => (
  <Composition
    id={COMPOSITION_ID}
    component={VerticalVideo}
    durationInFrames={toFrames(demoManifest.durationInSeconds)}
    fps={FPS}
    width={VIDEO_WIDTH}
    height={VIDEO_HEIGHT}
    defaultProps={demoManifest}
    // La duree reelle depend de la voix off : elle est calculee a partir des
    // inputProps injectes au moment du rendu.
    calculateMetadata={({ props }: { props: VideoManifest }) => ({
      durationInFrames: toFrames(props.durationInSeconds),
    })}
  />
);
