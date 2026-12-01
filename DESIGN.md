# Design direction

**Thesis.** A restock-verification console for a store back room: dark, quiet and instrument-like. Rahul's landing (particle field, light beams, large light display type) stays as the entrance. Everything after it reads as a working tool, not a marketing page.

**Palette.** One ink-blue near-black (`#11151a`), cool off-white text, and lines instead of boxes. Color means state only: amber for simulated, green for verified, coral for a failed check, lavender for recorded data and focus. Nothing is tinted for decoration.

**Type.** Archivo (variable, with its width axis) for display and numbers, set wide and light; Atkinson Hyperlegible Next for text; IBM Plex Mono only for machine strings such as tag IDs and codes. All three are OFL and self-hosted from the build, so the page works offline.

**Spacing and shape.** A single 1240px measure, a fluid gutter, a 4px base unit and 2px corners. Sections are separated by hairline rules and whitespace. There are no card boxes, no glass, no glows and no gradient text.

**Honesty labels.** SIMULATED, LIVE, RECORDED, PROPOSED and CONCEPT are plain uppercase words with a small square lamp, never pills. They sit beside the claim they qualify.

**Motion.** Only what carries meaning: the landing's existing particle field, and the three check indicators changing state during a restock. No scroll reveals on content, no hover lifts, and all of it stops under `prefers-reduced-motion`.

**Signature moments.** (1) The landing hero, kept from the original. (2) The state strip in the Twin view: the three checks turning over as the scripted restock runs, driven by the real engine. The 3D scene itself is out of scope for this pass.

**Checked at** 390, 768, 1024 and 1440px: no horizontal overflow, touch targets of 44px or more, WCAG AA contrast.
