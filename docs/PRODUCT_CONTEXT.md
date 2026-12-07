# DreamsCatcher — living product context
Baseline 2026-12-07, reconstructed from existing README and package manifest (v0.1.0); implementation not executed in this pass.
## Vision and hypothesis
Make music visuals feel like making music: combine audio selection, beat-aware editing, captions, creative treatment and rendering in a local workflow for short-form creators. User demand and willingness to pay remain unvalidated.
## Current documented product
Local Vite/React editor; Remotion Player preview and LyricVisualizer composition; local Whisper transcription worker; audio normalization and media proxies; timeline, caption and clip controls; style presets and local MP4 render. Project format is Zod-validated JSON. Original media used at render time; proxies used for editing.
## Decisions and trade-offs
Local-first workflow limits media exposure and removes hosted rendering dependency but adds machine and setup requirements. Shared structured project configuration enables reproducible rendering; committed starter must not contain private project media. Separate lightweight portfolio browser adaptation uses a different schema and cannot promise Remotion export compatibility. These rationales are reconstructed, not dated historical decisions.
## Evaluation
Existing npm run check covers typecheck, lint and formatting; npm run build:editor checks packaging. Run a real media workflow (import, trim, transcription, edit, save, render) and compare preview with final output. Test timing accuracy, proxy/original fidelity, missing files, reset, and all aspect ratios. No tests executed in this documentation pass.
## Research and production roadmap
Interview creators, compare time to usable visual against existing workflows, measure caption correction effort and export success. Explore durable project packaging, schema migrations, recovery, cross-platform setup and licensing/privacy of media and models before commercial release. No roadmap commitments.
## Maintenance
Update this file, README and CHANGELOG with consequential changes; capture alternatives and rationale at decision time. Keep tested, implemented-unverified, simulated and hypothesized capabilities distinct.