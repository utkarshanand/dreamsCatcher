import {useEffect, useMemo, useRef, useState} from 'react';
import {groupWordsIntoCaptions, type Caption, type WordChunk} from './captions';

const formatTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds - minutes * 60;
  return `${minutes}:${remainder.toFixed(1).padStart(4, '0')}`;
};

const detectBeatMarkers = (buffer: AudioBuffer, inPoint: number, outPoint: number) => {
  const channel = buffer.getChannelData(0);
  const frameSize = 1024;
  const hopSize = 512;
  const startSample = Math.max(0, Math.floor(inPoint * buffer.sampleRate));
  const endSample = Math.min(channel.length, Math.floor(outPoint * buffer.sampleRate));
  const frames: {time: number; energy: number}[] = [];

  for (let sample = startSample; sample + frameSize < endSample; sample += hopSize) {
    let energy = 0;
    for (let offset = 0; offset < frameSize; offset++) {
      const value = channel[sample + offset];
      energy += value * value;
    }
    frames.push({
      time: sample / buffer.sampleRate,
      energy: Math.sqrt(energy / frameSize),
    });
  }

  const markers: number[] = [];
  let lastMarker = -1;
  for (let index = 4; index < frames.length - 2; index++) {
    const recent = frames.slice(Math.max(0, index - 12), index);
    const average =
      recent.reduce((sum, frame) => sum + frame.energy, 0) / Math.max(1, recent.length);
    const current = frames[index];
    const isLocalPeak =
      current.energy > frames[index - 1].energy && current.energy >= frames[index + 1].energy;
    const isTransient = current.energy > Math.max(0.018, average * 1.45);
    const isSeparated = current.time - lastMarker >= 0.24;

    if (isLocalPeak && isTransient && isSeparated) {
      markers.push(Number((current.time - inPoint).toFixed(3)));
      lastMarker = current.time;
    }
  }

  return markers.filter((marker) => marker >= 0 && marker <= outPoint - inPoint);
};

export const AudioWorkflow = ({
  source,
  inPoint,
  duration,
  onRangeChange,
  onCaptions,
  onBeatMarkers,
}: {
  source: string;
  inPoint: number;
  duration: number;
  onRangeChange: (start: number, end: number) => void;
  onCaptions: (captions: Caption[]) => void;
  onBeatMarkers: (markers: number[]) => void;
}) => {
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [dragging, setDragging] = useState<'in' | 'out' | 'selection' | null>(null);
  const [transcriptionStatus, setTranscriptionStatus] = useState('');
  const [modelProgress, setModelProgress] = useState<number | null>(null);
  const waveform = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const worker = useRef<Worker | null>(null);
  const onBeatMarkersRef = useRef(onBeatMarkers);
  const selectionGrabOffset = useRef(0);
  const outPoint = Math.min(audioBuffer?.duration ?? inPoint + duration, inPoint + duration);

  useEffect(() => {
    onBeatMarkersRef.current = onBeatMarkers;
  }, [onBeatMarkers]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const context = new AudioContext();
      const response = await fetch(`/${source}`);
      const decoded = await context.decodeAudioData(await response.arrayBuffer());
      if (cancelled) return;
      setAudioBuffer(decoded);
      const channel = decoded.getChannelData(0);
      const bars = 180;
      const step = Math.max(1, Math.floor(channel.length / bars));
      const values = Array.from({length: bars}, (_, index) => {
        let maximum = 0;
        for (
          let sample = index * step;
          sample < Math.min(channel.length, (index + 1) * step);
          sample += 20
        )
          maximum = Math.max(maximum, Math.abs(channel[sample]));
        return maximum;
      });
      const max = Math.max(...values, 0.01);
      setPeaks(values.map((value) => value / max));
      await context.close();
    };
    load().catch((error) =>
      setTranscriptionStatus(error instanceof Error ? error.message : 'Could not read audio'),
    );
    return () => {
      cancelled = true;
    };
  }, [source]);

  useEffect(() => () => worker.current?.terminate(), []);

  const beatMarkers = useMemo(
    () => (audioBuffer ? detectBeatMarkers(audioBuffer, inPoint, outPoint) : []),
    [audioBuffer, inPoint, outPoint],
  );

  useEffect(() => {
    onBeatMarkersRef.current(beatMarkers);
  }, [beatMarkers]);

  const pointerTime = (clientX: number) => {
    if (!waveform.current || !audioBuffer) return 0;
    const bounds = waveform.current.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        audioBuffer.duration,
        ((clientX - bounds.left) / bounds.width) * audioBuffer.duration,
      ),
    );
  };

  const updateFromPointer = (clientX: number, boundary: 'in' | 'out' | 'selection') => {
    if (!waveform.current || !audioBuffer) return;
    const time = pointerTime(clientX);
    if (boundary === 'in') onRangeChange(Math.min(time, outPoint - 0.5), outPoint);
    else if (boundary === 'out') onRangeChange(inPoint, Math.max(time, inPoint + 0.5));
    else {
      const selectionDuration = outPoint - inPoint;
      const proposedStart = time - selectionGrabOffset.current;
      const start = Math.max(0, Math.min(audioBuffer.duration - selectionDuration, proposedStart));
      onRangeChange(start, start + selectionDuration);
    }
  };

  const playSelection = () => {
    if (!audio.current) return;
    audio.current.currentTime = inPoint;
    void audio.current.play();
  };

  const transcribe = async () => {
    if (!audioBuffer) return;
    setTranscriptionStatus('Preparing the selected section…');
    setModelProgress(null);
    const sampleRate = 16000;
    const length = Math.ceil((outPoint - inPoint) * sampleRate);
    const offline = new OfflineAudioContext(1, length, sampleRate);
    const sourceNode = offline.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.connect(offline.destination);
    sourceNode.start(0, inPoint, outPoint - inPoint);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0).slice();
    worker.current ??= new Worker(new URL('./transcription.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.current.onmessage = (
      event: MessageEvent<{
        type: string;
        message?: string;
        chunks?: WordChunk[];
        progress?: {status?: string; progress?: number};
      }>,
    ) => {
      const data = event.data;
      if (data.type === 'status') setTranscriptionStatus(data.message ?? 'Working…');
      if (data.type === 'model-progress' && data.progress?.status === 'progress')
        setModelProgress(data.progress.progress ?? null);
      if (data.type === 'error') {
        setTranscriptionStatus(data.message ?? 'Transcription failed');
        setModelProgress(null);
      }
      if (data.type === 'result') {
        const captions = groupWordsIntoCaptions(data.chunks ?? []);
        if (captions.length > 0) onCaptions(captions);
        setTranscriptionStatus(
          captions.length
            ? `Created ${captions.length} editable captions.`
            : 'No clear words were detected.',
        );
        setModelProgress(null);
      }
    };
    worker.current.postMessage({audio: samples}, [samples.buffer]);
  };

  const selectionStyle = useMemo(() => {
    const total = audioBuffer?.duration ?? 1;
    return {left: `${(inPoint / total) * 100}%`, width: `${((outPoint - inPoint) / total) * 100}%`};
  }, [audioBuffer?.duration, inPoint, outPoint]);
  const totalDuration = audioBuffer?.duration ?? 1;

  return (
    <div className="audio-workflow">
      <audio
        ref={audio}
        src={`/${source}`}
        onTimeUpdate={() => {
          if (audio.current && audio.current.currentTime >= outPoint) audio.current.pause();
        }}
      />
      <div
        className="waveform"
        ref={waveform}
        onPointerMove={(event) => {
          if (dragging) updateFromPointer(event.clientX, dragging);
        }}
        onPointerUp={() => setDragging(null)}
        onPointerLeave={() => setDragging(null)}
      >
        <div className="wave-bars">
          {peaks.map((peak, index) => (
            <i key={index} style={{height: `${Math.max(4, peak * 90)}%`}} />
          ))}
        </div>
        {beatMarkers.map((marker) => (
          <i
            className="wave-beat"
            key={marker}
            style={{left: `${((inPoint + marker) / totalDuration) * 100}%`}}
          />
        ))}
        <div
          className={`wave-selection ${dragging === 'selection' ? 'dragging' : ''}`}
          style={selectionStyle}
          onPointerDown={(event) => {
            event.preventDefault();
            selectionGrabOffset.current = pointerTime(event.clientX) - inPoint;
            setDragging('selection');
          }}
        />
        <button
          className="trim-handle in"
          aria-label="Drag song in point"
          style={{left: selectionStyle.left}}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging('in');
          }}
        />
        <button
          className="trim-handle out"
          aria-label="Drag song out point"
          style={{left: `calc(${selectionStyle.left} + ${selectionStyle.width})`}}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging('out');
          }}
        />
      </div>
      <div className="trim-readout">
        <span>
          <small>IN</small>
          {formatTime(inPoint)}
        </span>
        <strong>
          {formatTime(outPoint - inPoint)} selected · {beatMarkers.length} beats
        </strong>
        <span>
          <small>OUT</small>
          {formatTime(outPoint)}
        </span>
      </div>
      <div className="audio-actions">
        <button type="button" className="secondary-button" onClick={playSelection}>
          ▶ Play selection
        </button>
        <button type="button" className="transcribe-button" onClick={transcribe}>
          Transcribe & create captions
        </button>
      </div>
      {transcriptionStatus ? (
        <div className="transcription-status">
          <span>{transcriptionStatus}</span>
          {modelProgress !== null ? <progress max="100" value={modelProgress} /> : null}
        </div>
      ) : (
        <p className="privacy-note">
          Runs locally. The first transcription downloads and caches the compatible full-precision
          English model.
        </p>
      )}
    </div>
  );
};
