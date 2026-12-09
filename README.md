# Vet De Schaetzen

Single-page site for an equine orthopaedic veterinarian specialising in pre-purchase
examinations. Vite + React + TypeScript, with a three.js hero.

The banner is a black horse working through a loop of three disciplines: it passages beside
a dressage arena, strikes off and jumps a show-jumping oxer, gallops on into water and
jumps a cross-country fence standing in it, then comes back to the passage. Move the
pointer over it and the cursor becomes a hand-held X-ray plate: wherever the plate
overlaps the horse, it shows the skeleton underneath, moving with the animal. Click to
hold an exposure for a moment.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build in dist/
npm run lint
```

## How the hero works

**The horse** starts as `public/models/Horse.glb` from the three.js examples: a faceted
494-vertex mesh that can only gallop (15 morph-target keyframes, no rig).
`src/hero/horse.ts` welds it and refines it with interpolating Loop subdivision (one
sparse operator applied to every keyframe, so the smooth horse moves exactly as the cage
does, at the same volume), paints the coat (black, or bay with black points) and shades
it as short hair under image-based light baked from the scene's own sky.
`src/hero/mane.ts` adds the mane the model never had, fitted to the neck by ray casting;
the eyes ride the skull. Keyframes are blended with a Catmull–Rom cubic rather than
linearly, which removes the stutter of a short cycle.

**The movements** are authored in `tools/gait/author.mjs` out of the gallop itself, since a
gallop already contains every limb position they need: each leg planted under the body,
lifted and flexed, folded tight, trailing, reaching. A trunk is chosen; each leg is
transplanted from the keyframes that hold the wanted poses, carried by the rigid motion of
the part of the trunk it hangs from; between any two such poses it is interpolated joint
by joint so bones keep their length; the right legs can borrow the left legs' motion,
mirrored, because a gallop is not symmetrical.

- *Passage*: diagonal pairs alternating, travelling. Each planted hoof moves back under the
  body at exactly the speed the arena slides past, the raised legs are held high for a beat
  before reaching forward, and the body sinks into each landing and springs off it.
- *Jump*: the hind legs plant under the body and extend to full length behind the hips while
  the forehand rises to about 40° and the forelegs fold up tight; in flight the hind legs
  flex up behind and are then thrown out backwards to clear the rail; the forelegs unfold
  and reach straight for the ground; the hind legs swing under and land close to where the
  forelegs did. The body is placed by its feet: over the planted hind hooves at take-off,
  over the fore hooves at landing, on a ballistic arc in between.
- *Piaffe* (on the spot) is authored too, but is not in the loop.

`npm run landmarks` writes the clips to `public/models/poses.bin` and indexes them in
`src/hero/clips.json`. **The loop** itself is `src/hero/performance.ts`: which clip plays
when, how one hands over to the next, how fast the ground passes, and from that where the
fences stand along the lap. `src/hero/course.ts` builds what the horse meets: arena boards,
the oxer (grey stone pillars with gilded lions, after the Rolex Grand Prix in Geneva), the
pond and the flagged log fence. The camera follows the horse up over its fences.

**The skeleton** cannot come from the model, so it is recovered from the skin
(`tools/landmarks/`): limb joints are the centroids of the edge rings that encircle each
limb, trunk points are anatomical positions carried along by a rigid fit of the nearby
skin, for every keyframe of every clip. `npm run landmarks` writes those per-keyframe
positions to `src/hero/landmarks.json` (and the coat masks to `src/hero/coat.json`). At runtime
`src/hero/skeleton.ts` blends them by the same keyframe weights as the skin and re-seats ~90 procedurally modelled bones (`src/hero/bones.ts`)
every frame — shoulder, stifle and the whole vertebral column are solved, not keyframed.

**The radiograph** (`src/hero/xray.ts`) is physically motivated. Skin and bones are drawn
into a half-float target with additive blending, back faces adding their depth and front
faces subtracting it, so each pixel holds the *thickness* of tissue and of bone along its
line of sight. The plate develops that with Beer–Lambert attenuation into the neutral
greys of a clinical radiograph. Marrow cavities,
sinuses and the obturator foramen are real geometry, which is why long bones show a
cortex and the skull reads as a shell.

**The plate** is a DOM frame (`src/components/Hero.tsx`) moved by the engine
(`src/hero/engine.ts`); only the image inside it is WebGL. It rests over the forelimbs
until the pointer picks it up, trails the hand with a little weight, names the region it
is centred on, and returns to its dock over the text and navigation.

Behaviour worth knowing:

- `prefers-reduced-motion` freezes the horse; the plate still follows the pointer.
- Rendering pauses when the hero is off screen or the tab is hidden.
- three.js is loaded lazily after the copy has painted; without WebGL 2 the hero falls
  back to a still gradient.
- Touch: drag across the horse; the plate floats above the fingertip.

## Checks

Both need a running dev server and Playwright's Chromium (`npx playwright install
chromium`). They look on port 5199 (`npm run dev -- --port 5199`); set `URL=` to point
them elsewhere.

```sh
npm run check:hero    # plate docks, follows, holds an exposure, returns; no console noise
npm run check:bones   # how much of each bone ever leaves the horse's silhouette
```

`tools/shot.mjs` takes a screenshot of any URL. In dev, `window.__hero.debug` pins the
moment (`time` in seconds, or `phase: 0..1` of the loop) or the plate
(`plate: { x, y, width, height }`).

## Marketing kit

`marketing/` holds a fact sheet, her speaking record, a copy deck (EN, NL, FR), an A4
one-pager and social images. The images are photographs of the live hero:
`npm run marketing` retakes them (and reprints the PDF) against a running dev server. See
`marketing/README.md`.

## Before this goes live

- **Read `marketing/fact-sheet.md`.** What the page says about Dr. de Schaetzen
  (`src/content.ts`) comes from public sources and from the family; the fact sheet lists
  each claim, its source and the handful still to confirm. The description of the
  examination itself is a draft she has not reviewed.
- **Contact details are empty.** Fill in `src/site.ts` (phone, e-mail, area); until then
  the page says they are coming.
- **Horse model licence.** The model is by mirada, made for *3 Dreams of Black* (ro.me),
  and ships with the three.js examples. Its terms for commercial use are not stated
  alongside the file; confirm them, or commission a replacement, before using it on a
  business site. Any closed mesh with the same vertex order works; a different mesh needs
  new ring definitions in `tools/landmarks/rings.mjs`.
- The skeleton is anatomically organised (C7 T18 L6 S5, carpal and tarsal rows,
  sesamoids, navicular…) but its bones are modelled procedurally and proportioned to fit
  this horse. It is an illustration, not a reference radiograph.
