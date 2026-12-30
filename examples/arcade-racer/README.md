# Sunset Apex — Retro Arcade GP

A retro arcade racing game with a modern WebGL rendering pipeline: bright,
colorful, stylized-cartoon art (think clean early-90s 3D) rendered with
cascaded shadows, volumetric light, raymarched clouds, live reflections and a
custom post chain. Eight cars, three laps, a coastal circuit with a beach
straight, a dune hairpin, a lagoon ford and a mountain tunnel.

Built on skills installed into this repo under `.agents/skills/` — chiefly
**racing-game-graphics** (AugmentClaude), whose `race.js` engine is vendored
in `src/vendor/race.js` and extended in `src/engine.js` — plus
`game-feel`, `camera-systems`, `audio-design`, `physics-tuning`,
`input-systems`, `game-ui-ux`, `performance-optimization` and others from
the awesome-gamedev-agent-skills pack.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
```

Requires WebGL2. Audio starts after the first key press / click (browser
autoplay rules).

## Controls

| Keys | Action |
|---|---|
| `W A S D` / arrows | drive |
| `Space` | drift (hold through corners to score & refill nitro) |
| `Shift` | nitro boost |
| `C` | camera: chase → low → hood |
| `P` | photo mode (drag orbit, wheel zoom, `WASD`/`QE` fly) |
| `R` | reset car onto the road |
| `Esc` | pause · `M` mute · `Enter` start from title |

Touch controls appear on coarse-pointer devices.

Modes: **Race** (8 cars, 3 laps, rubber-banded AI), **Time Trial** (solo laps
against your stored best), **Photo Mode** (free camera, diaphragm DOF,
progressive accumulation, PNG capture), and a full **Settings** screen with
graphics presets, five times of day, per-technique toggles and image sliders.

## How each requested effect is implemented

| Effect | Implementation |
|---|---|
| Procedural modeling | `race.js` engine: spline track, heightfield land, houses, trees, `Parts` box/tube modelling — all in real metres, zero assets |
| Displacement | GPU vertex waves in the water shader; terrain heightfield displaced by an analytic height function |
| GPU instancing | `copies()` — one `InstancedMesh` per system (kerbs, barriers, trees, palms, rocks, cones) |
| PBR materials | `MeshStandardMaterial`/`MeshPhysicalMaterial` + procedural noise maps (grain, erosion bump) |
| Cascaded shadow mapping | three r186+ `SunLight`/`SunLightShadow` — two cascades; the air pass also samples both cascade depth maps |
| Image-based lighting | PMREM generated from the procedural sky, regenerated live when the time of day changes; plus a live cube-camera reflection feed |
| Volumetric lighting | Raymarched air pass: god rays accumulated along view rays, tested against the cascade shadow maps |
| Raymarching | Air pass marched through the 3D-texture smoke volume; clouds raymarched in the sky dome |
| Per-object motion blur | Velocity pass on layer 9 with an override material; slow pixels never sample fast ones, so the hero car stays sharp |
| Color grading | Custom final pass: exposure, lift/gamma/gain, saturation, vibrance, split-toning, speed streaks, chromatic aberration, vignette, film grain |
| Ambient occlusion | Custom half-res SSAO (depth-reconstructed normals, spiral kernel) composited into the engine chain |
| Clearcoat | `MeshPhysicalMaterial` clearcoat + metalflake-style paint on every car |
| Adaptive tessellation | *Approximation:* geometry density is budgeted per system (instanced detail near the road, coarse far-field terrain); no runtime tessellation control in WebGL2 |
| Virtualized geometry | *Approximation:* merged single-draw geometry + instancing instead of true virtual geometry/Meshlets (not available in WebGL2) |
| Diaphragm depth of field | Polygonal bokeh gather with adjustable focus distance, f-stop and aperture blade count |
| Path tracing | *Approximation:* photo-mode progressive accumulation — jittered frames averaged over time for soft shadows/bokeh; not a path tracer |
| Parallax occlusion mapping | Road/asphalt material with depth-based parallax |
| Leaf translucency | Custom leaf shader scattering sun through the canopy |
| Ripple simulation | Animated ripple wakes where wheels cross the lagoon ford |
| Volumetric smoke | 3D-texture volume, raymarched in the air pass — one puff per rear wheel while sliding |
| Heat haze distortion | Flame-anchored refraction in the blend pass |
| Erosion noise | FBM value-noise driving material grain/bump and the displaced rock geometry |
| Wave shader | Animated water surface with normal perturbation and fresnel |
| Atmospheric scattering | Rayleigh-style gradient + Mie sun glow in the sky dome shader |
| Volumetric clouds | Raymarched FBM cloud layer with beer-law self-shadowing and powder lighting |

Every technique above can be toggled live in **Settings** (`on.*` switches in
`src/engine.js`) for before/after comparison.

## Layout

```
index.html          shell: loading/title/HUD/pause/results/settings/photo UI
src/main.js         game shell: state machine, input, cameras, HUD, minimap, settings, photo mode
src/engine.js       race.js engine + Apex extensions (sky/clouds, SSAO, DOF, grade, accumulation)
src/vendor/race.js  pristine copy of the skill engine (reference)
src/world.js        circuit, lagoon ford, tunnel arches, town, palms, rocks, gantry
src/cars.js         clear-coat cars, arcade interiors physics, AI rivals, collisions
src/audio.js        procedural WebAudio: engine, skid, nitro, synthwave loop, SFX
```

`src/vendor/race.js` is byte-identical to the `race.js` block embedded in
`.agents/skills/racing-game-graphics/SKILL.md`; `src/engine.js` is the
working copy: the skill engine plus the marked `APEX extension` sections
(atmospheric-scattering + raymarched-cloud sky with live IBL regeneration,
screen-space AO, diaphragm DOF, color grade, progressive accumulation).

## Notes

- Graphics presets: **Ultra / Balanced / Swift** trade pixel ratio, shadow
  resolution and cloud march steps.
- Times of day: Golden Hour, Midday, Sunset, Dawn, Night GP (headlights on).
- The tunnel section (mountain pass) darkens the environment so the god rays
  read through the arch gaps.
- Best lap and chosen paint persist in `localStorage`.
