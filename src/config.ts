import {zColor} from '@remotion/zod-types';
import {z} from 'zod';
import projectData from './project-data.json';

const timedTextSchema = z.object({
  text: z.string(),
  startSeconds: z.number().min(0).step(0.1),
  durationSeconds: z.number().min(0.1).step(0.1),
});

export const lyricVisualizerSchema = z.object({
  format: z.enum(['vertical', 'instagram', 'instagram-landscape', 'horizontal']),
  durationSeconds: z.number().min(1).max(60).step(0.1),
  beatMarkers: z.array(z.number().min(0).step(0.001)),
  audio: z.object({
    enabled: z.boolean(),
    source: z.string(),
    sourceStartSeconds: z.number().min(0).step(0.1),
    volume: z.number().min(0).max(1).step(0.05),
  }),
  clips: z.array(
    z.object({
      source: z.string(),
      proxySource: z.string().optional(),
      startSeconds: z.number().min(0).step(0.1),
      durationSeconds: z.number().min(0.1).step(0.1),
      sourceStartSeconds: z.number().min(0).step(0.1),
      fit: z.enum(['cover', 'contain']),
      scale: z.number().min(0.1).max(4).step(0.05),
      positionX: z.number().min(-100).max(100).step(1),
      positionY: z.number().min(-100).max(100).step(1),
      slowZoomPercent: z.number().min(0).max(30).step(0.5),
      volume: z.number().min(0).max(1).step(0.05).optional(),
    }),
  ),
  lyrics: z.array(
    timedTextSchema.extend({
      position: z.enum(['center', 'bottom']),
      animation: z.enum(['instant', 'fade', 'fade-and-rise']),
    }),
  ),
  captionRules: z.object({
    oneLine: z.boolean(),
  }),
  intro: timedTextSchema.extend({enabled: z.boolean()}),
  outro: timedTextSchema.extend({enabled: z.boolean()}),
  typography: z.object({
    fontFamily: z.string(),
    lyricFontSize: z.number().min(20).max(160).step(1),
    contextFontSize: z.number().min(20).max(180).step(1),
    color: zColor(),
    bottomOffset: z.number().min(40).max(700).step(10),
    maxWidthPercent: z.number().min(30).max(100).step(1),
  }),
  treatments: z.object({
    stylePreset: z.enum(['clean', 'dark-cinematic', 'night-music-video']),
    colorPreset: z.enum([
      'none',
      'lumix-vlog-rec709',
      'warm-film',
      'cool-night',
      'soft-fade',
      'high-contrast',
    ]),
    darkOverlay: z.number().min(0).max(1).step(0.05),
    contrast: z.number().min(0.5).max(2).step(0.05),
    blur: z.number().min(0).max(30).step(0.5),
    grain: z.number().min(0).max(0.5).step(0.01),
    vignette: z.number().min(0).max(1).step(0.05),
    letterbox: z.boolean(),
    beatHalationEnabled: z.boolean(),
    beatHalationIntensity: z.number().min(0).max(1).step(0.05),
    beatHalationDuration: z.number().min(0.05).max(1).step(0.05),
    beatHalationCutExclusion: z.number().min(0).max(0.75).step(0.05),
  }),
});

export type LyricVisualizerProps = z.infer<typeof lyricVisualizerSchema>;

export const defaultLyricVisualizerProps = projectData as LyricVisualizerProps;
