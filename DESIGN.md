# Design direction

**Thesis.** StockTrace is a proof layer, so the site looks like the team's pitch deck: a cream page of flat blocks and ruled lines, one near-black ink for the dark slides, and two colors that always mean something. Deep green is what is verified. Burnt orange is what is refused, stale or only a label. The hero is an ink slide with the original particle case on it. Store operations and Hardware are paper pages with the live 3D inside them.

**What came from the deck.** The cream stock (`--paper`), the near-black of slides 6 and 10 (`--ink`), the green of the VERIFIED block (`--green`), the orange of the 16% and of the "mismatch" block (`--orange`) and the peach used on dark slides (`--peach`). Heavy wide headlines and giant numerals (slides 2, 9, 16). The three-checks diagram of slide 3, reused in the hero: three ruled lines ending in dots on one bar, an arrow, a green VERIFIED block. The dot-on-a-rule flow of slide 4, reused as the signal path in Hardware. The zebra tables of slides 15 and 17, reused for the parts list, event logs and inventory tables. The small monospaced orange eyebrow of slide 12B.

**Routes.** Three, and nothing else: the hero (`/`), Store operations (`#store`) and Hardware (`#hardware`). Any other hash shows the hero. The restock proof (the 3D run behind the "run the pitch restock" request) is not a route. It is a sheet that opens inside Store operations and closes back to it.

**Type.** Archivo (variable, width and weight axes) at weight 900 and width 118 to 125 for headlines and numbers. Atkinson Hyperlegible Next for text. The platform monospace for eyebrows, clocks, ids and readouts. Archivo and Atkinson are OFL and self-hosted from the build, so the site works offline. Body text is 16px or more, small labels are never under 11px, and body text has at least 4.5:1 contrast.

**Shape and space.** Square corners, 2px ink rules, flat fills. There are no gradients, shadows, glows, glass or pills. A 4px base unit and a spacing scale of 4, 8, 12, 16, 24, 32, 48 and 72px (`--s1` to `--s8`). Panels are boxes with a 2px ink border. Lists that read better as tables are zebra tables.

**Honesty.** What is simulated, proposed or only a concept is said in ordinary sentences: a note under the hero, the label under the case, a footer line on Hardware, the scope lines inside Store operations. Product state names such as VERIFIED, PLACED and STALE stay as they are.

**Motion.** The hero's particle case (unchanged geometry, spin, bob and pointer parallax, tinted warm to sit on the ink), nav underlines, and the states that carry meaning inside the views. Everything stops under `prefers-reduced-motion`. The particle stage fits itself to the free area between the header and the copy, so no text ever covers it at any size.

**Signature moments.** (1) The hero: the case on ink between "Scan" and "Verify", with the three-checks gate under it. (2) The assistant orb, an ink disc on a paper tag, as on the dark slides. (3) The exploded cart on its ink stage.

**Files.** `web/site/` holds the page (`index.html`), the router (`main.js`), the hero stage and the shared tokens and hero styles (`site.css`). `web/store/style.css`, `web/store/proof.css` and `web/hardware/style.css` restyle their views from the same tokens.

**Checked at** 390, 768, 1024 and 1440px (and 1920, 1366, 1280x600, 375x667 and 740x360 for the hero): no horizontal overflow, touch targets of 44px or more, WCAG AA contrast.
