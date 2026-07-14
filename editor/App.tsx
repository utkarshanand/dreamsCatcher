import {Player, type PlayerRef} from '@remotion/player';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {LyricVisualizer} from '../src/LyricVisualizer';
import {defaultLyricVisualizerProps, type LyricVisualizerProps} from '../src/config';
import {AudioWorkflow} from './AudioWorkflow';
import {reflowTimedCaptions} from './captions';

type Section = 'project' | 'media' | 'lyrics' | 'look';
type EditPace = 'relaxed' | 'balanced' | 'fast';
type Clip = LyricVisualizerProps['clips'][number];
type RenderStatus = {
  running: boolean;
  status: 'idle' | 'rendering' | 'completed' | 'failed';
  output: string;
  logs: string[];
  progress: number | null;
  updatedAt: number;
  error?: string;
};
const editorFps = 30;

const normalizeProject = (project: LyricVisualizerProps): LyricVisualizerProps => ({
  ...project,
  beatMarkers: project.beatMarkers ?? [],
  treatments: {
    ...defaultLyricVisualizerProps.treatments,
    ...project.treatments,
  },
});

const paceSettings = {
  relaxed: {
    hookCutRatio: 0.16,
    hookDuration: 2,
    maxClipDuration: 5,
    minClipDuration: 1.1,
    denseSpan: 5,
    mediumSpan: 4,
    sparseSpan: 2,
  },
  balanced: {
    hookCutRatio: 0.24,
    hookDuration: 3,
    maxClipDuration: 3.5,
    minClipDuration: 0.45,
    denseSpan: 3,
    mediumSpan: 2,
    sparseSpan: 1,
  },
  fast: {
    hookCutRatio: 0.34,
    hookDuration: 3,
    maxClipDuration: 2.2,
    minClipDuration: 0.32,
    denseSpan: 2,
    mediumSpan: 1,
    sparseSpan: 1,
  },
} as const satisfies Record<
  EditPace,
  {
    hookCutRatio: number;
    hookDuration: number;
    maxClipDuration: number;
    minClipDuration: number;
    denseSpan: number;
    mediumSpan: number;
    sparseSpan: number;
  }
>;

const dimensionsByFormat = {
  vertical: {width: 1080, height: 1920},
  instagram: {width: 1080, height: 1350},
  'instagram-landscape': {width: 1350, height: 1080},
  horizontal: {width: 1920, height: 1080},
} as const;

const Icon = ({name}: {name: Section}) => {
  const paths = {
    project: 'M4 5h16v14H4z M8 2v6 M16 2v6',
    media: 'M4 6h16v12H4z M8 10l3 3 2-2 4 4',
    lyrics: 'M6 4h12 M6 9h12 M6 14h8 M6 19h10',
    look: 'M12 3a9 9 0 1 0 0 18c2 0 2-3 4-3h2a3 3 0 0 0 3-3c0-7-4-12-9-12z',
  };
  return (
    <svg viewBox="0 0 24 24">
      <path d={paths[name]} />
    </svg>
  );
};

const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint ? <small>{hint}</small> : null}
  </label>
);

const NumberInput = ({
  value,
  onChange,
  min = 0,
  max,
  step = 0.1,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) => (
  <input
    type="number"
    value={value}
    min={min}
    max={max}
    step={step}
    onChange={(event) => onChange(Number(event.target.value))}
  />
);

const Range = ({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix = '',
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}) => (
  <div className="range-row">
    <input
      type="range"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(event) => onChange(Number(event.target.value))}
    />
    <output>
      {value}
      {suffix}
    </output>
  </div>
);

const Segmented = <T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: {value: T; label: string}[];
  onChange: (value: T) => void;
}) => (
  <div className="segmented">
    {options.map((option) => (
      <button
        type="button"
        className={option.value === value ? 'active' : ''}
        onClick={() => onChange(option.value)}
        key={option.value}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const PanelTitle = ({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) => (
  <div className="panel-title">
    <small>{eyebrow}</small>
    <h2>{title}</h2>
    <p>{description}</p>
  </div>
);

const TimelineBlock = ({
  className,
  start,
  itemDuration,
  timelineDuration,
  label,
  index,
  snapPoints,
  onSnap,
  onSelect,
  onChange,
}: {
  className: string;
  start: number;
  itemDuration: number;
  timelineDuration: number;
  label: string;
  index: number;
  snapPoints: number[];
  onSnap: (time: number | null) => void;
  onSelect: () => void;
  onChange: (start: number, duration: number) => void;
}) => {
  const gesture = useRef<{
    mode: 'move' | 'start' | 'end';
    pointerX: number;
    start: number;
    duration: number;
    width: number;
  } | null>(null);
  const safeTimelineDuration = Math.max(0.1, timelineDuration);
  const begin = (event: React.PointerEvent<HTMLButtonElement>) => {
    const edge = (event.target as HTMLElement).dataset.edge;
    gesture.current = {
      mode: edge === 'start' || edge === 'end' ? edge : 'move',
      pointerX: event.clientX,
      start,
      duration: itemDuration,
      width: event.currentTarget.parentElement?.getBoundingClientRect().width ?? 1,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect();
  };
  const drag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!gesture.current) return;
    const initial = gesture.current;
    const delta = ((event.clientX - initial.pointerX) / initial.width) * safeTimelineDuration;
    const threshold = (8 / initial.width) * safeTimelineDuration;
    const nearestSnap = (value: number) => {
      let closest: {value: number; distance: number} | null = null;
      for (const point of snapPoints) {
        const distance = Math.abs(point - value);
        if (distance <= threshold && (!closest || distance < closest.distance))
          closest = {value: point, distance};
      }
      return closest;
    };
    if (initial.mode === 'move') {
      const rawStart = Math.max(
        0,
        Math.min(safeTimelineDuration - initial.duration, initial.start + delta),
      );
      const startSnap = nearestSnap(rawStart);
      const endSnap = nearestSnap(rawStart + initial.duration);
      const chosen =
        startSnap && endSnap
          ? startSnap.distance <= endSnap.distance
            ? {snap: startSnap, edge: 'start'}
            : {snap: endSnap, edge: 'end'}
          : startSnap
            ? {snap: startSnap, edge: 'start'}
            : endSnap
              ? {snap: endSnap, edge: 'end'}
              : null;
      const nextStart = chosen
        ? chosen.edge === 'start'
          ? chosen.snap.value
          : chosen.snap.value - initial.duration
        : rawStart;
      onSnap(chosen?.snap.value ?? null);
      onChange(
        Math.max(0, Math.min(safeTimelineDuration - initial.duration, nextStart)),
        initial.duration,
      );
    } else if (initial.mode === 'start') {
      const end = initial.start + initial.duration;
      const rawStart = Math.max(0, Math.min(end - 0.1, initial.start + delta));
      const snapped = nearestSnap(rawStart);
      const nextStart = snapped?.value ?? rawStart;
      onSnap(snapped?.value ?? null);
      onChange(nextStart, end - nextStart);
    } else {
      const rawEnd =
        initial.start +
        Math.max(0.1, Math.min(safeTimelineDuration - initial.start, initial.duration + delta));
      const snapped = nearestSnap(rawEnd);
      const nextEnd = snapped?.value ?? rawEnd;
      onSnap(snapped?.value ?? null);
      onChange(initial.start, Math.max(0.1, nextEnd - initial.start));
    }
  };
  return (
    <button
      type="button"
      className={className}
      style={{
        left: `${Math.max(0, start / safeTimelineDuration) * 100}%`,
        width: `${Math.max(1.5, Math.min(100, (itemDuration / safeTimelineDuration) * 100))}%`,
      }}
      onPointerDown={begin}
      onPointerMove={drag}
      onPointerUp={() => {
        gesture.current = null;
        onSnap(null);
      }}
      onPointerCancel={() => {
        gesture.current = null;
        onSnap(null);
      }}
      title="Drag to move. Drag an edge to resize."
    >
      <i className="timeline-edge left" data-edge="start" />
      <b>{index + 1}</b>
      <span>{label}</span>
      <i className="timeline-edge right" data-edge="end" />
    </button>
  );
};

const BeatGuides = ({markers = [], duration}: {markers?: number[]; duration: number}) => (
  <>
    {markers.map((marker) => (
      <i
        className="beat-guide"
        key={marker}
        style={{left: `${(marker / Math.max(0.1, duration)) * 100}%`}}
      />
    ))}
  </>
);

const Playhead = ({
  time,
  duration,
  showHandle,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  time: number;
  duration: number;
  showHandle?: boolean;
  onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: () => void;
}) => (
  <div
    className="timeline-playhead"
    style={{left: `${(Math.max(0, Math.min(duration, time)) / Math.max(0.1, duration)) * 100}%`}}
  >
    {showHandle ? (
      <button
        aria-label="Drag playhead"
        className="playhead-handle"
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
    ) : null}
  </div>
);

const EditingTimeline = ({
  duration,
  currentTime,
  captions,
  clips,
  audio,
  beatMarkers = [],
  onSeek,
  onSelectAudio,
  onSelectCaption,
  onSelectClip,
  onUpdateCaption,
  onUpdateClip,
}: {
  duration: number;
  currentTime: number;
  captions: LyricVisualizerProps['lyrics'];
  clips: LyricVisualizerProps['clips'];
  audio: LyricVisualizerProps['audio'];
  beatMarkers: number[];
  onSeek: (time: number) => void;
  onSelectAudio: () => void;
  onSelectCaption: (index: number, time: number) => void;
  onSelectClip: (index: number, time: number) => void;
  onUpdateCaption: (index: number, start: number, duration: number) => void;
  onUpdateClip: (index: number, start: number, duration: number) => void;
}) => {
  const [snapping, setSnapping] = useState(true);
  const [snapGuide, setSnapGuide] = useState<number | null>(null);
  const scrub = useRef<{width: number; left: number} | null>(null);
  const safeDuration = Math.max(0.1, duration);
  const marks = Array.from({length: Math.floor(duration / 5) + 1}, (_, index) => index * 5);
  const allSnapPoints = [
    0,
    safeDuration,
    ...beatMarkers,
    ...clips.flatMap((clip) => [clip.startSeconds, clip.startSeconds + clip.durationSeconds]),
    ...captions.flatMap((caption) => [
      caption.startSeconds,
      caption.startSeconds + caption.durationSeconds,
    ]),
  ];
  const seekFromClientX = (clientX: number) => {
    if (!scrub.current) return;
    const progress = (clientX - scrub.current.left) / scrub.current.width;
    onSeek(Math.max(0, Math.min(safeDuration, progress * safeDuration)));
  };
  const startScrub = (event: React.PointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    scrub.current = {left: bounds.left, width: bounds.width};
    event.currentTarget.setPointerCapture(event.pointerId);
    seekFromClientX(event.clientX);
  };
  const dragScrub = (event: React.PointerEvent<HTMLElement>) => {
    if (!scrub.current) return;
    seekFromClientX(event.clientX);
  };
  const stopScrub = () => {
    scrub.current = null;
  };
  const startPlayheadDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const track = event.currentTarget.closest('.timeline-track');
    if (!track) return;
    const bounds = track.getBoundingClientRect();
    scrub.current = {left: bounds.left, width: bounds.width};
    event.currentTarget.setPointerCapture(event.pointerId);
    seekFromClientX(event.clientX);
  };
  return (
    <div className="caption-timeline">
      <div className="timeline-heading">
        <span>EDIT TIMELINE</span>
        <div>
          <strong>
            {clips.length} clips · {captions.length} captions · {beatMarkers.length} beats
          </strong>
          <button
            className={snapping ? 'active' : ''}
            type="button"
            onClick={() => {
              setSnapping((value) => !value);
              setSnapGuide(null);
            }}
          >
            ⌁ Snap {snapping ? 'on' : 'off'}
          </button>
        </div>
      </div>
      <div
        className="timeline-track video-track"
        onPointerDown={startScrub}
        onPointerMove={dragScrub}
        onPointerUp={stopScrub}
        onPointerCancel={stopScrub}
      >
        <div className="timeline-ruler">
          {marks.map((mark) => (
            <i key={mark} style={{left: `${(mark / safeDuration) * 100}%`}}>
              <span>{mark}s</span>
            </i>
          ))}
        </div>
        <BeatGuides markers={beatMarkers} duration={safeDuration} />
        <Playhead
          time={currentTime}
          duration={safeDuration}
          showHandle
          onPointerDown={startPlayheadDrag}
          onPointerMove={dragScrub}
          onPointerUp={stopScrub}
        />
        {snapGuide !== null ? (
          <i className="snap-guide" style={{left: `${(snapGuide / safeDuration) * 100}%`}} />
        ) : null}
        <span className="track-label">VIDEO</span>
        {clips.map((clip, index) => (
          <TimelineBlock
            key={`${clip.source}-${index}`}
            className="video-block"
            start={clip.startSeconds}
            itemDuration={clip.durationSeconds}
            timelineDuration={safeDuration}
            label={clip.source.split('/').pop() ?? `Video ${index + 1}`}
            index={index}
            snapPoints={
              snapping
                ? allSnapPoints.filter(
                    (point) =>
                      point !== clip.startSeconds &&
                      point !== clip.startSeconds + clip.durationSeconds,
                  )
                : []
            }
            onSnap={setSnapGuide}
            onSelect={() => onSelectClip(index, clip.startSeconds)}
            onChange={(start, itemDuration) => onUpdateClip(index, start, itemDuration)}
          />
        ))}
        {clips.length === 0 ? <p>Imported video clips will appear here.</p> : null}
      </div>
      <div
        className="timeline-track audio-track"
        onPointerDown={startScrub}
        onPointerMove={dragScrub}
        onPointerUp={stopScrub}
        onPointerCancel={stopScrub}
      >
        <BeatGuides markers={beatMarkers} duration={safeDuration} />
        <Playhead time={currentTime} duration={safeDuration} onPointerDown={startPlayheadDrag} />
        {snapGuide !== null ? (
          <i className="snap-guide" style={{left: `${(snapGuide / safeDuration) * 100}%`}} />
        ) : null}
        <span className="track-label">SONG</span>
        {audio.enabled && audio.source ? (
          <button
            type="button"
            className="audio-block"
            onClick={onSelectAudio}
            title={`Song starts at ${audio.sourceStartSeconds.toFixed(1)}s in the source file`}
          >
            <span className="audio-wave-decoration" />
            <b>♪</b>
            <span>{audio.source.split('/').pop()}</span>
            <em>{Math.round(audio.volume * 100)}%</em>
          </button>
        ) : (
          <p>Import a song to add the audio track.</p>
        )}
      </div>
      <div
        className="timeline-track captions-track"
        onPointerDown={startScrub}
        onPointerMove={dragScrub}
        onPointerUp={stopScrub}
        onPointerCancel={stopScrub}
      >
        <BeatGuides markers={beatMarkers} duration={safeDuration} />
        <Playhead time={currentTime} duration={safeDuration} onPointerDown={startPlayheadDrag} />
        {snapGuide !== null ? (
          <i className="snap-guide" style={{left: `${(snapGuide / safeDuration) * 100}%`}} />
        ) : null}
        <span className="track-label">CAPTIONS</span>
        {captions.map((caption, index) => (
          <TimelineBlock
            key={`${caption.text}-${index}`}
            className="caption-block"
            start={caption.startSeconds}
            itemDuration={caption.durationSeconds}
            timelineDuration={safeDuration}
            label={caption.text}
            index={index}
            snapPoints={
              snapping
                ? allSnapPoints.filter(
                    (point) =>
                      point !== caption.startSeconds &&
                      point !== caption.startSeconds + caption.durationSeconds,
                  )
                : []
            }
            onSnap={setSnapGuide}
            onSelect={() => onSelectCaption(index, caption.startSeconds)}
            onChange={(start, itemDuration) => onUpdateCaption(index, start, itemDuration)}
          />
        ))}
        {captions.length === 0 ? <p>Transcribed captions will appear here.</p> : null}
      </div>
    </div>
  );
};

const SelectedLyricsPanel = ({
  project,
  update,
  selected,
  setSelected,
}: {
  project: LyricVisualizerProps;
  update: (fn: (draft: LyricVisualizerProps) => void) => void;
  selected: number;
  setSelected: (index: number) => void;
}) => {
  const allSelected = selected === -1;
  const index = allSelected ? 0 : Math.min(selected, Math.max(0, project.lyrics.length - 1));
  const line = project.lyrics[index];
  const sharedPosition = project.lyrics.every(
    (caption) => caption.position === project.lyrics[0]?.position,
  )
    ? (project.lyrics[0]?.position ?? '')
    : '';
  const sharedAnimation = project.lyrics.every(
    (caption) => caption.animation === project.lyrics[0]?.animation,
  )
    ? (project.lyrics[0]?.animation ?? '')
    : '';
  const addLine = () => {
    const nextIndex = project.lyrics.length;
    update((draft) =>
      draft.lyrics.push({
        text: 'New lyric line',
        startSeconds: 0,
        durationSeconds: 3,
        position: 'bottom',
        animation: 'fade',
      }),
    );
    setSelected(nextIndex);
  };
  const reflowCaptions = () => {
    update((draft) => {
      draft.lyrics = reflowTimedCaptions(draft.lyrics);
    });
    setSelected(0);
  };

  return (
    <>
      <PanelTitle
        eyebrow="03 — Lyrics"
        title="Edit captions"
        description="Select a caption on the timeline, then refine it here."
      />
      <div className="caption-selector">
        <button
          type="button"
          disabled={allSelected || index === 0}
          onClick={() => setSelected(index - 1)}
        >
          ←
        </button>
        <select
          aria-label="Selected caption"
          value={allSelected ? -1 : line ? index : ''}
          onChange={(event) => setSelected(Number(event.target.value))}
        >
          {project.lyrics.length > 0 ? <option value={-1}>All captions · Bulk edit</option> : null}
          {project.lyrics.map((caption, captionIndex) => (
            <option key={captionIndex} value={captionIndex}>
              {String(captionIndex + 1).padStart(2, '0')} · {caption.text || 'Untitled caption'}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={allSelected || !line || index >= project.lyrics.length - 1}
          onClick={() => setSelected(index + 1)}
        >
          →
        </button>
      </div>
      {allSelected && project.lyrics.length > 0 ? (
        <div className="control-group active-caption bulk-caption">
          <div className="group-heading">
            <h3>
              All captions <em>{project.lyrics.length} selected</em>
            </h3>
            <button
              className="text-button danger"
              type="button"
              onClick={() => {
                if (window.confirm(`Remove all ${project.lyrics.length} captions?`)) {
                  update((draft) => {
                    draft.lyrics = [];
                  });
                  setSelected(0);
                }
              }}
            >
              Remove all
            </button>
          </div>
          <p>Changes here apply to every caption. Words and timing remain individual.</p>
          <div className="two-columns">
            <Field label="Position">
              <select
                value={sharedPosition}
                onChange={(event) =>
                  update((draft) => {
                    for (const caption of draft.lyrics)
                      caption.position = event.target.value as 'center' | 'bottom';
                  })
                }
              >
                <option value="" disabled>
                  Mixed
                </option>
                <option value="center">Centre</option>
                <option value="bottom">Subtitle</option>
              </select>
            </Field>
            <Field label="Entrance">
              <select
                value={sharedAnimation}
                onChange={(event) =>
                  update((draft) => {
                    for (const caption of draft.lyrics)
                      caption.animation = event.target.value as
                        'instant' | 'fade' | 'fade-and-rise';
                  })
                }
              >
                <option value="" disabled>
                  Mixed
                </option>
                <option value="instant">Instant</option>
                <option value="fade">Fade</option>
                <option value="fade-and-rise">Fade + rise</option>
              </select>
            </Field>
          </div>
        </div>
      ) : line ? (
        <div className="control-group active-caption">
          <div className="group-heading">
            <h3>
              Caption {index + 1} <em>of {project.lyrics.length}</em>
            </h3>
            <button
              className="text-button danger"
              type="button"
              onClick={() => {
                update((draft) => {
                  draft.lyrics.splice(index, 1);
                });
                setSelected(Math.max(0, index - 1));
              }}
            >
              Remove
            </button>
          </div>
          <Field label="Words">
            <textarea
              rows={4}
              value={line.text}
              onChange={(event) =>
                update((draft) => {
                  draft.lyrics[index].text = event.target.value;
                })
              }
            />
          </Field>
          <div className="two-columns">
            <Field label="Starts at">
              <NumberInput
                value={line.startSeconds}
                onChange={(value) =>
                  update((draft) => {
                    draft.lyrics[index].startSeconds = value;
                  })
                }
              />
            </Field>
            <Field label="Length">
              <NumberInput
                value={line.durationSeconds}
                onChange={(value) =>
                  update((draft) => {
                    draft.lyrics[index].durationSeconds = value;
                  })
                }
              />
            </Field>
          </div>
          <div className="two-columns">
            <Field label="Position">
              <select
                value={line.position}
                onChange={(event) =>
                  update((draft) => {
                    draft.lyrics[index].position = event.target.value as typeof line.position;
                  })
                }
              >
                <option value="center">Centre</option>
                <option value="bottom">Subtitle</option>
              </select>
            </Field>
            <Field label="Entrance">
              <select
                value={line.animation}
                onChange={(event) =>
                  update((draft) => {
                    draft.lyrics[index].animation = event.target.value as typeof line.animation;
                  })
                }
              >
                <option value="instant">Instant</option>
                <option value="fade">Fade</option>
                <option value="fade-and-rise">Fade + rise</option>
              </select>
            </Field>
          </div>
        </div>
      ) : (
        <div className="empty-state lyric-empty">
          <p>No captions yet.</p>
          <span>Transcribe the selected song section or add a caption manually.</span>
        </div>
      )}
      <div className="control-group caption-rules">
        <h3>Caption display</h3>
        <label className="switch-row">
          <span>
            <strong>One-line captions</strong>
            <small>Shrink long lines to fit instead of wrapping</small>
          </span>
          <input
            type="checkbox"
            checked={project.captionRules.oneLine}
            onChange={(event) =>
              update((draft) => {
                draft.captionRules.oneLine = event.target.checked;
              })
            }
          />
        </label>
        <button
          className="reflow-button"
          type="button"
          disabled={project.lyrics.length === 0}
          onClick={reflowCaptions}
        >
          Reflow caption phrasing
        </button>
      </div>
      <button className="add-caption-button" type="button" onClick={addLine}>
        + Add caption
      </button>
    </>
  );
};

const ManagedClipControls = ({
  clip,
  index,
  count,
  update,
  move,
  remove,
}: {
  clip: Clip;
  index: number;
  count: number;
  update: (fn: (clip: Clip) => void) => void;
  move: (direction: -1 | 1) => void;
  remove: () => void;
}) => (
  <div className="control-group selected-controls">
    <div className="group-heading">
      <h3>
        Selected video{' '}
        <em>
          {index + 1} of {count}
        </em>
      </h3>
    </div>
    <div className="video-management">
      <button type="button" disabled={index === 0} onClick={() => move(-1)}>
        <span>←</span> Move earlier
      </button>
      <button type="button" disabled={index === count - 1} onClick={() => move(1)}>
        Move later <span>→</span>
      </button>
      <button
        className="remove-video"
        type="button"
        onClick={() => {
          if (window.confirm(`Remove ${clip.source.split('/').pop()} from the project?`)) remove();
        }}
      >
        Remove video
      </button>
    </div>
    <div className="two-columns">
      <Field label="Timeline start">
        <NumberInput
          value={clip.startSeconds}
          onChange={(value) =>
            update((current) => {
              current.startSeconds = value;
            })
          }
        />
      </Field>
      <Field label="Duration">
        <NumberInput
          value={clip.durationSeconds}
          onChange={(value) =>
            update((current) => {
              current.durationSeconds = value;
            })
          }
        />
      </Field>
    </div>
    <Field label="Start within video">
      <NumberInput
        value={clip.sourceStartSeconds}
        onChange={(value) =>
          update((current) => {
            current.sourceStartSeconds = value;
          })
        }
      />
    </Field>
    <Field label="Fill mode">
      <Segmented
        value={clip.fit}
        options={[
          {value: 'cover', label: 'Fill frame'},
          {value: 'contain', label: 'Show all'},
        ]}
        onChange={(value) =>
          update((current) => {
            current.fit = value;
          })
        }
      />
    </Field>
    <Field label="Scale">
      <Range
        value={clip.scale}
        min={0.1}
        max={4}
        step={0.05}
        suffix="×"
        onChange={(value) =>
          update((current) => {
            current.scale = value;
          })
        }
      />
    </Field>
    <Field label="Horizontal position">
      <Range
        value={clip.positionX}
        min={-100}
        max={100}
        onChange={(value) =>
          update((current) => {
            current.positionX = value;
          })
        }
      />
    </Field>
    <Field label="Vertical position">
      <Range
        value={clip.positionY}
        min={-100}
        max={100}
        onChange={(value) =>
          update((current) => {
            current.positionY = value;
          })
        }
      />
    </Field>
    <Field label="Slow zoom">
      <Range
        value={clip.slowZoomPercent}
        min={0}
        max={30}
        step={0.5}
        suffix="%"
        onChange={(value) =>
          update((current) => {
            current.slowZoomPercent = value;
          })
        }
      />
    </Field>
    <Field label="Location sound">
      <Range
        value={clip.volume ?? 0.2}
        min={0}
        max={1}
        step={0.05}
        onChange={(value) =>
          update((current) => {
            current.volume = value;
          })
        }
      />
      <small>Blend in the original ambience recorded with this video.</small>
    </Field>
  </div>
);

export const App = () => {
  const [project, setProject] = useState<LyricVisualizerProps>(() =>
    normalizeProject(structuredClone(defaultLyricVisualizerProps)),
  );
  const [section, setSection] = useState<Section>('project');
  const [selectedClip, setSelectedClip] = useState(0);
  const [selectedLyric, setSelectedLyric] = useState(0);
  const [status, setStatus] = useState<'saved' | 'saving' | 'changed'>('saved');
  const [uploading, setUploading] = useState(false);
  const [previewBounds, setPreviewBounds] = useState({width: 0, height: 0});
  const [beatMarkers, setBeatMarkers] = useState<number[]>(
    () => defaultLyricVisualizerProps.beatMarkers ?? [],
  );
  const [currentFrame, setCurrentFrame] = useState(0);
  const [editPace, setEditPace] = useState<EditPace>('relaxed');
  const [renderStatus, setRenderStatus] = useState<RenderStatus | null>(null);
  const [playerInstance, setPlayerInstance] = useState<PlayerRef | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const clipsInput = useRef<HTMLInputElement>(null);
  const player = useRef<PlayerRef>(null);
  const previewStage = useRef<HTMLDivElement>(null);

  const update = (recipe: (draft: LyricVisualizerProps) => void) => {
    setProject((current) => {
      const draft = structuredClone(current);
      recipe(draft);
      return normalizeProject(draft);
    });
    setStatus('changed');
  };

  const upload = async (file: File) => {
    const response = await fetch('/api/upload', {
      method: 'POST',
      headers: {'x-file-name': file.name, 'x-media-type': file.type},
      body: file,
    });
    if (!response.ok) throw new Error(await response.text());
    return (await response.json()) as {source: string; proxySource?: string};
  };

  const importAudio = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const {source} = await upload(file);
      update((draft) => {
        draft.audio.source = source;
        draft.audio.enabled = true;
      });
    } finally {
      setUploading(false);
    }
  };

  const importClips = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const {source, proxySource} = await upload(file);
        update((draft) => {
          const last = draft.clips[draft.clips.length - 1];
          const startSeconds = last ? last.startSeconds + last.durationSeconds : 0;
          draft.clips.push({
            source,
            proxySource,
            startSeconds,
            durationSeconds: 4,
            sourceStartSeconds: 0,
            fit: 'cover',
            scale: 1,
            positionX: 0,
            positionY: 0,
            slowZoomPercent: 0,
            volume: 0.2,
          });
        });
      }
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setStatus('saving');
    const projectToSave = normalizeProject({
      ...project,
      beatMarkers: beatMarkers.length ? beatMarkers : (project.beatMarkers ?? []),
    });
    const response = await fetch('/api/project', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(projectToSave),
    });
    setStatus(response.ok ? 'saved' : 'changed');
  };

  const renderVideo = async () => {
    const projectToRender = normalizeProject({
      ...project,
      beatMarkers: beatMarkers.length ? beatMarkers : (project.beatMarkers ?? []),
    });
    setStatus('saving');
    setRenderStatus({
      running: true,
      status: 'rendering',
      output: 'out/LyricVisualizer.mp4',
      logs: ['Starting render…'],
      progress: null,
      updatedAt: Date.now(),
    });
    const response = await fetch('/api/render', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(projectToRender),
    });
    if (!response.ok && response.status !== 409) {
      const message = await response.text();
      setStatus('changed');
      setRenderStatus({
        running: false,
        status: 'failed',
        output: 'out/LyricVisualizer.mp4',
        logs: [],
        progress: null,
        updatedAt: Date.now(),
        error: message || 'Render failed',
      });
      return;
    }
    setStatus('saved');
    setRenderStatus((await response.json()) as RenderStatus);
  };

  const openOutputFolder = async () => {
    await fetch('/api/open-output', {method: 'POST'});
  };

  const moveClip = (index: number, direction: -1 | 1) =>
    update((draft) => {
      const target = index + direction;
      if (target < 0 || target >= draft.clips.length) return;
      const currentStart = draft.clips[index].startSeconds;
      const targetStart = draft.clips[target].startSeconds;
      [draft.clips[index], draft.clips[target]] = [draft.clips[target], draft.clips[index]];
      draft.clips[index].startSeconds = currentStart;
      draft.clips[target].startSeconds = targetStart;
      setSelectedClip(target);
    });

  const autoEditClipsToMusic = () =>
    update((draft) => {
      if (beatMarkers.length < 2 || draft.clips.length === 0) return;

      const points = Array.from(new Set([0, ...beatMarkers, draft.durationSeconds]))
        .filter((point) => point >= 0 && point <= draft.durationSeconds)
        .sort((first, second) => first - second);
      let markerIndex = 0;
      const settings = paceSettings[editPace];
      const hookDuration = Math.min(settings.hookDuration, draft.durationSeconds * 0.35);
      const markerSpanFor = (index: number) => {
        const start = points[index];
        const upcomingGaps = points
          .slice(index + 1, index + 4)
          .map((point, gapIndex) => point - points[index + gapIndex])
          .filter((gap) => gap > 0);
        const averageGap =
          upcomingGaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, upcomingGaps.length);

        if (start < hookDuration) return editPace === 'relaxed' ? settings.sparseSpan : 1;
        if (averageGap < 0.45) return settings.denseSpan;
        if (averageGap < 0.85) return settings.mediumSpan;
        return settings.sparseSpan;
      };

      draft.clips.forEach((clip) => {
        if (markerIndex >= points.length - 1) return;

        const start = points[markerIndex];
        const markerSpan = markerSpanFor(markerIndex);
        const targetIndex = Math.min(points.length - 1, markerIndex + markerSpan);
        const targetEnd = points[targetIndex];
        const end = Math.min(targetEnd, start + settings.maxClipDuration, draft.durationSeconds);
        clip.startSeconds = start;
        clip.durationSeconds = Math.max(settings.minClipDuration, end - start);
        markerIndex = targetIndex;
      });
    });

  const fillProjectWithClips = () =>
    update((draft) => {
      if (draft.clips.length === 0) return;

      const duration = Math.max(0.1, draft.durationSeconds);
      const clipCount = draft.clips.length;
      const internalCutCount = Math.max(0, clipCount - 1);
      const settings = paceSettings[editPace];
      const minSegmentDuration = Math.min(settings.minClipDuration, duration / clipCount);
      const hookDuration = Math.min(settings.hookDuration, duration * 0.35);
      const hookCutCount = Math.min(
        internalCutCount,
        Math.floor(internalCutCount * settings.hookCutRatio),
      );
      const remainingCutCount = internalCutCount - hookCutCount;
      const markerPoints = Array.from(new Set(beatMarkers))
        .filter((point) => point > 0 && point < duration)
        .sort((first, second) => first - second);
      const desiredCuts = [
        ...Array.from(
          {length: hookCutCount},
          (_, index) => ((index + 1) * hookDuration) / (hookCutCount + 1),
        ),
        ...Array.from(
          {length: remainingCutCount},
          (_, index) =>
            hookDuration + ((index + 1) * (duration - hookDuration)) / (remainingCutCount + 1),
        ),
      ];
      const cutPoints = [0];

      desiredCuts.forEach((desiredCut, index) => {
        const previousCut = cutPoints[cutPoints.length - 1];
        const cutsLeft = desiredCuts.length - index;
        const minimum = previousCut + minSegmentDuration;
        const maximum = duration - cutsLeft * minSegmentDuration;
        const markersInRange = markerPoints.filter((point) => point >= minimum && point <= maximum);
        const nearestMarker = markersInRange.reduce<number | null>((closest, point) => {
          if (closest === null) return point;
          return Math.abs(point - desiredCut) < Math.abs(closest - desiredCut) ? point : closest;
        }, null);

        cutPoints.push(nearestMarker ?? Math.max(minimum, Math.min(maximum, desiredCut)));
      });

      cutPoints.push(duration);

      draft.clips.forEach((clip, index) => {
        const start = cutPoints[index] ?? duration;
        const end = cutPoints[index + 1] ?? duration;
        clip.startSeconds = start;
        clip.durationSeconds = Math.max(0.1, end - start);
      });
    });

  const seekPlayer = (time: number) => {
    const frame = Math.round(time * editorFps);
    setCurrentFrame(frame);
    player.current?.seekTo(frame);
  };

  const setPlayerRef = useCallback((instance: PlayerRef | null) => {
    if (player.current === instance) return;
    player.current = instance;
    setPlayerInstance(instance);
  }, []);

  useEffect(() => {
    if (!renderStatus?.running) return;

    const interval = window.setInterval(async () => {
      const response = await fetch('/api/render');
      if (!response.ok) return;
      setRenderStatus((await response.json()) as RenderStatus);
    }, 1500);

    return () => window.clearInterval(interval);
  }, [renderStatus?.running]);

  useEffect(() => {
    if (!previewStage.current) return;

    const resize = new ResizeObserver(([entry]) => {
      setPreviewBounds({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });

    resize.observe(previewStage.current);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    const currentPlayer = playerInstance;
    if (!currentPlayer) return;

    const updateFromPlayer = (event: {detail: {frame: number}}) => {
      setCurrentFrame(event.detail?.frame ?? currentPlayer.getCurrentFrame());
    };
    const syncFromPlayer = () => {
      setCurrentFrame(currentPlayer.getCurrentFrame());
    };

    currentPlayer.addEventListener('timeupdate', updateFromPlayer);
    currentPlayer.addEventListener('seeked', updateFromPlayer);
    currentPlayer.addEventListener('frameupdate', updateFromPlayer);
    const interval = window.setInterval(syncFromPlayer, 250);

    return () => {
      currentPlayer.removeEventListener('timeupdate', updateFromPlayer);
      currentPlayer.removeEventListener('seeked', updateFromPlayer);
      currentPlayer.removeEventListener('frameupdate', updateFromPlayer);
      window.clearInterval(interval);
    };
  }, [playerInstance]);

  const dimensions = dimensionsByFormat[project.format];
  const previewProject = useMemo<LyricVisualizerProps>(
    () => ({
      ...normalizeProject(project),
      beatMarkers: beatMarkers.length ? beatMarkers : (project.beatMarkers ?? []),
    }),
    [beatMarkers, project],
  );
  const playerStyle = useMemo(() => {
    const horizontalPadding = 36;
    const verticalPadding = 70;
    const availableWidth = Math.max(1, previewBounds.width - horizontalPadding);
    const availableHeight = Math.max(1, previewBounds.height - verticalPadding);
    const scale = Math.min(availableWidth / dimensions.width, availableHeight / dimensions.height);

    return {
      height: Math.floor(dimensions.height * scale),
      width: Math.floor(dimensions.width * scale),
    };
  }, [dimensions, previewBounds]);
  const clip = project.clips[selectedClip];
  const latestRenderLog = renderStatus?.logs[renderStatus.logs.length - 1];
  const renderProgress = renderStatus?.progress ?? 0;

  return (
    <main className="app-shell">
      <header>
        <div className="brand">
          <div className="brand-mark">D</div>
          <div>
            <strong>DreamsCatcher</strong>
            <span>Lyric visualizer</span>
          </div>
        </div>
        <div className="project-name">
          <span className={`status-dot ${renderStatus?.running ? 'saving' : status}`} />
          {renderStatus?.status === 'rendering'
            ? 'Rendering video…'
            : renderStatus?.status === 'completed'
              ? `Rendered ${renderStatus.output}`
              : renderStatus?.status === 'failed'
                ? `Render failed${renderStatus.error ? `: ${renderStatus.error}` : ''}`
                : 'Untitled visualizer'}
        </div>
        <div className="header-actions">
          <button
            className="render-button"
            type="button"
            onClick={renderVideo}
            disabled={renderStatus?.running}
          >
            {renderStatus?.running ? 'Rendering…' : 'Render video'}
          </button>
          <button
            className="save-button"
            type="button"
            onClick={save}
            disabled={status === 'saving'}
          >
            {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Save project'}
          </button>
        </div>
      </header>
      {renderStatus?.status === 'rendering' ? (
        <div className="render-progress">
          <div className="render-progress-heading">
            <strong>
              {renderStatus.progress === null
                ? 'Rendering…'
                : `${Math.round(renderProgress)}% rendered`}
            </strong>
            <span>{latestRenderLog ?? 'Preparing render…'}</span>
          </div>
          <div
            className={`render-progress-bar ${renderStatus.progress === null ? 'indeterminate' : ''}`}
          >
            <i style={{width: `${renderProgress}%`}} />
          </div>
        </div>
      ) : null}
      {renderStatus?.status === 'completed' || renderStatus?.status === 'failed' ? (
        <div className="render-dialog-backdrop">
          <div className="render-dialog">
            <small>
              {renderStatus.status === 'completed' ? 'RENDER COMPLETE' : 'RENDER FAILED'}
            </small>
            <h2>
              {renderStatus.status === 'completed'
                ? 'Your video is ready.'
                : 'The render hit an issue.'}
            </h2>
            <p>
              {renderStatus.status === 'completed'
                ? `Saved to ${renderStatus.output}`
                : (renderStatus.error ?? latestRenderLog ?? 'Unknown render error')}
            </p>
            {latestRenderLog ? <code>{latestRenderLog}</code> : null}
            <div className="render-dialog-actions">
              {renderStatus.status === 'completed' ? (
                <button type="button" className="render-button" onClick={openOutputFolder}>
                  Open output folder
                </button>
              ) : null}
              <button type="button" className="save-button" onClick={() => setRenderStatus(null)}>
                {renderStatus.status === 'completed' ? 'Done' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="workspace">
        <nav>
          {(['project', 'media', 'lyrics', 'look'] as Section[]).map((item) => (
            <button
              type="button"
              key={item}
              className={section === item ? 'active' : ''}
              onClick={() => setSection(item)}
            >
              <Icon name={item} />
              <span>{item}</span>
            </button>
          ))}
        </nav>

        <section className="preview-area">
          <div className="preview-heading">
            <div>
              <small>LIVE PREVIEW</small>
              <strong>
                {dimensions.width} × {dimensions.height}
              </strong>
            </div>
            <span>{project.durationSeconds.toFixed(1)} sec · 30 fps</span>
          </div>
          <div className={`player-stage ${project.format}`} ref={previewStage}>
            <Player
              key={`${previewProject.audio.source}-${previewProject.audio.sourceStartSeconds}`}
              ref={setPlayerRef}
              component={LyricVisualizer}
              inputProps={previewProject}
              durationInFrames={Math.max(1, Math.round(project.durationSeconds * editorFps))}
              fps={editorFps}
              compositionWidth={dimensions.width}
              compositionHeight={dimensions.height}
              controls
              showVolumeControls
              initialVolume={1}
              volumePersistenceKey="dreamscatcher-preview-volume"
              acknowledgeRemotionLicense
              style={playerStyle}
            />
          </div>
          <EditingTimeline
            duration={project.durationSeconds}
            currentTime={currentFrame / editorFps}
            captions={project.lyrics}
            clips={project.clips}
            audio={project.audio}
            beatMarkers={beatMarkers}
            onSeek={seekPlayer}
            onSelectAudio={() => {
              seekPlayer(0);
              setSection('media');
            }}
            onSelectCaption={(index, time) => {
              seekPlayer(time);
              setSelectedLyric(index);
              setSection('lyrics');
            }}
            onSelectClip={(index, time) => {
              seekPlayer(time);
              setSelectedClip(index);
              setSection('media');
            }}
            onUpdateCaption={(index, start, itemDuration) =>
              update((draft) => {
                draft.lyrics[index].startSeconds = start;
                draft.lyrics[index].durationSeconds = itemDuration;
              })
            }
            onUpdateClip={(index, start, itemDuration) =>
              update((draft) => {
                draft.clips[index].startSeconds = start;
                draft.clips[index].durationSeconds = itemDuration;
              })
            }
          />
        </section>

        <aside>
          {section === 'project' ? (
            <>
              <PanelTitle
                eyebrow="01 — Project"
                title="Set the canvas"
                description="Choose the delivery format and shape the beginning and end."
              />
              <div className="control-group">
                <h3>Format</h3>
                <Segmented
                  value={project.format}
                  options={[
                    {value: 'vertical', label: '9:16 Vertical'},
                    {value: 'instagram', label: '4:5 Instagram'},
                    {value: 'instagram-landscape', label: '5:4 Instagram'},
                    {value: 'horizontal', label: '16:9 Wide'},
                  ]}
                  onChange={(value) =>
                    update((d) => {
                      d.format = value;
                    })
                  }
                />
                <Field label="Duration (seconds)">
                  <NumberInput
                    value={project.durationSeconds}
                    min={1}
                    max={60}
                    onChange={(value) =>
                      update((d) => {
                        d.durationSeconds = value;
                      })
                    }
                  />
                </Field>
              </div>
              {(['intro', 'outro'] as const).map((key) => (
                <div className="control-group" key={key}>
                  <div className="group-heading">
                    <h3>{key === 'intro' ? 'Opening context' : 'Ending card'}</h3>
                    <input
                      aria-label={`Enable ${key}`}
                      type="checkbox"
                      checked={project[key].enabled}
                      onChange={(e) =>
                        update((d) => {
                          d[key].enabled = e.target.checked;
                        })
                      }
                    />
                  </div>
                  {project[key].enabled ? (
                    <>
                      <Field label="Text">
                        <textarea
                          rows={3}
                          value={project[key].text}
                          onChange={(e) =>
                            update((d) => {
                              d[key].text = e.target.value;
                            })
                          }
                        />
                      </Field>
                      <div className="two-columns">
                        <Field label="Starts at">
                          <NumberInput
                            value={project[key].startSeconds}
                            onChange={(v) =>
                              update((d) => {
                                d[key].startSeconds = v;
                              })
                            }
                          />
                        </Field>
                        <Field label="Length">
                          <NumberInput
                            value={project[key].durationSeconds}
                            onChange={(v) =>
                              update((d) => {
                                d[key].durationSeconds = v;
                              })
                            }
                          />
                        </Field>
                      </div>
                    </>
                  ) : (
                    <p className="muted">Off — the video will begin or end cleanly.</p>
                  )}
                </div>
              ))}
            </>
          ) : null}

          {section === 'media' ? (
            <>
              <PanelTitle
                eyebrow="02 — Media"
                title="Build the sequence"
                description="You choose the footage. The editor handles timing and framing."
              />
              <input
                ref={audioInput}
                hidden
                type="file"
                accept="audio/*"
                onChange={(e) => importAudio(e.target.files?.[0])}
              />
              <input
                ref={clipsInput}
                hidden
                type="file"
                accept="video/*"
                multiple
                onChange={(e) => importClips(e.target.files)}
              />
              <div className="control-group">
                <h3>Song</h3>
                <button
                  className="import-button"
                  type="button"
                  onClick={() => audioInput.current?.click()}
                >
                  {project.audio.source ? 'Replace audio' : 'Import audio from Finder'}
                </button>
                {project.audio.source ? (
                  <>
                    <div className="asset-pill">
                      <span>♪</span>
                      <div>
                        <strong>{project.audio.source.split('/').pop()}</strong>
                        <small>{beatMarkers.length} beat markers · stored locally</small>
                      </div>
                    </div>
                    <audio
                      className="song-preview-audio"
                      controls
                      src={`/${project.audio.source}`}
                    />
                    <AudioWorkflow
                      source={project.audio.source}
                      inPoint={project.audio.sourceStartSeconds}
                      duration={project.durationSeconds}
                      onRangeChange={(start, end) =>
                        update((d) => {
                          d.audio.sourceStartSeconds = start;
                          d.durationSeconds = end - start;
                        })
                      }
                      onCaptions={(captions) => {
                        update((d) => {
                          d.lyrics = captions;
                        });
                        setSelectedLyric(0);
                        setSection('lyrics');
                      }}
                      onBeatMarkers={(markers) => {
                        setBeatMarkers(markers);
                        update((d) => {
                          d.beatMarkers = markers;
                        });
                      }}
                    />
                  </>
                ) : null}
                {project.audio.enabled ? (
                  <Field label="Volume">
                    <Range
                      min={0}
                      max={1}
                      step={0.05}
                      value={project.audio.volume}
                      onChange={(v) =>
                        update((d) => {
                          d.audio.volume = v;
                        })
                      }
                    />
                  </Field>
                ) : null}
              </div>
              <div className="control-group">
                <div className="group-heading">
                  <h3>
                    Videos <em>{project.clips.length}</em>
                  </h3>
                  <button
                    className="small-button"
                    type="button"
                    onClick={() => clipsInput.current?.click()}
                  >
                    + Import
                  </button>
                </div>
                {uploading ? <p className="uploading">Preparing video proxies…</p> : null}
                <Field label="Edit pace">
                  <Segmented
                    value={editPace}
                    options={[
                      {value: 'relaxed', label: 'Relaxed'},
                      {value: 'balanced', label: 'Balanced'},
                      {value: 'fast', label: 'Fast'},
                    ]}
                    onChange={setEditPace}
                  />
                  <small>Controls how aggressively automatic sequencing cuts to music.</small>
                </Field>
                <div className="sequence-actions">
                  <button
                    className="music-arrange-button"
                    type="button"
                    disabled={beatMarkers.length < 2 || project.clips.length === 0}
                    onClick={autoEditClipsToMusic}
                  >
                    Auto edit to music
                  </button>
                  <button
                    className="music-arrange-button secondary"
                    type="button"
                    disabled={project.clips.length === 0}
                    onClick={fillProjectWithClips}
                  >
                    Fill with music cuts
                  </button>
                </div>
                <div className="clip-list">
                  {project.clips.map((item, index) => (
                    <button
                      type="button"
                      className={`clip-row ${selectedClip === index ? 'selected' : ''}`}
                      onClick={() => setSelectedClip(index)}
                      key={`${item.source}-${index}`}
                    >
                      <b>{String(index + 1).padStart(2, '0')}</b>
                      <span>
                        <strong>{item.source.split('/').pop()}</strong>
                        <small>
                          {item.startSeconds.toFixed(1)}s →{' '}
                          {(item.startSeconds + item.durationSeconds).toFixed(1)}s
                        </small>
                      </span>
                      <span className="selected-indicator">Edit</span>
                    </button>
                  ))}
                </div>
                {project.clips.length === 0 ? (
                  <div className="empty-state">Import videos to begin shaping your sequence.</div>
                ) : null}
              </div>
              {clip ? (
                <ManagedClipControls
                  clip={clip}
                  index={selectedClip}
                  count={project.clips.length}
                  update={(fn) => update((draft) => fn(draft.clips[selectedClip]))}
                  move={(direction) => moveClip(selectedClip, direction)}
                  remove={() =>
                    update((draft) => {
                      draft.clips.splice(selectedClip, 1);
                      setSelectedClip(Math.max(0, selectedClip - 1));
                    })
                  }
                />
              ) : null}
            </>
          ) : null}

          {section === 'lyrics' ? (
            <SelectedLyricsPanel
              project={project}
              update={update}
              selected={selectedLyric}
              setSelected={setSelectedLyric}
            />
          ) : null}
          {section === 'look' ? (
            <LookPanel
              project={normalizeProject(project)}
              beatMarkerCount={beatMarkers.length || (project.beatMarkers?.length ?? 0)}
              update={update}
            />
          ) : null}
        </aside>
      </div>
    </main>
  );
};

const stylePresets: Record<
  LyricVisualizerProps['treatments']['stylePreset'],
  Pick<
    LyricVisualizerProps['treatments'],
    | 'colorPreset'
    | 'darkOverlay'
    | 'contrast'
    | 'blur'
    | 'grain'
    | 'vignette'
    | 'beatHalationEnabled'
    | 'beatHalationIntensity'
    | 'beatHalationDuration'
    | 'beatHalationCutExclusion'
  >
> = {
  clean: {
    colorPreset: 'lumix-vlog-rec709',
    darkOverlay: 0.08,
    contrast: 1.04,
    blur: 0,
    grain: 0.01,
    vignette: 0.08,
    beatHalationEnabled: false,
    beatHalationIntensity: 0.35,
    beatHalationDuration: 0.22,
    beatHalationCutExclusion: 0.12,
  },
  'dark-cinematic': {
    colorPreset: 'lumix-vlog-rec709',
    darkOverlay: 0.22,
    contrast: 1.15,
    blur: 0,
    grain: 0.08,
    vignette: 0.35,
    beatHalationEnabled: true,
    beatHalationIntensity: 0.7,
    beatHalationDuration: 0.32,
    beatHalationCutExclusion: 0.14,
  },
  'night-music-video': {
    colorPreset: 'cool-night',
    darkOverlay: 0.32,
    contrast: 1.28,
    blur: 0,
    grain: 0.14,
    vignette: 0.52,
    beatHalationEnabled: true,
    beatHalationIntensity: 0.85,
    beatHalationDuration: 0.38,
    beatHalationCutExclusion: 0.16,
  },
};

const LookPanel = ({
  project,
  beatMarkerCount,
  update,
}: {
  project: LyricVisualizerProps;
  beatMarkerCount: number;
  update: (fn: (draft: LyricVisualizerProps) => void) => void;
}) => {
  const applyStylePreset = (stylePreset: LyricVisualizerProps['treatments']['stylePreset']) => {
    update((draft) => {
      draft.treatments.stylePreset = stylePreset;
      Object.assign(draft.treatments, stylePresets[stylePreset]);
    });
  };

  return (
    <>
      <PanelTitle
        eyebrow="04 — Look"
        title="Shape the finish"
        description="Create consistency without forcing a visual style onto the song."
      />
      <div className="control-group">
        <h3>Typography</h3>
        <Field label="Typeface">
          <select
            value={project.typography.fontFamily}
            onChange={(e) =>
              update((d) => {
                d.typography.fontFamily = e.target.value;
              })
            }
          >
            <option value="Helvetica, Arial, sans-serif">Helvetica</option>
            <option value="Arial, sans-serif">Clean sans</option>
            <option value="Georgia, serif">Editorial serif</option>
            <option value="'Courier New', monospace">Monospace</option>
          </select>
        </Field>
        <Field label="Lyric size">
          <Range
            value={project.typography.lyricFontSize}
            min={20}
            max={160}
            suffix="px"
            onChange={(v) =>
              update((d) => {
                d.typography.lyricFontSize = v;
              })
            }
          />
        </Field>
        <Field label="Text colour">
          <input
            type="color"
            value={project.typography.color}
            onChange={(e) =>
              update((d) => {
                d.typography.color = e.target.value;
              })
            }
          />
        </Field>
        <Field label="Subtitle height">
          <Range
            value={project.typography.bottomOffset}
            min={40}
            max={700}
            step={10}
            suffix="px"
            onChange={(v) =>
              update((d) => {
                d.typography.bottomOffset = v;
              })
            }
          />
        </Field>
        <Field label="Maximum line width">
          <Range
            value={project.typography.maxWidthPercent}
            min={30}
            max={100}
            suffix="%"
            onChange={(v) =>
              update((d) => {
                d.typography.maxWidthPercent = v;
              })
            }
          />
        </Field>
      </div>
      <div className="control-group">
        <h3>Image treatment</h3>
        <Field label="Style preset">
          <select
            value={project.treatments.stylePreset}
            onChange={(e) =>
              applyStylePreset(e.target.value as LyricVisualizerProps['treatments']['stylePreset'])
            }
          >
            <option value="clean">Clean</option>
            <option value="dark-cinematic">Dark cinematic</option>
            <option value="night-music-video">Night music video</option>
          </select>
          <small>
            Applies a cohesive mood using colour, overlay, grain, contrast, and vignette.
          </small>
        </Field>
        <Field label="LUT / colour preset">
          <select
            value={project.treatments.colorPreset}
            onChange={(e) =>
              update((d) => {
                d.treatments.colorPreset = e.target
                  .value as LyricVisualizerProps['treatments']['colorPreset'];
              })
            }
          >
            <option value="none">None</option>
            <option value="lumix-vlog-rec709">Lumix V-Log to Rec.709</option>
            <option value="warm-film">Warm film</option>
            <option value="cool-night">Cool night</option>
            <option value="soft-fade">Soft fade</option>
            <option value="high-contrast">High contrast</option>
          </select>
          <small>Preset colour transforms. Full .cube LUT import can come later.</small>
        </Field>
        <Field label="Dark overlay">
          <Range
            value={project.treatments.darkOverlay}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) =>
              update((d) => {
                d.treatments.darkOverlay = v;
              })
            }
          />
        </Field>
        <Field label="Contrast">
          <Range
            value={project.treatments.contrast}
            min={0.5}
            max={2}
            step={0.05}
            onChange={(v) =>
              update((d) => {
                d.treatments.contrast = v;
              })
            }
          />
        </Field>
        <Field label="Soft blur">
          <Range
            value={project.treatments.blur}
            min={0}
            max={30}
            step={0.5}
            suffix="px"
            onChange={(v) =>
              update((d) => {
                d.treatments.blur = v;
              })
            }
          />
        </Field>
        <Field label="Film grain">
          <Range
            value={project.treatments.grain}
            min={0}
            max={0.5}
            step={0.01}
            onChange={(v) =>
              update((d) => {
                d.treatments.grain = v;
              })
            }
          />
        </Field>
        <Field label="Vignette">
          <Range
            value={project.treatments.vignette}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) =>
              update((d) => {
                d.treatments.vignette = v;
              })
            }
          />
        </Field>
        <label className="switch-row">
          <span>
            <strong>Cinematic bars</strong>
            <small>Add restrained letterboxing</small>
          </span>
          <input
            type="checkbox"
            checked={project.treatments.letterbox}
            onChange={(e) =>
              update((d) => {
                d.treatments.letterbox = e.target.checked;
              })
            }
          />
        </label>
        <label className="switch-row">
          <span>
            <strong>Beat halation</strong>
            <small>
              {beatMarkerCount > 0
                ? `Glow on non-cut beats · ${beatMarkerCount} detected beats`
                : 'No detected beats yet — open Media to analyze the song'}
            </small>
          </span>
          <input
            type="checkbox"
            checked={project.treatments.beatHalationEnabled}
            onChange={(e) =>
              update((d) => {
                d.treatments.beatHalationEnabled = e.target.checked;
              })
            }
          />
        </label>
        <Field label="Halation intensity">
          <Range
            value={project.treatments.beatHalationIntensity}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) =>
              update((d) => {
                d.treatments.beatHalationIntensity = v;
              })
            }
          />
        </Field>
        <Field label="Halation length">
          <Range
            value={project.treatments.beatHalationDuration}
            min={0.05}
            max={1}
            step={0.05}
            suffix="s"
            onChange={(v) =>
              update((d) => {
                d.treatments.beatHalationDuration = v;
              })
            }
          />
        </Field>
        <Field label="Cut sensitivity">
          <Range
            value={project.treatments.beatHalationCutExclusion}
            min={0}
            max={0.75}
            step={0.05}
            suffix="s"
            onChange={(v) =>
              update((d) => {
                d.treatments.beatHalationCutExclusion = v;
              })
            }
          />
          <small>Beats this close to a clip cut will skip the glow.</small>
        </Field>
      </div>
    </>
  );
};
