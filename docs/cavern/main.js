// The page around the game. It is a small terminal emulator, a canvas for the cavern, a speaker and a film projector;
// everything that decides or draws is in cavern.wasm.
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);

// ---- files: from the server, or from the page itself when it was shared as one file ---------------------------------
const kept = globalThis.PACK ?? null;
const pantry = new Map(); // everything fetched so far, still packed
function bytes(path, soon) {
  if (!pantry.has(path)) {
    const p = fetched(path, soon);
    pantry.set(path, p);
    p.catch(() => pantry.delete(path));
  }
  return pantry.get(path);
}
async function fetched(path, soon) {
  if (kept?.[path]) {
    const r = await fetch(`data:application/octet-stream;base64,${kept[path]}`).catch(() => null);
    return r ? r.arrayBuffer() : Uint8Array.from(atob(kept[path]), c => c.charCodeAt(0)).buffer;
  }
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(path, soon ? { priority: "low" } : {});
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return await r.arrayBuffer();
    } catch (e) {
      if (i > 3) throw e;
      await new Promise(f => setTimeout(f, 400 * 2 ** i));
    }
  }
}

// ---- the program ----------------------------------------------------------------------------------------------------
const PROGRAM = await WebAssembly.compile(await fetched("cavern.wasm")),
  w = (await WebAssembly.instantiate(PROGRAM, {})).exports;
w.__wasm_call_ctors();
const game = w.ew_boot();
const grab = n => w.blood_alloc(n, 16) >>> 0;
const lend = (data, use) => {
  const p = grab(Math.max(data.byteLength, 16));
  new Uint8Array(w.memory.buffer, p, data.byteLength).set(
    new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength)
  );
  try {
    return use(p);
  } finally {
    w.blood_free(p, Math.max(data.byteLength, 16));
  }
};
const mail = grab(1 << 16),
  vital = grab(64),
  DOTS = 318 * 132,
  dots = grab(DOTS);
const state = () => new Float32Array(w.memory.buffer, vital, 16);
const COMMAND = new TextEncoder();
const command = text => lend(COMMAND.encode(text), p => w.ew_command(game, p, text.length));

/// Threads that each know all of these jobs, and have the program too where it is needed. A job answers with what came of it, and what of
/// that is handed over and not copied. Where there are no threads, or one fails, it is done here.
function crew(jobs, many, program, alone = async (job, e) => (await jobs[job](e, w))[0]) {
  const asked = new Map();
  let n = 0,
    threads = [];
  const here = q => alone(q.job, q.e).then(q.done, q.lost);
  const quit = why => {
    console.warn("threads:", why);
    for (const t of threads) t.terminate();
    threads = [];
    const left = [...asked.values()];
    asked.clear();
    left.forEach(here);
  };
  const code = `const JOBS = { ${Object.entries(jobs).map(([k, f]) => `${k}: ${f}`)} };
let program;
onmessage = async ({ data: [id, job, e] }) => {
  if (!id) { program = WebAssembly.instantiate(e, {}).then(({ exports: w }) => (w.__wasm_call_ctors(), w)); return }
  try { const [out, hand] = await JOBS[job](e, await program); postMessage([id, out], hand) } catch (x) { postMessage([id, null, String(x)]) }
};`;
  try {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    threads = Array.from({ length: many }, () => {
      const t = new Worker(url);
      t.onmessage = ({ data: [id, out, why] }) => {
        const q = asked.get(id);
        if (!q) return;
        asked.delete(id);
        if (out) return q.done(out);
        console.warn("threads:", why);
        here(q);
      };
      t.onerror = e => quit(e.message);
      if (program) t.postMessage([0, "", program]);
      return t;
    });
  } catch (e) {
    quit(e.message);
  }
  const run = (job, e) =>
    new Promise((done, lost) => {
      const q = { job, e, done, lost };
      if (!threads.length) return here(q);
      asked.set(++n, q);
      threads[n % threads.length].postMessage([n, job, e]);
    });
  run.alone = () => !threads.length;
  return run;
}

// ---- the terminal ---------------------------------------------------------------------------------------------------
const tty = $("tty"),
  pen = tty.getContext("2d");
const INK = ["#e8102c", "#55ffff", "#ff55ff", "#ffffff", "#a8b4b6", "#000000", "#2f8b91", "#cc62cc"];
const DOT = new Uint32Array([0xff000000, 0xffffff55, 0xffff55ff, 0xffffffff]);
const T = {
  cols: 0,
  rows: 0,
  scale: 1,
  cw: 8,
  ch: 18,
  tw: 8,
  th: 18,
  x: 0,
  y: 0,
  cells: 0,
  was: new Uint32Array(0),
  seen: new Uint8Array(DOTS),
  all: true,
  dirty: true
};
const still = new OffscreenCanvas(318, 132),
  stillPen = still.getContext("2d", { willReadFrequently: true }),
  stillData = new ImageData(318, 132),
  stillDots = new Uint32Array(stillData.data.buffer);
const MONO = getComputedStyle(document.documentElement).getPropertyValue("--mono");

const W = {
  wide: 0,
  high: 0,
  buf: 0,
  pixels: +query.get("pixels") || 0,
  data: null,
  budget: 700e3,
  fine: 2.1e6,
  still: false
};
let world = $("world"),
  worldPen = null,
  stage = null,
  ghost = null;
/// With a graphics chip the rooms are drawn as they are, from wherever he stands. Without one, or if it gives up, they are
/// shown as they were filmed, which any computer can do.
async function chip() {
  if (query.has("soft")) return plainly();
  try {
    const { Stage } = await import("./stage.js");
    stage = new Stage(world, bytes, crew, w, game, lite);
    stage.live.onlost = () => {
      console.warn("the graphics chip went away");
      plainly();
    };
    if (query.get("size")) stage.level = +query.get("size");
    if (asked) stage.want(asked[0]);
    await stage.start();
  } catch (e) {
    console.warn("without the graphics chip:", e.message ?? e);
    plainly();
  }
}
function plainly() {
  if (worldPen) return;
  if (stage) stage.room = -1; // it need not go on asking for one
  stage = null;
  // a canvas the chip has had cannot be drawn on in any other way
  const c = world.cloneNode();
  world.replaceWith(c);
  world = c;
  worldPen = world.getContext("2d", { alpha: false });
  shape(true);
  w.ew_live(game, 2, 0);
  ghost = document.createElement("canvas");
  ghost.id = "ghost";
  world.after(ghost);
  ghost.pen = ghost.getContext("2d", { alpha: false });
  ghost.k = 0;
  ghost.cuts = -1;
  bytes("assets/hand.jpg")
    .then(data => unpack({ kind: 0, data, k: lite ? 0.5 : 1 }))
    .then(d => lend(d, p => w.ew_hand(game, Math.sqrt(d.length / 3), p, d.length)))
    .catch(e => console.warn(e));
  bytes("assets/steel.jpg")
    .then(data => unpack({ kind: 0, data, k: lite ? 0.5 : 1 }))
    .then(d => lend(d, p => w.ew_steel(game, Math.sqrt(d.length / 2), p, d.length)))
    .catch(e => console.warn(e));
  if (asked) furnish(...asked);
}

function fit() {
  const ratio = Math.min(devicePixelRatio || 1, 3),
    dw = Math.max(320, Math.round(innerWidth * ratio)),
    dh = Math.max(240, Math.round(innerHeight * ratio));
  tty.width = dw;
  tty.height = dh;
  // columns and rows the program needs: the picture is 159 cells by 33, in a frame, with the words below
  const size = (cols, rows) => {
    let cw = Math.floor(dw / cols),
      ch = Math.round(cw * 2.25);
    if (ch * rows > dh) {
      ch = Math.floor(dh / rows);
      cw = Math.min(cw, Math.floor(ch / 1.95));
    }
    return [Math.max(cw, 2), Math.max(ch, 4)];
  };
  let scale = 1,
    [cw, ch] = size(163, 44);
  const beside = size(197, 45),
    legible = c => c / ratio >= 6.4;
  if (legible(beside[0])) [cw, ch] = beside;
  else
    while ((cw * scale) / ratio < 6.4 && scale < 4) {
      scale++;
      [cw, ch] = size(161 + scale, (Math.ceil(33 / scale) + 11) * scale);
    }
  Object.assign(T, { scale, cw, ch, tw: cw * scale, th: ch * scale });
  T.cols = Math.floor(dw / T.tw);
  T.rows = Math.floor(dh / T.th);
  T.x = Math.floor((dw - T.cols * T.tw) / 2);
  T.y = Math.floor((dh - T.rows * T.th) / 2);
  if (T.cells) w.blood_free(T.cells, T.was.length * 4);
  T.was = new Uint32Array(T.cols * T.rows);
  T.cells = grab(T.was.length * 4);
  T.all = true;
  // a size of type that fills the cell the way a terminal's does
  pen.font = `100px ${MONO}`;
  const per = pen.measureText("M").width / 100;
  pen.font = `${(T.tw / per).toFixed(2)}px ${MONO}`;
  T.dpr = ratio;
  shape(true);
}

/// The picture's dots are small, so while it is still nearly flat the canvas needs to be as sharp as the terminal.
/// Cubes cost next to nothing; reality does, and gets the usual size back before it arrives.
function sharpen() {
  if (!worldPen) return;
  const u = state()[4],
    close = (!W.pixels && u > 0 && u < 0.5) || (u === 0 && W.crisp);
  if (close === !!W.crisp) return;
  W.crisp = close;
  shape(true);
}

/// Picks a size for the world canvas: as many pixels as this machine draws comfortably.
function shape(force) {
  if (!worldPen) {
    W.wide = world.width = tty.width;
    W.high = world.height = tty.height;
    W.buf ||= grab(16);
    place();
    return;
  }
  const want =
      W.pixels ||
      (W.crisp
        ? Math.max(W.budget, Math.min(2.2e6, W.budget * 3))
        : W.still
          ? Math.max(W.budget, Math.min(W.fine, W.budget * 5))
          : W.budget),
    a = tty.width / tty.height;
  let high = Math.round(Math.sqrt(want / a)),
    wide = Math.round(high * a);
  if (wide > tty.width) {
    wide = tty.width;
    high = tty.height;
  }
  if (!force && Math.abs(wide - W.wide) < W.wide * 0.07) return;
  if (W.buf && W.kept) w.blood_free(W.buf, W.kept);
  W.wide = world.width = wide;
  W.high = world.height = high;
  W.buf = grab((W.kept = wide * high * 4));
  place();
}
function place() {
  const k = W.wide / tty.width;
  w.ew_size(game, T.cols, T.rows, T.scale, 0, 0, 1, 1);
  w.ew_state(game, vital, 16);
  const s = state();
  w.ew_size(
    game,
    T.cols,
    T.rows,
    T.scale,
    (T.x + s[0] * T.tw) * k,
    (T.y + s[1] * T.th) * k,
    (T.cw / 2) * k,
    (T.ch / 4) * k
  );
}

const LINES = {
  0x2500: [1, 1, 0, 0],
  0x2502: [0, 0, 1, 1],
  0x250c: [0, 1, 0, 1],
  0x2510: [1, 0, 0, 1],
  0x2514: [0, 1, 1, 0],
  0x2518: [1, 0, 1, 0]
};
function letters(clear) {
  const now = new Uint32Array(w.memory.buffer, T.cells, T.was.length),
    { cols, tw, th, x: ox, y: oy } = T;
  const line = Math.max(1, Math.round(tw / 9)),
    midX = Math.floor((tw - line) / 2),
    midY = Math.floor((th - line) / 2);
  const base = Math.round(th * 0.5 + tw * 0.58);
  for (let i = 0; i < now.length; i++) {
    const v = now[i];
    if (v === T.was[i] && !T.all) continue;
    T.was[i] = v;
    const x = ox + (i % cols) * tw,
      y = oy + Math.floor(i / cols) * th,
      ch = v & 0x1fffff,
      fg = (v >>> 21) & 7,
      bg = (v >>> 24) & 7;
    if (bg) {
      pen.fillStyle = INK[bg];
      pen.fillRect(x, y, tw, th);
    } else if (clear) pen.clearRect(x, y, tw, th);
    else {
      pen.fillStyle = "#000";
      pen.fillRect(x, y, tw, th);
    }
    if (!ch || ch === 32) continue;
    pen.fillStyle = INK[fg];
    const l = LINES[ch];
    if (l) {
      if (l[0] || l[1])
        pen.fillRect(l[0] ? x : x + midX, y + midY, l[0] && l[1] ? tw : l[0] ? midX + line : tw - midX, line);
      if (l[2] || l[3])
        pen.fillRect(x + midX, l[2] ? y : y + midY, line, l[2] && l[3] ? th : l[2] ? midY + line : th - midY);
    } else if (ch === 0x25cf || ch === 0x25cb) {
      pen.beginPath();
      pen.arc(x + tw / 2, y + th / 2, tw * 0.42, 0, 7);
      if (ch === 0x25cf) pen.fill();
      else {
        pen.strokeStyle = INK[fg];
        pen.lineWidth = line;
        pen.stroke();
      }
    } else pen.fillText(String.fromCodePoint(ch), x, y + base);
  }
}
function picture(s) {
  const now = new Uint8Array(w.memory.buffer, dots, DOTS);
  let same = !T.all;
  if (same)
    for (let i = 0; i < DOTS; i += 1)
      if (now[i] !== T.seen[i]) {
        same = false;
        break;
      }
  if (same) return;
  T.seen.set(now);
  for (let i = 0; i < DOTS; i++) stillDots[i] = DOT[now[i]];
  stillPen.putImageData(stillData, 0, 0);
  pen.imageSmoothingEnabled = false;
  pen.drawImage(still, T.x + s[0] * T.tw, T.y + s[1] * T.th, 159 * T.cw, 33 * T.ch);
}

// ---- sounds ---------------------------------------------------------------------------------------------------------
// Everything heard is made in cavern.wasm, twice: once as a speaker the size of a coin would say it, once as the mountain does.
// So is the music: five pieces, kept at half the rate of the rest, each a channel for the speaker and one for either ear.
const SOUNDS =
  "knock3 answer answer2 many pipe take door door3 coins lift steps halt paper clang thaw gate refill point pulse1 pulse2 pulse3 rapid bolt shatter freeze throw shiftin shiftout key kettle fire rumble water swell halted strand snap crash flap creak".split(
    " "
  );
const LOOPS = { fire: 8.31, rumble: 8.31, water: 8.31 },
  AIR = 80,
  TUNES = { dark: [92, 93], bright: [94, 95] },
  BAND = 100,
  SLOW = 22050,
  OVER = 4;
["opening", "home", "snow", "deep", "wizard"].forEach((n, k) => (TUNES[n] = [0, 1, 2].map(i => BAND + k * 3 + i)));
const speaker = {
  on: null,
  made: new Map(),
  asked: new Map(),
  loops: new Map(),
  room: -1,
  air: null,
  tune: "",
  quiet: query.has("quiet"),
  chores: [],
  had: [],
  turn: 0
};
/// A second copy of the program, in a thread of its own, does nothing but make sounds, so that no picture waits for one. Without threads
/// they are made here, all but the music: that takes too long.
const sound = (i, w) => {
  const n = w.ew_sound(i, 0, 0),
    out = new Float32Array(n),
    p = w.blood_alloc(Math.max(n * 4, 16), 16) >>> 0;
  w.ew_sound(i, p, n);
  out.set(new Float32Array(w.memory.buffer, p, n));
  w.blood_free(p, Math.max(n * 4, 16));
  return [out, [out.buffer]];
};
const foundry = () => crew({ sound }, 1, PROGRAM, async (_, i) => (i < BAND ? sound(i, w)[0] : new Float32Array(0)));
/// Sound number i, made now or long ago.
function sample(i) {
  if (speaker.made.has(i)) return Promise.resolve(speaker.made.get(i));
  if (!speaker.asked.has(i))
    speaker.asked.set(
      i,
      speaker.smith("sound", i).then(data => arrived(i, data))
    );
  return speaker.asked.get(i);
}
function arrived(i, data) {
  let b = null;
  if (data.length) {
    b = new AudioBuffer({ length: data.length, sampleRate: i < BAND ? 44100 : SLOW });
    b.copyToChannel(data, 0);
  }
  speaker.made.set(i, b);
  speaker.asked.delete(i);
  // one more for later, whenever nobody is waiting
  while (!speaker.asked.size && speaker.chores.length) {
    const c = speaker.chores.shift();
    if (speaker.made.has(c)) continue;
    speaker.smith.alone() ? setTimeout(sample, 60, c) : sample(c);
    break;
  }
  return b;
}
function wake() {
  if (speaker.quiet) return;
  if (speaker.on) {
    if (speaker.on.state !== "running") speaker.on.resume();
    return;
  }
  const A = globalThis.AudioContext;
  if (!A) return;
  // an iPhone set to silent mutes a page like this one, unless it says that its sound is what it is for
  if (navigator.audioSession) navigator.audioSession.type = "playback";
  const on = (speaker.on = new A({ latencyHint: "interactive" }));
  speaker.out = on.createDynamicsCompressor();
  speaker.out.threshold.value = -10;
  speaker.out.ratio.value = 6;
  speaker.out.connect(on.destination);
  speaker.real = on.createGain();
  speaker.real.gain.value = inside ? 1 : 0;
  speaker.real.connect(speaker.out);
  speaker.box = on.createGain();
  speaker.box.gain.value = inside ? 0 : 1;
  speaker.box.connect(speaker.out);
  // what is heard first is made first. What goes on and on is only ever heard as the mountain says it
  speaker.chores = ["key", "shiftin", "shiftout", ...SOUNDS].flatMap(n => {
    const i = SOUNDS.indexOf(n) * 2;
    return LOOPS[n] ? [i + 1] : [i, i + 1];
  });
  breathe();
  music(speaker.want ?? "");
  sample(speaker.chores.shift());
}
function begin(buffer, to, loopEnd, at = 0, from = 0) {
  const s = speaker.on.createBufferSource();
  s.buffer = buffer;
  if (loopEnd) {
    s.loop = true;
    s.loopEnd = loopEnd;
  }
  s.connect(...[to].flat());
  s.start(at, from);
  return s;
}
function play(name, gain = 1) {
  const i = SOUNDS.indexOf(name),
    t = performance.now();
  if (i < 0 || !speaker.on) return;
  const now = b => {
    if (!b || performance.now() - t > 500) return;
    const g = speaker.on.createGain();
    g.gain.value = gain;
    g.connect(speaker.out);
    if (name !== "halt") {
      begin(b, g);
      return;
    }
    // a footstep: never twice the same, and duller on boards and stone than in snow
    const room = state()[5],
      dull = inside ? [520, 0, 1500, 1900, 2100, 0][room] : 0;
    let to = g;
    g.gain.value = (inside ? 0.5 : 0.28) * (0.8 + Math.random() * 0.4);
    if (dull) {
      to = speaker.on.createBiquadFilter();
      to.type = "lowpass";
      to.frequency.value = dull;
      to.connect(g);
      g.gain.value *= 1.5;
    }
    begin(b, to).playbackRate.value = 0.88 + Math.random() * 0.24;
  };
  const k = i * 2 + (inside || name.startsWith("shift") ? 1 : 0);
  speaker.made.has(k) ? now(speaker.made.get(k)) : sample(k).then(now);
}
function turnTo(node, v, secs) {
  const t = speaker.on.currentTime;
  node.gain.cancelScheduledValues(t);
  node.gain.setValueAtTime(node.gain.value, t);
  node.gain.linearRampToValueAtTime(v, t + secs);
}
/// A sound that goes on until told otherwise.
function hold(name, gain, secs = 1) {
  if (!speaker.on) return;
  let l = speaker.loops.get(name);
  if (!l) {
    if (!gain) return;
    l = speaker.on.createGain();
    l.gain.value = 0;
    l.connect(speaker.real);
    speaker.loops.set(name, l);
    sample(SOUNDS.indexOf(name) * 2 + 1).then(b => b && begin(b, l, LOOPS[name]));
  }
  turnTo(l, gain, secs);
}
/// The air of the room we are in, left and right.
async function breathe(room = speaker.room) {
  speaker.room = room;
  if (!speaker.on || room < 0) return;
  if (speaker.air) {
    const old = speaker.air;
    turnTo(old, 0, 1.2);
    for (const p of old.players) p.stop(speaker.on.currentTime + 1.5);
    setTimeout(() => old.disconnect(), 1500);
  }
  const g = (speaker.air = speaker.on.createGain()),
    m = speaker.on.createChannelMerger(2);
  g.gain.value = 0;
  g.players = [];
  m.connect(g).connect(speaker.real);
  const [l, r] = await Promise.all([0, 1].map(side => sample(AIR + room * 2 + side)));
  if (speaker.air !== g) return;
  g.players = [begin(l, [m, 0, 0], 11.5), begin(r, [m, 0, 1], 11.5)];
  turnTo(g, 1, 2);
}
/// The music plays in both worlds at once; the switch only decides which of them is heard. It comes in and goes out slowly, but for two things:
/// the opening is written to its film, and when he is frozen everything stops.
async function music(name) {
  if (speaker.want !== name) speaker.had.push(name);
  speaker.want = name;
  if (!speaker.on || speaker.tune === name) return;
  const was = speaker.tune,
    t = speaker.on.currentTime,
    out = !name ? (root.classList.contains("dead") ? 0.35 : 1.2) : 2.8;
  speaker.tune = name;
  const turn = ++speaker.turn,
    drop = n => {
      if (n !== speaker.tune) for (const i of TUNES[n] ?? []) speaker.made.delete(i);
    };
  if (speaker.band) {
    const old = speaker.band;
    speaker.band = null;
    for (const g of old.gains) turnTo(g, 0, out);
    for (const s of old.players) s.stop(t + out + 0.1);
  }
  // it takes no time to make again, and a good deal of room to keep
  drop(was);
  if (!name) return;
  const all = await Promise.all(TUNES[name].map(sample));
  if (turn !== speaker.turn || all.some(b => !b)) return drop(name);
  strike_up(name, all, name === "opening" ? 0 : was ? 2.8 : 1.5);
}
/// Starts it, with the film if it belongs to one.
function strike_up(name, all, secs) {
  const once = name === "opening",
    from = once ? Math.max(clock(), 0) : 0,
    now = speaker.on.currentTime,
    at = now + 0.05,
    round = once ? 0 : all[0].duration - (all.length > 2 ? OVER : 1.46),
    band = (speaker.band = { gains: [], players: [], all, began: at - from });
  const box = speaker.on.createGain(),
    real = speaker.on.createGain(),
    ears = speaker.on.createChannelMerger(2);
  box.connect(speaker.box);
  real.connect(speaker.real);
  ears.connect(real);
  for (const [g, v] of [
    [box, 1],
    [real, all.length > 2 ? 1 : 0.9]
  ]) {
    g.gain.setValueAtTime(secs ? 0 : v, now);
    if (secs) g.gain.linearRampToValueAtTime(v, at + secs);
    band.gains.push(g);
  }
  const to = all.length > 2 ? [box, [ears, 0, 0], [ears, 0, 1]] : [box, real];
  all.forEach((b, k) => band.players.push(begin(b, to[k], round, at, from + 0.05)));
}
/// Films stop and start as they please. If the music has lost its place in one, it finds it again.
function keep_time(at) {
  const b = speaker.band;
  if (speaker.tune !== "opening" || !b || Math.abs(speaker.on.currentTime - b.began - at) < 0.35) return;
  for (const g of b.gains) turnTo(g, 0, 0.2);
  for (const s of b.players) s.stop(speaker.on.currentTime + 0.25);
  strike_up("opening", b.all, 0.3);
}

// ---- rooms ----------------------------------------------------------------------------------------------------------
let ROOMS = null,
  asked = null;
const lite = query.has("lite") || (navigator.deviceMemory ?? 8) <= 2 || /iPhone|iPad|Android/.test(navigator.userAgent);
/// Pictures are unpacked by threads of their own, so that walking never waits for one.
const develop = async (e, w) => {
  if (e.kind === 2) {
    // the distances, and what the program works out from them for itself
    const n = e.m * e.m * 6 * 3,
      a = w.blood_alloc(e.data.byteLength + 16, 16) >>> 0,
      b = w.blood_alloc(n * 4, 16) >>> 0;
    new Uint8Array(w.memory.buffer, a, e.data.byteLength).set(new Uint8Array(e.data));
    const made = w.ew_depth(a, e.data.byteLength, e.m, b, n),
      out = new Uint32Array(w.memory.buffer, b, made).slice();
    w.blood_free(a, e.data.byteLength + 16);
    w.blood_free(b, n * 4);
    return [out, [out.buffer]];
  }
  const image = await createImageBitmap(new Blob([e.data], { type: "image/jpeg" }), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none"
  });
  const wide = image.width * e.k,
    high = image.height * e.k,
    p = new OffscreenCanvas(wide, high).getContext("2d", { willReadFrequently: true });
  p.imageSmoothingQuality = "high";
  p.drawImage(image, 0, 0, wide, high);
  image.close();
  const all = new Uint32Array(p.getImageData(0, 0, wide, high).data.buffer);
  if (e.kind === 0) return [all, [all.buffer]];
  if (e.kind === 1) {
    const n = e.l * e.l * 6,
      out = new Uint32Array(n);
    for (let i = 0; i < n; i++) out[i] = (all[i] & 255) | (e.lights > 1 ? (all[n + i] & 255) << 8 : 0);
    return [out, [out.buffer]];
  }
  // moments come tiled; the game wants them one after another
  const s = e.s,
    sw = s.w * e.k,
    sh = s.h * e.k,
    tiles = e.kind === 5 ? s.count * 2 : s.count;
  let out = new Uint32Array(sw * sh * tiles);
  for (let i = 0; i < tiles; i++)
    for (let y = 0; y < sh; y++) {
      const from = ((Math.floor(i / s.across) * sh + y) * s.across + (i % s.across)) * sw;
      out.set(all.subarray(from, from + sw), (i * sh + y) * sw);
    }
  if (e.kind === 5) {
    // the second half are outlines: they go into the last byte, and weaken the colours
    const half = out.length / 2,
      cut = new Uint32Array(half);
    for (let i = 0; i < half; i++) {
      const a = out[half + i] & 255;
      if (a < 6) continue;
      const c = out[i];
      cut[i] =
        a > 248
          ? (c & 0xffffff) | 0xff000000
          : ((((c & 255) * a) >> 8) |
              ((((c >> 8) & 255) * a) & 0xff00) |
              (((((c >> 16) & 255) * a) & 0xff00) << 8) |
              (a << 24)) >>>
            0;
    }
    out = cut;
  }
  return [out, [out.buffer]];
};
let unpackers = null;
const unpack = e => (unpackers ??= crew({ develop }, 2, PROGRAM))("develop", e);

/// Pictures waiting to be handed to the game, a slice in every frame.
const belt = [],
  SLICE = 1 << 16,
  slice = grab(SLICE * 4);
let room = -1,
  turn = 0,
  plan = "";
function carry(ms) {
  const until = performance.now() + ms;
  while (belt.length && performance.now() < until) {
    const b = belt[0];
    if (b.turn !== turn) {
      belt.shift();
      b.done();
      continue;
    }
    if (b.room !== room) return; // he is not there yet
    if (!b.at) w.ew_open(game, b.room, b.post, b.kind, b.data.length);
    b.at ??= 0;
    const part = b.data.subarray(b.at, b.at + SLICE);
    new Uint32Array(w.memory.buffer, slice, part.length).set(part);
    w.ew_fill(game, slice, part.length);
    b.at += SLICE;
    if (b.at < b.data.length) continue;
    const s = b.s ?? {},
      k = b.k;
    w.ew_shut(game, b.n, s.x * k || 0, s.y * k || 0, s.w * k || 0, s.h * k || 0, s.count ?? 0, s.first ?? 0);
    belt.shift();
    b.done();
  }
}
/// Gets a room ready, nearest places first, and straight after the first of them whoever stands in it. What has already
/// happened there comes before the picture it is laid into.
async function furnish(r, order, title) {
  asked = [r, order, title];
  if (!worldPen) {
    stage?.want(r);
    return;
  }
  ROOMS ??= JSON.parse(new TextDecoder().decode(await bytes("assets/rooms.json")));
  if (`${r} ${order}` === plan) return;
  plan = `${r} ${order}`;
  const mine = ++turn,
    dir = `assets/r${r}/`,
    near = order.split(",").map(Number);
  const list = ROOMS[r]
    .filter(e => near.includes(e.post))
    .sort((a, b) => ((near.indexOf(a.post) + 99) % 99) - ((near.indexOf(b.post) + 99) % 99));
  const those = list.filter(e => e.cast),
    jobs = [[list[0]], ...those.map(e => [e, true]), ...list.slice(1, title ? 3 : undefined).map(e => [e])]; // nobody walks about behind the title
  const load = async ([e, stands]) => {
    const k = lite && e.n > 512 ? 0.5 : 1,
      at = `${dir}${e.post}`;
    const parts = (
      stands
        ? [{ kind: 5, path: `${at}c.jpg`, s: e.cast, k, n: e.cast.n * k }]
        : [
            { kind: 2, path: `${at}.dep`, m: e.m, n: e.m },
            e.sheet && { kind: 3, path: `${at}s.jpg`, s: e.sheet, k, late: r === 5 },
            e.glow && { kind: 4, path: `${at}g.jpg`, s: e.glow, k: 1 },
            e.lights && { kind: 1, path: `${at}l.jpg`, l: e.l, lights: e.lights, n: e.l, k: 1 },
            { kind: 0, path: `${at}.jpg`, k, n: e.n * k }
          ]
    )
      .filter(Boolean)
      .sort((a, b) => !!a.late - !!b.late);
    await Promise.all(
      parts.map(async q => {
        q.data = await bytes(q.path);
      })
    );
    if (mine !== turn) return;
    const made = parts.map(q => unpack({ k: 1, ...q }));
    for (const [i, q] of parts.entries()) {
      const data = await made[i];
      if (mine !== turn) return;
      await new Promise(done => belt.push({ ...q, k: q.k ?? 1, data, room: r, post: e.post, turn: mine, done }));
    }
  };
  await Promise.all(
    [0, 1].map(async () => {
      for (let e; mine === turn && (e = jobs.shift());)
        try {
          await load(e);
        } catch (x) {
          console.error(x);
        }
    })
  );
  if (mine === turn) stock(title ? [0] : NEXT[r], r);
}
/// Fetches what comes next in the story while there is time.
const NEXT = [[1], [2, 5], [3], [4], [5], []];
async function stock(next, r) {
  for (const n of next) {
    for (const e of ROOMS[n])
      for (const x of ["", "l", "s", "g", "c"])
        if (!x || e[{ l: "lights", s: "sheet", g: "glow", c: "cast" }[x]]) {
          await bytes(`assets/r${n}/${e.post}${x}.jpg`, true).catch(() => {});
          if (!x) await bytes(`assets/r${n}/${e.post}.dep`, true).catch(() => {});
          if (room !== r) return;
        }
  }
}

// ---- films ----------------------------------------------------------------------------------------------------------
// how long each one is, for when the terminal has to keep the time itself: it draws its own films, and needs no video for that
const FILMS = { knocks: 34.6, throw: 10.8, kettle: 8, water: 7, door: 8, fall: 10.4 };
const film = $("film");
let rolling = "",
  ends = 0,
  cues = [],
  seen = false,
  leaving = 0,
  wanted = "",
  alone = -1;
const rolled = []; // every film asked for, and whether it could be shown
// what is heard in each film, and when: a sound, or a loop turned up or down
const SCORE = {
  knocks: [
    [0, "air", 1],
    [10.6, "air", 2],
    [13, "answer2", 0.8],
    [17, "answer2", 0.5],
    [19.6, "air", 0],
    [30.2, "answer", 1.6]
  ],
  throw: [
    [0.5, "pulse2", 0.7],
    [1.5, "pulse3", 0.8],
    [2.6, "swell", 0.8],
    [4.5, "shatter", 1],
    [4.55, "bolt", 0.8],
    [4.7, "thaw", 1],
    [5, "rumble", null, 0.8],
    [7.4, "shatter", 0.7],
    [9.2, "rumble", null, 0]
  ],
  kettle: [
    [0, "fire", null, 0.8],
    [0.2, "kettle", 1]
  ],
  water: [
    [0, "water", null, 0.9],
    [0.1, "rumble", null, 0.35]
  ],
  fall: [
    [0.45, "lift", 1],
    [0.7, "rumble", null, 0.45],
    [5.95, "rumble", null, 0],
    [5.98, "halted", 1],
    [6.85, "strand", 0.8],
    [7.2, "strand", 0.9],
    [7.48, "strand", 1],
    [7.72, "strand", 1],
    [7.93, "strand", 1],
    [8.25, "snap", 1],
    [9.8, "crash", 1]
  ],
  door: [
    [0, "fire", null, 0.8],
    [0.8, "door", 0.9],
    [2.1, "halt", 0.5],
    [2.7, "halt", 0.4],
    [3.3, "halt", 0.5],
    [3.9, "halt", 0.4],
    [4.5, "halt", 0.5],
    [5.1, "halt", 0.35]
  ]
};
/// These are played from beginning to end in the very room, and which one that is. With a chip to draw it there is no film to show,
/// and none is run behind it to keep the time: that would only take from what the picture needs.
const PLAYED = { kettle: 0, door: 0, fall: 1 },
  played = name => name in PLAYED && inside && !!stage?.live.has(PLAYED[name]);
/// How far the film that is on has got.
const clock = () => (alone >= 0 ? alone : film.currentTime);
function cue(t) {
  while (cues.length && cues[0][0] <= t) {
    const [, name, gain, level] = cues.shift();
    if (name === "air") breathe(gain);
    else if (level !== undefined) hold(name, level);
    else play(name, gain);
  }
}
/// Has a film ready to start before it is asked for.
async function reel_in(name) {
  wanted = rolling || leaving ? name : "";
  if (wanted || film.dataset.name === name || !FILMS[name] || played(name)) return;
  try {
    await thread(name);
  } catch {
    delete film.dataset.name;
  }
}
/// Puts a film in the projector, if it is still that one that is wanted when it has been found.
async function thread(name) {
  film.dataset.name = name;
  const at = await reel_at(name);
  if (film.dataset.name === name) film.src = at;
}
const reels = {}; // in the one file: each film, unpacked once
const reel_at = name =>
  kept?.[`films/${name}.mp4`]
    ? (reels[name] ??= fetched(`films/${name}.mp4`).then(b =>
        URL.createObjectURL(new Blob([b], { type: "video/mp4" }))
      ))
    : `films/${name}.mp4`;
const unreel = () => {
  delete film.dataset.name;
  film.removeAttribute("src");
  film.load();
  if (wanted) reel_in(wanted);
};
async function roll(name) {
  rolling = name;
  ends = 25;
  seen = false;
  alone = -1;
  const note = { name, shown: false };
  rolled.push(note);
  root.classList.add("rolling");
  film.classList.toggle("snap", name === "throw"); // that one is a cut: the pod is in the air
  if (!FILMS[name]) return cut();
  cues = SCORE[name].slice();
  if (played(name)) {
    alone = 0;
    note.shown = seen = true;
    ends = 60;
    return;
  }
  try {
    if (film.dataset.name !== name || !film.getAttribute("src")) await thread(name);
    if (rolling !== name) return;
    film.currentTime = 0;
    await film.play();
    if (rolling === name) {
      note.shown = seen = true;
      ends = 60;
    }
  } catch (e) {
    if (rolling === name) lost(e.message ?? e);
  }
}
/// This browser won't play it. In the terminal view that is no loss.
function lost(why) {
  console.warn("film:", why);
  if (inside && !played(rolling)) cut();
  else if (alone < 0) {
    alone = 0;
    seen = true;
    ends = 60;
  }
}
function cut() {
  if (!rolling) return;
  const there = stage && inside && state()[14] > 1;
  rolling = "";
  alone = -1;
  root.classList.remove("rolling", "staged");
  cues = [];
  if (speaker.room !== room) breathe(room); // in the middle of the opening he is somewhere else
  hold("rumble", 0, 0.8);
  hold("water", 0, 0.8);
  film.pause();
  if (stage) stage.plain = inside && seen && !there && film.currentTime > 1;
  film.classList.remove("snap");
  if (inside && seen && !there) leaving = 2;
  else {
    leaving = 0;
    film.classList.remove("on");
    film.style.visibility = "hidden";
    unreel();
  }
  w.ew_film_done(game, +seen);
  // whoever began from inside has not seen how it is played yet: the opening was in the way
  if (landed && begun !== "0" && !tips++) tip();
}
film.onended = cut;
film.onerror = () => {
  if (rolling && film.getAttribute("src")) lost("it cannot be shown here");
};

// ---- what the game says to the page -----------------------------------------------------------------------------------
const hud = $("hud"),
  says = $("says"),
  root = document.documentElement;
let inside = false,
  landed = false,
  stay = false,
  fade = 0,
  pack = [],
  tips = 0,
  begun = "0";
const esc = s => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const touchy = matchMedia("(pointer: coarse)").matches;
if (touchy) {
  root.classList.add("touch");
  $("skip").textContent = "tap to skip";
}
const hear = {
  need(t) {
    const [r, order, title] = t.split(" ");
    room = +r;
    furnish(room, order, title);
    if (!rolling) breathe(room);
  },
  soon(t) {
    const [r, order] = t.split(" ");
    furnish(+r, order);
    says.style.opacity = 0;
    fade = 0;
  },
  goal(t) {
    $("goal").textContent = t;
  },
  note(t) {
    const n = $("note"),
      [much, why] = t.split("|");
    n.className = "";
    if (!t) return;
    n.innerHTML = `<b>${esc(much)}</b>${esc(why)}`;
    n.offsetWidth;
    n.className = much[0] === "-" ? "on less" : "on";
    const l = document.createElement("p");
    l.textContent = `${much}. ${why}.`;
    $("live").append(l);
  },
  /// Each sentence comes up by itself, softly.
  cap(t) {
    const c = $("cap");
    c.textContent = t;
    c.style.animation = "none";
    c.offsetWidth;
    c.style.animation = "";
    if (t) $("live").textContent = t;
  },
  card(t) {
    root.classList.toggle("carded", !!t);
    if (t) {
      $("card").textContent = t;
      $("live").textContent = t;
    }
  },
  /// The last page, and what leads on from it.
  end(t) {
    root.classList.toggle("ended", !!t);
    if (!t) {
      $("end").innerHTML = "";
      return;
    }
    document.exitPointerLock?.();
    const [good, line, tally, found, missed, again] = t.split("|"),
      key = k => (touchy ? "" : `<kbd>${k}</kbd>`);
    $("end").innerHTML =
      `<h1>THE END</h1><p class="line">${esc(line)}</p><p>${esc(tally)}</p><p class="small">${esc(found)}<br>${esc(missed)}</p><nav><button data-k="1001">${key("Enter")}${esc(again)}</button>${good === "1" ? "" : `<button data-k="1008">${key("Esc")}back to the title</button>`}</nav><i class="studio" role="img" aria-label="Type O Games"></i>`;
    $("live").textContent = `The end. ${line} ${tally}, ${found}.`;
  },
  asks(t) {
    root.classList.toggle("asking", !!t);
    $("choice").innerHTML = t
      ? t
          .split("|")
          .map(
            (c, i) =>
              `<button data-c="${esc(c)}"><kbd>${touchy ? "" : t === "yes|no" ? c[0].toUpperCase() : i + 1}</kbd>${esc(c)}</button>`
          )
          .join("")
      : "";
  },
  hush() {
    says.textContent = "";
    root.classList.remove("crowded");
    $("live").textContent = "";
  },
  say(t) {
    if (inside) t = t.replace(/ \?/g, "?");
    const p = document.createElement("p");
    p.textContent = t;
    says.append(p);
    says.classList.toggle("long", says.textContent.length > 280);
    says.style.opacity = 1;
    root.classList.toggle("crowded", says.offsetTop < innerHeight * 0.68);
    const l = document.createElement("p");
    l.textContent = t;
    $("live").append(l);
    fade = performance.now() + 3600 + says.textContent.length * 70;
  },
  sound(n) {
    play(n);
    if (inside) knocks({ knock3: 3, answer: 3, answer2: 3, door3: 3, many: 6 }[n]);
  },
  film: roll,
  skip: cut,
  reel: reel_in,
  tune: music,
  // words that ask for something stay until it is done
  dead() {
    root.classList.add("dead");
    stay = true;
    $("again").textContent = touchy ? "tap to try again" : "Press any key to try again";
  },
  alive() {
    root.classList.remove("dead");
    stay = false;
    fade = 1;
  },
  view(v) {
    inside = v === "1";
    root.classList.toggle("inside", inside);
    hands();
    if (inside && !touchy) lock();
    if (speaker.on) {
      turnTo(speaker.real, +inside, inside ? 2.4 : 1.2);
      turnTo(speaker.box, +!inside, inside ? 0.5 : 1.8);
    }
    if (!inside) {
      landed = false;
      hud.classList.remove("on");
      document.exitPointerLock?.();
    }
    document.querySelector("#pads .shift").textContent = inside ? "step back" : "step inside";
  },
  landed(v) {
    landed = v === "1";
    hud.classList.toggle("on", landed);
    hands();
    if (landed && (begun === "0" || tips++ < 3)) tip();
  },
  focus(f) {
    root.classList.toggle("aimed", !!f);
    const [name, does, look] = f.split("|");
    root.classList.toggle("reading", does === "put it away");
    if (f)
      $("aim").innerHTML = touchy
        ? `<b>${esc(does === "put it away" ? "tap to put it away" : name)}</b>`
        : `<span><kbd>E</kbd>${esc(does)}</span>${look && look !== does ? `<span><kbd>Q</kbd>${esc(look)}</span>` : ""}`;
  },
  line(l) {
    hands();
    $("ask").classList.toggle("on", !!l);
    $("ask").innerHTML = l
      ? `&gt; ${esc(l.slice(1))}<i></i>${l.length > 24 || touchy ? "" : "<small><kbd>Enter</kbd>do it<kbd>Esc</kbd>walk on</small>"}`
      : "";
  },
  pack(p) {
    const [told, place, points, ...things] = p.split("|");
    pack = told.split(" ");
    const [started, , , , , , , won, over] = pack;
    if (won === "0") hold("fire", 0); // the stove is cold until the furnace burns
    if (started !== begun) {
      begun = started;
      $("tips").classList.remove("on");
      if (landed) tip();
    }
    if (root.classList.toggle("over", over === "1")) {
      stay = true;
      $("again").textContent = touchy ? "tap to go on" : "Enter to go on";
    } else if (!root.classList.contains("dead")) stay = false;
    $("carry").innerHTML = things.map(t => (/warm$/.test(t) ? `<span class="warm">${t}</span>` : t)).join("<br>");
    $("place").innerHTML = `${place}<br>${points}`;
  }
};
/// Knocks can be seen as well as heard.
function knocks(n) {
  if (!n) return;
  const e = $("beats");
  e.innerHTML = Array.from(
    { length: n },
    (_, i) => `<i style="animation-delay:${(i * (n > 3 ? 0.2 : 0.36)).toFixed(2)}s"></i>`
  ).join("");
}
/// How it is played, a word at a time: each word goes once he has done what it says, and does not come back. Behind the title there is only one thing to do.
const TIPS = [
    ["walk", "WASD", "walk"],
    ["run", "Shift", "run"],
    ["look", "mouse", "look around"],
    ["use", "E", "or click to use"],
    ["type", "/", "type a command"],
    ["tab", "Tab", "step back out"]
  ],
  knows = {};
function tip() {
  const title = begun === "0",
    left = title
      ? [
          ["", "Enter", "begin"],
          ["", "Tab", "step back out"]
        ]
      : TIPS.filter(t => !(knows[t[0]] >= 1));
  if (!touchy && !left.length) return $("tips").classList.remove("on");
  $("tips").innerHTML = touchy
    ? `<span>${title ? "tap to begin" : "drag to look, tap to act"}</span>`
    : left
        .map(
          ([k, key, what]) =>
            `<span data-k="${k}">${key === "WASD" ? [...key].map(c => `<kbd>${c}</kbd>`).join("") : `<kbd>${key}</kbd>`}${what}</span>`
        )
        .join("");
  $("tips").classList.add("on");
  clearTimeout(tip.t);
  if (!title) tip.t = setTimeout(() => $("tips").classList.remove("on"), touchy ? 9000 : 16000);
}
function learnt(k, much = 1) {
  if (!k || knows[k] >= 1) return;
  knows[k] = (knows[k] ?? 0) + much;
  if (knows[k] >= 1) $("tips").querySelector(`[data-k="${k}"]`)?.classList.add("done");
}
function post() {
  const n = w.ew_poll(game, mail, 1 << 16);
  if (!n) return;
  for (const l of new TextDecoder().decode(new Uint8Array(w.memory.buffer, mail, n)).split("\n")) {
    if (!l) continue;
    const at = l.indexOf(" "),
      k = at < 0 ? l : l.slice(0, at);
    hear[k](at < 0 ? "" : l.slice(at + 1));
  }
}

// ---- hands ----------------------------------------------------------------------------------------------------------
const KEYS = {
  Enter: 1001,
  Backspace: 1002,
  ArrowUp: 1003,
  ArrowDown: 1004,
  ArrowLeft: 1005,
  ArrowRight: 1006,
  Tab: 1007,
  Escape: 1008
};
/// Keys held down in the real view, by where they are on the keyboard: walking, and turning the head.
const held = new Set(),
  FEET = {
    KeyW: 1,
    KeyA: 1,
    KeyS: 1,
    KeyD: 1,
    ArrowUp: 1,
    ArrowDown: 1,
    ArrowLeft: 1,
    ArrowRight: 1,
    ShiftLeft: 1,
    ShiftRight: 1
  };
let edge = [0, 0],
  sent = "";
function hands() {
  const h = k => +held.has(k),
    free = landed && !$("ask").classList.contains("on"),
    v = free
      ? [
          h("KeyD") - h("KeyA"),
          h("KeyW") - h("KeyS"),
          h("ShiftLeft") | h("ShiftRight"),
          h("ArrowRight") - h("ArrowLeft") + edge[0],
          h("ArrowUp") - h("ArrowDown") + edge[1]
        ]
      : [0, 0, 0, 0, 0];
  // what the head does is told as a push to the right and downward
  if (`${v}` !== sent) {
    if (v[0] || v[1]) learnt("walk", 0.34);
    if (v[2] && (v[0] || v[1])) learnt("run");
    sent = `${v}`;
    w.ew_walk(game, v[0], v[1], v[2], v[3], -v[4]);
  }
}
addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (FEET[e.code]) {
    held.add(e.code);
    if (
      landed &&
      !$("ask").classList.contains("on") &&
      !rolling &&
      !root.classList.contains("dead") &&
      !root.classList.contains("over")
    ) {
      e.preventDefault();
      wake();
      hands();
      return;
    }
  }
  const code = KEYS[e.key] ?? (e.key.length === 1 ? e.key.charCodeAt(0) : 0);
  if (!code) return;
  e.preventDefault();
  wake();
  if (e.repeat && (code === 1007 || (inside && code > 32 && !$("ask").classList.contains("on")))) return;
  if (landed && !$("ask").classList.contains("on"))
    learnt(
      code === 1007
        ? "tab"
        : code === 47
          ? "type"
          : (code === 101 || code === 69) && root.classList.contains("aimed")
            ? "use"
            : ""
    );
  w.ew_key(game, code);
});
addEventListener("keyup", e => {
  // a Mac says nothing of the others that are let go while this one is down
  if (e.key === "Meta") held.clear();
  held.delete(e.code);
  hands();
});
addEventListener("blur", () => {
  held.clear();
  hands();
});
let drag = null;
const locked = () => document.pointerLockElement === tty;
const middle = e =>
  w.ew_point(game, (e.clientX - innerWidth / 2) / (innerHeight / 2), (innerHeight / 2 - e.clientY) / (innerHeight / 2));
const LOOK = () => 2 * Math.atan(0.559 * Math.min(1.6, Math.max(1, (0.42 * innerHeight) / (0.559 * innerWidth)))); // the height of the view, in radians
tty.addEventListener("pointerdown", e => {
  wake();
  if (e.button) return; // the other one looks: contextmenu
  tty.setPointerCapture?.(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, far: 0, id: e.pointerId, touch: e.pointerType === "touch" };
});
addEventListener("pointermove", e => {
  if (!landed) return;
  if (locked()) {
    if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) {
      w.ew_look(game, e.movementX * 0.0021, e.movementY * 0.0021);
      learnt("look", Math.abs(e.movementX) * 0.0011);
    }
    return;
  }
  if (drag) {
    if (e.pointerId !== drag.id) return; // the other thumb is walking
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    drag.far += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.far > 6) {
      const q = drag.touch ? -1.25 : 1;
      w.ew_look(game, (dx * q * LOOK()) / innerHeight, (dy * q * LOOK()) / innerHeight);
    }
  } else if (!touchy) {
    // a page that may not keep the mouse still lets it look: by moving, and by resting near an edge
    if (e.movementX || e.movementY) {
      w.ew_look(game, e.movementX * 0.0026, e.movementY * 0.0026);
      learnt("look", Math.abs(e.movementX) * 0.0011);
    }
    const x = e.clientX / innerWidth,
      y = e.clientY / innerHeight,
      over = (v, r) => (v < r ? (v - r) / r : v > 1 - r ? (v - 1 + r) / r : 0);
    edge = [over(x, 0.14), -over(y, 0.1)];
    hands();
  }
});
document.addEventListener("pointerleave", () => {
  edge = [0, 0];
  hands();
});
addEventListener("pointerup", e => {
  wake(); // phones only allow sound once the finger comes up
  if (e.pointerId !== drag?.id) return;
  const was = drag;
  drag = null;
  if (was.far > 8) return;
  if (landed) {
    if (!was.touch && !locked()) lock();
    if (was.touch) {
      middle(e);
      w.ew_touch(game, 0);
      w.ew_point(game, 0, 0);
      return;
    }
    if (root.classList.contains("aimed")) learnt("use");
    w.ew_touch(game, 0);
  } else if (inside && !rolling && !root.classList.contains("carded")) {
    return;
  } else {
    const col = Math.floor((e.clientX * T.dpr - T.x) / T.tw),
      row = Math.floor((e.clientY * T.dpr - T.y) / T.th);
    w.ew_tap(game, Math.max(row, 0), Math.max(col, 0));
    if (touchy && !rolling && row >= T.rows * 0.3) $("type").focus({ preventScroll: true });
  }
});
addEventListener("pointercancel", e => {
  if (e.pointerId === drag?.id) drag = null;
});
for (const tap of ["touchend", "click"]) addEventListener(tap, wake, true); // the two that every phone counts as asking for sound
addEventListener("contextmenu", e => {
  e.preventDefault();
  if (e.target !== tty) return; // a thumb that rests on a button
  if (drag) drag.far = 9; // this was no tap
  if (landed) w.ew_touch(game, 1);
});
/// Asks the browser for the mouse. It may say no; everything works without it.
function lock() {
  if (locked()) return;
  try {
    tty.requestPointerLock?.()?.catch?.(() => {});
  } catch {}
}
document.addEventListener("pointerlockchange", () => {
  edge = [0, 0];
  hands();
  w.ew_point(game, 0, 0);
});
$("choice").addEventListener("pointerup", e => {
  const b = e.target.closest("button");
  if (!b) return;
  e.stopPropagation();
  drag = null;
  wake();
  command(b.dataset.c);
});
$("choice").addEventListener("pointerdown", e => e.stopPropagation());
$("end").addEventListener("pointerup", e => {
  const b = e.target.closest("button");
  e.stopPropagation();
  drag = null;
  wake();
  if (b) w.ew_key(game, +b.dataset.k);
});
$("end").addEventListener("pointerdown", e => e.stopPropagation());
$("type").addEventListener("input", e => {
  for (const c of e.target.value) w.ew_key(game, c.charCodeAt(0));
  e.target.value = "";
});
$("type").addEventListener("keydown", e => {
  if (e.key === "Enter") e.target.blur();
});
const button = (q, f) =>
  document.querySelector(`#pads ${q}`).addEventListener("click", () => {
    wake();
    f();
  });
button(".shift", () => w.ew_key(game, 1007));
for (const [q, k] of [
  [".fwd", "KeyW"],
  [".back", "KeyS"]
]) {
  const b = document.querySelector(`#pads ${q}`);
  b.addEventListener("pointerdown", e => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    held.add(k);
    hands();
  });
  for (const n of ["pointerup", "pointercancel", "lostpointercapture"])
    b.addEventListener(n, () => {
      held.delete(k);
      hands();
    });
}
button(".do", () => w.ew_touch(game, 0));
button(".look", () => w.ew_touch(game, 1));
let refit = 0;
addEventListener("resize", () => {
  clearTimeout(refit);
  refit = setTimeout(fit, 60);
});

/// From one room to the next without a chip: the last picture stays until the new one is there, and then lets it through.
function melt(s, dt) {
  const inside = s[4] >= 1 && !rolling && !root.classList.contains("carded");
  if (s[15] !== ghost.cuts && inside && ghost.was && !s[13]) {
    ghost.width = world.width;
    ghost.height = world.height;
    ghost.pen.drawImage(world, 0, 0);
    ghost.k = 1;
    ghost.age = 0;
  }
  ghost.cuts = s[15];
  ghost.was = inside;
  if (!ghost.k) return;
  ghost.age += dt;
  if (s[10] && ghost.age > 0.03) ghost.k = Math.max(0, ghost.k - dt / 0.7);
  if (!inside) ghost.k = 0;
  const k = ghost.k;
  ghost.style.opacity = k * k * (3 - 2 * k);
  ghost.style.transform = `scale(${1 + 0.1 * (1 - Math.exp(-2.2 * ghost.age))})`;
  ghost.style.visibility = k ? "visible" : "hidden";
}

// ---- the clock ------------------------------------------------------------------------------------------------------
let last = 0,
  cost = 9,
  rest = 9,
  stirred = 0,
  lazy = 0;
/// How long this screen shows one picture for, in thousandths: the usual gap between two frames, going by the last ones.
const gaps = [];
let usual = 16.7,
  till = 0,
  trying = null,
  readying = null;
function beat() {
  if (last > till && gaps.length > 20) {
    usual = Math.min(17.5, [...gaps].sort((a, b) => a - b)[gaps.length >> 1]);
    till = last + 2000;
  }
  return usual;
}
function frame(now, step) {
  const dt = step ?? Math.min((now - last) / 1000, 0.1);
  if (now > last) {
    gaps.push(now - last);
    if (gaps.length > 90) gaps.shift();
  }
  last = now;
  post(); // what a key has just set going is known before anything is drawn
  if (rolling) {
    // what happens where he is gets played in the very room, when there is a chip to draw it. A film that is only partly so keeps the time
    const on = inside && film.readyState > 1 && !(stage && state()[14] > 1);
    film.style.visibility = on ? "visible" : "hidden";
    film.classList.toggle("on", on);
    if (alone >= 0) alone += dt;
    const at = clock();
    if (alone >= 0 || film.readyState > 1) {
      cue(at);
      keep_time(at);
    }
    if (FILMS[rolling]) w.ew_film_at(game, at);
    ends -= dt;
    if (ends < 0 || (alone >= 0 && ((inside && !played(rolling)) || alone > FILMS[rolling]))) cut();
  }
  if (W.due) {
    const all = W.due > 1;
    W.due = 0;
    shape(all);
  }
  sharpen();
  carry(inside ? 2 : 6);
  const t0 = performance.now();
  // the last picture of a film stays until the room behind it is there, and then lets it through
  if (leaving && !rolling) {
    if (leaving > 1.5) {
      if ((!stage || stage.pictures) && state()[10]) leaving = 1;
      film.classList.add("on");
    } else {
      film.classList.remove("on");
      leaving -= dt / 0.9;
      if (leaving <= 0) {
        leaving = 0;
        film.style.visibility = "hidden";
        unreel();
      }
    }
  }
  if (stage) stage.prepare(inside && landed ? 1 : 4);
  const drew = worldPen
    ? w.ew_frame(game, dt, W.wide, W.high, W.buf, W.wide * W.high, T.cells, T.was.length, dots, DOTS)
    : w.ew_frame(game, dt, 0, 0, W.buf, 0, T.cells, T.was.length, dots, DOTS);
  post(); // and what this step of the clock has: a film that begins now must not find the next room drawn already
  w.ew_state(game, vital, 16);
  const s = state().slice(), // the program may ask for more room before this is done with, and what looks into it is lost
    u = s[4];
  if (ghost) melt(s, dt);
  const blind = u >= 1 && !s[10] && (!!s[13] || ghost?.k > 0);
  if (blind !== root.classList.contains("blind")) root.classList.toggle("blind", blind); // nothing to see yet: say so if it lasts
  if (rolling) root.classList.toggle("staged", inside && s[14] > 1);
  // he is home already when the opening begins, and the shot on the way there, and that is not for showing yet: what was there last stays until the film covers it
  const hushed = (rolling === "knocks" || rolling === "water") && inside && !s[14] && film.currentTime < 1.2;
  if (
    stage &&
    u > 0 &&
    !hushed &&
    (s[14] > 0 || !(rolling && inside && film.classList.contains("on") && film.currentTime > 1))
  )
    stage.draw(dt);
  if (stage && u === 0 && !rolling && stage.live.has(s[5])) {
    if (query.get("size")) stage.took ??= {};
    else if (!stage.took || trying) {
      trying ??= stage.measure(s[5], beat() < 12 ? 7 : 12);
      if (trying.next().done) trying = null;
    } else if (!stage.warmed && step === undefined) {
      readying ??= stage.ready();
      if (readying.next().done) {
        stage.warmed = true;
        readying = null;
      }
    }
  }
  if (stage && u >= 1 && !rolling && step === undefined && !query.has("size"))
    stage.pace(dt, beat() / 1000, !s[12] && s[5] !== 5 && !held.size);
  if (drew && !hushed) {
    // the picture is shown straight from the program's own memory
    if (
      !W.data ||
      W.data.data.buffer !== w.memory.buffer ||
      W.data.data.byteOffset !== W.buf ||
      W.data.width !== W.wide ||
      W.data.height !== W.high
    )
      W.data = new ImageData(new Uint8ClampedArray(w.memory.buffer, W.buf, W.wide * W.high * 4), W.wide, W.high);
    worldPen.putImageData(W.data, 0, 0);
  }
  const covered = rolling && inside,
    words = u < 1 && !covered;
  if (u > 0 || covered) {
    // the screen of the terminal is wiped once, to see the place through it. A busy graphics chip has been seen to lose that, so it is done again, twice
    if (T.mode !== 1) T.wiped = 0;
    if (T.mode !== 1 || (words && (++T.wiped === 4 || T.wiped === 14))) {
      pen.clearRect(0, 0, tty.width, tty.height);
      T.was.fill(0);
      T.all = words;
      T.mode = 1;
    }
    if (words) {
      letters(true);
      T.dirty = true;
    } else if (T.dirty) {
      pen.clearRect(0, 0, tty.width, tty.height);
      T.dirty = false;
    }
  } else {
    if (T.mode !== 0) {
      T.all = T.dirty = true;
      T.mode = 0;
    }
    if (T.all) {
      pen.fillStyle = "#000";
      pen.fillRect(0, 0, tty.width, tty.height);
    }
    letters(false);
    picture(s);
  }
  T.all = false;
  post();
  if (fade && now > fade && !stay && !root.classList.contains("asking")) {
    says.style.opacity = 0;
    fade = 0;
    root.classList.remove("crowded");
  }
  // more pixels on a fast machine, fewer on a slow one: from the next frame on, as a canvas that changes its size is wiped, and this one has just been drawn
  if (drew && !W.pixels && !W.crisp && step === undefined) {
    // Walking costs more than standing, so only moving frames decide how much this machine can do.
    // When he stands still the picture is kept and only the lights on it change, so it can be as sharp as the screen.
    const ms = performance.now() - t0,
      moving = s[12] || u < 1;
    if (moving) {
      cost += (ms - cost) * (ms > cost ? 0.15 : 0.05);
      stirred = now;
    } else rest += (ms - rest) * 0.1;
    const still = now - stirred > 300;
    if (still !== !!W.still) {
      W.still = still;
      rest = 9;
      lazy = now + 300;
      W.due = 2;
    } else if (now > lazy) {
      if (still) {
        if (rest > 13 && W.fine > W.budget) {
          W.fine *= 0.8;
          W.due ||= 1;
          lazy = now + 500;
          rest = 9;
        }
      } else if (cost > 12.5 && W.budget > 150e3) {
        W.budget *= 0.8;
        W.due ||= 1;
        lazy = now + 300;
        cost = 9.5;
      } else if (cost < 7 && W.budget < 1.4e6 && W.wide < tty.width) {
        W.budget *= 1.2;
        W.due ||= 1;
        lazy = now + 1200;
        cost = 8.5;
      }
    }
  }
}
fit();
tty.addEventListener("contextrestored", fit);
chip();
$("boot").remove();
reel_in("knocks");
// the music of the opening is there before anybody has pressed anything. Nobody plays on in an empty room
if (!speaker.quiet && globalThis.AudioContext) {
  speaker.smith = foundry();
  TUNES.opening.forEach(sample);
}
document.addEventListener("visibilitychange", () => {
  if (speaker.on) document.hidden ? speaker.on.suspend() : speaker.on.resume();
  if (rolling && seen && alone < 0) document.hidden ? film.pause() : film.play().catch(() => {});
});
let rehearsed = 0;
const loop = now => {
  requestAnimationFrame(loop); // first, so that nothing that goes wrong in one picture is the end of them all
  frame(now);
};
if (query.has("steps") || query.has("lab"))
  globalThis.lab = {
    w,
    game,
    command,
    state,
    W,
    step(n, dt = 1 / 60) {
      for (let i = 0; i < n; i++) frame(last + dt * 1000, dt);
    },
    key: c => w.ew_key(game, c),
    cost: () => cost,
    film: cut,
    rehearse(take, t, n = 10) {
      hud.style.display = "none";
      if (rehearsed !== take) {
        rehearsed = take;
        for (let i = 0; i < 30; i++) {
          w.ew_rehearse(game, take, 0);
          frame(last + 1e3 / 24, 1 / 24);
        }
      }
      w.ew_rehearse(game, take, t - 1 / 24);
      frame(last + 1e3 / 24, 1 / 24);
      for (let i = 0; i < n; i++) stage.draw(0);
    },
    told: () => pack,
    rolling: () => rolling,
    rolled,
    sheets: () => ROOMS,
    speaker,
    stage: () => stage
  };
if (!query.has("steps"))
  requestAnimationFrame(now => {
    last = now;
    loop(now);
  });
