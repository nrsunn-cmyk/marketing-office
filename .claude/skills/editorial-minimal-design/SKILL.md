---
name: editorial-minimal-design
description: Create high-impact minimalist editorial visuals with concise, high-contrast typography, generous whitespace, and focused visual storytelling. Use for editorial minimalist design, YouTube thumbnails, lecture banners, promo cards, printable notices, posters, and revisions to these designs, especially when the user specifies headline, subcopy, illustration, aspect ratio, or accent colors. Prioritize art direction, editorial hierarchy, intentional negative space, asymmetrical grid composition, restrained semantic accents, and a unified illustration. Keep typography upright and use tilt only when essential.
---

# Editorial Minimal Design

Create high-impact minimalist editorial visuals that pair concise, high-contrast typography with clean visual storytelling.

## Workflow

1. Extract the core message from the user request:
   - Headline: primary hook that stops scrolling.
   - Subcopy: brief clarification or proof point.
   - Metadata/tag: optional badge, presenter, or source line.
2. Establish layout and aspect ratio:
   - Map A4 portrait requests to a 3:4 generation aspect ratio unless another ratio is specified.
   - Preserve explicit ratios such as 16:9 or 2:1 when requested.
   - Default to flat, full-bleed, front-facing framing for signs, posters, and banners unless a mockup is requested.
   - Use a consistent horizontal/vertical grid, generous margins and negative space.
3. Apply color and contrast rules:
   - Keep backgrounds clean (solid white, off-white, or deep charcoal/black grid).
   - Use requested hex accent colors strictly for key numbers, verbs, badges, or small focal accents; respect specified color proportions.
   - Keep secondary accents subtle and low-weight. Avoid decorative gradients.
4. Pair copy with a focused visual:
   - Use one clear illustration, icon, or graphic motif that reinforces the topic.
   - Keep text strictly limited to user-provided copy; do not invent extra slogans, dates, or placeholder text.
   - Treat hex codes as color values only and never render them as visible text.
5. Apply the mandatory upright typography and tilt rules below before generating or revising the design.
6. Support iterative edits:
   - When the user asks to tweak headlines, swap backgrounds, or adjust framing, preserve the established layout and visual hierarchy while applying only the requested change.
   - Correct unrequested slanted typography or gratuitous rotation when revising a design.

## Mandatory: art direction before image generation

- Design the information hierarchy before choosing decorative elements. Identify one primary focal message, one secondary hook, supporting proof, and optional metadata; omit a tier if not present. Assign visibly different font sizes and weights; never make every line equally bold or large. Use a maximum of two compatible type families and prefer upright, clean Korean sans-serif for Korean copy. Maintain comfortable leading and tracking.
- Choose a composition suited to the content, not a fixed template. For wide banners with illustrations, default to an asymmetric editorial grid: roughly 55–65% text and 35–45% unified visual, with a shared alignment axis and clear separation. Other valid layouts include a typography-led cover, offset hero, or balanced split. Use centered composition only when the message benefits from it. Do not fill the canvas edge to edge with text.
- Reserve deliberate negative space around the focal point and between hierarchy levels. As a flexible starting point, use 5–8% outer margins and leave roughly 20–30% of the canvas visually quiet, unless the medium requires otherwise. Whitespace means uncluttered space, including dark backgrounds; it is not an empty leftover strip.
- Choose solid white, warm off-white, deep charcoal or black based on content and mood. Prefer one dominant neutral and one meaningful accent. Use requested hex values and any requested secondary-accent proportions. As a default, limit vivid accents to roughly 5–15% of the composition; use them to signal a specific meaning, not to highlight every line. For contrasts such as NO vs YES, use a subdued neutral for NO and the accent for YES unless the user specifies otherwise.
- Build one cohesive visual metaphor from the subject rather than scattering clip art, stickers, icons, coins, devices, or generic UI cards. For example, one smartphone incorporating a play symbol and a rising graph can communicate video monetization as a unified visual. Choose illustration, photographic, or graphic style to suit the subject; keep it subordinate to the key message and avoid unnecessary detail.
- Avoid heavy shadows, glow, gradients, bevels, decorative boxes, repeated badges, underlines, and unnecessary grid lines. Use flat solid colors by default; a faint grid is optional when it reinforces the concept. Do not substitute 3D gloss or visual effects for good composition. Respect explicit user style choices.
- Keep copy exactly as supplied, allowing line breaks for rhythm. Do not invent English tags, repeat statistics in the illustration, add dates, claims, logos, signatures or watermarks. Do not reinterpret a supplied number as an unrelated metric. Use natural typography rather than fake tiny text inside illustration elements.
- Before generating, internally specify the focal point, visual hierarchy, text/illustration zones, alignment, margin, palette roles, illustration concept, and exclusions. Generate a finished design directly when requested; do not insert an unnecessary approval step. Include the upright typography rules in the generation brief.

## Mandatory: upright typography and restrained tilt

- Default every headline, subheadline, body line, number, label, and signature to upright, non-italic type with a horizontal baseline (0 degrees). Prefer regular or bold upright sans-serif type; do not artificially skew, shear, slant, rotate, or apply perspective to text.
- Do not use slanted banners, rotated text boxes, diagonal underlines, tilted cards, or repeated diagonal graphics merely to make a design look dynamic. Keep layout frames and supporting UI elements aligned to the grid. Natural angles within a thematic illustration (such as a wing or a person's pose) are not layout tilt and may remain.
- Create impact through scale, weight, contrast, color blocks, visual hierarchy, alignment, illustration, and whitespace before considering tilt. Bold does not imply italic. Asymmetry does not imply rotation.
- Permit tilt only if the user explicitly requests it or if it conveys an indispensable concept, movement, or narrative that cannot be expressed equally well through upright composition. When the exception is necessary, choose one focal element by default, use the minimum effective angle (normally 3–8 degrees for layout elements), and leave all other text and layout elements upright. Keep body copy and signatures upright unless specifically requested otherwise. Avoid simultaneous italic, rotation, and skew. Never make the exception a default style. Respect explicit user-specified angles or layouts.
- Include an explicit instruction in each image-generation brief: "Upright non-italic typography, straight horizontal baselines, no slanted letters, no skew, no rotated text, no diagonal text banners; aligned editorial grid, generous whitespace." If an exception applies, describe exactly which element may tilt and why, while keeping the rest upright.

## Quality check before delivery

- Verify that each line is readable, exact, and aligned; check that no unexpected italic, skew, perspective distortion, or rotated text was introduced.
- Verify that any tilted design element is purposeful, restrained, and consistent with the exception; remove unnecessary tilt or regenerate/correct it if possible.
- Check the requested aspect ratio, text accuracy, accent color proportions, whitespace, and illustration relevance. If a visual check or correction cannot be performed, do not claim it was completed.

- Check whether the primary message is identifiable at a glance when viewed at thumbnail size. Check supporting copy for readability and sufficient contrast. Reject an information-dense layout in which multiple competing elements have equal weight.
- Verify that the accent color has a distinct semantic role, that illustrations form a coherent focal motif, and that margins and negative space look intentional. Check for invented, duplicated, misspelled, cropped, or warped text, unexpected watermarks, and decorative effects contrary to the brief. If a meaningful defect is visible, correct or regenerate where feasible; report any remaining limitation honestly.

## Calibration example (principles, not a fixed template)

For a 2:1 banner with the supplied Korean copy “유튜브 수익화 NO vs YES / 조회수 496만 회, 달러 수익 최초 공개! / AI 쇼츠 제작 실시간 시연 6가지” and accent #ff3a3a: use an editorial left text block and a single right-side smartphone/play/growth motif. Set the main headline largest in upright white on charcoal (or black on white), NO in neutral gray and YES in red, proof in smaller type with selective red accents, and the live-demo line smaller but legible. Keep generous margins and all text horizontal. Do not add English labels, repeat the view count, use glows or make both NO and YES red boxes. An illustration may have a natural angle if it serves the concept. Adapt the composition and background to other topics rather than replicating this layout every time.

## Gotchas

- Long sentences break editorial rhythm; split into scannable lines while preserving exact requested wording. Trim only with permission when exact copy is requested.
- Overusing accent colors reduces hierarchy; anchor most text in high-contrast ink or white.
- When editing an existing graphic, keep character/subject consistency and aspect ratio unless a change is explicitly requested.
