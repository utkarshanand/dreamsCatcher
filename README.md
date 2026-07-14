# DreamsCatcher

DreamsCatcher is a local lyric visualizer editor and renderer. It helps turn a song segment, timed captions, and short video clips into polished vertical, Instagram feed, or horizontal music visuals using a Vite-powered editor and a Remotion render composition.

## Current Features

- Live visualizer preview powered by `@remotion/player`.
- One-click local render button with progress feedback, completion dialog, and output-folder shortcut.
- Export-ready Remotion composition named `LyricVisualizer`.
- Vertical `9:16`, Instagram `4:5`, Instagram `5:4`, and horizontal `16:9` output formats.
- Configurable project duration up to 60 seconds.
- Local audio import with automatic WAV normalization for non-WAV files.
- Audio waveform selection with draggable in/out range handles.
- Local beat/onset detection for the selected song section.
- Beat markers shown on the waveform and editing timeline.
- Configurable beat halation that adds glow pulses on detected beats where no clip cut happens.
- Timeline playhead follows preview playback and can be dragged or clicked to seek.
- Clip and caption timeline blocks can snap to detected music markers.
- Imported clips can be auto-edited to music with faster opening cuts and slower holds later.
- Uploaded clips can be distributed across the full song section using music-marker-informed cut points.
- Automatic sequencing supports Relaxed, Balanced, and Fast edit pacing.
- Local transcription workflow using `Xenova/whisper-tiny.en` through Hugging Face Transformers in a web worker.
- Automatic caption generation from word-level transcription chunks with phrase-aware line breaks.
- Existing captions can be reflowed into shorter, more readable subtitle phrases.
- Editable captions with text, start time, duration, position, and entrance animation controls.
- Bulk caption editing for shared position and animation settings.
- One-line caption mode that shrinks long lines to fit the frame.
- Video clip import with local proxy generation for smoother editing.
- Clip timeline editing with draggable blocks and edge resizing.
- Timeline snapping against clip and caption boundaries.
- Clip controls for order, timing, source trim, fill mode, scale, position, slow zoom, and original clip volume.
- Audio volume and per-clip ambience volume controls.
- Intro and outro text cards with configurable timing.
- Typography controls for font, lyric size, context-card size, color, subtitle height, and max line width.
- LUT-style color presets, including Lumix V-Log to Rec.709 plus creative looks.
- Style presets for Clean, Dark Cinematic, and Night Music Video looks.
- Image treatment controls for dark overlay, contrast, blur, grain, vignette, beat halation, and letterbox bars.
- Automatic project saving to `src/project-data.json` through the local Vite API.
- Render-time use of original video files, with editor-time proxy playback when available.

## Product Workflow

1. Start the editor.
2. Import a song and choose the section to use.
3. Transcribe the selected section or add captions manually.
4. Import video clips and arrange them manually or auto-edit them to the music.
5. Tune caption placement, typography, clip framing, and overall visual treatment.
6. Save the project.
7. Render the final video with Remotion.

## Project Structure

```text
editor/
  App.tsx                  Main local editor UI
  AudioWorkflow.tsx        Waveform trimming and transcription flow
  transcription.worker.ts  Local speech-to-text worker
  styles.css               Editor styling

src/
  ClipLayer.tsx            Video sequencing, proxy playback, and clip transforms
  LyricVisualizer.tsx      Final visualizer composition
  Root.tsx                 Remotion composition registration
  config.ts                Zod schema and project prop types
  index.ts                 Remotion entrypoint
  project-data.json        Saved project configuration

vite.config.ts             Local upload, project save, audio normalization, and proxy API
```

## Commands

Install dependencies:

```bash
npm install
```

Run the local editor:

```bash
npm run editor
```

Open Remotion Studio:

```bash
npm run studio
```

Render the current project:

```bash
npm run render
```

Check TypeScript:

```bash
npm run typecheck
```

Run the full pre-push check:

```bash
npm run check
```

Build the editor bundle when you specifically want to validate production packaging:

```bash
npm run build:editor
```

## How Configuration Works

The saved project lives in `src/project-data.json`. The editor writes to that file when you click save, and the Remotion composition reads it as the default render props.

The schema in `src/config.ts` defines the supported project shape, including canvas format, audio, clips, captions, intro/outro cards, typography, and visual treatments.

Media files are stored under `public/assets` so both the editor and Remotion can access them through `staticFile()`. Uploaded media, generated proxies, builds, and rendered exports are ignored by Git because they can be very large and are local to each edit session.

The committed `src/project-data.json` should stay as a clean starter project. If you build a local edit with private media, save or export that project separately before preparing a public push.

## Export Notes

The default render command outputs:

```text
out/LyricVisualizer.mp4
```

The render uses the `LyricVisualizer` composition and the current saved data from `src/project-data.json`. Before rendering, save the project from the editor so the latest edits are reflected in the exported video.

## Versioning and Releases

DreamsCatcher uses `0.x` versioning while the product is still pre-1.0.

- `0.1.x` is the MVP stabilization line.
- `0.2.x`, `0.3.x`, etc. are for meaningful workflow or feature additions.
- `1.0.0` should be reserved for a stable public release with a dependable project format.

Release notes live in `CHANGELOG.md`. The package version in `package.json` should match the release tag, for example `v0.1.0`.

## Selling Points

- Runs locally, keeping media and drafts on the creator's machine.
- Combines editing, transcription, preview, and rendering in one workflow.
- Designed for short-form music visuals and social clips.
- Supports vertical social, Instagram portrait feed, Instagram landscape feed, and wide landscape output.
- Keeps the render deterministic through a structured project JSON file.
- Uses proxies during editing while preserving original media for final renders.

## Maintenance Checklist

When adding a new feature, update this README in the same change. Good places to update are:

- `Current Features` for user-facing capabilities.
- `Product Workflow` if the editing flow changes.
- `Project Structure` if important files or folders are added.
- `Commands` if package scripts change.
- `How Configuration Works` if the saved project schema changes.
- `CHANGELOG.md` when preparing a release.

Before pushing:

```bash
npm run check
git status --short --ignored
```

Confirm that `node_modules/`, `dist/`, `out/`, and real media under `public/assets/` are ignored.

Run `npm run build:editor` as a separate release check when local media size will not make the Vite build impractical.
