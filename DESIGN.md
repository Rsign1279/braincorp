# Design direction

**Thesis.** A restock-verification console for a store back room: dark, quiet and instrument-like. Rahul's landing (particle field, light beams, large light display type) stays as the entrance. Everything after it reads as a working tool, not a marketing page.

**Palette.** One ink-blue near-black (`#11151a`), cool off-white text, and lines instead of boxes. Color means state only: amber for simulated or stale, green for verified or fresh, coral for a failed check, lavender for focus and the current task. Nothing is tinted for decoration, and there are no gradients, glows or glass.

**Type.** Two families. Archivo (variable, with its width axis) for display, headings and numbers, set wide and light; Atkinson Hyperlegible Next for everything else, including codes and readouts. Both are OFL and self-hosted from the build, so the page works offline. Body text is 16px, nothing is under 13px, and body text has at least 4.5:1 contrast. Text is sentence case at normal tracking everywhere: no uppercase labels, no letterspaced captions.

**Spacing and shape.** A single 1240px measure, a fluid gutter, a 4px base unit and a spacing scale of 4, 8, 12, 16, 24, 32, 48 and 72px (`--s1` to `--s8`). 2px corners. Sections are separated by hairline rules and whitespace. There are no card boxes, no pills, no numbered chrome, no glass, no glows and no gradient text. Where a list or a table reads better than a grid of equal boxes, it is a list or a table (the aisle bays are a table).

**Honesty.** What is simulated, recorded, proposed or only a concept is said in ordinary sentences where it matters, never as a tag. One sentence per section at most: a plain line under the view title (`VIEW_NOTE` in `web/extras.js`), a caption under the shelf image, a note at the cart. The header shows hardware status as a dot and a short phrase ("Simulated hardware", "Live cart connected", "Hardware lost"), driven by the same engine mode as before (`#hw-badge` keeps its id and carries the raw mode in `data-mode`). Product state names such as VERIFIED and AT_BAY stay as they are, as normal text.

**Motion.** Only what carries meaning: the landing's existing particle field, and the three check indicators changing state during a restock. No scroll reveals on content, no hover lifts, and all of it stops under `prefers-reduced-motion`.

**Signature moments.** (1) The landing hero, kept from the original. (2) The state strip in the Twin view: the three checks turning over as the scripted restock runs, driven by the real engine. The 3D scene itself is out of scope for this pass.

**Checked at** 390, 768, 1024 and 1440px: no horizontal overflow, touch targets of 44px or more, WCAG AA contrast.
