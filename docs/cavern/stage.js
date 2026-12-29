// Between the game and the graphics chip: gets rooms ready before they are walked into, reads the game's list of what there is
// to see, and has it drawn. What is where, and how bright, is decided in cavern.wasm.
import { Live } from "./live.js";
const MESH =
  "door pod plate wheel rime sword robe face hat brows beard sleevel handl staff sleever handr crown orb eye dwarf0 dwarf1 dwarf2 hand yard nell nellhead nellarm lamp jet mill fist cage rope curl stay wreck chute flap meal".split(
    " "
  );
/// How much longer a picture of each room takes than one of the kitchen: the cavern, all ice, and seen from end to end, takes longest.
const HARDER = [1, 1, 1, 1, 1, 1.5];
/// And one from the lift.
const RIDE = 1.4;
/// How long a picture of each size takes, next to the others.
const TAKES = [52, 36, 28, 25.5, 23, 21, 18.5, 15.5, 13.5, 11.5];
/// How large a picture is seen, and how much of it is shaded each time, as parts of the screen: from the best to the quickest.
const SIZES = [
  [1, 1],
  [1, 0.8],
  [1, 0.667],
  [0.9, 0.62],
  [0.8, 0.55],
  [0.75, 0.5],
  [0.667, 0.45],
  [0.55, 0.4],
  [0.45, 0.33],
  [0.35, 0.28]
];
const HEAD = 68,
  LIST = 1 << 16,
  DOTS = 318 * 132,
  NEXT = [[1], [2, 5, 0], [3, 1], [4, 2], [5, 3], [0, 4]],
  PAPER = [1536, 1098],
  FROST = [800, 450];
const three = (h, i) => [h[i], h[i + 1], h[i + 2]];

export class Stage {
  constructor(canvas, get, crew, w, game, small) {
    this.live = new Live(canvas, get, crew, small);
    this.w = w;
    this.game = game;
    this.canvas = canvas;
    this.small = small;
    this.list = w.blood_alloc(LIST * 4, 16) >>> 0;
    this.told = new Set();
    this.work = [];
    this.sheets = new Map();
    this.room = -1;
    this.shown = -1;
    this.cuts = -1;
    this.gone = 0;
    this.level = small ? 6 : 4;
    this.open = false;
    this.pictures = 0;
    w.ew_live(game, 1, 0);
  }
  floats(at, n) {
    return new Float32Array(this.w.memory.buffer, at, n);
  }
  lend(data) {
    const p = this.w.blood_alloc(Math.max(data.byteLength, 16), 16) >>> 0;
    new Uint8Array(this.w.memory.buffer, p, data.byteLength).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    );
    return [p, () => this.w.blood_free(p, Math.max(data.byteLength, 16))];
  }
  async start() {
    await this.live.ready();
    this.open = true;
    this.want(this.room);
  }
  /// He is in this room, or on his way into it: it first, and then the ones it leads to. It can be on its way before the chip is ready for it.
  want(r) {
    this.room = r;
    if (r < 0) return;
    if (!this.open) {
      this.live.room(r).catch(() => {});
      return;
    }
    for (const n of [...this.live.rooms.keys()])
      if (n !== r && n !== this.shown && !NEXT[r].includes(n)) {
        this.live.drop(n);
        this.work = this.work.filter(j => j.r !== n);
      }
    this.fetch(r)
      .then(() => NEXT[r].reduce((p, n) => p.then(() => (this.room === r ? this.fetch(n) : null)), Promise.resolve()))
      .catch(e => {
        console.error(e);
        setTimeout(() => this.room === r && this.want(r), 3000);
      });
  }
  async fetch(r) {
    const m = await this.live.room(r);
    this.floor(r, m);
    if (m.asked) return;
    m.asked = true;
    this.work.push({ r, m, steps: this.live.settling(m, this.lamps(r)) });
    this.work.sort((a, b) => (b.r === this.room) - (a.r === this.room));
  }
  /// The game walks on the floor as it was measured.
  floor(r, m) {
    const { high, free, hid } = m.floor ?? {};
    m.floor = null;
    if (!hid || this.told.has(r)) return;
    this.told.add(r);
    const f = m.head.floor,
      all = [high, free, hid].map(d => this.lend(d)),
      n = hid.length;
    this.w.ew_floor(this.game, r, f.w, f.h, f.x0, f.z0, all[0][0], n, all[1][0], n, all[2][0], n);
    for (const [, back] of all) back();
  }
  lamps(r) {
    const n = this.w.ew_lamps(this.game, r, this.list, LIST),
      h = this.floats(this.list, n).slice(),
      k = n - 4;
    return {
      room: r,
      time: 0,
      sky: r !== 2,
      lights: this.lights(h, 0, k / 16),
      flare: three(h, k),
      gain: h[k + 3],
      hide: r === 0 ? ["LAMP"] : []
    };
  }
  lights(h, at, n) {
    return Array.from({ length: n }, (_, i) => {
      const k = at + i * 16;
      return {
        at: three(h, k),
        kind: h[k + 3],
        tint: three(h, k + 4),
        size: h[k + 7],
        aim: three(h, k + 8),
        none: h[k + 11],
        full: h[k + 12],
        cast: h[k + 13] > 0.5,
        ghost: h[k + 13] < 0,
        air: h[k + 14]
      };
    });
  }
  /// So many small pieces of getting ready. The game is told which rooms can be walked into.
  prepare(pieces) {
    for (let i = 0; i < pieces && this.work.length; i++) {
      const j = this.work[0];
      if (this.live.rooms.get(j.r)?.done !== j.m || j.steps.next().done) this.work.shift();
    }
    let bits = 0;
    for (let r = 0; r < 6; r++) if (this.live.has(r)) bits |= 1 << r;
    this.w.ew_live(this.game, 1, bits);
  }
  /// The light that falls on something out in the open, on each of its six sides.
  six(m, p, spot) {
    const a = m.head.air,
      out = new Float32Array(24),
      add = (i, k) => {
        for (let c = 0; c < 24; c++) out[c] += m.air[i * 24 + c] * k;
      };
    if (spot >= 0 && spot < a.more) {
      add(a.w * a.h + spot, 1);
      return out;
    }
    const x = Math.min(a.w - 1.001, Math.max(0, (p[0] - a.x0) / a.step - 0.5)),
      z = Math.min(a.h - 1.001, Math.max(0, (p[2] - a.z0) / a.step - 0.5)),
      i = Math.floor(x),
      j = Math.floor(z),
      fx = x - i,
      fz = z - j;
    let sum = 0;
    // corners inside a wall know nothing, and are left out
    for (const [u, v, k] of [
      [0, 0, (1 - fx) * (1 - fz)],
      [1, 0, fx * (1 - fz)],
      [0, 1, (1 - fx) * fz],
      [1, 1, fx * fz]
    ]) {
      const c = (j + v) * a.w + i + u;
      let lit = 0;
      for (let q = 0; q < 24; q++) lit += m.air[c * 24 + q];
      if (lit > 1e-5 && k > 0) {
        add(c, k);
        sum += k;
      }
    }
    if (sum > 0) for (let c = 0; c < 24; c++) out[c] /= sum;
    return out;
  }
  picture(name, w, h, fill) {
    if (!this.sheets.has(name)) {
      const gl = this.live.gl,
        n = w * h,
        p = this.w.blood_alloc(n * 4, 16) >>> 0;
      fill(p, n);
      const t = this.live.texture(w, h, gl.RGBA8, { mips: Math.floor(Math.log2(Math.max(w, h))) + 1 });
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        w,
        h,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(this.w.memory.buffer, p, n * 4)
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (this.live.fine) gl.texParameterf(gl.TEXTURE_2D, this.live.fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      this.w.blood_free(p, n * 4);
      this.sheets.set(name, t);
    }
    return this.sheets.get(name);
  }
  paper(kind) {
    return this.picture(kind, ...PAPER, (p, n) => this.w.ew_sheet(this.game, kind, p, n));
  }
  frost() {
    return this.picture("frost", ...FROST, (p, n) => this.w.ew_frost(this.game, p, n));
  }
  /// What the game says there is to see, in the renderer's words.
  scene(W, H) {
    const n = this.w.ew_scene(this.game, W, H, this.list, LIST);
    if (n < HEAD) return null;
    const h = this.floats(this.list, n).slice(),
      room = h[1],
      m = this.live.rooms.get(room)?.done;
    if (!m?.set) return null;
    let at = HEAD;
    const lights = this.lights(h, at, h[45]);
    at += h[45] * 16;
    const things = [];
    for (let i = 0; i < h[46]; i++, at += 20) {
      const how = h[at + 1],
        pos = three(h, at + 17);
      things.push({
        mesh: MESH[h[at]],
        held: how === 1,
        shade: how === 2,
        emit: three(h, at + 4),
        at: new Float32Array([...three(h, at + 8), 0, ...three(h, at + 11), 0, ...three(h, at + 14), 0, ...pos, 1]),
        six: this.six(m, pos, h[at + 2])
      });
    }
    const cards = h.subarray(at, (at += h[47] * 12)),
      bolts = h.subarray(at, (at += h[48] * 8)),
      leaves = [];
    let paper = null;
    for (let i = 0; i < h[49]; i++, at += 14) {
      const l = {
        kind: h[at],
        corner: three(h, at + 2),
        across: three(h, at + 5),
        down: three(h, at + 8),
        light: three(h, at + 11)
      };
      if (!l.kind) continue;
      l.picture = this.paper(l.kind);
      h[at + 1] ? (paper = l) : leaves.push(l);
    }
    const ember = three(h, 27);
    return {
      room,
      u: h[2],
      time: h[3],
      eye: three(h, 4),
      right: three(h, 7),
      up: three(h, 10),
      ahead: three(h, 13),
      kx: h[16],
      ky: h[17],
      ox: h[18],
      oy: h[19],
      tan: 1 / h[17],
      flash: h[21],
      iced: h[22],
      flare: three(h, 23),
      gain: h[26],
      emit: {
        ...(ember.some(v => v > 0) && { EMBER: ember }),
        ...(room === 0 && { PANE: three(h, 52) }),
        ...(room === 0 && !h[55] && { VENT: [0, 0, 0] })
      },
      hide: h[30] > 1 ? ["CAGE"] : h[30] > 0 ? ["LAMP"] : [],
      ride: h[30] > 1 || h[30] < 0,
      sky: room !== 2,
      motes: this.motes(h),
      haze: h[64],
      moved: h[60],
      by: three(h, 61),
      wave: { reach: h[39], loose: h[40], burst: h[41], head: three(h, 42) },
      cuts: h[51],
      hard: h[56] > 0,
      focus: h[57],
      lens_: h[58] * 2,
      filmed: h[59],
      lights,
      things,
      cards,
      bolts,
      leaves,
      paper
    };
  }
  /// Snow, where it is open to the sky, and dust.
  motes(h) {
    const few = this.small ? 0.5 : 1,
      dust = { count: (h[31] * few) | 0, box: [7, 4, 7], tone: three(h, 36), only: h[32] ? [-1, h[33]] : [0, 0] };
    return h[32]
      ? [{ count: (h[32] * few) | 0, snow: true, box: [16, 9, 16], tone: three(h, 65), only: [1, h[33]] }, dust]
      : [dust];
  }
  /// Draws what there is to see now.
  draw(dt) {
    const W = this.canvas.width,
      H = this.canvas.height,
      sc = this.scene(W, H);
    if (!sc) return;
    this.suit(sc.room, sc.ride);
    const [w, h, bw, bh] = this.sizes(W, H);
    // somewhere else, or some other time: the one comes through the other
    const cut = sc.cuts !== this.cuts || (sc.filmed !== this.filmed && sc.filmed > 0);
    this.filmed = sc.filmed;
    // (but not after a film: that has already taken its place)
    if (cut && this.plain) {
      this.plain = false;
      this.gone = 0;
    } else if (
      this.cuts >= 0 &&
      cut &&
      !sc.hard &&
      sc.u >= 1 &&
      this.pictures &&
      this.live.key === [w, h, bw, bh].join()
    ) {
      this.live.keep();
      this.gone = 1;
    }
    // he has walked out of one room into the next: nothing he sees is different, only where it is counted from
    if (sc.moved !== this.moved) {
      if (this.moved !== undefined && !cut) {
        this.live.move(sc.by);
        for (const at of this.last?.values() ?? []) for (let k = 0; k < 3; k++) at[12 + k] += sc.by[k];
      }
      this.moved = sc.moved;
    }
    const seen = this.last ?? new Map(),
      nth = new Map();
    this.last = new Map();
    for (const t of sc.things) {
      const i = nth.get(t.mesh) ?? 0;
      nth.set(t.mesh, i + 1);
      const key = `${t.mesh} ${i}`;
      t.was = sc.cuts === this.cuts ? seen.get(key) : undefined;
      this.last.set(key, t.at);
    }
    if (cut || !this.pictures) sc.cut = true;
    this.cuts = sc.cuts;
    this.shown = sc.room;
    this.gone = Math.max(0, this.gone - dt / 0.85);
    const k = this.gone;
    sc.gone = k;
    sc.zoom = 1 - 0.13 * (1 - k);
    sc.dt = dt;
    if (sc.iced > 0) sc.frost = this.frost();
    if (sc.u < 1) {
      this.dots ??= this.w.blood_alloc(DOTS * 8, 16) >>> 0;
      this.w.ew_page(this.game, this.dots, DOTS * 2);
      const s = v => v * v * (3 - 2 * v),
        c = v => Math.min(1, Math.max(0, v));
      sc.page = { dots: this.floats(this.dots, DOTS * 2), glass: s(c((sc.u - 0.08) / 0.7)), ...sc.wave };
    }
    const go = performance.now();
    this.live.draw(sc, w, h, bw, bh);
    this.pictures++;
    if (this.trial) this.judge(go);
  }
  sizes(W, H, level = this.level) {
    const [big, small] = SIZES[level],
      e = (v, k) => Math.max(16, Math.round((v * k) / 2) * 2);
    return [e(W, small), e(H, small), big === 1 ? W : e(W, big), big === 1 ? H : e(H, big)];
  }
  /// A room that takes longer to draw is given the size that suits it on the way in, before it is late with anything.
  /// So is the lift: from up there he sees all of the valley and half of the mountain. It is given its size while he still stands in
  /// the cage, and gives it back when he is on his feet again and the one picture has come through the other.
  suit(room, ride) {
    const what = room + (ride ? 0.5 : 0);
    if (what === this.suited || this.took?.level === undefined || (this.suited === room + 0.5 && this.gone > 0)) return;
    this.suited = what;
    const hard = ride ? RIDE : HARDER[room];
    if (this.trial) {
      this.level = this.trial.from;
      this.trial = null;
    }
    const base = (this.best ?? this.level) - (this.eased ?? 0),
      much = ((this.took[base] ?? this.took.limit) * hard) / TAKES[base];
    let by = 0;
    if (hard > 1) while (base + by < SIZES.length - 1 && much * TAKES[base + by] > this.took.limit) by++;
    const step = by - (this.eased ?? 0);
    if (!step) return;
    this.eased = by;
    this.best = base + by;
    this.level = Math.min(SIZES.length - 1, Math.max(0, this.level + step));
    this.late = 0;
    this.calm = 0;
    this.held = 0;
  }
  /// Pictures that keep coming late are made a little smaller, and larger again once there has long been time to spare.
  pace(dt, beat, still = false) {
    if (this.trial) return;
    this.still = still ? (this.still ?? 0) + dt : 0;
    if (this.work.length || this.gone > 0) {
      this.late = 0;
      this.calm = 0;
      return;
    }
    this.best ??= this.level;
    const late = dt > beat * 1.6;
    this.late = (this.late ?? 0) * 0.985 + late;
    this.calm = late ? this.calm * 0.5 : (this.calm ?? 0) + dt;
    this.held = (this.held ?? 0) + dt;
    if (this.late > 3.5 && this.held > 1 && this.level < SIZES.length - 1) {
      this.level++;
      this.late = 0;
      this.held = 0;
      this.calm = 0;
      this.patience = Math.min((this.patience ?? 10) * 2, 240);
    } else if (this.calm > (this.patience ?? 10) && this.level > this.best) {
      this.level--;
      this.late = 0;
      this.held = 0;
      this.calm = 0;
    }
    // the chip may have been busy with something else when it was first asked: while nothing moves, ask again
    else if (this.level > 0 && this.level === this.best && this.still > 1 && this.calm > (this.hope ??= 4))
      this.trial = { from: this.level--, n: 0, ms: 1e9 };
  }
  /// How long the next larger picture takes, over a few of them. It is kept if there was time enough.
  judge(go) {
    const gl = this.live.gl,
      t = this.trial;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, (this.dot ??= new Uint8Array(4)));
    t.ms = Math.min(t.ms, performance.now() - go);
    if (++t.n < 6 && !(t.n > 1 && t.ms > 24)) return;
    if (t.ms <= (this.took?.limit ?? 12)) {
      this.best = this.level;
      this.hope = 2;
    } else {
      this.level = t.from;
      this.hope = Math.min(this.hope * 2 + 4, 180);
    }
    this.trial = null;
    this.late = 0;
    this.calm = 0;
    this.held = 0;
  }
  /// What would hold the game up if it were left until it is needed: the papers, the frost, and the first use of every program.
  *ready() {
    for (const kind of [1, 2]) {
      this.paper(kind);
      yield;
    }
    this.frost();
    yield;
    this.live.warm(this.lamps(this.room), ...this.sizes(this.canvas.width, this.canvas.height));
    this.pictures = 0;
    yield;
  }
  /// How large a picture this computer draws in time, found out once, while nobody is looking. A graphics chip that is asked for
  /// one picture after another, and has to wait each time to be asked, dawdles: the same picture takes it half as long again, or
  /// twice. So it is asked for a few at once, and what one takes is worked out from that. Goes a piece at a time: answers when it
  /// is done. If the room is put away meanwhile, because somebody was quick to begin, `took` is left empty: to be asked again.
  *measure(r, limit = 12) {
    const gl = this.live.gl,
      room = () => this.live.rooms.get(r)?.done,
      m = room();
    if (!m?.set) return;
    const W = this.canvas.width,
      H = this.canvas.height,
      P = m.head.probes[0],
      px = new Uint8Array(4),
      sc = { ...this.lamps(r), eye: P.slice(0, 3), right: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, -1], tan: 0.6 },
      took = (this.took = {}),
      GONE = {};
    let n = 0,
      few = 1;
    const lot = function* (level) {
      const t = performance.now();
      for (let i = 0; i < few; i++)
        this.live.draw({ ...sc, eye: [P[0] + (n++ % 9) * 0.001, P[1], P[2]] }, ...this.sizes(W, H, level));
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ms = (performance.now() - t) / few;
      yield;
      if (!room()?.set) throw GONE;
      return ms;
    }.bind(this);
    const time = function* (level) {
      return (took[level] = +Math.min(yield* lot(level), yield* lot(level)).toFixed(2));
    };
    try {
      // the first one has everything to fetch, and a chip that needs long for one is not asked for four
      yield* lot(this.level);
      if ((yield* lot(this.level)) < 50) few = 4;
      yield* lot(this.level);
      // from the middle of the list towards whichever end the first answer points to
      let l = this.level;
      if ((yield* time(l)) > limit) {
        while (l < SIZES.length - 1 && (yield* time(++l)) > limit);
      } else {
        while (l > 0 && (yield* time(l - 1)) <= limit) l--;
      }
      this.level = this.best = l;
      took.level = l;
      took.limit = limit;
    } catch (e) {
      if (e !== GONE) throw e;
      this.took = undefined;
    }
    this.pictures = 0;
  }
}
