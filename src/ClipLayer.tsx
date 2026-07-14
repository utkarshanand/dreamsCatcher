import {
  AbsoluteFill,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useRemotionEnvironment,
  useVideoConfig,
  Video,
} from 'remotion';
import type {LyricVisualizerProps} from './config';

type Clip = LyricVisualizerProps['clips'][number];
type ColorPreset = LyricVisualizerProps['treatments']['colorPreset'];

const colorPresets: Record<ColorPreset, {
  filter: string;
  overlay?: React.CSSProperties;
}> = {
  none: {
    filter: '',
  },
  'lumix-vlog-rec709': {
    filter: 'contrast(1.28) saturate(1.2) brightness(1.04)',
  },
  'warm-film': {
    filter: 'contrast(1.12) saturate(1.18) sepia(0.16) brightness(1.03)',
    overlay: {
      background:
        'linear-gradient(135deg, rgba(255, 191, 117, 0.12), rgba(70, 31, 17, 0.08))',
      mixBlendMode: 'soft-light',
    },
  },
  'cool-night': {
    filter: 'contrast(1.18) saturate(0.95) brightness(0.96) hue-rotate(8deg)',
    overlay: {
      background: 'rgba(42, 82, 125, 0.16)',
      mixBlendMode: 'color',
    },
  },
  'soft-fade': {
    filter: 'contrast(0.9) saturate(0.92) brightness(1.06)',
    overlay: {
      background:
        'linear-gradient(180deg, rgba(255, 240, 214, 0.12), rgba(19, 24, 31, 0.1))',
      mixBlendMode: 'screen',
    },
  },
  'high-contrast': {
    filter: 'contrast(1.36) saturate(1.12) brightness(0.98)',
  },
};

const ClipVideo: React.FC<{clip: Clip}> = ({clip}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {isRendering} = useRemotionEnvironment();
  const proxySource = clip.proxySource ?? (
    /\.mov$/i.test(clip.source)
      ? clip.source.replace(/\.mov$/i, '-proxy.mp4')
      : undefined
  );
  const durationInFrames = Math.round(clip.durationSeconds * fps);
  const zoom = interpolate(
    frame,
    [0, Math.max(1, durationInFrames - 1)],
    [1, 1 + clip.slowZoomPercent / 100],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );

  const sharedProps = {
    trimBefore: Math.round(clip.sourceStartSeconds * fps),
    muted: (clip.volume ?? 0.2) === 0,
    volume: clip.volume ?? 0.2,
    style: {
      width: '100%',
      height: '100%',
      objectFit: clip.fit,
      objectPosition: `${50 + clip.positionX / 2}% ${50 + clip.positionY / 2}%`,
      transform: `scale(${clip.scale * zoom})`,
    } as React.CSSProperties,
  };

  if (!isRendering && proxySource) {
    return <Video src={staticFile(proxySource)} {...sharedProps} />;
  }

  return (
    <OffthreadVideo
      src={staticFile(clip.source)}
      {...sharedProps}
    />
  );
};

export const ClipLayer: React.FC<{
  clips: LyricVisualizerProps['clips'];
  colorPreset: ColorPreset;
  contrast: number;
  blur: number;
}> = ({clips, colorPreset, contrast, blur}) => {
  const {fps} = useVideoConfig();
  const colorTreatment = colorPresets[colorPreset] ?? colorPresets.none;
  const filters = [
    colorTreatment.filter,
    `contrast(${contrast})`,
    `blur(${blur}px)`,
  ].filter(Boolean).join(' ');

  if (clips.length === 0) {
    return (
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(145deg, rgb(36, 39, 48) 0%, rgb(13, 14, 18) 65%)',
        }}
      />
    );
  }

  return (
    <AbsoluteFill style={{filter: filters}}>
      {clips.map((clip, index) => (
        <Sequence
          key={`${clip.source}-${index}`}
          from={Math.round(clip.startSeconds * fps)}
          durationInFrames={Math.round(clip.durationSeconds * fps)}
          premountFor={fps}
        >
          <ClipVideo clip={clip} />
        </Sequence>
      ))}
      {colorTreatment.overlay ? (
        <AbsoluteFill style={{...colorTreatment.overlay, pointerEvents: 'none'}} />
      ) : null}
    </AbsoluteFill>
  );
};
