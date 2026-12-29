import type { Sides } from "../engine/types.ts";
import { clamp, density, layers, projection, rest, type Scene, turnedAngle, weightOf } from "./scene.ts";

export const samples = 256;
const damping = [0, 0.988, 0.9, 0.95, 0.95, 0.968, 0.968, 0.94, 0.968, 0.94];
export const ease = (value: number) => (value < 0.5 ? 2 * value * value : 1 - (-2 * value + 2) ** 2 / 2);
export const mix = (from: number, to: number, fraction: number) => from + (to - from) * fraction;
export function blendSides(from: Sides, to: Sides, fraction: number): Sides {
  return [mix(from[0], to[0], fraction), mix(from[1], to[1], fraction), mix(from[2], to[2], fraction)];
}

export interface Drop {
  layer: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
}

export function dent(waves: Float32Array, currents: Float32Array, x: number, width: number) {
  for (let i = 0; i < samples; i++) {
    const distance = ((i / (samples - 1)) * width - x) / 70;
    const dip = 54 * Math.exp(-distance * distance);
    if (dip > 1 && waves[samples + i]! < dip) {
      waves[samples + i] = mix(waves[samples + i]!, dip, 0.3);
      currents[samples + i] = 0;
    }
  }
}

export function ripple(waves: Float32Array, currents: Float32Array, diffusion: number, low: number, high: number) {
  for (let layer = 1; layer < layers.length; layer++) {
    const start = layer * samples;
    const end = start + samples - 1;
    for (let index = start; index <= end; index++) {
      const neighbours = waves[Math.max(start, index - 1)]! + waves[Math.min(end, index + 1)]!;
      currents[index] =
        (currents[index]! + (neighbours - 2 * waves[index]!) * 0.24 - waves[index]! * 0.004) * damping[layer]!;
    }
    if (diffusion)
      for (let i = start + 1; i < end; i++)
        currents[i]! += (currents[i - 1]! + currents[i + 1]! - 2 * currents[i]!) * diffusion;
    for (let index = start; index <= end; index++) waves[index] = clamp(waves[index]! + currents[index]!, low, high);
  }
}

export const gravity = 1500;
export function fallDrops(drops: Drop[], tops: readonly number[], dt: number) {
  for (const drop of drops) {
    drop.age += dt;
    drop.vy += gravity * dt;
    drop.x += drop.vx * dt;
    drop.y += drop.vy * dt;
  }
  return drops.filter((drop) => drop.age < 1.6 && !(drop.vy > 0 && drop.y > tops[drop.layer]! + 4));
}
export function crest(
  currents: Float32Array,
  layer: number,
  x: number,
  half: number,
  width: number,
  speed: number,
  strength: number,
) {
  for (let column = 0; column < samples; column++) {
    const dx = ((column / (samples - 1)) * width - x) / half;
    const crest = Math.exp(-(((Math.abs(dx) - 1.25) * 2.6) ** 2)) - 0.55 * Math.exp(-dx * dx * 2);
    currents[layer * samples + column]! -= Math.sign(speed) * strength * 9 * crest;
  }
}
export function displace(
  waves: Float32Array,
  width: number,
  x: number,
  speed: number,
  maximum: number,
  layer: number,
  depth: number,
  height: number,
  half: number,
) {
  if (speed <= 120 || depth <= 0 || depth >= height + 70) return;

  const strength = Math.min(1, (speed - 120) / 500);
  const limit = Math.min(depth, maximum) * strength * Math.max(0, 1 - Math.max(0, depth - height) / 70);
  const start = Math.max(0, Math.floor(((x - half * 1.5) / width) * samples));
  const end = Math.min(samples - 1, Math.ceil(((x + half * 1.5) / width) * samples));
  for (let column = start; column <= end; column++) {
    const distance = Math.abs((column / (samples - 1)) * width - x) / half;
    const shape = clamp((1.45 - distance) / 0.5, 0, 1);
    const index = layer * samples + column;
    waves[index] = Math.max(waves[index]!, limit * shape * shape * (3 - 2 * shape));
  }
}

export const duration = (from: number, to: number) => clamp(Math.abs(Math.log(to / from)) * 0.4, 0.22, 1.7);
export const gain = (from: number, to: number, fraction: number) =>
  fraction === 1 ? to : Math.exp(mix(Math.log(from), Math.log(to), ease(fraction)));
export const spring = (distance: number, speed: number, lift: boolean, floating: boolean) =>
  clamp(distance * 90, -14000, 9000) - speed * (lift ? 6.5 : floating ? 7 : 11);

function pose(scene: Scene) {
  const { scale, tops, depths, sky, yours, theirs, ownX, readX, ownDensity, readDensity, mode } = scene;
  return {
    scale,
    sky,
    yours,
    theirs,
    ownX,
    readX,
    ownDensity,
    readDensity,
    tops: [...tops],
    depths: [...depths],
    ownBottom: rest(ownDensity, yours[2] * scale, tops),
    bottom: rest(readDensity, theirs[2] * scale, tops),
    tilt: 0,
    yaw: mode.kind === "long" ? 0.09 : 0.24,
    turn: mode.kind === "label" ? turnedAngle : 0,
    shell: Number(mode.kind === "shell"),
    sticker: Number(mode.kind === "label"),
    rope: Number(mode.kind === "long"),
  };
}

export class Motion {
  target: Scene;
  pose: ReturnType<typeof pose>;
  clock = 0;
  drag: number | null = null;
  fileX: number | null = null;
  drops: Drop[] = [];
  waves = new Float32Array(samples * layers.length);
  private currents = new Float32Array(samples * layers.length);
  private speed = 0;
  private ownSpeed = 0;
  private spin = 0;
  private turnTime = 0;
  private lift = 0;
  private tween: { from: number; to: number; time: number; duration: number; counts: boolean } | null = null;

  constructor(scene: Scene) {
    this.target = scene;
    this.pose = pose(scene);
  }

  open() {
    if (this.target.last === 1) return;
    this.pose.bottom = this.pose.ownBottom;
    this.pose.readDensity = this.pose.ownDensity;
    this.tweenTo(this.target.readDensity, 0.25, true);
  }

  change(scene: Scene) {
    this.lift = 0;
    this.target = scene;
    this.tweenTo(scene.readDensity, 0, true);
  }

  /** The weight printed on their box while it gains it. Null once settled, and after a copy, which corrects nothing. */
  get countedOz() {
    return this.tween?.counts ? weightOf(this.pose.readDensity, this.pose.yours) : null;
  }

  private tweenTo(to: number, delay: number, counts: boolean) {
    const from = this.pose.readDensity;
    this.tween = { from, to, time: -delay, duration: duration(from, to), counts };
  }

  knockBack() {
    const { ownDensity, last } = this.target;
    const { readX, theirs, scale, readDensity } = this.pose;
    this.lift = 3;
    this.tween = { from: readDensity, to: ownDensity, time: 0, duration: 0.34, counts: false };
    this.speed = -1500;
    for (let layer = 1; layer <= last; layer++) this.splash(layer, readX, theirs[0] * scale * 0.5, -700);
  }

  private splash(layer: number, x: number, half: number, speed: number) {
    const strength = Math.min(1, Math.abs(speed) / 900);
    const { view, wide } = this.target;
    crest(this.currents, layer, x, half, view.width, speed, strength);
    const count = Math.round(6 + 22 * strength);
    for (let index = 0; index < count && this.drops.length < 220; index++) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      this.drops.push({
        x: x + sign * half * (0.85 + Math.random() * 0.4),
        y: this.pose.tops[layer]! - 2,
        vx: sign * (40 + Math.random() * 190) * strength,
        vy: -(140 + Math.random() * 520) * strength,
        radius: (1.2 + Math.random() * Math.random() * 6) * (wide ? 1 : 0.75),
        layer,
        age: 0,
      });
    }
  }

  private turnBox(dt: number, blend: number) {
    if (this.target.mode.kind !== "label") {
      this.pose.turn = mix(this.pose.turn, 0, blend);
      this.turnTime = 0;
      return;
    }
    this.turnTime = (this.turnTime + dt) % 9.2;
    const time = this.turnTime;
    this.pose.turn = turnedAngle * ease(clamp(Math.min(time - 1.6, 8.4 - time), 0, 1));
  }

  private approach(dt: number) {
    const current = this.pose;
    const target = this.target;
    const blend = 1 - Math.exp(-dt * 7);
    const faster = 1 - Math.exp(-dt * 11);
    if (this.lift > 0) {
      this.lift = Math.max(0, this.lift - dt);
      if (!this.lift) this.tweenTo(target.readDensity, 0, false);
    }
    for (let layer = 1; layer < layers.length; layer++) {
      current.tops[layer] = mix(current.tops[layer]!, target.tops[layer]!, blend);
      current.depths[layer] = mix(current.depths[layer]!, target.depths[layer]!, blend);
    }
    for (const key of ["scale", "sky", "ownX", "readX"] as const) current[key] = mix(current[key], target[key], blend);
    current.yours = blendSides(current.yours, target.yours, faster);
    current.theirs = blendSides(current.theirs, this.lift ? target.yours : target.theirs, faster);
    current.ownDensity = density(target.charge.yours.oz, current.yours);
    current.yaw = mix(current.yaw, target.mode.kind === "long" ? 0.09 : 0.24, blend);
    current.shell = mix(current.shell, Number(target.mode.kind === "shell"), blend);
    current.sticker = mix(current.sticker, Number(target.mode.kind === "label"), blend);
    const rope = target.mode.kind === "long" ? (this.lift ? target.mode.yours / target.mode.read : 1) : 0;
    current.rope = mix(current.rope, rope, 1 - Math.exp(-dt * 3));
    if (this.tween) {
      const tween = this.tween;
      tween.time += dt;
      const fraction = clamp(tween.time / tween.duration, 0, 1);
      current.readDensity = gain(tween.from, tween.to, fraction);
      if (fraction === 1) this.tween = null;
    }
    this.turnBox(dt, blend);
  }

  private integrate(dt: number) {
    const box = this.pose;
    const desired = rest(box.ownDensity, box.yours[2] * box.scale, box.tops);
    this.ownSpeed += ((desired - box.ownBottom) * 90 - this.ownSpeed * 7) * dt;
    box.ownBottom += this.ownSpeed * dt;
    const height = box.theirs[2] * box.scale;
    const target = this.drag ?? rest(box.readDensity, height, box.tops);
    const previous = box.bottom;
    this.speed +=
      (this.drag
        ? clamp((target - box.bottom) * 500, -14000, 9000) - this.speed * 40
        : spring(target - box.bottom, this.speed, !!this.lift, false)) * dt;
    box.bottom += this.speed * dt;
    const half = box.theirs[0] * box.scale * 0.5;
    for (let layer = 1; layer < layers.length; layer++) {
      const surface = box.tops[layer]!;
      if (previous < surface !== box.bottom < surface && Math.abs(this.speed) > 110) {
        this.splash(layer, box.readX, half, this.speed);
        this.spin += (Math.random() < 0.5 ? -1 : 1) * Math.min(3.2, Math.abs(this.speed) / 260);
      }
      displace(
        this.waves,
        this.target.view.width,
        box.readX,
        this.speed,
        56,
        layer,
        box.bottom - surface,
        height,
        half,
      );
    }
    this.spin += (-box.tilt * 70 - this.spin * 5) * dt;
    box.tilt += this.spin * dt;
  }

  step(dt: number) {
    this.clock += dt;
    this.approach(dt);
    for (let substep = 0; substep < 4; substep++) this.integrate(dt / 4);
    if (this.fileX !== null) dent(this.waves, this.currents, this.fileX, this.target.view.width);
    for (let i = 0; i < 2; i++) ripple(this.waves, this.currents, 0, -50, 70);
    this.drops = fallDrops(this.drops, this.pose.tops, dt);
  }
}

function rotation(yaw: number, pitch: number, roll: number) {
  const cosine = Math.cos(yaw),
    sine = Math.sin(yaw);
  const pitchCos = Math.cos(pitch),
    pitchSin = Math.sin(pitch);
  const rollCos = Math.cos(roll),
    rollSin = Math.sin(roll);
  return [
    cosine * rollCos + sine * pitchSin * rollSin,
    -cosine * rollSin + sine * pitchSin * rollCos,
    sine * pitchCos,
    pitchCos * rollSin,
    pitchCos * rollCos,
    -pitchSin,
    -sine * rollCos + cosine * pitchSin * rollSin,
    sine * rollSin + cosine * pitchSin * rollCos,
    cosine * pitchCos,
  ];
}

function place(size: Sides, scale: number, matrix: number[], x: number, bottom: number) {
  const half = [(size[0] * scale) / 2, (size[2] * scale) / 2, (size[1] * scale) / 2];
  const extent = (row: number) =>
    half.reduce((sum, length, column) => sum + Math.abs(matrix[row * 3 + column]!) * length, 0);
  const height = extent(1),
    depth = extent(2);
  return {
    half,
    matrix,
    center: [x, bottom - height, depth + 3] as [number, number, number],
    width: extent(0),
    height,
    depth,
  };
}

export function boxes({ pose, clock, target }: Motion) {
  const { scale, yours, theirs, ownX, readX, bottom, shell } = pose;
  const own = place(yours, scale, rotation(-0.24, 0, Math.sin(clock * 0.9) * 0.012), ownX, pose.ownBottom);
  const matrix = rotation(pose.yaw, pose.turn, pose.tilt + Math.sin(clock * 0.8 + 1) * 0.01);
  const read = place(blendSides(theirs, yours, shell), scale, matrix, readX, bottom);
  const outline = place(theirs, scale, matrix, readX, bottom);
  if (shell > 0.02) {
    read.center[1] -= 1.5;
    const near = Math.max(read.center[2], outline.center[2]);
    read.center[2] = outline.center[2] = near;
  }
  // Compress just the overshoot on a narrow screen. The wave still receives the full impulse.
  if (!target.wide) {
    const roof = read.center[1] - read.height - (read.center[2] + read.depth) * projection;
    const distance = roof - target.view.formBottom - 4;
    if (distance < 20) {
      const shift = 20 * Math.exp(distance / 20 - 1) - distance;
      read.center[1] += shift;
      outline.center[1] += shift;
    }
  }
  return [own, read, outline] as const;
}
