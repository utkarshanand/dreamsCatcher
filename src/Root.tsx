import {Composition} from 'remotion';
import {
  defaultLyricVisualizerProps,
  lyricVisualizerSchema,
} from './config';
import {LyricVisualizer} from './LyricVisualizer';

const fps = 30;

const dimensionsByFormat = {
  vertical: {width: 1080, height: 1920},
  instagram: {width: 1080, height: 1350},
  'instagram-landscape': {width: 1350, height: 1080},
  horizontal: {width: 1920, height: 1080},
} as const;

export const RemotionRoot = () => {
  return (
    <Composition
      id="LyricVisualizer"
      component={LyricVisualizer}
      schema={lyricVisualizerSchema}
      defaultProps={defaultLyricVisualizerProps}
      fps={fps}
      durationInFrames={25 * fps}
      width={1080}
      height={1920}
      calculateMetadata={({props}) => {
        const dimensions = dimensionsByFormat[props.format];

        return {
          durationInFrames: Math.round(props.durationSeconds * fps),
          width: dimensions.width,
          height: dimensions.height,
        };
      }}
    />
  );
};
