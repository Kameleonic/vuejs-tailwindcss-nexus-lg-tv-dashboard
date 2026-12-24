# 0012 · Layered wallpaper motion

Implemented locally on 2026-12-16. Device validation is pending.

## Context

The supplied wallpapers are flat images. Moving a transparent highlight over the painted Synthwave road leaves stationary lines visible. Drawing every wallpaper through the half-resolution effects canvas would soften fine detail.

## Decision

Reuse the original image as the sky plate and clip two additional copies to the skyline and foreground paths in artwork coordinates. Use the existing 30 Hz animation clock for camera movement, depth offsets and particles. A small overscan margin covers the edges during travel. Keep displacements shallow because the artwork contains no scenery behind the cutouts.

Synthwave replaces its painted disc and road with cached gradients, rails and reflective texture. The canvas redraws the travelling stripes and perspective rows each frame. The original artwork remains the fallback when animated backgrounds are disabled.

### Solar Flare drive · 2026-12-17

Driving needs terrain behind the original vehicle. Load a clean sky and canyon on demand and share cached cutouts across views. Scroll the ridge and four road strips at different rates. Use integrated road distance to index 96 wheel poses and drive suspension movement independently of the axles. Keep the original wallpaper available during decoding or on failure.

All six cameras reserve 4.5% overscan for shallow horizontal and vertical travel. Scale travel down on cards and limit Synthwave depth to keep the grid aligned.

### Moving subjects and lake surfaces · 2026-12-17

Use one clock per visible scene for the background, moving subjects and light effects. Neon Horizon and Tokyo Midnight share a transparent transport sheet. Arctic Pulse builds four ice sprites from a single isolated shelf. Synthwave uses the projected grid position to light the coupe as rows pass underneath. Obsidian projects and shades a small satellite mesh with articulated panels.

For water, sample 32 shallow strips from the decoded wallpaper. Shoreline masks keep refraction inside the lake, with additional holes for the large Arctic ice formations. Compose the passing subjects above that surface. Studio’s miniature Home view now uses the same component. Shallow headers focus on the subject while retaining a common crop for art and animation.

### Synthwave 24-second layered loop · 2026-12-20

Synthwave now loads a clean sky plate (`synth-sky.png`), two seamless horizontal mountain ridge bands (`synth-ridges.png`), and four isolated roadside palm variants (`synth-palms.png`) on demand alongside `cruiser.png`, keeping `synthwave.png` as the static/decode-failure fallback. All animated elements—star twinkle, deterministic shooting star, horizon pulse, 14-stripe sun rollover, far/near ridge scroll (836 px and 1672 px per cycle), 24-row perspective grid, 2-cycle roadside palms with shadows and wet reflections, coupe suspension, and camera overscan offsets—are locked to integer harmonics of the 24-second master cycle (720 unique frames at 30 fps) so positions and velocities match across the seam.

## Consequences

The three additional PNGs for these subjects add 5.29 MB to the package. Load them on demand and share them across views. The satellite adds CPU work and the extra Studio preview adds another active surface. Offscreen and covered views still use the existing pause logic.

The two new PNGs add 4.21 MB to the package. The canyon repeats roughly every 175 seconds at cruising speed. Nearer textures repeat more frequently. The moving vehicle shares the reduced-resolution effects canvas, trading fine detail for lower redraw cost.

The additional compositing layers can cost GPU memory. Desktop JavaScript timings alone cannot establish sustained TV performance. New artwork requires matching path coordinates and a crop check in each view.
