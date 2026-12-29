// Draws the rooms as they are, from anywhere in them, on the graphics chip. It decides nothing: what is where, and how bright, it is told.
import { SOURCES, text, NL } from "./shaders.js";
const NAMES =
  "ICE SNOW ROCK BRICK TIMBER IRON BRASS COPPER PLASTER CURTAIN ENAMEL PAPER CHALK BREAD LAMP EMBER PLANK STEEL PLAN CLOTH SLEEVE FLESH PALM WET CRYSTAL RIME GARB ORB SKIN GLOVE CUFF GLOW WOOL BARE JET LANTERN PINE PEAK PANE HEARTH VENT LAKE ROBE FELT".split(
    " "
  );
const LAYERS = ["ice", "snow", "rock", "brick", "timber", "iron", "brass", "plaster", "plank", "cloth"],
  TEX = 1024;
// layer, tiles to the metre, how deep the relief is, how much finer relief close to | roughness, metal, polish and its roughness
// | what settles on top, how much | mottle, fine bumps, how fine, uneven roughness | grime, how much | tint | sheen, wrap | where the top begins, how much it mirrors head on
const S = o => ({
  skin: [-1, 1, 1, 0],
  mat: [0.8, 0, 0, 0.1],
  top: [0, 0, 0, 0],
  wear: [0, 0, 0, 0],
  grime: [0.03, 0.035, 0.04, 0.5],
  tint: [1, 1, 1, 1],
  sheen: [0, 0, 0, 0],
  plain: [0.5, 0.04, 0, 0],
  stain: [0, 0, 0, 0],
  emit: [0, 0, 0],
  ...o
});
const FROST = [0.78, 0.84, 0.9, 0.9],
  GRIT = [0.03, 0.04, 0.05, 0.6];
// prettier-ignore
const SKINS = {
  ICE: S({ prog: "ice", skin: [0, .5, 1.1, 1], mat: [.62, 0, .85, .09], top: [.80, .85, .90, .78], wear: [0, 0, 1.7, .25], grime: [.02, .09, .13, .55], tint: [.94, .98, 1, 1], plain: [.60, .018, 0, 0] }),
  SNOW: S({ prog: "snow", skin: [1, 1, 1, 1], mat: [1, 0, 0, .1], sheen: [.05, .06, .07, .25], grime: [.10, .16, .20, .4], plain: [2, .018, 0, 0] }),
  ROCK: S({ skin: [2, .5556, 1.2, 1], mat: [1, 0, 0, .1], top: FROST, wear: [.25, 0, 1.3, 0], grime: GRIT }), BRICK: S({ skin: [3, 1.111, 1.1, .8], tint: [.60, .36, .27, 1], stain: [.018, .017, .018, .55], plain: [.62, .035, .15, 0], mat: [1, 0, 0, .1], top: FROST, wear: [.25, 0, 1.3, 0], grime: GRIT }),
  TIMBER: S({ skin: [4, 1.4, 1, .8], tint: [1.06, .84, .66, 1], plain: [.5, .035, .58, 0], mat: [1, 0, 0, .1], top: FROST, wear: [.25, 0, 1.3, 0], grime: GRIT }), IRON: S({ skin: [5, 2, .8, .6], tint: [.40, .58, 1.45, 1], stain: [.155, .062, .022, .62], mat: [.80, .72, 0, .35], plain: [.62, .04, .25, 0], top: FROST, wear: [.25, 0, 1.3, 0], grime: GRIT }),
  BRASS: S({ skin: [6, 4, 1, .3], mat: [1, 1, 0, .1] }), COPPER: S({ tint: [.72, .34, .20, 1], mat: [.34, 1, 0, .1], wear: [.5, .05, 9, .6] }), PLASTER: S({ skin: [7, .8, 1, .7], mat: [1, 0, 0, .1] }),
  CURTAIN: S({ tint: [.33, .062, .135, 1], skin: [9, 9, .35, 0], mat: [.85, 0, 0, .1], sheen: [.12, .05, .10, .35], wear: [.1, .1, 30, 0] }), ENAMEL: S({ tint: [.62, .70, .72, 1], mat: [.30, 0, .8, .06], wear: [.2, 0, 12, .3] }),
  PAPER: S({ tint: [.66, .58, .44, 1], mat: [.9, 0, 0, .1], wear: [.4, 0, 14, 0] }), CHALK: S({ tint: [.86, .88, .88, 1], mat: [1, 0, 0, .1], wear: [.6, 0, 110, 0] }),
  BREAD: S({ tint: [.36, .17, .065, 1], mat: [.75, 0, 0, .1], wear: [.7, .35, 26, 0], top: [.66, .55, .40, .5], plain: [.55, .035, 0, 0] }), LAMP: S({ emit: [26, 12, 3.6] }), EMBER: S({ tint: [.02, .02, .02, 1] }),
  PLANK: S({ skin: [8, 1.1, 1, .7], plain: [.5, .04, .6, 0], tint: [1.12, .92, .74, 1], mat: [1, 0, .32, .30] }), STEEL: S({ tint: [.60, .63, .66, 1], mat: [.24, 1, 0, .1], wear: [.1, 0, 30, .6] }), PLAN: S({}),
  CLOTH: S({ skin: [9, 9, .55, 0], mat: [1, 0, 0, .1], sheen: [.17, .44, .47, .25], wear: [.3, .06, 24, 0], grime: [.01, .05, .07, .75], top: [.70, .80, .86, .30], plain: [.80, .04, 0, 0] }),
  SLEEVE: S({ tint: [.022, .31, .34, 1], skin: [9, 9, .55, 0], mat: [1, 0, 0, .1], sheen: [.17, .44, .47, .25], wear: [.3, .06, 24, 0], grime: [.01, .05, .07, .75], top: [.70, .80, .86, .30], plain: [.80, .04, 0, 0] }),
  FLESH: S({ mat: [.46, 0, .22, .28], wear: [.22, .10, 120, .4], sheen: [0, 0, 0, .30], grime: [.12, .04, .05, .6] }), PALM: S({ tint: [.72, .64, .64, 1], mat: [.46, 0, .22, .28], wear: [.22, .10, 120, .4], sheen: [0, 0, 0, .30], grime: [.12, .04, .05, .6] }),
  WET: S({ mat: [.3, 0, 1, .04] }), CRYSTAL: S({ prog: "ice", tint: [.45, .88, .95, 1], mat: [.22, 0, 1, .06], grime: [.05, .25, .35, .5] }), RIME: S({ prog: "ice", tint: [.90, .95, .98, 1], mat: [.34, 0, .9, .12], wear: [0, .06, 70, .6], grime: [.10, .28, .36, .6] }),
  GARB: S({ skin: [9, 5, 1.2, 0], mat: [.74, 0, 0, .1], sheen: [.10, .14, .16, .2], wear: [.4, .2, 22, 0], top: [.72, .80, .88, .6], plain: [.66, .04, 0, 0], grime: [.02, .03, .04, .6] }), ORB: S({ tint: [.16, .05, .17, 1], mat: [.20, 0, 1, .05], plain: [.5, .05, 0, 0] }),
  SKIN: S({ tint: [.62, .38, .27, 1], mat: [.5, 0, 0, .1], wear: [.18, .12, 160, .4], sheen: [0, 0, 0, .28], grime: [.18, .06, .04, .7] }), GLOVE: S({ tint: [.105, .052, .026, 1], mat: [.56, 0, .15, .4], wear: [.5, .2, 60, .3] }), CUFF: S({ tint: [.60, .05, .36, 1], skin: [9, 9, .7, 0], mat: [.88, 0, 0, .1], sheen: [.12, .05, .10, .3], wear: [.2, .1, 40, 0] }),
  GLOW: S({ tint: [.05, .055, .06, 1], mat: [.12, 0, 1, .04] }), WOOL: S({ skin: [9, 6, 1, 0], mat: [.90, 0, 0, .1], sheen: [.12, .10, .11, .3], wear: [.35, .15, 40, 0], grime: [.02, .02, .03, .6] }), BARE: S({ mat: [.52, 0, .1, .35], wear: [.12, .04, 130, .3], sheen: [0, 0, 0, .32], grime: [.20, .06, .05, .6] }), JET: S({ tint: [.012, .012, .016, 1], mat: [.08, 0, 1, .03] }), LANTERN: S({ emit: [15, 7.4, 2.4] }),
};
Object.assign(SKINS, {
  PINE: S({
    tint: [0.022, 0.046, 0.04, 1],
    mat: [0.95, 0, 0, 0.1],
    top: [0.7, 0.79, 0.88, 0.92],
    plain: [0.62, 0.02, 0, 0],
    wear: [0.6, 0, 3, 0]
  }),
  PEAK: S({
    skin: [2, 0.045, 2.4, 0],
    tint: [0.62, 0.72, 0.86, 1],
    mat: [1, 0, 0, 0.1],
    top: [0.8, 0.87, 0.94, 1],
    plain: [0.6, 0.02, 0.35, 0],
    wear: [0.35, 0, 0.06, 0]
  }),
  PANE: S({ tint: [0.012, 0.017, 0.024, 1], mat: [0.15, 0, 1, 0.05] }),
  HEARTH: S({ tint: [0.02, 0.02, 0.02, 1], emit: [2.6, 1.15, 0.36] }),
  VENT: S({ emit: [0.25, 1.7, 2.3] }),
  LAKE: S({ skin: [0, 0.5, 0.8, 0], tint: [0.16, 0.3, 0.38, 1], mat: [0.5, 0, 0.4, 0.2], wear: [0.3, 0, 0.2, 0] })
});
// what is embroidered on these is worked out for every point of them: web/shaders.js, stitched()
SKINS.ROBE = { ...SKINS.CLOTH, stitch: 1 };
SKINS.FELT = { ...SKINS.CLOTH, stitch: 2, wear: [0.4, 0.1, 40, 0] };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  unit = a => {
    const l = Math.hypot(...a) || 1;
    return a.map(v => v / l);
  };
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
/// What a lens does, for a picture that need not be in the middle of the view; and for one that is.
const aslant = (kx, ky, ox, oy, n, f) =>
  new Float32Array([kx, 0, 0, 0, 0, ky, 0, 0, -ox, -oy, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
const lens = (wide, n, f) => aslant(1 / wide, 1 / wide, 0, 0, n, f);
const flat = (h, n, f) =>
  new Float32Array([1 / h, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]);
const seen = (e, r, u, a) =>
  new Float32Array([
    r[0],
    u[0],
    -a[0],
    0,
    r[1],
    u[1],
    -a[1],
    0,
    r[2],
    u[2],
    -a[2],
    0,
    -dot(r, e),
    -dot(u, e),
    dot(a, e),
    1
  ]);
/// Back from the screen to the room.
function undo(m) {
  const o = new Float32Array(16),
    a = [];
  for (let r = 0; r < 4; r++) a.push([m[r], m[4 + r], m[8 + r], m[12 + r], ...[0, 1, 2, 3].map(k => +(k === r))]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    a[c] = a[c].map(v => v / d);
    for (let r = 0; r < 4; r++)
      if (r !== c) {
        const k = a[r][c];
        a[r] = a[r].map((v, i) => v - k * a[c][i]);
      }
  }
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c];
  return o;
}
/// What takes long is done by threads of its own (web/main.js, crew()), so that no picture waits for it. Each job answers with what came of
/// it, and what of that is handed over.
const TOIL = {
  mesh: async ({ b: raw }) => {
    const inflate = b =>
      new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw")))
        .arrayBuffer()
        .then(b => new Uint8Array(b));
    const b = new Uint8Array(raw),
      l = new DataView(raw).getUint32(0, true),
      head = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + l)));
    let at = 4 + l;
    const blobs = {};
    await Promise.all(
      head.blobs.map(([k, z]) => {
        const part = b.subarray(at, at + z);
        at += z;
        return inflate(part).then(d => (blobs[k] = d));
      })
    );
    const n = head.verts,
      wide = 24,
      data = new ArrayBuffer(n * wide),
      u8 = new Uint8Array(data),
      u16 = new Uint16Array(data);
    const run = (src, from, n, put) => {
      let was = 0;
      for (let i = 0; i < n; i++) {
        const z = src[from + i] | (src[from + n + i] << 8);
        was = (was + ((z >> 1) ^ -(z & 1))) & 65535;
        put(i, was);
      }
    };
    const words = (src, from, to, k = 1) =>
      run(src, from, n, (i, v) => {
        u16[i * 12 + to] = k === 1 ? v : Math.min(v * k + 0.5, 65535);
      });
    const bytes = (src, from, n, put) => {
        let was = 0;
        for (let i = 0; i < n; i++) {
          was = (was + src[from + i]) & 255;
          put(i, was);
        }
      },
      byte = (src, k, to) =>
        bytes(src, k * n, n, (i, v) => {
          u8[i * wide + to] = v;
        });
    for (let k = 0; k < 3; k++) words(blobs.pos, k * n * 2, k);
    for (let k = 0; k < 2; k++) words(blobs.nrm, k * n * 2, 4 + k, 65535 / 4095);
    if (blobs.lit) {
      [15, 12, 13, 14].forEach((to, k) => byte(blobs.lit, k, to));
      [16, 17, 18, 20, 21].forEach((to, k) => byte(blobs.dir, k, to));
    } else [12, 13, 14, 15].forEach((to, k) => byte(blobs.tint, k, to));
    const idx = new Uint32Array(head.count);
    let top = 0,
      q = 0;
    for (let i = 0; i < idx.length; i++) {
      let d = 0,
        s = 0,
        v;
      do {
        v = blobs.idx[q++];
        d |= (v & 127) << s;
        s += 7;
      } while (v > 127);
      if (!d) idx[i] = top++;
      else idx[i] = top - d;
    }
    const out = { head, data, idx: idx.buffer },
      hand = [data, idx.buffer];
    if (head.floor) {
      // the floor to walk on, and the light in the open
      const m = head.floor.w * head.floor.h,
        high = new Float32Array(m),
        free = new Float32Array(m),
        hid = new Uint8Array(m),
        f = blobs.floor;
      run(f, 0, m, (i, v) => {
        high[i] = ((v << 16) >> 16) / 500;
      });
      bytes(f, m * 2, m, (i, v) => {
        free[i] = ((v << 24) >> 24) / 8;
      });
      bytes(f, m * 3, m, (i, v) => {
        hid[i] = v;
      });
      const c = head.air.w * head.air.h + head.air.more,
        air = new Float32Array(c * 24),
        a = blobs.air;
      run(a, 0, c * 24, (i, h) => {
        const e = (h >> 10) & 31,
          v = e ? (1 + (h & 1023) / 1024) * 2 ** (e - 15) : 0,
          k = Math.floor(i / c);
        air[(i % c) * 24 + k] = v;
      });
      Object.assign(out, { floor: { high, free, hid }, air });
      hand.push(high.buffer, free.buffer, hid.buffer, air.buffer);
    }
    return [out, hand];
  },
  /// Two boxes of noise that repeat in every direction: how it slopes, and three sizes of it added up.
  noise: ({ n, cells }) => {
    const at = (i, j, k) => {
        let x = Math.imul(i * 7919 + j * 104729 + k * 1299709 + 12345, 2654435761);
        x = Math.imul(x ^ (x >>> 15), 2246822519);
        return ((x ^ (x >>> 13)) & 65535) / 65535;
      },
      make = c => {
        const g = new Float32Array(c ** 3);
        for (let k = 0; k < c; k++)
          for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) g[(k * c + j) * c + i] = at(i, j, k + c * 31);
        return g;
      };
    const field = c => {
      const g = make(c),
        o = new Float32Array(n ** 3),
        a = [],
        b = [],
        f = [];
      for (let i = 0; i < n; i++) {
        const p = (i / n) * c,
          q = Math.floor(p),
          t = p - q;
        a.push(q);
        b.push((q + 1) % c);
        f.push(t * t * (3 - 2 * t));
      }
      for (let z = 0, w = 0; z < n; z++)
        for (let y = 0; y < n; y++) {
          const p = (a[z] * c + a[y]) * c,
            q = (a[z] * c + b[y]) * c,
            r = (b[z] * c + a[y]) * c,
            s = (b[z] * c + b[y]) * c,
            v = f[y],
            u = f[z];
          for (let x = 0; x < n; x++, w++) {
            const i = a[x],
              j = b[x],
              t = f[x],
              e = g[p + i] + (g[p + j] - g[p + i]) * t,
              h = g[q + i] + (g[q + j] - g[q + i]) * t,
              k = g[r + i] + (g[r + j] - g[r + i]) * t,
              l = g[s + i] + (g[s + j] - g[s + i]) * t;
            o[w] = (e + (h - e) * v) * (1 - u) + (k + (l - k) * v) * u;
          }
        }
      return o;
    };
    const [a, b, c] = [field(cells), field(cells * 2), field(cells * 4)],
      slope = new Uint8Array(n ** 3 * 4),
      sum = new Uint8Array(n ** 3),
      e = Math.round((0.44 * n) / cells),
      N = n * n;
    for (let z = 0, w = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++, w++) {
          const v = a[w],
            put = (k, i) => {
              slope[w * 4 + k] = (a[i] - v) * 127.5 + 128;
            };
          put(0, w - x + ((x + e) % n));
          put(1, w + (((y + e) % n) - y) * n);
          put(2, w + (((z + e) % n) - z) * N);
          slope[w * 4 + 3] = v * 255;
          sum[w] = (v * 0.55 + b[w] * 0.28 + c[w] * 0.17) * 255;
        }
    return [{ slope: slope.buffer, sum: sum.buffer }, [slope.buffer, sum.buffer]];
  },
  skin: async ({ colour, relief, n }) => {
    const open = async (b, tall) => {
      if (!b) return null;
      const i = await createImageBitmap(new Blob([b], { type: "image/jpeg" }), {
          colorSpaceConversion: "none",
          premultiplyAlpha: "none"
        }),
        c = new OffscreenCanvas(n, n * tall).getContext("2d", { willReadFrequently: true });
      c.imageSmoothingQuality = "high";
      c.drawImage(i, 0, 0, n, n * tall);
      i.close();
      return new Uint32Array(c.getImageData(0, 0, n, n * tall).data.buffer);
    };
    const [a, b] = await Promise.all([open(colour, 1), open(relief, 3)]),
      m = n * n,
      col = new Uint32Array(m),
      nrm = new Uint32Array(m);
    for (let i = 0; i < m; i++) {
      const r = b[i + m * 2] & 255;
      col[i] = (((a ? a[i] : 0xffffff) & 0xffffff) | (r << 24)) >>> 0;
      nrm[i] = ((b[i] & 255) | ((b[i + m] & 255) << 8) | 0xffff0000) >>> 0;
    }
    return [{ col: col.buffer, nrm: nrm.buffer }, [col.buffer, nrm.buffer]];
  }
};
const CUBE = [
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, -1, 0]
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, -1, 0]
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1]
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, -1]
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, -1, 0]
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, -1, 0]
  ]
];
/// What lies beyond a room, out of doors, and how the air between makes it fade.
const OUT = { 0: ["near", "yonder"], 1: ["vale"] },
  FADE = { 1: [0.013, 0.036, 0.052, 0.00085] };
const AIR = [0.005, 0.004, 0.013, 0.013, 0.013, 0.013]; // how much light the air of each room catches, per metre

/// Which picture each name in the shaders stands for, by the socket it is put in.
const SOCKETS =
  "uCol uNrm uEnv uCube0 uCube1 uFlat0 uFlat1 uRaw0 uRaw1 uFrom uBloom uShaft uDepth uFrost uDome uLeaf uPage uSeen uOld uBump uFbm uVel uPast uFx uMeter uHid uSoft uKept".split(
    " "
  );

export class Live {
  constructor(canvas, get, crew, small) {
    const gl = (this.gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: true
    }));
    if (!gl) throw new Error("no WebGL2");
    // some browsers let the processor play the part of the chip, and do not say so when asked: it is far too slow for this
    const who = gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER;
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gl.getParameter(who))) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      throw new Error("it is only the processor");
    }
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no float targets");
    this.fine = gl.getExtension("EXT_texture_filter_anisotropic");
    this.canvas = canvas;
    this.get = get;
    this.small = small;
    this.rooms = new Map();
    this.programs = {};
    this.none = gl.createVertexArray();
    this.shadow = small ? 512 : 1024;
    this.toil = crew(TOIL, 2);
    canvas.addEventListener("webglcontextlost", () => this.onlost?.());
  }
  /// Everything that every room needs. The programs are made side by side, and waited for without holding the page up.
  async ready() {
    const gl = this.gl,
      wait = gl.getExtension("KHR_parallel_shader_compile"),
      made = [];
    for (const [name, src] of Object.entries(SOURCES)) {
      const p = gl.createProgram(),
        t = text(src),
        s = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((k, i) => {
          const h = gl.createShader(k);
          gl.shaderSource(h, t[i]);
          gl.compileShader(h);
          gl.attachShader(p, h);
          return h;
        });
      gl.linkProgram(p);
      made.push([name, p, s]);
    }
    const books = this.textures();
    this.things = this.unpack("props");
    for (const [name, p, s] of made) {
      while (wait && !gl.getProgramParameter(p, wait.COMPLETION_STATUS_KHR)) await new Promise(f => setTimeout(f, 8));
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(`${name}: ${s.map(h => gl.getShaderInfoLog(h)).join("\n")} ${gl.getProgramInfoLog(p)}`);
      for (const h of s) {
        gl.detachShader(p, h);
        gl.deleteShader(h);
      }
      const u = {},
        n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(p, i);
        u[a.name.replace("[0]", "")] = gl.getUniformLocation(p, a.name);
      }
      this.programs[name] = { p, u };
      gl.useProgram(p);
      SOCKETS.forEach((k, i) => gl.uniform1i(u[k], i));
    }
    // a sampler that compares, for shadows, and one that only looks
    const S = (min, cmp) => {
      const s = gl.createSampler();
      gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, min);
      gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, min);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
        gl.samplerParameteri(s, w, gl.CLAMP_TO_EDGE);
      if (cmp) {
        gl.samplerParameteri(s, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.samplerParameteri(s, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      }
      return s;
    };
    const c = S(gl.LINEAR, true),
      r = S(gl.NEAREST, false);
    [3, 4, 5, 6].forEach(i => gl.bindSampler(i, c));
    [7, 8].forEach(i => gl.bindSampler(i, r));
    this.plain = [this.depthCube(1), this.depthFlat(1), this.texture(1, 1, gl.RGBA8)];
    this.cards = this.instances([
      [0, 4],
      [1, 4],
      [2, 4]
    ]);
    this.strands = this.instances([
      [0, 4],
      [1, 4]
    ]);
    await books;
    this.things = await this.things;
    this.parts = new Map();
    for (const d of this.things.head.draws) {
      if (!this.parts.has(d.name)) this.parts.set(d.name, []);
      this.parts.get(d.name).push(d);
    }
  }
  bind(unit, kind, t) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, t);
  }
  texture(w, h, form, { linear = true, mips = 1 } = {}) {
    const gl = this.gl,
      t = gl.createTexture();
    this.bind(15, gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mips, form, w, h);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  depthCube(n) {
    const gl = this.gl,
      t = gl.createTexture();
    this.bind(15, gl.TEXTURE_CUBE_MAP, t);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.DEPTH_COMPONENT24, n, n);
    this.bind(15, gl.TEXTURE_CUBE_MAP, null);
    return t;
  }
  depthFlat(n) {
    return this.texture(n, n, this.gl.DEPTH_COMPONENT24, { linear: false });
  }
  target(colour, depth, kind) {
    const gl = this.gl,
      f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (colour) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, kind ?? gl.TEXTURE_2D, colour, 0);
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, kind ?? gl.TEXTURE_2D, depth, 0);
    return f;
  }
  instances(form) {
    const gl = this.gl,
      vao = gl.createVertexArray(),
      buf = gl.createBuffer(),
      wide = form.reduce((a, f) => a + f[1], 0) * 4;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let at = 0;
    for (const [i, n] of form) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, wide, at);
      gl.vertexAttribDivisor(i, 1);
      at += n * 4;
    }
    gl.bindVertexArray(null);
    return { vao, buf };
  }
  async textures() {
    const gl = this.gl,
      n = this.small ? 512 : TEX,
      mips = Math.log2(n) + 1,
      make = form => {
        const t = gl.createTexture();
        this.bind(15, gl.TEXTURE_2D_ARRAY, t);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, mips, form, n, n, LAYERS.length);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (this.fine) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        return t;
      };
    const box = async () => {
        const n = 96,
          { slope, sum } = await this.toil("noise", { n, cells: 12 }),
          put = (form, kind, data) => {
            const t = gl.createTexture();
            this.bind(15, gl.TEXTURE_3D, t);
            gl.texStorage3D(gl.TEXTURE_3D, 7, form, n, n, n);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, n, n, n, kind, gl.UNSIGNED_BYTE, new Uint8Array(data));
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            gl.generateMipmap(gl.TEXTURE_3D);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            this.bind(15, gl.TEXTURE_3D, null);
            return t;
          };
        this.slope = put(gl.RGBA8, gl.RGBA, slope);
        this.sum = put(gl.R8, gl.RED, sum);
      },
      boxes = box();
    this.col = make(gl.SRGB8_ALPHA8);
    this.nrm = make(gl.RGBA8);
    const file = path => this.get(path).catch(() => null);
    await Promise.all(
      LAYERS.map(async (name, k) => {
        const [colour, relief] = await Promise.all([
            name === "cloth" ? null : file(`assets/live/${name}.jpg`), // a weave has relief but no colours of its own
            this.get(`assets/live/${name}_n.jpg`)
          ]),
          { col, nrm } = await this.toil("skin", { colour, relief, n });
        this.bind(15, gl.TEXTURE_2D_ARRAY, this.col);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(col));
        this.bind(15, gl.TEXTURE_2D_ARRAY, this.nrm);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(nrm));
      })
    );
    for (const t of [this.col, this.nrm]) {
      this.bind(15, gl.TEXTURE_2D_ARRAY, t);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    }
    this.bind(15, gl.TEXTURE_2D_ARRAY, null);
    await boxes;
  }
  /// A mesh as tools/live.mjs packed it.
  async unpack(name) {
    const gl = this.gl,
      { head, data, idx, floor, air } = await this.toil("mesh", { b: await this.get(`assets/live/${name}.bin`) });
    const vao = gl.createVertexArray(),
      vb = gl.createBuffer(),
      ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    for (const [i, c, t, o] of [
      [0, 3, gl.UNSIGNED_SHORT, 0],
      [1, 2, gl.UNSIGNED_SHORT, 8],
      [2, 4, gl.UNSIGNED_BYTE, 12],
      [3, 3, gl.BYTE, 16],
      [4, 2, gl.UNSIGNED_BYTE, 20]
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, c, t, true, 24, o);
    }
    gl.bindVertexArray(null);
    for (const d of head.draws) {
      d.kind = NAMES[d.skin];
      d.prog = SKINS[d.kind].prog ?? "room";
    }
    return { head, vao, vb, ib, floor, air };
  }
  /// Fetches a room, and what lies outside it. Its shadows and mirrors come after: settling().
  room(r) {
    if (!this.rooms.has(r)) {
      const p = this.unpack(`r${r}`).then(async m => {
        m.r = r;
        m.shadows = [];
        const { probes, boxes } = m.head;
        m.probes = new Float32Array(probes.flat());
        m.low = new Float32Array(boxes.flatMap(b => b.slice(0, 3)));
        m.high = new Float32Array(boxes.flatMap(b => b.slice(3)));
        if (OUT[r]) m.more = await Promise.all(OUT[r].map(n => this.unpack(n)));
        p.done = m;
        return m;
      });
      this.rooms.set(r, p);
      p.catch(() => this.rooms.delete(r));
    }
    return this.rooms.get(r);
  }
  has(r) {
    return !!this.rooms.get(r)?.done?.set;
  }
  drop(r) {
    const m = this.rooms.get(r)?.done;
    if (!m) return;
    this.rooms.delete(r);
    const gl = this.gl;
    for (const q of [m, ...(m.more ?? [])]) {
      gl.deleteVertexArray(q.vao);
      gl.deleteBuffer(q.vb);
      gl.deleteBuffer(q.ib);
    }
    for (const s of m.shadows) {
      for (const f of [...s.onto, ...(s.over ?? [])]) gl.deleteFramebuffer(f);
      gl.deleteTexture(s.still);
      gl.deleteTexture(s.now);
    }
    gl.deleteTexture(m.env);
  }
  use(name) {
    const q = this.programs[name];
    if (this.on !== q) {
      this.gl.useProgram(q.p);
      this.on = q;
      this.worn = null;
    }
    return q.u;
  }
  /// Somewhere to draw every side of a shadow.
  sides(t, point) {
    return point
      ? CUBE.map((_, k) => this.target(null, t, this.gl.TEXTURE_CUBE_MAP_POSITIVE_X + k))
      : [this.target(null, t)];
  }
  /// The still part of every shadow that falls in this room.
  *cast(m, lights) {
    const gl = this.gl;
    let cubes = 0,
      flats = 0;
    for (const l of lights) {
      l.slot = -1;
      if (!l.cast) continue;
      const point = l.kind === 0,
        slot = point ? cubes++ : flats++;
      if (slot > 1) continue;
      l.slot = point ? slot : slot + 2;
      const key = [...l.at, ...l.aim].map(v => v.toFixed(2)).join();
      let s = m.shadows.find(s => s.slot === l.slot);
      if (s?.key === key) {
        s.light = l;
        continue;
      }
      const n = point ? this.shadow : this.shadow * 2;
      if (!s) {
        s = { slot: l.slot, n, still: point ? this.depthCube(n) : this.depthFlat(n) };
        s.onto = this.sides(s.still, point);
        m.shadows.push(s);
      }
      Object.assign(s, {
        key,
        sigs: null,
        light: l,
        point,
        view: point ? CUBE.map(([a, u, v]) => mul(lens(1, 0.06, 48), seen(l.at, u, v, a))) : [this.look(l)]
      });
      s.planes = s.view.map(planes);
      for (const [k, v] of s.view.entries()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.onto[k]);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.viewport(0, 0, n, n);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.shade(m, v, s.planes[k]);
        if (!m.set) yield;
      }
      if (!point)
        s.k = [
          l.kind === 2 ? 0.5 : 0.3,
          l.kind === 2 ? 70 : 34,
          l.kind === 2 ? (l.none < 0 ? 21 : 17.5) : l.tan,
          +(l.kind === 2)
        ];
    }
  }
  look(l) {
    const a = unit(l.aim),
      r = unit(cross(a, Math.abs(a[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])),
      u = cross(r, a);
    if (l.kind === 2) {
      const [h, z] = l.none < 0 ? [21, -16] : [17.5, -1];
      return mul(flat(h, 0.5, 70), seen([0 - a[0] * 35, 0 - a[1] * 35, z - a[2] * 35], r, u, a));
    }
    l.tan = Math.tan(Math.acos(l.none) + 0.02);
    return mul(lens(l.tan, 0.3, 34), seen(l.at, r, u, a));
  }
  shade(m, view, P) {
    const gl = this.gl,
      u = this.use("shade");
    gl.uniformMatrix4fv(u.uVP, false, view);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    for (const q of [m, ...(m.more ?? [])]) {
      gl.uniform3fv(u.uLo, q.head.lo);
      gl.uniform1f(u.uSpan, q.head.span);
      gl.bindVertexArray(q.vao);
      for (const d of q.head.draws) {
        if (d.kind === "LAMP" || !inside(P, d.mid, d.r)) continue;
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.from * 4);
      }
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  /// Shadows of whatever moves, over the still ones.
  castMoving(m, things) {
    const gl = this.gl,
      list = things
        .filter(t => t.shade)
        .map(({ mesh, at }) => {
          const parts = this.parts.get(mesh),
            big = Math.hypot(at[0], at[1], at[2]);
          return {
            at,
            parts,
            is: mesh + [0, 2, 5, 8, 10, 12, 13, 14].map(k => at[k].toFixed(4)).join(),
            balls: parts.map(({ mid: [x, y, z], r }) => [
              [
                at[0] * x + at[4] * y + at[8] * z + at[12],
                at[1] * x + at[5] * y + at[9] * z + at[13],
                at[2] * x + at[6] * y + at[10] * z + at[14]
              ],
              r * big
            ])
          };
        });
    for (const s of m.shadows) {
      const near = list.filter(({ at }) => {
        const [x, y, z] = s.light.at,
          d = Math.hypot(at[12] - x, at[13] - y, at[14] - z);
        return !s.point || (d < 9 && d > 0.12);
      });
      s.use = s.still;
      if (!near.length) {
        s.sigs = null;
        continue;
      }
      s.now ??= s.point ? this.depthCube(s.n) : this.depthFlat(s.n);
      s.over ??= this.sides(s.now, s.point);
      s.use = s.now;
      s.sigs ??= s.view.map(() => null);
      // one side of it at a time, and only those where something is not as it was; the two large ones take turns
      for (const [k, v] of s.view.entries()) {
        const here = near.filter(t => t.balls.some(([mid, r]) => inside(s.planes[k], mid, r))),
          is = here.map(t => t.is).join(";");
        if (is === s.sigs[k] || (!s.point && s.sigs[k] !== null && (this.T.n + s.slot) % 2)) continue;
        s.sigs[k] = is;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.onto[k]);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.over[k]);
        gl.blitFramebuffer(0, 0, s.n, s.n, 0, 0, s.n, s.n, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        if (!here.length) continue;
        gl.viewport(0, 0, s.n, s.n);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        const u = this.use("shademoves");
        gl.uniformMatrix4fv(u.uVP, false, v);
        gl.uniform3fv(u.uLo, this.things.head.lo);
        gl.uniform1f(u.uSpan, this.things.head.span);
        gl.bindVertexArray(this.things.vao);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        for (const t of here) {
          gl.uniformMatrix4fv(u.uAt, false, t.at);
          for (const d of t.parts) gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.from * 4);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
    }
  }
  /// The lights and their shadows, in the order the shaders have them: the same for everything in a picture.
  told(m, sc) {
    const L = sc.lights.slice(0, NL),
      row = f => new Float32Array(L.flatMap(f)),
      flats = new Float32Array(32),
      flatK = new Float32Array(8);
    for (const s of m.shadows)
      if (!s.point) {
        flats.set(s.view[0], (s.slot - 2) * 16);
        flatK.set(s.k, (s.slot - 2) * 4);
      }
    return {
      many: L.length,
      at: row(l => [...l.at, l.kind]),
      tint: row(l => [...l.tint, l.size]),
      aim: row(l => [...l.aim, l.none]),
      more: row(l => [l.full, l.slot, l.air, l.ghost ? 1 : 0]),
      flats,
      flatK
    };
  }
  /// What the shaders of the room are told once for a whole picture.
  lamps(u, m, sc) {
    const gl = this.gl,
      q = (sc.told ??= this.told(m, sc));
    gl.uniform3fv(u.uEye, sc.eye);
    gl.uniform1f(u.uTime, sc.time);
    gl.uniform1f(u.uGain, sc.gain);
    gl.uniform1f(u.uHaze, sc.haze ?? AIR[m.r]);
    gl.uniform1i(u.uLights, q.many);
    gl.uniform4fv(u.uLPos, q.at);
    gl.uniform4fv(u.uLCol, q.tint);
    gl.uniform4fv(u.uLDir, q.aim);
    gl.uniform4fv(u.uLMore, q.more);
    gl.uniformMatrix4fv(u.uFlatM, false, q.flats);
    gl.uniform4fv(u.uFlatK, q.flatK);
  }
  sockets(m) {
    const gl = this.gl;
    this.bind(0, gl.TEXTURE_2D_ARRAY, this.col);
    this.bind(1, gl.TEXTURE_2D_ARRAY, this.nrm);
    this.bind(19, gl.TEXTURE_3D, this.slope);
    this.bind(20, gl.TEXTURE_3D, this.sum);
    this.bind(2, gl.TEXTURE_2D, m.env ?? this.plain[2]);
    for (let i = 0; i < 4; i++) {
      const s = m.shadows.find(s => s.slot === i),
        t = s?.use ?? this.plain[i < 2 ? 0 : 1];
      this.bind(3 + i, i < 2 ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, t);
      if (i > 1) this.bind(5 + i, gl.TEXTURE_2D, t);
    }
  }
  wear(u, name, emit) {
    const gl = this.gl,
      k = SKINS[name];
    if (this.worn !== name) {
      this.worn = name;
      for (const q of ["skin", "mat", "top", "wear", "grime", "tint", "sheen", "plain", "stain"]) {
        gl.uniform4fv(u["u" + q[0].toUpperCase() + q.slice(1)], k[q]);
      }
      gl.uniform1i(u.uStitch, k.stitch ?? 0);
    }
    gl.uniform3fv(u.uEmit, emit ?? k.emit);
  }
  common(u, m, sc, view) {
    const gl = this.gl;
    gl.uniformMatrix4fv(u.uVP, false, view);
    gl.uniformMatrix4fv(u.uNow, false, sc.now ?? view);
    gl.uniformMatrix4fv(u.uWas, false, sc.was ?? view);
    gl.uniform1f(u.uTurn, sc.turned ?? 0);
    this.lamps(u, m, sc);
    gl.uniform1i(u.uProbes, m.env ? m.head.probes.length : 0);
    gl.uniform4fv(u.uProbe, m.probes);
    gl.uniform3fv(u.uBoxLo, m.low);
    gl.uniform3fv(u.uBoxHi, m.high);
    gl.uniform1f(u.uEnvK, m.env ? 1 : 0);
    gl.uniform3fv(u.uFlare, sc.flare);
  }
  walls(m, sc, view, bare) {
    this.stand(m, m, sc, view, bare);
    for (const q of m.more ?? [])
      this.stand(m, q, { ...sc, haze: FADE[m.r] ? 0 : 0.00045, fade: FADE[m.r] }, view, bare, true);
  }
  /// One still mesh. What is `out` of doors has no part in the room's mirrors.
  stand(m, q, sc, view, bare, out) {
    const gl = this.gl,
      P = planes(view),
      list = q.head.draws.filter(d => inside(P, d.mid, d.r)),
      far = d => Math.hypot(d.mid[0] - sc.eye[0], d.mid[1] - sc.eye[1], d.mid[2] - sc.eye[2]) - d.r,
      told = new Set();
    if (!list.length) return;
    for (const d of list) d.far = far(d);
    const prog = d => (bare ? (d.prog === "ice" ? "icep" : "roomp") : d.prog);
    list.sort((a, b) => a.far - b.far);
    gl.bindVertexArray(q.vao);
    for (const p of bare ? ["roomp", "icep"] : ["room", "ice", "snow"])
      for (const d of list) {
        if (prog(d) !== p || sc.hide?.includes(d.kind) || sc.hide?.includes(d.name)) continue;
        const u = this.use(p);
        if (!told.has(p)) {
          told.add(p);
          this.common(u, m, sc, view);
          if (out) gl.uniform1f(u.uEnvK, 0);
          gl.uniform4fv(u.uFade, sc.fade ?? [0, 0, 0, 0]);
          gl.uniform3fv(u.uLo, q.head.lo);
          gl.uniform1f(u.uSpan, q.head.span);
          gl.uniform3fv(u.uWorld, m.head.lies);
        }
        this.wear(u, d.kind, sc.emit?.[d.kind]);
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.from * 4);
      }
  }
  moving(m, sc, view, things) {
    const gl = this.gl,
      told = new Set();
    gl.bindVertexArray(this.things.vao);
    for (const t of things)
      for (const d of this.parts.get(t.mesh)) {
        const p = d.prog === "ice" ? "icething" : "thing",
          u = this.use(p);
        if (!told.has(p)) {
          told.add(p);
          this.common(u, m, sc, view);
          gl.uniform3fv(u.uLo, this.things.head.lo);
          gl.uniform1f(u.uSpan, this.things.head.span);
        }
        this.wear(u, d.kind, ["ORB", "GLOW", "LANTERN", "CRYSTAL"].includes(d.kind) ? t.emit : undefined);
        gl.uniformMatrix4fv(u.uAt, false, t.at);
        gl.uniformMatrix4fv(u.uWasAt, false, t.was ?? t.at);
        gl.uniform4fv(u.uSix, t.six);
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.from * 4);
      }
  }
  /// The mirrors: what can be seen from a few places, in every direction, at five roughnesses.
  *mirrors(m, sc) {
    const gl = this.gl,
      N = 128,
      P = m.head.probes,
      cube = gl.createTexture();
    this.bind(15, gl.TEXTURE_CUBE_MAP, cube);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 8, gl.RGBA16F, N, N);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const depth = this.texture(N, N, gl.DEPTH_COMPONENT24, { linear: false }),
      env = this.texture(318, 132 * P.length, gl.RGBA16F),
      out = this.target(env),
      f = CUBE.map((_, k) => {
        const t = this.target(cube, null, gl.TEXTURE_CUBE_MAP_POSITIVE_X + k);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
        return t;
      });
    for (const [i, p] of P.entries()) {
      const eye = p.slice(0, 3),
        mine = { ...sc, eye, gain: 1 };
      for (const [k, [a, u, v]] of CUBE.entries()) {
        const view = mul(lens(1, 0.05, 60), seen(eye, u, v, a));
        gl.bindFramebuffer(gl.FRAMEBUFFER, f[k]);
        gl.viewport(0, 0, N, N);
        gl.clearColor(0, 0, 0, 1);
        gl.depthMask(true);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        this.sockets({ ...m, env: null });
        if (sc.sky) this.heaven(m, mine, view, true);
        this.walls({ ...m, env: null }, mine, view, true);
        yield;
      }
      gl.disable(gl.BLEND);
      this.bind(9, gl.TEXTURE_CUBE_MAP, cube);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out);
      gl.disable(gl.DEPTH_TEST);
      const u = this.use("blur");
      gl.bindVertexArray(this.none);
      [
        [0, 128],
        [132, 64],
        [200, 32],
        [236, 32],
        [272, 32]
      ].forEach(([x, n], k) => {
        gl.viewport(x, i * 132, n + 4, n + 4);
        gl.uniform1f(u.uRough, k / 5 + (k ? 0.02 : 0));
        gl.uniform1f(u.uSize, n);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      this.bind(9, gl.TEXTURE_CUBE_MAP, null);
      yield;
    }
    for (const t of [out, ...f]) gl.deleteFramebuffer(t);
    gl.deleteTexture(cube);
    gl.deleteTexture(depth);
    m.env = env;
  }
  dome(home) {
    this.domes ??= {};
    if (!this.domes[home]) {
      const gl = this.gl,
        w = this.small ? 2048 : 4096,
        t = this.texture(w, w / 2, gl.RGBA16F),
        f = this.target(t),
        u = this.use("dome");
      this.bind(14, gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      this.bind(14, gl.TEXTURE_2D, null);
      gl.viewport(0, 0, w, w / 2);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.uniform1f(u.uHome, home);
      gl.bindVertexArray(this.none);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.deleteFramebuffer(f);
      this.domes[home] = t;
    }
    return this.domes[home];
  }
  heaven(m, sc, view, bare) {
    const gl = this.gl,
      t = this.domes[+!!m.more],
      u = this.use("sky");
    this.bind(14, gl.TEXTURE_2D, t);
    gl.uniformMatrix4fv(
      u.uBack,
      false,
      undo(
        mul(sc.lens ?? view, sc.lens ? sc.turn : new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...sc.eye, 1]))
      )
    );
    gl.uniform1f(u.uStars, bare ? 0 : 1);
    gl.uniformMatrix4fv(u.uWas, false, sc.was ?? view);
    gl.uniform2f(u.uJit, ...(sc.jit ?? [0, 0]));
    gl.uniform1f(u.uGain, sc.gain);
    gl.uniform1f(u.uTime, sc.time);
    gl.bindVertexArray(this.none);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
  }
  /// Shadows and mirrors of a room that has arrived. Slow, so best done before it is looked at, a step at a time.
  *settling(m, sc) {
    if (sc.sky && !this.domes?.[+!!m.more]) {
      this.dome(+!!m.more);
      yield;
    }
    yield* this.cast(m, sc.lights);
    for (const s of m.shadows) s.use = s.still;
    yield* this.mirrors(m, sc);
    m.set = true;
  }

  /// Everything that is as large as the picture: `w` by `h` is what is shaded, `W` by `H` what is seen.
  shape(w, h, W, H) {
    const key = [w, h, W, H].join();
    if (this.key === key) return;
    const gl = this.gl,
      old = this.T;
    this.key = key;
    const [OW, OH] = this.big ?? [];
    this.big = [W, H];
    const junk = [],
      tex = (...a) => {
        const t = this.texture(...a);
        junk.push(() => gl.deleteTexture(t));
        return t;
      },
      fb = (...a) => {
        const f = this.target(...a);
        junk.push(() => gl.deleteFramebuffer(f));
        return f;
      },
      T = (this.T = { junk, tex, fb, n: 0, fresh: true });
    T.col = tex(w, h, gl.RGBA16F);
    T.vel = tex(w, h, gl.RG16F, { linear: false });
    T.fx = tex(w, h, gl.RGBA16F);
    // how far off everything is, now and in the picture before
    T.deep = [0, 1].map(() => {
      const dep = tex(w, h, gl.DEPTH_COMPONENT24, { linear: false }),
        main = fb(T.col, dep);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.vel, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return { dep, main, fxF: fb(T.fx, dep) };
    });
    Object.assign(T, T.deep[0]);
    T.past = [0, 1].map(() => {
      const t = tex(W, H, gl.RGBA16F);
      return { t, f: fb(t) };
    });
    // a picture of another size goes on from the last one, so that nobody sees it change
    if (old) {
      if (!old.fresh) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old.past[old.n & 1].f);
        for (const p of T.past) {
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.f);
          gl.blitFramebuffer(0, 0, OW, OH, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        }
        T.fresh = false;
      }
      for (const k of old.junk) k();
    }
    const s = [Math.ceil(w / 2), Math.ceil(h / 2)];
    T.small = s;
    T.meter = [0, 1].map(() => {
      const t = tex(1, 1, gl.RGBA16F, { linear: false });
      return { t, f: fb(t) };
    });
    T.shaft = tex(...s, gl.RGBA16F);
    T.shaftF = fb(T.shaft);
    T.bloom = [];
    let [x, y] = [W >> 1, H >> 1];
    while (x * y > 1.1e6) {
      x >>= 1;
      y >>= 1;
    }
    for (let i = 0; i < 7 && Math.min(x, y) > 6; i++) {
      const t = tex(x, y, gl.R11F_G11F_B10F);
      T.bloom.push({ t, f: fb(t), w: x, h: y });
      x >>= 1;
      y >>= 1;
    }
  }
  /// The large picture the cubes are laid into.
  sheet() {
    const T = this.T,
      gl = this.gl,
      [W, H] = this.big;
    if (T.sheet) return T.sheet;
    const t = T.tex(W, H, gl.RGBA16F),
      d = gl.createRenderbuffer(),
      f = T.fb(t);
    gl.bindRenderbuffer(gl.RENDERBUFFER, d);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    T.junk.push(() => gl.deleteRenderbuffer(d));
    return (T.sheet = { t, f });
  }
  /// The next picture is of the same place, told from another room, whose nought lies elsewhere: what was at p is at p + by.
  move(by) {
    if (!this.was) return;
    const m = this.was.slice();
    for (let r = 0; r < 4; r++) m[12 + r] -= m[r] * by[0] + m[4 + r] * by[1] + m[8 + r] * by[2];
    this.was = m;
  }
  /// Holds on to the last picture, for the next one to come through.
  keep() {
    const T = this.T;
    if (!T) return;
    const [W, H] = this.big;
    if (!T.old) {
      const t = T.tex(W, H, this.gl.RGBA16F);
      T.old = { t, f: T.fb(t) };
    }
    const i = T.n & 1;
    [T.old, T.past[i]] = [T.past[i], T.old];
    T.fresh = true;
    const gl = this.gl;
    T.kept ??= (() => {
      const x = W >> 1,
        y = H >> 1,
        t = T.tex(x, y, gl.RGBA16F);
      return { t, f: T.fb(t), x, y };
    })();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.kept.f);
    gl.viewport(0, 0, T.kept.x, T.kept.y);
    this.use("hold");
    this.bind(12, gl.TEXTURE_2D, T.dep);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }
  /// One picture. `sc` says where the eye is and what there is to see. It is shaded `w` by `h`, a little shifted each time,
  /// and what the last pictures saw is carried along with whatever moved, so that together they show as much as a larger one.
  draw(sc, w, h, W = w, H = h) {
    const gl = this.gl,
      m = this.rooms.get(sc.room).done;
    this.shape(w, h, W, H);
    const T = this.T,
      fresh = T.fresh || !!sc.cut;
    T.fresh = false;
    T.n++;
    Object.assign(T, T.deep[T.n & 1]);
    const near = 0.045,
      far = (sc.far = m.more ? 2400 : sc.sky ? 90 : 60),
      kx = sc.kx ?? h / w / sc.tan,
      ky = sc.ky ?? 1 / sc.tan,
      ox = sc.ox ?? 0,
      oy = sc.oy ?? 0,
      many = Math.ceil(8 * (W / w) ** 2),
      j = (T.n % many) + 1,
      hal = (i, b) => {
        let f = 1,
          r = 0;
        while (i > 0) {
          f /= b;
          r += f * (i % b);
          i = Math.floor(i / b);
        }
        return r - 0.5;
      },
      jx = hal(j, 2),
      jy = hal(j, 3);
    const L = aslant(kx, ky, ox + (2 * jx) / w, oy + (2 * jy) / h, near, far),
      V = seen(sc.eye, sc.right, sc.up, sc.ahead),
      view = mul(L, V);
    sc.now = mul(aslant(kx, ky, ox, oy, near, far), V);
    sc.was = fresh || !this.was ? sc.now : this.was;
    sc.step = mul(sc.was, undo(sc.now));
    this.was = sc.now;
    sc.jit = [jx / w, jy / h];
    sc.turned = ((T.n % 16) * 0.618034) % 1;
    sc.lens = L;
    const turn = V.slice();
    turn[12] = turn[13] = turn[14] = 0;
    sc.turn = turn;
    for (const _ of this.cast(m, sc.lights));
    this.castMoving(m, sc.things ?? []);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.main);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.sockets(m);
    gl.disable(gl.CULL_FACE);
    // what is held is nearer than anything else, whatever it reaches into
    const things = sc.things ?? [],
      held = things.filter(t => t.held),
      rest = things.filter(t => !t.held);
    if (held.length || sc.paper) {
      gl.depthRange(0, 0.04);
      if (held.length) this.moving(m, sc, view, held);
      if (sc.paper) this.leaf(sc.paper, sc, view, true);
      gl.depthRange(0, 1);
    }
    this.walls(m, sc, view);
    if (rest.length) this.moving(m, sc, view, rest);
    for (const t of sc.leaves ?? []) this.leaf(t, sc, view);
    if (sc.sky) this.heaven(m, sc, view);
    // what hangs in the air is kept apart: it is not carried along
    const right = sc.right,
      up = sc.up,
      airy = sc.motes?.length || sc.cards?.length || sc.bolts?.length;
    T.airy = !!airy;
    if (airy) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fxF);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      for (const d of sc.motes ?? []) {
        const u = this.use("mote");
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniformMatrix4fv(u.uVP, false, view);
        gl.uniform3fv(u.uEye, sc.eye);
        gl.uniform3fv(u.uRight, right);
        gl.uniform3fv(u.uUp, up);
        gl.uniform1f(u.uTime, sc.time);
        gl.uniform1f(u.uKind, d.snow ? 1 : 0);
        gl.uniform1f(u.uPx, 2 / ky / h);
        gl.uniform4fv(u.uBox, [...d.box, 0]);
        gl.uniform3fv(u.uTone, d.tone);
        gl.uniform3fv(u.uWorld, m.head.lies);
        gl.uniform2f(u.uOnly, ...(d.only ?? [0, 0]));
        gl.uniform1f(u.uGain, sc.gain);
        gl.bindVertexArray(this.none);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, d.count);
      }
      if (sc.cards?.length) {
        const u = this.use("card"),
          n = sc.cards.length / 12;
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniformMatrix4fv(u.uVP, false, view);
        gl.uniform3fv(u.uRight, right);
        gl.uniform3fv(u.uUp, up);
        gl.uniform1f(u.uTime, sc.time);
        gl.uniform1f(u.uGain, sc.gain);
        gl.bindVertexArray(this.cards.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.cards.buf);
        gl.bufferData(gl.ARRAY_BUFFER, sc.cards, gl.STREAM_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      }
      if (sc.bolts?.length) {
        const u = this.use("bolt");
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniformMatrix4fv(u.uVP, false, view);
        gl.uniform3fv(u.uEye, sc.eye);
        gl.uniform1f(u.uGain, sc.gain);
        gl.uniform1f(u.uPx, 2 / ky / h);
        gl.bindVertexArray(this.strands.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.strands.buf);
        gl.bufferData(gl.ARRAY_BUFFER, sc.bolts, gl.STREAM_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sc.bolts.length / 8);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    const to = T.past[T.n & 1],
      from = T.past[(T.n + 1) & 1],
      g = this.use("gather");
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.f);
    gl.viewport(0, 0, W, H);
    this.bind(9, gl.TEXTURE_2D, T.col);
    this.bind(12, gl.TEXTURE_2D, T.dep);
    this.bind(21, gl.TEXTURE_2D, T.vel);
    this.bind(22, gl.TEXTURE_2D, from.t);
    gl.uniform2f(g.uSize, w, h);
    gl.uniform2f(g.uBig, W, H);
    gl.uniform2f(g.uJit, jx, jy);
    gl.uniform1f(g.uFresh, fresh ? 1 : 0);
    this.bind(25, gl.TEXTURE_2D, T.deep[(T.n + 1) & 1].dep);
    gl.uniformMatrix4fv(g.uStep, false, sc.step);
    gl.uniform2f(g.uNF, near, far);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.bind(22, gl.TEXTURE_2D, null);
    this.bind(25, gl.TEXTURE_2D, null);
    this.after(m, sc, view, sc.page ? this.apart(sc, to.t) : to.t);
  }
  /// Has every program draw once, where it cannot be seen: the first time takes far longer than any other.
  warm(sc, w, h, W, H) {
    const gl = this.gl,
      m = this.rooms.get(sc.room)?.done;
    if (!m?.set) return;
    const nil = new Float32Array(16),
      P = m.head.probes[0],
      no = [0, 0, 0],
      at = {
        eye: P.slice(0, 3),
        right: [1, 0, 0],
        up: [0, 1, 0],
        ahead: [0, 0, -1],
        tan: 0.6,
        kx: h / w / 0.6,
        ky: 1 / 0.6
      },
      dots = new Float32Array(318 * 132 * 2);
    const one = {
      ...sc,
      ...at,
      lens_: 0.02,
      focus: 1,
      filmed: 0,
      motes: [{ count: 1, snow: false, box: [1, 1, 1], tone: no }],
      cards: new Float32Array(12),
      bolts: new Float32Array(8),
      iced: 0
    };
    this.draw({ ...one, page: { dots, glass: 0, reach: 0, loose: 0, burst: 0, head: P.slice(0, 3) } }, w, h, W, H);
    this.draw(one, w, h, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.T.main);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    this.sockets(m);
    for (const p of ["room", "ice", "snow", "thing", "icething"]) {
      const moves = /thing/.test(p),
        v = moves ? this.things : m;
      gl.bindVertexArray(v.vao);
      const u = this.use(p);
      this.common(u, m, { ...one, now: nil, was: nil }, nil);
      this.wear(u, p === "room" || p === "thing" ? "ROCK" : p === "snow" ? "SNOW" : "ICE");
      if (moves) gl.uniformMatrix4fv(u.uAt, false, nil);
      gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_INT, 0);
    }
    this.leaf(
      { picture: this.plain[2], corner: no, across: no, down: no, light: no },
      { ...one, now: nil, was: nil },
      nil
    );
    this.T.fresh = true;
  }
  /// The terminal's picture standing in the room as cubes, with the room itself showing only as far as the wave has got.
  apart(sc, real) {
    const gl = this.gl,
      T = this.T,
      [W, H] = this.big,
      g = sc.page,
      band = 0.55 + g.reach * 0.42,
      S = this.sheet();
    if (!this.page) this.page = this.texture(318, 132, gl.RG32F, { linear: false });
    this.bind(15, gl.TEXTURE_2D, this.page);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 318, 132, gl.RG, gl.FLOAT, g.dots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.f);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    let u = this.use("veil");
    this.bind(9, gl.TEXTURE_2D, real);
    this.bind(12, gl.TEXTURE_2D, T.dep);
    gl.uniformMatrix4fv(u.uBack, false, undo(sc.now));
    gl.uniform3fv(u.uEye, sc.eye);
    gl.uniform4f(u.uGo, g.reach, g.loose, g.burst, sc.time);
    gl.uniform1f(u.uBand, band);
    gl.uniform1f(u.uCell, Math.max(2, Math.round(H / 240)));
    gl.uniform2f(u.uSize, W, H);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LEQUAL);
    u = this.use("cube");
    this.bind(16, gl.TEXTURE_2D, this.page);
    this.bind(17, gl.TEXTURE_2D, real);
    gl.uniformMatrix4fv(u.uVP, false, sc.now);
    gl.uniform3fv(u.uEye, sc.eye);
    gl.uniform3fv(u.uHead, g.head);
    gl.uniform4f(u.uGo, g.reach, g.loose, g.burst, sc.time);
    gl.uniform1f(u.uBand, band);
    gl.uniform4f(u.uPic, 158.5, 65, 274.5, 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 318 * 132);
    return S.t;
  }
  leaf(t, sc, view, stuck) {
    const gl = this.gl,
      u = this.use("tile");
    gl.uniformMatrix4fv(u.uNow, false, sc.now);
    gl.uniformMatrix4fv(u.uWas, false, sc.was);
    gl.uniform1f(u.uStuck, stuck ? 1 : 0);
    this.bind(15, gl.TEXTURE_2D, t.picture);
    gl.uniformMatrix4fv(u.uVP, false, view);
    gl.uniform3fv(u.uCorner, t.corner);
    gl.uniform3fv(u.uAcross, t.across);
    gl.uniform3fv(u.uDown, t.down);
    gl.uniform3fv(u.uLight, t.light);
    gl.uniform1f(u.uGain, sc.gain);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  after(m, sc, view, seen_) {
    const gl = this.gl,
      T = this.T,
      [W, H] = this.big;
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    const full = (f, x, y) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.viewport(0, 0, x, y);
      },
      fx = T.airy ? (sc.page ? sc.page.glass ** 3 : 1) : 0;
    const shafts = sc.lights.some(l => l.kind > 0 && l.air > 0 && l.slot >= 2);
    if (shafts) {
      full(T.shaftF, ...T.small);
      const u = this.use("shaft");
      this.bind(12, gl.TEXTURE_2D, T.dep);
      this.bind(20, gl.TEXTURE_3D, this.sum);
      this.lamps(u, m, sc);
      gl.uniform1f(u.uTurn, sc.turned);
      gl.uniformMatrix4fv(u.uBack, false, undo(view));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // what the lens does not have sharp: smaller, for nobody can tell, and it is a lot of looking about
    const lens = (sc.lens_ ?? 0) * (1 / (2 * sc.tan)) * H;
    if (lens > 0.02) {
      const part = W > 2200 ? 3 : 2;
      T.soft ??= (() => {
        const x = Math.round(W / part),
          y = Math.round(H / part),
          t = T.tex(x, y, gl.RGBA16F),
          small = T.tex(x, y, gl.RGBA16F);
        return { t, f: T.fb(t), small, by: T.fb(small), x, y };
      })();
      const S = T.soft;
      {
        full(S.by, S.x, S.y);
        const u = this.use("down");
        this.bind(9, gl.TEXTURE_2D, seen_);
        this.bind(23, gl.TEXTURE_2D, this.plain[2]);
        gl.uniform1f(u.uFxK, 0);
        gl.uniform1f(u.uFirst, 0);
        gl.uniform2f(u.uStep, 1 / W, 1 / H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      full(S.f, S.x, S.y);
      const u = this.use("soft");
      this.bind(9, gl.TEXTURE_2D, S.small);
      this.bind(12, gl.TEXTURE_2D, T.dep);
      gl.uniform1f(u.uWide, 30 / part);
      gl.uniform4f(u.uLens, lens / part, sc.focus, 0.045, sc.far);
      gl.uniform2f(u.uSize, S.x, S.y);
      gl.uniform1f(u.uTurn, sc.turned);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    let u = this.use("down"),
      from = seen_,
      fw = W,
      fh = H;
    this.bind(23, gl.TEXTURE_2D, T.airy ? T.fx : this.plain[2]);
    gl.uniform1f(u.uFxK, fx);
    for (const [i, b] of T.bloom.entries()) {
      full(b.f, b.w, b.h);
      this.bind(9, gl.TEXTURE_2D, from);
      const k = i ? 1 : W / b.w / 2;
      gl.uniform2f(u.uStep, k / fw, k / fh);
      gl.uniform1f(u.uFirst, i ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = b.t;
      fw = b.w;
      fh = b.h;
    }
    u = this.use("up");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(u.uK, 0.85);
    for (let i = T.bloom.length - 1; i > 0; i--) {
      const a = T.bloom[i],
        b = T.bloom[i - 1];
      full(b.f, b.w, b.h);
      this.bind(9, gl.TEXTURE_2D, a.t);
      gl.uniform2f(u.uStep, 1 / a.w, 1 / a.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    // how bright it is to be shown, going by the picture itself
    {
      const to = T.meter[T.n & 1],
        was = T.meter[(T.n + 1) & 1];
      u = this.use("meter");
      full(to.f, 1, 1);
      this.bind(9, gl.TEXTURE_2D, T.past[T.n & 1].t);
      this.bind(24, gl.TEXTURE_2D, was.t);
      gl.uniform1f(u.uSlow, Math.min(1, (sc.dt ?? 1 / 60) * 1.7));
      gl.uniform1f(u.uCut, T.metered && !sc.cut ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      T.metered = true;
      this.bind(24, gl.TEXTURE_2D, to.t);
    }
    const cw = this.canvas.width,
      ch = this.canvas.height,
      glass = sc.page ? sc.page.glass : 1;
    full(null, cw, ch);
    u = this.use(cw === W && ch === H ? "last" : "larger");
    this.bind(9, gl.TEXTURE_2D, seen_);
    this.bind(10, gl.TEXTURE_2D, T.bloom[0].t);
    this.bind(11, gl.TEXTURE_2D, T.shaft);
    this.bind(12, gl.TEXTURE_2D, T.dep);
    this.bind(13, gl.TEXTURE_2D, sc.frost ?? this.plain[2]);
    this.bind(18, gl.TEXTURE_2D, sc.gone > 0 && T.old ? T.old.t : this.plain[2]);
    this.bind(27, gl.TEXTURE_2D, sc.gone > 0 && T.kept ? T.kept.t : this.plain[2]);
    this.bind(26, gl.TEXTURE_2D, lens > 0.02 ? T.soft.t : this.plain[2]);
    gl.uniform1f(u.uLensK, lens > 0.02 ? 1 : 0);
    gl.uniform1f(u.uGrain, sc.filmed ?? 0);
    gl.uniform1f(u.uGain, sc.gain);
    gl.uniform1f(u.uFxK, fx);
    gl.uniform1f(u.uCrisp, 0.55 * glass);
    gl.uniform1f(u.uFlash, sc.flash ?? 0);
    gl.uniform1f(u.uBloomK, 0.03 * (0.25 + 0.75 * glass));
    gl.uniform1f(u.uGlass, glass);
    gl.uniform1f(u.uIced, sc.iced ?? 0);
    gl.uniform1f(u.uSeed, (sc.time * 7) % 97);
    gl.uniform2f(u.uSmall, ...(shafts ? T.small : [0, 0]));
    gl.uniform2f(u.uSize, W, H);
    gl.uniform1f(u.uGone, T.old ? (sc.gone ?? 0) : 0);
    gl.uniform4f(u.uWas, sc.zoom ?? 1, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
function planes(m) {
  const r = k => [m[k], m[4 + k], m[8 + k], m[12 + k]],
    [a, b, c, d] = [0, 1, 2, 3].map(r),
    out = [];
  for (const [p, s] of [
    [a, 1],
    [a, -1],
    [b, 1],
    [b, -1],
    [c, 1],
    [c, -1]
  ]) {
    const v = p.map((x, i) => d[i] + s * x),
      l = Math.hypot(v[0], v[1], v[2]);
    out.push(v.map(x => x / l));
  }
  return out;
}
const inside = (P, c, r) => P.every(p => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] > -r);
