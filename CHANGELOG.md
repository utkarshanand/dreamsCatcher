# Changelog

All notable changes to DreamsCatcher will be documented here.

This project uses `0.x` versioning while the editor is still pre-1.0:

- `0.1.x` — MVP stabilization, bug fixes, and small polish.
- `0.2.x` — new editing capabilities or meaningful workflow changes.
- `1.0.0` — first stable public release with a dependable project format.

## [0.1.0] - 2026-07-14

### Added

- Local DreamsCatcher editor MVP.
- Remotion visualizer preview and render composition.
- Local media import with generated video proxies and normalized audio.
- Timed captions, phrase reflow, one-line caption mode, and caption timeline editing.
- Beat marker detection, music-aware clip arrangement, and timeline playhead.
- Aspect ratio support for vertical, horizontal, Instagram 4:5, and Instagram 5:4.
- LUT-style image presets, dark cinematic styling, grain, vignette, letterbox, and beat halation.
- One-click local render flow with progress feedback and output-folder shortcut.

### Notes

- Uploaded media, generated proxies, build output, and rendered videos are intentionally ignored by Git.
- `src/project-data.json` is committed as a clean starter project; local imported media should be added through the editor.
