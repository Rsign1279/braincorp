# StockTrace demo: design tokens and rules

The public site (`site/`) is one quiet product page. Every value below lives in `:root` in `site/src/styles.css`. If a rule here and the CSS disagree, fix the CSS.

## Where this came from

No design skill or design system exists in this repo or the cloud environment, so these rules come from published guidance, read on 2026-12-01:

| Source | What we took |
| --- | --- |
| Refactoring UI (Wathan, Schoger) | Hierarchy is the job. Hand-pick a type scale and a spacing scale. Two weights, a few text tones. De-emphasize competitors instead of enlarging the hero. Start with too much white space. One primary action, secondary outlined, tertiary a link. |
| WCAG 2.2 SC 1.4.3 and 1.4.11 | Text at least 4.5:1 (3:1 at 18 pt or 14 pt bold). Control boundaries, focus rings, and graphic marks at least 3:1 against neighbors. Thin lines are anti-aliased lighter, so aim above the minimum. |
| Linear, "How we redesigned the Linear UI" | Few inputs generate everything: base, accent, contrast. Neutral, timeless chrome. Stronger contrast for content than for chrome. |
| Stripe docs and site | Near-monochrome canvas, one violet accent kept for actions, one sans family, tight tracking as size grows, thin rules and tint shifts instead of shadows, small squared buttons, numerals aligned. |
| Tufte and NN/g chart guidance | Maximize data ink. Use a table for a handful of exact numbers. No boxes, vertical rules, or legends when labels do the job. Few digits. Order rows by meaning. |
| Apple HIG (Motion, Accessibility, Buttons, Typography) | Motion only when it informs, brief, cancellable, never the only signal. Reduce Motion replaces movement with fades. Hit target at least 44 by 44. |
| Material 3 (motion, grid, type) | 8-unit grid. Standard easing for small utility transitions at 200 to 300 ms. Keep body text at 40 to 60 characters. |
| Single-purpose demo page write-ups (Navattic, Supademo, Swarmify) | One page, one job. Outcome headline, one line, the demo, and one primary action above the fold. Keep the flow short with visible progress (10 to 15 steps at most; ours is 8). No competing links. |

## Color

Contrast is measured, not guessed. Ratios are against `--bg` unless noted.

| Token | Value | Use | Ratio |
| --- | --- | --- | --- |
| `--bg` | `#f6f5f2` | Page | n/a |
| `--surface` | `#ffffff` | Panels, inputs, tables | n/a |
| `--stage` | `#e7e5e0` | 3D stage and photo background | n/a |
| `--ink` | `#16181d` | Headings, body, ink on accent | 16.3 |
| `--ink-2` | `#4e5158` | Secondary text, labels, footer | 7.3 |
| `--line` | `#e3e1db` | Decorative rules between rows and sections only | 1.2 (not a control edge) |
| `--border` | `#8a8d94` | Edge of every control: input, button, chip | 3.05 (3.32 on white) |
| `--accent` | `#8b7cf6` | Primary button fill, focus ring, active-tab underline, progress, the highlighted bay | 3.05 as a mark; ink on it is 5.34 |
| `--pass` | `#1c7c45` | A check passed. Live tag. Nothing else | 4.79 |
| `--warn` | `#a16207` | Warning, proposed tag, partial check | 4.52 |
| `--bad` | `#b42318` | Only the scan-only failure ("Would close") | 6.03 |

Rules:

- The accent is never text color. At 3.05:1 it is a mark, not a word.
- Green, amber, and red carry meaning only. Never use them as decoration.
- Color is never the only signal. A passed check also gets a filled marker, a failure also gets words.
- No gradient, glow, blur, glass, or shadow. Depth comes from `--surface` on `--bg` plus a 1px `--line`.

## Type

One family: Inter, self-hosted (`/fonts/inter-latin.woff2`), then the system sans stack. Two weights: 400 and 600.

| Role | Size / line | Weight | Tracking |
| --- | --- | --- | --- |
| `--fs-display` step counter | 40 / 44 | 600 | -0.02em |
| `--fs-h1` | 40 / 44 (32 / 36 under 800 px) | 600 | -0.02em |
| `--fs-h2` | 24 / 32 | 600 | -0.01em |
| `--fs-lede` | 18 / 28 | 400 | 0 |
| `--fs-body` | 16 / 24 | 400 | 0 |
| `--fs-small` | 14 / 20 | 400 | 0 |
| `--fs-label` tag | 12 / 16, small caps | 600 | +0.08em |

- Left-aligned everywhere. Body measure `--measure: 60ch`; headings `--measure-head: 20ch`.
- Numerals in tables and counters use `tabular-nums`.
- No serif. No third weight. Hierarchy comes from size, weight, and ink versus ink-2.

## Space, radius, motion

| Token | Value |
| --- | --- |
| Space scale | 4, 8, 12, 16, 24, 32, 48, 64 (`--s-1` to `--s-8`). Nothing off the scale. |
| Page gutter | 32 (16 under 800 px) |
| Radius | `--r: 6px` on controls, panels, images. No pills. Rules are square. |
| Border | 1px |
| Touch target | 44 px minimum on coarse pointers |
| Motion | `--dur: 160ms`, `--ease: cubic-bezier(0.2, 0, 0, 1)`. Color and border-color only. |
| Reduced motion | No transitions. The 3D camera snaps. |

3D camera moves are the only large motion. They are damped, start from a user action, and the story can be paused. The scene never moves on its own at idle except a 1 cm scrubber hover.

## Components

- **Top bar:** product name, six text tabs, one Present button. The active tab is ink with a 2px accent underline. No pills.
- **Primary button:** accent fill, ink text, 600, `--r`. At most one per screen.
- **Secondary button:** surface fill, 1px `--border`, ink text.
- **Tertiary:** underlined text.
- **Tag:** small caps, 12px, 600, placed beside the claim it qualifies. Simulated and recorded use `--ink-2`, live uses `--pass`, proposed uses `--warn`. One "What do these mean?" disclosure in the footer defines all four.
- **Panel:** `--surface`, 1px `--line`, `--r`, 16 to 24 padding. Never nested.
- **Table:** horizontal `--line` rules only, header in ink-2 600, numerals right-aligned and tabular, rows ordered by meaning, no zebra.
- **Chart:** none. Exact numbers go in a table. Boxes on a photo are 2px marks with a direct label.
- **Check markers:** a 10px square, outline when off, filled `--pass` when on, filled `--warn` when partial, always next to its word.
- **Footer:** honesty line, disclosure, Reset, Show a code, and cache status. Nothing else shows cache status.

## One job per screen

| Screen | Job | Primary action |
| --- | --- | --- |
| Story | See a restock stay open until three checks agree | Play the 60-second story |
| Try it | Fail to fool the checks | Pick a mistake |
| Shelf | See what the shelf check keeps | Test with your own photo |
| Lab | See what a scan alone closes | Run the simulation |
| Inspect | Verify the claims | Run the 10-run bar |
| Restock | Drive the same rules by hand | Apply last shelf check |

## Do / Don't

Do

- Put the stage or photo first and the copy beside it, in at most two sentences.
- Keep every claim tagged next to the claim.
- Use a table when there are fewer than ten numbers.
- State what is not great. The honesty line stays in the footer.

Don't

- Add glow, gradient, blur, shadow, emoji, serif, or pills.
- Use the accent as text.
- Put green, amber, or red on anything that is not pass, warning, or scan-only failure.
- Draw decorative bars or legends.
- Add a control edge below 3:1.
- Let body text run past 60 characters or a tap target fall below 44 px on a phone.
- Show library, model, or vendor names in visible copy.

## Review checklist (run on every screen, desktop 1440 and phone 390)

1. One headline, one primary action, visible without scrolling.
2. Every font size and gap comes from the scales above.
3. Text 4.5:1, control edges 3:1.
4. No horizontal scroll at 390.
5. Tap targets 44 px at 390.
6. Tags next to claims; no legend strip; no cache banner.
7. Reduced motion respected.
