import {
  AbsoluteFill,
  Audio,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {ClipLayer} from './ClipLayer';
import type {LyricVisualizerProps} from './config';

const AnimatedText: React.FC<{
  animation: 'instant' | 'fade' | 'fade-and-rise';
  children: React.ReactNode;
}> = ({animation, children}) => {
  const frame = useCurrentFrame();
  const opacity =
    animation === 'instant'
      ? 1
      : interpolate(frame, [0, 8], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const rise =
    animation === 'fade-and-rise'
      ? interpolate(frame, [0, 10], [18, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;

  return <div style={{opacity, transform: `translateY(${rise}px)`}}>{children}</div>;
};

const Grain: React.FC<{opacity: number}> = ({opacity}) => {
  if (opacity === 0) return null;

  return (
    <AbsoluteFill style={{opacity, mixBlendMode: 'soft-light', pointerEvents: 'none'}}>
      <svg width="100%" height="100%">
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </AbsoluteFill>
  );
};

const Vignette: React.FC<{intensity: number}> = ({intensity}) => {
  if (intensity === 0) return null;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${0.72 * intensity}) 100%)`,
        mixBlendMode: 'multiply',
        pointerEvents: 'none',
      }}
    />
  );
};

const BeatHalation: React.FC<{
  beatMarkers: number[];
  clips: LyricVisualizerProps['clips'];
  enabled: boolean;
  intensity: number;
  durationSeconds: number;
  cutExclusionSeconds: number;
}> = ({beatMarkers, clips, enabled, intensity, durationSeconds, cutExclusionSeconds}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  if (!enabled || intensity === 0 || beatMarkers.length === 0) return null;

  const currentTime = frame / fps;
  const cutTimes = clips
    .map((clip) => clip.startSeconds)
    .filter((startSeconds) => startSeconds > 0.05);
  const eligibleMarkers = beatMarkers.filter(
    (marker) => !cutTimes.some((cutTime) => Math.abs(cutTime - marker) <= cutExclusionSeconds),
  );
  const pulse = eligibleMarkers.reduce((strongest, marker) => {
    const age = currentTime - marker;
    if (age < 0 || age > durationSeconds) return strongest;

    const envelope = interpolate(age, [0, durationSeconds * 0.22, durationSeconds], [1, 0.58, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });

    return Math.max(strongest, envelope);
  }, 0);

  if (pulse <= 0.01) return null;

  const opacity = pulse * intensity;

  return (
    <>
      <AbsoluteFill
        style={{
          background: [
            `linear-gradient(rgba(255, 218, 164, ${0.1 * opacity}), rgba(255, 156, 102, ${0.06 * opacity}))`,
            `radial-gradient(circle at 50% 42%, rgba(255, 238, 196, ${0.72 * opacity}) 0%, rgba(255, 170, 96, ${0.36 * opacity}) 30%, rgba(255, 122, 84, 0) 68%)`,
            `radial-gradient(circle at 12% 18%, rgba(255, 128, 82, ${0.46 * opacity}) 0%, rgba(255, 128, 82, 0) 40%)`,
            `radial-gradient(circle at 86% 72%, rgba(255, 196, 126, ${0.36 * opacity}) 0%, rgba(255, 196, 126, 0) 36%)`,
          ].join(', '),
          mixBlendMode: 'screen',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{
          boxShadow: `inset 0 0 ${Math.round(90 + 190 * opacity)}px rgba(255, 153, 82, ${0.36 * opacity})`,
          mixBlendMode: 'screen',
          pointerEvents: 'none',
        }}
      />
    </>
  );
};

export const LyricVisualizer: React.FC<LyricVisualizerProps> = (props) => {
  const {fps, height, width} = useVideoConfig();
  const scaledBottomOffset = Math.round(props.typography.bottomOffset * (height / 1920));
  const textBase: React.CSSProperties = {
    color: props.typography.color,
    fontFamily: props.typography.fontFamily,
    fontStyle: 'italic',
    fontWeight: 700,
    lineHeight: 1.18,
    maxWidth: `${props.typography.maxWidthPercent}%`,
    textAlign: 'center',
    textShadow: ['0 2px 4px rgba(0, 0, 0, 0.95)', '0 0 14px rgba(0, 0, 0, 0.72)'].join(', '),
    whiteSpace: props.captionRules.oneLine ? 'nowrap' : 'pre-wrap',
  };

  return (
    <AbsoluteFill style={{backgroundColor: '#111'}}>
      <ClipLayer
        clips={props.clips}
        colorPreset={props.treatments.colorPreset}
        contrast={props.treatments.contrast}
        blur={props.treatments.blur}
      />

      <AbsoluteFill style={{backgroundColor: `rgba(0, 0, 0, ${props.treatments.darkOverlay})`}} />
      <Grain opacity={props.treatments.grain} />
      <Vignette intensity={props.treatments.vignette} />
      <BeatHalation
        beatMarkers={props.beatMarkers ?? []}
        clips={props.clips}
        enabled={props.treatments.beatHalationEnabled}
        intensity={props.treatments.beatHalationIntensity}
        durationSeconds={props.treatments.beatHalationDuration}
        cutExclusionSeconds={props.treatments.beatHalationCutExclusion}
      />

      {props.audio.enabled && props.audio.source ? (
        <Audio
          src={staticFile(props.audio.source)}
          trimBefore={Math.round(props.audio.sourceStartSeconds * fps)}
          volume={props.audio.volume}
        />
      ) : null}

      {props.lyrics.map((lyric, index) => (
        <Sequence
          key={`${lyric.text}-${index}`}
          from={Math.round(lyric.startSeconds * fps)}
          durationInFrames={Math.round(lyric.durationSeconds * fps)}
        >
          <AbsoluteFill
            style={{
              alignItems: 'center',
              justifyContent: lyric.position === 'center' ? 'center' : 'flex-end',
              paddingBottom: lyric.position === 'bottom' ? scaledBottomOffset : 0,
            }}
          >
            <AnimatedText animation={lyric.animation}>
              <div
                style={{
                  ...textBase,
                  fontSize: props.captionRules.oneLine
                    ? Math.max(
                        24,
                        Math.min(
                          props.typography.lyricFontSize,
                          (width * (props.typography.maxWidthPercent / 100)) /
                            (Math.max(lyric.text.length, 1) * 0.56),
                        ),
                      )
                    : props.typography.lyricFontSize,
                }}
              >
                {lyric.text}
              </div>
            </AnimatedText>
          </AbsoluteFill>
        </Sequence>
      ))}

      {[props.intro, props.outro].map((card, index) =>
        card.enabled ? (
          <Sequence
            key={index === 0 ? 'intro' : 'outro'}
            from={Math.round(card.startSeconds * fps)}
            durationInFrames={Math.round(card.durationSeconds * fps)}
          >
            <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
              <AnimatedText animation="fade-and-rise">
                <div style={{...textBase, fontSize: props.typography.contextFontSize}}>
                  {card.text}
                </div>
              </AnimatedText>
            </AbsoluteFill>
          </Sequence>
        ) : null,
      )}

      {props.treatments.letterbox ? (
        <AbsoluteFill style={{justifyContent: 'space-between'}}>
          <div style={{height: height * 0.08, backgroundColor: '#000'}} />
          <div style={{height: height * 0.08, backgroundColor: '#000'}} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
