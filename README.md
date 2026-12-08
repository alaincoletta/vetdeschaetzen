# Vet De Schaetzen

Single-page site for an equine orthopaedic veterinarian specialising in pre-purchase
examinations. Vite + React + TypeScript, with a three.js hero.

The banner is a horse at the gallop. Move the pointer over it and the cursor becomes a
hand-held X-ray plate: wherever the plate overlaps the horse, it shows the skeleton
underneath, moving with the animal. Click to hold an exposure for a moment.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build in dist/
npm run lint
```

## How the hero works

**The horse** is `public/models/Horse.glb` from the three.js examples: 15 morph-target
keyframes, no rig. It gallops on the spot while the sand, the rail and the treeline slide
past at the speed its hooves imply (`src/hero/world.ts`, `src/hero/dust.ts`).

**The skeleton** cannot come from the model, so it is recovered from the skin
(`tools/landmarks/`): limb joints are the centroids of the edge rings that encircle each
limb, trunk points are anatomical positions carried along by a rigid fit of the nearby
skin. `npm run landmarks` writes those per-keyframe positions to
`src/hero/landmarks.json`. At runtime `src/hero/skeleton.ts` interpolates them exactly as
the morph targets do and re-seats ~90 procedurally modelled bones (`src/hero/bones.ts`)
every frame — shoulder, stifle and the whole vertebral column are solved, not keyframed.

**The radiograph** (`src/hero/xray.ts`) is physically motivated. Skin and bones are drawn
into a half-float target with additive blending, back faces adding their depth and front
faces subtracting it, so each pixel holds the *thickness* of tissue and of bone along its
line of sight. The plate develops that with Beer–Lambert attenuation. Marrow cavities,
sinuses and the obturator foramen are real geometry, which is why long bones show a
cortex and the skull reads as a shell.

**The plate** is a DOM frame (`src/components/Hero.tsx`) moved by the engine
(`src/hero/engine.ts`); only the image inside it is WebGL. It rests over the forelimbs
until the pointer picks it up, trails the hand with a little weight, names the region it
is centred on, and returns to its dock over the text and navigation.

Behaviour worth knowing:

- `prefers-reduced-motion` freezes the gallop; the plate still follows the pointer.
- Rendering pauses when the hero is off screen or the tab is hidden.
- three.js is loaded lazily after the copy has painted; without WebGL 2 the hero falls
  back to a still gradient.
- Touch: drag across the horse; the plate floats above the fingertip.

## Checks

Both need a running dev server on port 5199 (`npm run dev -- --port 5199`) and
Playwright's Chromium (`npx playwright install chromium`).

```sh
npm run check:hero    # plate docks, follows, holds an exposure, returns; no console noise
npm run check:bones   # how much of each bone ever leaves the horse's silhouette
```

`tools/shot.mjs` takes a screenshot of any URL. In dev, `window.__hero.debug` pins the
stride (`phase: 0..1`) or the plate (`plate: { x, y, width, height }`).

## Before this goes live

- **Copy and contact details are placeholders.** The text was written for this draft and
  has not been reviewed by the practice. Fill in `src/site.ts` (phone, e-mail, area).
- **Horse model licence.** The model is by mirada, made for *3 Dreams of Black* (ro.me),
  and ships with the three.js examples. Its terms for commercial use are not stated
  alongside the file; confirm them, or commission a replacement, before using it on a
  business site. Any closed mesh with the same vertex order works; a different mesh needs
  new ring definitions in `tools/landmarks/rings.mjs`.
- The skeleton is anatomically organised (C7 T18 L6 S5, carpal and tarsal rows,
  sesamoids, navicular…) but proportioned to fit a stylised low-poly horse. It is an
  illustration, not a reference radiograph.
