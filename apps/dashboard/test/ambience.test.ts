import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { appearanceThemes } from '../src/data/appearance.ts';
import { coverTransform, isSceneId, sceneIds, scenes, seededRandom } from '../src/ambience/scenes.ts';
import { planes } from '../src/ambience/planes.ts';
import { drawSynthscape } from '../src/ambience/synthscape.ts';
import { SYNTHWAVE_CYCLE, drawPalms, palmPose } from '../src/ambience/palms.ts';
import { drivePose, planeMotion } from '../src/ambience/motion.ts';
import { drawWheels } from '../src/ambience/wheels.ts';
import { createRoad } from '../src/ambience/road.ts';
import { drawFerry, drawAirship, loadTransit } from '../src/ambience/transit.ts';
import { drawFjord, drawSatellite, loadIce } from '../src/ambience/polar.ts';
import { drawCruiser, loadCruiser } from '../src/ambience/cruiser.ts';
import { drawRipples } from '../src/ambience/ripples.ts';

function recordingContext(record: (command: string, values: unknown[]) => void) {
  const gradient = { addColorStop: (...values: unknown[]) => record('addColorStop', values) };
  return new Proxy({}, {
    get(_target, key) {
      const command = String(key);
      return (...values: unknown[]) => {
        record(command, values);
        if (command.endsWith('Gradient')) return gradient;
      };
    },
    set(_target, key, value) {
      record(String(key), [value]);
      return true;
    },
  }) as CanvasRenderingContext2D;
}

function checkFinite(command: string, values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), `${command} received ${value}`);
  }
}

function installSpriteCanvas(test: TestContext, context: CanvasRenderingContext2D) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => context }) },
  });
  test.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
}

function sampleBeltGlint(id: 'neon-horizon' | 'obsidian', phase: number, time: number, visible = true) {
  const { image, create, draw } = scenes[id];
  const state = {
    ...(create(seededRandom(7), image.width, image.height) as object),
    stars: [], mist: [], glints: [], meteor: { start: Infinity },
    lanes: [[{ phase, offset: 0, size: 24, brightness: 0.5 }], []],
  };
  const positions: number[][] = [];
  const opacities: number[] = [];
  const clipPath: number[][] = [];
  let clipped = false;
  let inGlint = false;
  let beltDepth = 0;
  let beltFinished = false;
  const context = recordingContext((command, values) => {
    // The belt is the first saved drawing group once other seeded effects are disabled.
    if (beltFinished) return;
    if (command === 'save') beltDepth++;
    if (command === 'restore') {
      inGlint = false;
      beltFinished = --beltDepth === 0;
    }
    if (beltDepth === 0) return;
    if (command === 'translate') {
      positions.push(values as number[]);
      inGlint = true;
    }
    if (command === 'globalAlpha' && inGlint) opacities.push(values[0] as number);
    if (command === 'moveTo' || command === 'lineTo') clipPath.push(values as number[]);
    if (command === 'clip') clipped = true;
  });
  draw(context, { ...image, time, delta: 0 }, state as never);
  if (visible) assert.equal(positions.length, 1, `expected one visible ${id} glint at phase ${phase}, time ${time}`);
  return { position: positions[0], opacity: Math.max(0, ...opacities), clipPath, clipped };
}

describe('animated theme backgrounds', () => {
  it('has an animated scene with a Studio description for every wallpaper', () => {
    for (const theme of appearanceThemes) {
      assert.ok(isSceneId(theme.id), `${theme.id} has no scene`);
      assert.match(scenes[theme.id].label, /\w{6,}/);
    }
    assert.deepEqual([...sceneIds].sort(), appearanceThemes.map(({ id }) => id).sort());
    assert.equal(isSceneId('unknown'), false);
  });

  it('traces finite, ordered near and far silhouettes across every wallpaper', () => {
    assert.deepEqual(Object.keys(planes).sort(), [...sceneIds].sort());
    for (const id of sceneIds) {
      const { width, height } = scenes[id].image;
      const { skyline, foreground } = planes[id];
      for (const path of [skyline, foreground]) {
        assert.ok(path.length >= 3, `${id} needs a traced silhouette`);
        assert.equal(path[0][0], 0, `${id} silhouette starts at the left edge`);
        assert.equal(path.at(-1)?.[0], width, `${id} silhouette reaches the right edge`);
        path.forEach(([x, y], index) => {
          checkFinite(id, [x, y]);
          assert.ok(y >= 0 && y <= height, `${id} silhouette stays in artwork height`);
          if (index > 0) assert.ok(x > path[index - 1][0], `${id} silhouette is ordered left to right`);
        });
      }
      assert.notDeepEqual(skyline, foreground, `${id} needs distinct near and far silhouettes`);
    }
  });

  it('creates the same starting state for the same seed, and a different one for another seed', () => {
    for (const id of sceneIds) {
      const { image, create } = scenes[id];
      const first = JSON.stringify(create(seededRandom(7), image.width, image.height), (key, value) => typeof value === 'function' ? undefined : value);
      const again = JSON.stringify(create(seededRandom(7), image.width, image.height), (key, value) => typeof value === 'function' ? undefined : value);
      const other = JSON.stringify(create(seededRandom(8), image.width, image.height), (key, value) => typeof value === 'function' ? undefined : value);
      assert.equal(first, again, id);
      assert.notEqual(first, other, id);
    }
  });

  it('keeps generated values in range', () => {
    const random = seededRandom(123);
    for (let index = 0; index < 1000; index++) {
      const value = random();
      assert.ok(value >= 0 && value < 1);
    }
  });

  it('draws the passing craft and fjord deterministically with finite canvas commands', async (test) => {
    installSpriteCanvas(test, recordingContext(checkFinite));
    const originalImage = Object.getOwnPropertyDescriptor(globalThis, 'Image');
    Object.defineProperty(globalThis, 'Image', {
      configurable: true,
      value: class {
        complete = true;
        naturalWidth = 1752;
        naturalHeight = 897;
        async decode() {}
      },
    });
    await Promise.all([loadCruiser(), loadTransit(), loadIce()]);
    test.after(() => {
      if (originalImage) Object.defineProperty(globalThis, 'Image', originalImage);
      else Reflect.deleteProperty(globalThis, 'Image');
    });
    const effects = { drawFerry, drawAirship, drawFjord, drawSatellite, drawCruiser };
    for (const [name, draw] of Object.entries(effects)) {
      function sample(time: number) {
        const commands: unknown[][] = [];
        let stackDepth = 0;
        const context = recordingContext((command, values) => {
          checkFinite(command, values);
          assert.ok(!command.endsWith('Gradient'), `${name} created a gradient on the display canvas`);
          if (command === 'save') stackDepth++;
          if (command === 'restore') assert.ok(--stackDepth >= 0, `${name} restored without saving`);
          if (command === 'globalAlpha') {
            assert.ok(Number(values[0]) >= 0 && Number(values[0]) <= 1, `${name} set invalid opacity`);
          }
          commands.push([command, ...values]);
        });
        draw(context, time);
        assert.equal(stackDepth, 0, `${name} left canvas state on the stack`);
        return commands;
      }

      const frames = Array.from({ length: 135 }, (_, step) => sample(step * 2.25));
      assert.ok(frames.some((commands) => commands.some(([command]) =>
        command === 'drawImage' || command === 'fill' || command === 'fillRect' || command === 'stroke')),
        `${name} never issued a paint command`);
      assert.ok(frames.some((commands) => JSON.stringify(commands) !== JSON.stringify(frames[0])),
        `${name} did not animate`);
      for (const step of [0, 10, 36, 74, 132]) {
        assert.deepEqual(sample(step * 2.25), frames[step], `${name} produced a different frame at the same time`);
      }
    }
  });

  it('clips animated reflection strips to the four lake scenes', () => {
    for (const id of sceneIds) {
      const { width, height } = scenes[id].image;
      const source = { complete: true, naturalWidth: width, naturalHeight: height } as HTMLImageElement;
      function sample(time: number) {
        const strips: unknown[][] = [];
        const clips: unknown[][] = [];
        const context = recordingContext((command, values) => {
          checkFinite(command, values);
          if (command === 'clip') clips.push(values);
          if (command === 'drawImage') {
            assert.equal(values[0], source);
            strips.push(values.slice(1));
          }
        });
        drawRipples(context, time, id, source);
        return { strips, clips };
      }
      const initial = sample(0);
      if (id === 'solar-flare' || id === 'synthwave') {
        assert.deepEqual(initial, { strips: [], clips: [] });
      } else {
        assert.ok(initial.strips.length > 0 && initial.clips.length > 0, `${id} uses clipped water strips`);
        assert.notDeepEqual(sample(1).strips, initial.strips);
        if (id === 'arctic-pulse') assert.ok(initial.clips.some(([rule]) => rule === 'evenodd'), 'clips around the ice');
      }
    }
  });

  it('advances Solar Flare driving distance while smoothly moving the rover body', () => {
    const start = drivePose(0);
    let previous = start;
    const positions = new Set<string>();
    const pitches = new Set<number>();
    for (let step = 1; step <= 1800; step++) {
      const time = step / 30;
      const pose = drivePose(time);
      checkFinite('drivePose', Object.values(pose));
      const travel = pose.distance - previous.distance;
      assert.ok(travel > 0 && travel < 8, `rolling distance should advance smoothly at ${time}s`);
      assert.ok(Math.hypot(pose.x - previous.x, pose.y - previous.y) < 3, `rover body jumps at ${time}s`);
      assert.ok(Math.abs(pose.pitch - previous.pitch) < 0.1, `rover pitch jumps at ${time}s`);
      positions.add(`${pose.x},${pose.y}`);
      pitches.add(pose.pitch);
      previous = pose;
    }
    const averageSpeed = (previous.distance - start.distance) / 60;
    assert.ok(averageSpeed >= 90 && averageSpeed <= 140, 'rover maintains roughly 115 artwork pixels per second');
    assert.ok(positions.size > 30 && pitches.size > 30, 'rover body position and pitch both respond to motion');
    assert.deepEqual(drivePose(60), previous);
  });

  it('gives all six wallpapers independent parallax offsets within the cutout slack', () => {
    for (const id of sceneIds) {
      const poses = Array.from({ length: 91 }, (_, time) => planeMotion(time, id));
      for (const pose of poses) {
        checkFinite(id, Object.values(pose));
        assert.ok(Math.abs(pose.pan) <= 12 && Math.abs(pose.lift) <= 5, `${id} exceeds its camera slack`);
        for (const offset of [pose.midX, pose.midY, pose.nearX, pose.nearY]) {
          assert.ok(Math.abs(offset) <= 12, `${id} exceeds its 12px cutout slack`);
        }
      }
      const camera = poses.map(({ pan, lift }) => [pan, lift]);
      const mid = poses.map(({ midX, midY }) => [midX, midY]);
      const near = poses.map(({ nearX, nearY }) => [nearX, nearY]);
      for (const track of [camera, mid, near]) {
        assert.ok(track.some(([x, y]) => Math.hypot(x - track[0][0], y - track[0][1]) > 0.5), `${id} has a stationary plane`);
      }
      assert.notDeepEqual(mid, near, `${id} moves both cutouts together`);
      assert.deepEqual(planeMotion(25, id), poses[25]);
    }
  });

  it('rolls all four Solar Flare wheels with distance and reuses their phase sprites', (test) => {
    let gradients = 0;
    installSpriteCanvas(test, recordingContext((command, values) => {
      checkFinite(command, values);
      if (command.endsWith('Gradient')) gradients++;
    }));
    function sample(distance: number) {
      const wheels: unknown[][] = [];
      const context = recordingContext((command, values) => {
        checkFinite(command, values);
        assert.ok(!command.endsWith('Gradient'), 'wheel gradient drawn on the display canvas');
        if (command === 'drawImage') wheels.push(values);
      });
      drawWheels(context, distance);
      assert.equal(wheels.length, 4);
      return wheels;
    }

    const initial = sample(17);
    const rolled = sample(31);
    initial.forEach(([texture, ...placement], index) => {
      assert.notEqual(texture, rolled[index][0], `wheel ${index + 1} changes rotational phase`);
      assert.deepEqual(placement, rolled[index].slice(1), `wheel ${index + 1} remains at its axle`);
    });
    const gradientsAfterFirstVisit = gradients;
    sample(17).forEach(([texture], index) => assert.equal(texture, initial[index][0]));
    sample(31).forEach(([texture], index) => assert.equal(texture, rolled[index][0]));
    assert.equal(gradients, gradientsAfterFirstVisit, 'returns to previously generated wheel phases');
  });

  it('scrolls the Solar Flare road faster in the foreground without exposing a tile gap', (test) => {
    installSpriteCanvas(test, recordingContext(checkFinite));
    const drawRoad = createRoad({} as HTMLImageElement);
    function sample(distance: number) {
      const layers = new Map<number, { tile: HTMLCanvasElement; xs: number[] }>();
      const context = recordingContext((command, values) => {
        checkFinite(command, values);
        assert.ok(!command.endsWith('Gradient'), 'road gradient drawn on the display canvas');
        if (command !== 'drawImage') return;
        const [tile, x, y] = values as [HTMLCanvasElement, number, number];
        const layer = layers.get(y) ?? { tile, xs: [] };
        assert.equal(layer.tile, tile);
        layer.xs.push(x);
        layers.set(y, layer);
      });
      drawRoad(context, distance);
      assert.ok(layers.size >= 2);
      for (const { tile, xs } of layers.values()) {
        assert.ok(xs[0] <= 0 && xs.at(-1)! + tile.width >= scenes['solar-flare'].image.width);
        xs.slice(1).forEach((x, index) => assert.ok(Math.abs(x - xs[index] - tile.width) < 0.001));
      }
      return [...layers.values()];
    }

    const start = sample(0);
    const advanced = sample(12);
    const travel = advanced.map(({ tile, xs }, index) => {
      assert.equal(tile, start[index].tile, 'reuses the cached road tile at a new position');
      return start[index].xs[0] - xs[0];
    });
    assert.ok(travel[0] > 0 && travel.at(-1)! > travel[0], 'near sand moves faster than distant sand');
    for (const distance of [540, 1743.2, 6900]) sample(distance);
  });

  it('moves Synthwave sun stripes and perspective grid independently using cached textures', (test) => {
    let spriteGradients = 0;
    installSpriteCanvas(test, recordingContext((command, values) => {
      checkFinite(command, values);
      if (command.endsWith('Gradient')) spriteGradients++;
    }));
    function sample(time: number) {
      const stripes: number[] = [];
      const stripeOpacities: number[] = [];
      const rows: number[] = [];
      const textures: unknown[] = [];
      let opacity = 1;
      const context = recordingContext((command, values) => {
        checkFinite(command, values);
        assert.ok(!command.endsWith('Gradient'), 'Synthwave created a gradient on the display canvas');
        if (command === 'drawImage') textures.push(values[0]);
        if (command === 'globalAlpha') opacity = values[0] as number;
        if (command === 'fillRect') {
          stripes.push(values[1] as number);
          stripeOpacities.push(opacity);
        }
        if (command === 'lineTo' && values[0] === 1672 && Number(values[1]) > 679 && Number(values[1]) < 941) {
          rows.push(Number(values[1]));
        }
      });
      drawSynthscape(context, time);
      return { stripes, stripeOpacities, rows, textures };
    }

    const first = sample(0);
    const warmedGradients = spriteGradients;
    const next = sample(1 / 30);
    assert.ok(first.stripes.length > 3 && first.rows.length > 3, 'both moving structures are visible');
    assert.equal(first.textures.length, 2);
    first.textures.forEach((texture, index) => assert.equal(texture, next.textures[index]));
    const stripeTravel = next.stripes.at(-1)! - first.stripes.at(-1)!;
    const rowTravel = next.rows.at(-1)! - first.rows.at(-1)!;
    assert.ok(stripeTravel > 0 && stripeTravel < 2, 'sun stripes scroll downward at 30 fps');
    assert.ok(rowTravel > 0 && rowTravel < 2, 'grid rows approach the viewer at 30 fps');
    assert.ok(Math.abs(stripeTravel - rowTravel) > 0.05, 'stripes and grid move independently');
    const rollover = 24 / 14;
    const beforeWrap = sample(rollover - 1 / 300);
    const afterWrap = sample(rollover + 1 / 300);
    assert.ok(afterWrap.stripeOpacities[0] < 0.02, 'a new stripe fades in at the rollover');
    assert.ok(Math.abs(beforeWrap.stripes[0] - afterWrap.stripes[1]) < 1, 'the previous stripe keeps moving through rollover');
    for (const time of [rollover, 29, 120]) sample(time);
    assert.equal(spriteGradients, warmedGradients, 'reuses cached Synthwave gradients over time');
  });

  it('draws deterministically through particle recycling and reuses sprite gradients', (test) => {
    let gradientCount = 0;
    const spriteContext = recordingContext((command, values) => {
      checkFinite(command, values);
      if (command.endsWith('Gradient')) gradientCount++;
    });
    installSpriteCanvas(test, spriteContext);

    for (const id of sceneIds) {
      const { image, create, draw } = scenes[id];
      const states = [7, 7].map((seed) => create(seededRandom(seed), image.width, image.height) as never);
      const commands: unknown[][][] = [[], []];
      const contexts = commands.map((trace) => recordingContext((command, values) => {
        checkFinite(command, values);
        assert.ok(!command.endsWith('Gradient'), `${id} created a gradient on the display canvas`);
        trace.push([command, ...values]);
      }));
      let warmedGradientCount = 0;
      // Use the largest delta the renderer permits to exercise recycling in a short test.
      for (let step = 0; step <= 1200; step++) {
        const frame = { ...image, time: step / 10, delta: step ? 0.1 : 0 };
        states.forEach((state, index) => draw(contexts[index], frame, state));
        assert.ok(commands[0].length > 0, `${id} drew nothing at ${frame.time}s`);
        assert.deepEqual(commands[0], commands[1], `${id} diverged at ${frame.time}s`);
        commands.forEach((trace) => { trace.length = 0; });
        if (step === 600) warmedGradientCount = gradientCount;
      }
      assert.equal(gradientCount, warmedGradientCount, `${id} created new sprite gradients after 60s`);
    }
    assert.ok(gradientCount > 0, 'no cached gradients were exercised');
  });

  it('moves an Obsidian belt glint along the ring over many seconds', (test) => {
    installSpriteCanvas(test, recordingContext(checkFinite));
    const sample = (phase: number, time: number, visible?: boolean) => sampleBeltGlint('obsidian', phase, time, visible);

    const { position: start } = sample(0.1, 0);
    const { position: nextFrame } = sample(0.1, 1 / 30);
    const { position: later } = sample(0.1, 5);
    assert.deepEqual(sample(0.1, 5).position, later);
    assert.ok(nextFrame[0] > start[0] && nextFrame[0] - start[0] < 2, 'advances slowly without a frame-sized jump');
    assert.ok(later[0] - start[0] > 30 && later[1] < start[1], 'travels up and right along the ring');

    const { position: justBeforeWrap } = sample(0.9999, 0);
    const { position: justAfterWrap } = sample(0.0001, 0);
    assert.ok(Math.hypot(justAfterWrap[0] - justBeforeWrap[0], justAfterWrap[1] - justBeforeWrap[1]) < 2,
      'joins the rear and front orbital paths without a position jump');
    const foreground = sample(0.3, 0);
    const [x, y] = foreground.position;
    const crossings = foreground.clipPath.filter(([x1, y1], index, path) => {
      const [x2, y2] = path[(index + 1) % path.length];
      return (y1 > y) !== (y2 > y) && x < x1 + (x2 - x1) * (y - y1) / (y2 - y1);
    });
    assert.ok(foreground.clipped && foreground.clipPath.length >= 3 && crossings.length % 2 === 0,
      'clips the glint behind the central spire');
    assert.ok(sample(0.75, 0, false).opacity < 0.07, 'dims or hides behind the planet');
  });

  it('moves Neon Horizon ring glints through the visible arc and fades them at occlusions', (test) => {
    installSpriteCanvas(test, recordingContext(checkFinite));
    const sample = (phase: number, time = 0, visible?: boolean) => sampleBeltGlint('neon-horizon', phase, time, visible);
    const start = sample(0.2);
    const nextFrame = sample(0.2, 1 / 30);
    const later = sample(0.2, 5);
    assert.deepEqual(sample(0.2, 5), later);
    assert.ok(nextFrame.position[0] > start.position[0] && nextFrame.position[0] - start.position[0] < 2);
    assert.ok(later.position[0] - start.position[0] > 30 && later.position[1] < start.position[1]);
    assert.ok(sample(0.8).opacity > 0.05, 'shows the rear path beyond the planet limb');
    assert.ok(sample(0.9999, 0, false).opacity < 0.02, 'fades the rear path behind the planet');
    assert.ok(sample(0.0001, 0, false).opacity < 0.02, 'fades in through the cloud bank');
  });

  it('maps image pixels onto a cover-fitted box at the requested position', () => {
    const image = { width: 1600, height: 900 };
    assert.deepEqual(coverTransform(1920, 1080, image), { scale: 1.2, x: 0, y: 0 });
    const wide = coverTransform(1920, 540, image);
    assert.equal(wide.scale, 1.2);
    assert.equal(wide.x, 0);
    assert.equal(wide.y, (540 - 1080) * 0.5);
    const right = coverTransform(800, 900, image, 1, 0.5);
    assert.equal(right.scale, 1);
    assert.equal(right.x, -800);
  });

  it('loops Synthwave seamlessly across the 24-second master cycle', (test) => {
    installSpriteCanvas(test, recordingContext(checkFinite));
    const trees = Array.from({ length: 4 }, (_, index) => ({ id: index, width: 400, height: 560 }) as unknown as HTMLCanvasElement);

    function traceScene(time: number) {
      const commands: unknown[][] = [];
      const context = recordingContext((command, values) => {
        checkFinite(command, values);
        commands.push([command, ...values]);
      });
      const { image, create, draw } = scenes.synthwave;
      const state = create(seededRandom(7), image.width, image.height) as never;
      draw(context, { ...image, time, delta: 0 }, state);
      drawPalms(context, time, trees);
      return commands;
    }

    function assertCommandsMatch(actual: unknown[][], expected: unknown[][], label: string) {
      assert.equal(actual.length, expected.length, `${label}: command count`);
      for (let i = 0; i < actual.length; i++) {
        assert.equal(actual[i].length, expected[i].length, `${label}: arg count at ${i}`);
        for (let j = 0; j < actual[i].length; j++) {
          const a = actual[i][j], b = expected[i][j];
          if (typeof a === 'number' && typeof b === 'number') {
            assert.ok(Math.abs(a - b) < 1e-6, `${label}: ${a} vs ${b} at [${i}][${j}]`);
          } else {
            assert.deepEqual(a, b, `${label}: arg [${i}][${j}]`);
          }
        }
      }
    }

    assertCommandsMatch(traceScene(SYNTHWAVE_CYCLE), traceScene(0), 'frame 720 matches frame 0');
    assertCommandsMatch(traceScene(SYNTHWAVE_CYCLE + 1 / 30), traceScene(1 / 30), 'velocity after seam matches start');

    const camStart = planeMotion(0, 'synthwave');
    const camEnd = planeMotion(SYNTHWAVE_CYCLE, 'synthwave');
    for (const key of Object.keys(camStart) as (keyof typeof camStart)[]) {
      assert.ok(Math.abs(camStart[key] - camEnd[key]) < 1e-9, `camera ${key} returns to start at 24s`);
    }

    // Verify roadside palms grow and sweep outward on both shoulders and wrap smoothly across the seam.
    for (const lane of [0, 1]) {
      const a = palmPose(SYNTHWAVE_CYCLE - 1 / 30, lane, 0);
      const b = palmPose(0, lane, 0);
      const c = palmPose(1 / 30, lane, 0);
      assert.ok(c.y >= b.y && b.y >= a.y, `lane ${lane} palm advances toward camera across seam`);
      assert.ok(Math.abs(c.y - b.y - (b.y - a.y)) < 0.25, `lane ${lane} palm speed is continuous across seam`);
    }
  });
});
