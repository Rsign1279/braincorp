# StockTrace art direction

Written before the build, revised after the first two inspection passes (see "What changed after review"). The previous pass copied the pitch deck's flat cream-and-ink look and put every element in a 2px box. Arav's verdict was "still feels like AI design". This direction replaces it.

## Audience and the reaction we want

Three readers, usually in this order: **judges and investors** who give the page ninety seconds, **retail operations buyers** who ask "what does it refuse to do?", and **engineers** who open the hardware page to see if the parts are real.

The reaction we want is not "wow, a 3D thing". It is the calm that comes from a measuring instrument: *this was made by people who check their work*. The product is a proof layer. A proof layer that looks like a startup template contradicts itself, so the site has to look audited, exact and a little austere.

## Visual thesis

**An audit trail you can read.** Ledger rules, plate numbers, tabular figures, one serif voice for claims and one mono voice for readings. Colour is evidence, never decoration: **green means verified, orange means refused or still wrong**. Nothing else on the site is allowed those two colours.

The signature idea is that **the hero is the data**. The deck's strongest number is simulated, not decorative: 1,196 of 4,000 simulated restocks closed falsely on a scan alone (29.9%), and 12 of 4,000 with three checks (0.3%). The hero point cloud is exactly 4,000 points, one per simulated restock. 1,196 of them hang off the case in orange. Scroll through the three checks and the orange points return to the case until 12 are left. Hold the pointer over the cloud and an inspection lens pulls the misplaced points home. The animation concept is the original particle case, now carrying the argument.

## What we take from the deck, and what we fix

Page references are to the rendered pitch deck.

Kept: the 16% numeral on p2, the three-checks gate on p3, the refusal rules on p17 (they become the marquee), the 29.9 vs 0.3 comparison on p10, the honest "Modeled, not measured" footers, the deck's habit of saying what is not done.

Fixed:
- p7B and p12B use pale rounded cards with icon tiles and a mono eyebrow. That is the generic dashboard look the rest of the deck avoids. Gone. Every list is a ruled ledger.
- One ultra-wide black grotesque on every line made every sentence shout equally. The new hierarchy has four voices (see Type) and only the claim is large.
- Two competing accents plus a third peach, used for decoration on dark slides. Now orange is reserved for refusal.
- 2px boxed panels everywhere. Now structure comes from 1px rules and spacing; a box appears only where something is interactive or is a physical instrument (the 3D stage).

## Colour

Two planes, one idea. **Ink** is the scan field (hero, store HUD, 3D stages). **Bone** is the document (hardware page, ledgers, tables). Switching planes is the only "section change" device; there are no gradients, glows, glass or shadows.

| token | value | use |
|---|---|---|
| ink | #0c0e0d | scan field, text on bone |
| ink-1 / ink-2 | #141715 / #1d211e | raised surfaces on ink |
| bone | #e9e6dc | page |
| bone-1 / bone-2 | #f3f1ea / #dedbcf | raised, sunken rows |
| verified | #1c6b47 on bone, #6bdc9f on ink | passed checks, VERIFIED |
| refused | #a93b13 on bone, #ff8a5c on ink | refusals, stale, still-wrong points |
| rules | ink or bone at 14 to 16% | hairlines |

Contrast: body text is at least 4.5:1 on both planes, small labels are never below 11px, and state is never colour alone (words and glyphs always accompany it).

## Type

Four voices, no more.
- **Newsreader** (variable, optical size and weight axes) for claims: headlines, section titles, giant numerals. Light weight at display sizes with tight tracking. Italic is reserved for one word in the hero ("right") and the alternating words in the refusals marquee; headings elsewhere are roman.
- **IBM Plex Sans** (variable) for interface and reading text.
- **IBM Plex Mono** for readings, ids and plate numbers: ST-01, T01, B3, R5. Always small, always uppercase, always tabular. It is the texture, as the Japanese microtype is on Teenage Engineering's pages.
- Tabular lining figures for every number.

Scale is deliberately steep: display about 9.5rem against 0.75rem mono labels, so the page has a real top and a real bottom. Headlines use `text-wrap: balance`, body uses `pretty`. Optical sizing is on.

## Composition

A 12-column grid with hairline column guides visible only on the hero. Asymmetry: big type anchors bottom-left, the object sits right of centre. Every section starts with a mono label like a plate in a spec book. Numbering is never reused: checks are C1 to C3, refusal rules R1 to R8, routes A and B, figures FIG. 01 to 03. Ledger rows replace cards: a title, a sentence, an arrow, separated by rules. Square corners. Whitespace is spent on the headline and the numerals, not distributed evenly.

The Store HUD and the Hardware page use the same parts: the same rule weights, the same mono labels, the same buttons, the same ledger tables, the same state colours. HUD panels are ink instruments with bone text; the Hardware page is a bone spec sheet with an ink instrument stage.

## Motion

Motion explains state. It is never ornament.
1. Scroll is the clock for the hero: one scroll-linked value drives the cloud, the check list and the counters.
2. The primary calls to action pull toward the pointer (magnetic).
3. Readouts decode when they change (scramble), because a number that changes should be noticed.
4. Everything else is a 150 to 250ms colour or underline change.
All of it stops under `prefers-reduced-motion`: the cloud renders once in its three states without interpolation, scramble and magnetic are off, the marquee is a static list.

## Signature moments

1. **The audit scroll.** A pinned three-step sequence. The case stays, the copy changes, 1,196 orange points return to 12. The deck's three-checks diagram becomes a live instrument.
2. **The inspection lens.** Pointer over the cloud pulls nearby misplaced points home. It teaches the product's idea without a caption.

## References studied, and what is borrowed

- **Teenage Engineering** (teenage.engineering). Hierarchy by size alone; tiny technical labels as texture; strict two-tone; product treated as an object. Borrowed: the steep scale, the mono microtype, zero decoration.
- **Stripe Press** (press.stripe.com). Chapter planes with matched ink, hairline rules, ledger rows instead of buttons, a tick-mark rail as navigation and progress, an object that stays beside changing text. Borrowed: ledger rows for routes, the progress rail on the sequence, the serif voice, the plane change as the section device.
- **Linear** (linear.app, "A calmer interface for a product in motion"). "Don't compete for attention you haven't earned": chrome recedes, the product is the hero, one accent. Borrowed: dimmed navigation, the Store HUD recedes behind the 3D store, no stack of hero buttons.
- **Apple product pages.** Pinned sections with a scrubbed timeline while the object stays and the words change. Borrowed: the structure of the audit scroll, with CSS and one scroll value instead of image sequences.

## Component sources searched, and what was ported

This repo is vanilla JS with esbuild, not React, so nothing was installed. Source was read from the libraries' official repositories and docs, then rewritten as plain DOM, CSS and WebGL and adapted to this system.

| ported | from | where | how it changed |
|---|---|---|---|
| Marquee | Magic UI `registry/magicui/marquee.tsx` | the eight refusals | CSS only, duplicated track, pause on hover, edge mask, static list under reduced motion; content is the deck's own refusal rules in serif italic |
| Magnetic | Motion Primitives `components/core/magnetic.tsx` | hero and route buttons | the same range and intensity model with a small critically damped spring instead of motion's `useSpring`; fine pointers only |
| Text Scramble | Motion Primitives `text-scramble.tsx`, with the reveal order idea from React Bits `ScrambledText` | readouts, counters, VERIFIED | left-to-right lock-in, mono glyph set, resolves to the real text so screen readers always read it |
| Sticky Scroll Reveal | Aceternity `sticky-scroll-reveal`, with Magic UI `number-ticker` for the counters | the audit scroll | no background colour swaps; one scroll value drives steps, rail, counters and the WebGL state |

Also searched and not used because they did not serve the thesis: Aceternity spotlight and text-reveal card, Magic UI animated beam, Fancy Components scramble-hover, Animata ticker (the number ticker above covers it), Eldora and Componentry effects (glow and gradient heavy).

## Imagery

Image generation was unavailable (the organization is out of image credits), so the site uses **authentic captures of the product's own 3D store and CAD cart**, in greyscale and shown as partial-bleed plates on the route rows. They are real renders of what the product shows, not stand-ins for things that do not exist. Every plate has a caption. With the images removed the rows still work as typography.

## Honesty

Simulated, proposed and not-built are said in plain sentences, as before: under the hero, under the numerals ("Simulated: 4,000 trials, assumed fault rates. Not store data."), in the hardware footer, in the store scope lines. Product state names (VERIFIED, PLACED, STALE) are unchanged.

## What changed after review

Three inspection loops (screenshot, critique, edit, rebuild, reshoot) at 390, 768, 1024 and 1440 wide, then one independent critic that saw ten screenshots and this document.

Loops one and two, by me: halo size and mobile slot height on the hero, the 600 to 860px layout, the hardware intro grid, and padding in the Store chat. Targets under 44px were raised (brand link, explode slider).

The critic's findings I applied:
- The Store HUD read as a chatbot over a game. The avatar orb is now a one-line mono status ("StockTrace, READY") on desktop and hidden on phones; the purple/blue orb palette is gone; the Send and Play buttons are bone, not green; green stays on verified states only; HUD insets align to the page gutter; "Walmart simulation" became "Big-box store simulation" (trademark and credibility).
- On phones the Store chat starts collapsed to a bone "Ask StockTrace" bar so the scene is usable.
- One italic word per heading was the clearest template tell. Removed except as noted under Type.
- Numbering collisions fixed (see Composition).
- Orange points no longer run over the nav or the meta line (both are solid ink bars), and the 150 ambient dust specks are deleted: every point on the page is now one of the 4,000 restocks.
- The final 12 false closes render at about three times the size so the last claim is visible; the result frame's numerals share one label column; the "price" line (1.4% of good restocks are held open) is promoted to serif.
- Honesty: counters now read "False closes" and "Not falsely closed" (not "closed correctly"); between the two simulated results the counters show a dash and a caption says only the first and last counts are simulation results; check 3 now says a person confirms the shelf photo.
- Colour discipline: the wordmark square follows the text colour, route images are plain greyscale with an ink wash, the parts swatches are a grey ramp, and the hardware viewer background is flat ink.
- Keyboard: the hero and result calls to action and the check rail are inert while invisible.

The critic's findings I did not apply, and why:
- A live three-row QR / weight / shelf ledger above the Store chat. It needs new state wiring in the assistant and mission code, which was out of scope for a visual pass.
- Replacing the native selects on Store and Hardware with custom listboxes. Native selects are the safer accessible control.
- Turning the hardware action buttons into text links, and a "Run one restock" first-action button.
- The 3D cart's mint and blue tubs come from the GLB's own materials, not from CSS.
- The inspection lens still has no touch fallback. On touch devices the hint is hidden.
