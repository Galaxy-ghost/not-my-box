import {
  blendSides,
  crest,
  type Drop,
  displace,
  duration,
  fallDrops,
  gain,
  gravity,
  mix,
  ripple,
  samples,
  spring,
} from "../sea/motion.ts";
import { clamp, density, layerOf, layers, projection, rest } from "../sea/scene.ts";
import { type Berth, bottom, fall, type Layout, planLanding, type Shipment } from "./plan.ts";

function homeYaw({ row, index, flag }: Berth) {
  return row.billedSize[0] > 40 ? 0.07 : 0.24 + (flag ? 0 : Math.sin(index * 7.7) * 0.1);
}
function pose(slot: Berth, place: Layout) {
  const { row, index, flag } = slot;
  return {
    slot,
    row,
    index,
    flag,
    sinks: slot.sinks,
    x: slot.x,
    y: bottom(slot, place),
    lift: slot.lift,
    far: slot.far,
    size: row.billedSize,
    oz: row.billedOz,
    phase: (index * 2.399) % (2 * Math.PI),
    paper: 0,
    billed: true,
    red: Number(!!flag),
    raise: Number(!!flag),
    raiseSpeed: 0,
    speed: 0,
    vx: 0,
    yaw: homeYaw(slot),
    tilt: 0,
    spin: 0,
    pitch: 0,
    hop: 0,
    glow: 0,
    turn: 0,
    up: 0,
    leap: 0,
    tween: null as null | { from: number; to: number; time: number; duration: number },
  };
}
export type Box = ReturnType<typeof pose>;
function tween(box: Box, to: number, seconds: number) {
  box.tween = { from: box.oz, to, time: 0, duration: seconds };
}

export class Harbour {
  place: Layout;
  boxes: Box[];
  order: Box[];
  contest: Box[];
  timetable: ReturnType<typeof planLanding>;
  clock = 0;
  landing: boolean;
  reduced: boolean;
  held: Box | null = null;
  hover: Box | null = null;
  copied: Set<Shipment>;
  drag: number | null = null;
  drops: Drop[] = [];
  waves = new Float32Array(samples * layers.length);
  private currents = new Float32Array(samples * layers.length);
  private queue: { box: Box; at: number }[] = [];
  private arrived = false;
  camera = { x: 0, y: 0, z: 1, vx: 0, vy: 0, dive: 0, jolt: 0, kick: 0 };
  scroll = 0;

  constructor(place: Layout, land: boolean, reduced: boolean, copied: Set<Shipment>) {
    this.place = place;
    this.copied = copied;
    this.reduced = reduced;
    this.landing = land && !reduced;
    this.timetable = planLanding(place.boxes, place.view);
    this.boxes = place.boxes.map((slot) => pose(slot, place));
    this.order = [...this.boxes];
    this.sort();
    this.contest = this.boxes.filter((b) => b.flag).sort((a, b) => a.flag!.tile - b.flag!.tile);
    this.jump();
    if (!this.landing) return;
    this.camera.y -= this.skyDrop;
    for (const box of this.boxes) {
      const strip = this.timetable.strips[box.index]!;
      box.paper = 1;
      box.billed = false;
      box.oz = box.row.charge.yours.oz;
      box.size = box.row.charge.yours.sides;
      box.red = box.raise = box.yaw = box.lift = 0;
      box.x = strip.x;
      box.y = strip.y + strip.height / 2 - this.skyDrop;
    }
  }

  get skyDrop() {
    return this.place.view.height * 1.06;
  }
  get force() {
    return clamp(this.place.scale / 16, 0.26, 1);
  }
  get cameraView() {
    const { x, y, z, jolt } = this.camera;
    const { width, height } = this.place.view;
    return { x: x - width / 2 / z, y: y - height / 2 / z + jolt / z, z };
  }
  get shipped() {
    return this.landing && this.clock < this.timetable.bill;
  }
  private sort() {
    this.order.sort(
      (a, b) =>
        Number(a === this.held) - Number(b === this.held) ||
        Number(a.sinks) - Number(b.sinks) ||
        b.slot.lift - a.slot.lift ||
        a.row.billedDensity - b.row.billedDensity,
    );
  }

  settle() {
    this.landing = false;
    this.queue = [];
    this.drops = [];
    this.waves.fill(0);
    this.currents.fill(0);
    for (const box of this.boxes) Object.assign(box, pose(box.slot, this.place));
    this.jump();
  }
  hold(box: Box | null) {
    if (this.landing) this.settle();
    this.hover = null;
    this.held = box;
    this.arrived = false;
    this.sort();
    if (this.reduced) this.jump();
  }
  wave(x: number) {
    return this.waves[samples + clamp(Math.round((x / this.place.view.width) * (samples - 1)), 0, samples - 1)]!;
  }
  private splash(layer: number, x: number, half: number, speed: number, most: number) {
    const strength = Math.min(1, Math.abs(speed) / 900),
      force = this.force;
    crest(this.currents, layer, x, Math.max(half, 16), this.place.view.width, speed, strength * force);
    const count = Math.round(((4 + 20 * strength) * most) / 26);
    for (let i = 0; i < count && this.drops.length < 420; i++) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      this.drops.push({
        x: x + sign * half * (0.85 + Math.random() * 0.4),
        y: this.place.tops[layer]! - 2,
        vx: sign * (30 + Math.random() * 180) * strength * (0.5 + force * 0.5),
        vy: -(120 + Math.random() * 480) * strength * (0.55 + force * 0.45),
        radius: (1 + Math.random() * Math.random() * 5.4) * (0.55 + force * 0.5),
        layer,
        age: 0,
      });
    }
  }

  private release(box: Box) {
    const { slot, index, size } = box;
    const strip = this.timetable.strips[index]!;
    const q = (this.clock - strip.release) / fall;
    if (q <= 0) return;
    const { scale, tops } = this.place;
    const y = rest(box.row.shippedDensity, size[2] * scale * slot.far, tops);
    const spin = (index % 2 ? 1 : -1) * (0.5 + ((index * 37) % 10) / 14);
    if (q < 1) {
      const t = clamp(q / 0.42, 0, 1),
        fold = t * t * (3 - 2 * t),
        sine = Math.sin(q * Math.PI);
      box.x = mix(strip.x, slot.x, 1 - (1 - q) ** 1.7);
      box.y = mix(strip.y + strip.height / 2 - this.skyDrop, y - slot.lift, q * q);
      box.paper = 1 - fold;
      box.yaw = homeYaw(slot) * fold + sine * spin * 0.35;
      box.tilt = sine * spin * 0.5;
      box.pitch = sine * ((index % 3) - 1) * 0.7;
      return;
    }
    box.x = slot.x;
    box.lift = slot.lift;
    box.y = y;
    box.speed = 420 * this.force + 90;
    box.spin = spin * 0.6;
    box.pitch = 0;
    box.yaw = homeYaw(slot);
    const count = this.boxes.length;
    this.splash(1, box.x, size[0] * scale * box.far * 0.5, count > 60 ? 160 : 330, count > 60 ? 4 : 18);
    this.camera.kick += Math.min(34, 260 / count);
  }

  private bill(box: Box) {
    box.billed = true;
    if (box.oz !== box.row.billedOz) tween(box, box.row.billedOz, duration(box.oz, box.row.billedOz));
    if (!box.flag || box.sinks) return;
    const half = box.row.billedSize[0] * this.place.scale * 0.5;
    this.splash(1, box.x - half, 34, 900, 20);
    this.splash(1, box.x + half, 34, 900, 20);
    this.splash(1, box.x, half * 0.7, -700, 0);
    box.speed = -260;
    box.spin += 0.9;
    for (const other of this.boxes) {
      const dx = other.x - box.x;
      if (other === box || other.sinks || Math.abs(dx) >= half + 60) continue;
      other.vx += Math.sign(dx || 1) * 210 * this.force * (1 - (Math.abs(dx) / (half + 60)) * 0.5);
      other.speed -= 190 * Math.random();
      other.spin += (Math.random() - 0.5) * 5;
    }
    this.camera.kick += 120;
  }

  private stepBox(box: Box, dt: number) {
    const { slot, row } = box;
    const strip = this.timetable.strips[box.index]!;
    if (!box.billed) {
      if (this.clock < strip.release + fall) {
        this.release(box);
        return;
      }
      if (this.clock - dt < strip.release + fall) this.release(box);
      if (this.clock >= strip.bill) this.bill(box);
    }
    const blend = 1 - Math.exp(-dt * 11);
    if (box.up > 0) {
      box.up = Math.max(0, box.up - dt);
      if (!box.up && box.oz !== row.billedOz) tween(box, row.billedOz, duration(box.oz, row.billedOz));
    }
    if (box.tween) {
      const w = box.tween;
      w.time += dt;
      box.oz = gain(w.from, w.to, Math.min(1, w.time / w.duration));
      if (w.time >= w.duration) box.tween = null;
    }
    if (box.billed && box.size !== row.billedSize) {
      box.size = blendSides(box.size, row.billedSize, 1 - Math.exp(-dt * (box.sinks ? 11 : 8)));
      if (box.size.every((n, i) => Math.abs(n - row.billedSize[i]!) < 0.005)) box.size = row.billedSize;
    }
    if (box.flag && box.billed) {
      box.red = mix(box.red, 1, blend);
      if (!box.raise && this.clock >= strip.bill + 0.16) {
        box.raise = 0.01;
        box.raiseSpeed = 5;
      }
      if (box.raise) {
        box.raiseSpeed += ((1 - box.raise) * 170 - box.raiseSpeed * 13) * dt;
        box.raise += box.raiseSpeed * dt;
      }
    }
    box.turn = Math.max(0, box.turn - dt * 2.6);
    box.glow = mix(box.glow, box === this.held ? 0.1 : box === this.hover ? 0.16 : 0, blend);
    box.hop = mix(box.hop, box === this.hover && box !== this.held ? 1 : 0, blend);
    const front = box === this.held && !box.sinks;
    box.lift = mix(box.lift, front ? 0 : slot.lift, 1 - Math.exp(-dt * 6));
    box.far = mix(box.far, front ? 1 : slot.far, 1 - Math.exp(-dt * 6));
    box.vx += ((slot.x - box.x) * 26 - box.vx * 5) * dt;
    box.x += box.vx * dt;
    this.integrate(box, dt);
  }

  private integrate(box: Box, dt: number) {
    const { scale, tops, view, sky } = this.place;
    const height = box.size[2] * scale * box.far,
      half = box.size[0] * scale * box.far * 0.5;
    const value = density(box.oz, box.size),
      floating = layerOf(value) === 1;
    const distance = 1 - (0.42 * box.lift) / sky,
      span = Math.max(half, 8);
    const ride = floating ? this.wave(box.x) * distance * 0.9 : 0;
    const slope =
      floating && half < 150 ? ((this.wave(box.x + span) - this.wave(box.x - span)) / (2 * span)) * distance : 0;
    const goal = rest(value, height, tops) + ride - box.hop * 3;
    const line = tops[1]! - 6,
      step = dt / 4;
    for (let i = 0; i < 4; i++) {
      const was = box.y,
        clear = box.leap > 0 && was < line;
      if (box.leap && !clear) {
        if (box.speed > 0) box.leap = 0;
        else box.speed = -Math.max(800, (was - line) * 4.6 + 700);
      } else box.speed += (clear ? gravity : spring(goal - was, box.speed, box.up > 0, floating)) * step;
      box.y += box.speed * step;
      if (box.leap && was >= line && box.y < line) box.speed = -box.leap;
      if (box.flag)
        for (let layer = 1; layer < layers.length; layer++) {
          const surface = tops[layer]!;
          if (was < surface !== box.y < surface && Math.abs(box.speed) > 110) {
            this.splash(layer, box.x, half, box.speed, this.contest.length > 30 ? 5 : 22);
            box.spin += (Math.random() < 0.5 ? -1 : 1) * Math.min(3.2, Math.abs(box.speed) / 260);
            if (layer >= 3 && box.speed > 200) this.camera.kick += Math.min(60, box.speed * 0.1) * this.force * 1.4;
          }
          displace(
            this.waves,
            view.width,
            box.x,
            box.speed,
            14 + height * 0.7,
            layer,
            box.y - surface,
            height,
            Math.max(half, 14),
          );
        }
      box.spin += ((slope * 0.8 - box.tilt) * (clear ? 14 : 70) - box.spin * (clear ? 0.6 : 5)) * step;
      box.tilt += box.spin * step;
    }
  }

  private cameraGoal(zoom: number) {
    const {
      view: { width, height },
      wide,
      scale,
    } = this.place;
    const b = this.held;
    if (!b) return { x: width / 2, y: height / 2 + this.scroll, z: 1 };
    const z = clamp((wide ? 330 : 176) / (b.row.billedSize[0] * scale), 1.12, wide ? 5 : 5.4);
    const center = b.y - b.lift - b.size[2] * scale * b.far * 0.5;
    return { x: b.x - (wide ? width * 0.155 : 0) / zoom, y: center - (height * (wide ? 0.03 : -0.19)) / zoom, z };
  }
  jump() {
    const z = this.cameraGoal(1).z;
    this.camera = { ...this.cameraGoal(z), vx: 0, vy: 0, dive: this.held ? 1 : 0, jolt: 0, kick: 0 };
  }
  private stepCamera(dt: number) {
    const {
      camera: c,
      held,
      place: {
        view: { width, height },
        scale,
      },
    } = this;
    c.kick += (-c.jolt * 210 - c.kick * 11) * dt;
    c.jolt = clamp(c.jolt + c.kick * dt, -16, 16);
    if (this.landing) {
      const { cameraStart, cameraEnd } = this.timetable;
      const q = clamp((this.clock - cameraStart) / (cameraEnd - cameraStart), 0, 1);
      c.y = height / 2 - this.skyDrop * (1 - q * q) + this.scroll;
      return;
    }
    const goal = this.cameraGoal(c.z);
    const away = (Math.hypot(goal.x - c.x, goal.y - c.y) * c.z) / Math.min(width, height);
    const zoom = Math.max(1, goal.z / (1 + Math.max(0, away - 0.25) * 1.5));
    c.z *= Math.exp(Math.log(zoom / c.z) * (1 - Math.exp(-dt * (held ? 6.5 : 7.5))));
    const w = held?.up ? 13 : 8.5;
    c.vx += ((goal.x - c.x) * w * w - c.vx * 2 * w) * dt;
    c.vy += ((goal.y - c.y) * w * w - c.vy * 2 * w) * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.dive = mix(c.dive, held ? 1 : 0, 1 - Math.exp(-dt * 7));
    if (!held && c.dive < 0.002) c.dive = 0;
    if (held && !this.arrived && away < 0.16) {
      this.arrived = true;
      held.speed -= held.sinks ? 210 : 120;
      held.spin += (held.index % 2 ? 1 : -1) * 1.5;
      held.raiseSpeed -= 1.6;
      this.splash(
        Math.min(layerOf(held.row.billedDensity), layers.length - 1),
        held.x,
        held.size[0] * scale * held.far * 0.5,
        -300,
        held.flag ? 12 : 5,
      );
    }
  }

  copy(rows: Shipment[]) {
    for (const row of rows) this.copied.add(row);
    if (this.reduced) return;
    if (rows.length === 1 && rows[0]!.verdict !== "dispute") {
      const box = this.boxes.find((b) => b.row === rows[0]);
      if (box) box.speed -= 300;
      return;
    }
    const order = this.contest
      .filter((b) => rows.includes(b.row))
      .sort((a, b) => b.row.billedDensity - a.row.billedDensity || b.x - a.x);
    const gap = Math.min(0.09, 0.7 / order.length);
    this.queue = order.map((box, i) => ({ box, at: this.clock + i * gap }));
  }
  private breach(box: Box) {
    const { tops, wide, view, scale } = this.place;
    const room = tops[1]! - (wide ? 70 : view.skyBottom);
    box.up = 3.4;
    box.leap = Math.sqrt(2 * gravity * room * (box.sinks ? 0.74 + 0.26 * Math.abs(Math.sin(box.index * 5.3)) : 0.42));
    if (box.sinks) {
      tween(box, box.row.charge.yours.oz, 0.34);
      box.speed = -1500;
      const last = Math.min(layers.length - 1, layerOf(box.row.billedDensity));
      for (let i = 1; i <= last; i++)
        this.splash(i, box.x, box.size[0] * scale * 0.5, -700, this.contest.length > 30 ? 4 : 20);
    } else {
      box.y = Math.min(box.y, tops[1]! - 7);
      box.speed = -box.leap;
      box.spin += (box.index % 2 ? 1 : -1) * (box.row.billedSize[0] > 40 ? 1.5 : 3);
      this.splash(1, box.x, box.size[0] * scale * 0.4, -900, 26);
    }
    this.camera.kick -= 90;
    box.turn = 1;
  }
  step(dt: number) {
    this.clock += dt;
    if (this.clock >= this.timetable.end) this.landing = false;
    for (const b of this.boxes) this.stepBox(b, dt);
    while (this.queue.length && this.clock >= this.queue[0]!.at) this.breach(this.queue.shift()!.box);
    if (this.drag !== null) {
      for (let i = 0; i < samples; i++) {
        const distance = ((i / (samples - 1)) * this.place.view.width - this.drag) / 70;
        const dip = 54 * Math.exp(-distance * distance);
        if (dip > 1 && this.waves[samples + i]! < dip) {
          this.waves[samples + i] = mix(this.waves[samples + i]!, dip, 0.3);
          this.currents[samples + i] = 0;
        }
      }
    }
    for (let i = 0; i < 2; i++) ripple(this.waves, this.currents, this.place.wide ? 0.1 : 0.2, -46, 60);
    this.stepCamera(dt);
    this.drops = fallDrops(this.drops, this.place.tops, dt);
  }

  geometry(box: Box) {
    const scale = this.place.scale * box.far;
    const strip = this.timetable.strips[box.index]!;
    const hx = mix((box.size[0] * scale) / 2, strip.width / 2, box.paper);
    const hy = mix((box.size[2] * scale) / 2, strip.height / 2, box.paper);
    const hz = mix((box.size[1] * scale) / 2, 0.4, box.paper);
    const afloat = !this.reduced && (box.billed || this.clock >= strip.release + fall);
    const roll = box.tilt + (afloat ? Math.sin(this.clock * 0.85 + box.phase) * 0.012 : 0);
    const bob = afloat && !box.sinks ? Math.sin(this.clock * 1.1 + box.phase) * 1.1 * box.far : 0;
    const extent = Math.abs(Math.sin(roll)) * hx + Math.abs(Math.cos(roll)) * hy;
    const y = box.y - box.lift - extent + bob;
    return { scale, x: box.x, y, hx, hy, hz, roll, top: y - extent - hz * 2 * projection * 0.9 };
  }
}
