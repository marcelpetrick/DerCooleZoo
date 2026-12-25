// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/* global window, document, localStorage, sessionStorage, Event, PerformanceObserver, WebGL2RenderingContext */

/**
 * Measures how fast the production build of the game runs, and whether it leaks.
 *
 *   node scripts/perf.mjs                                   every scenario, five runs each (about half an hour)
 *   node scripts/perf.mjs --scenario late --runs 5          one scenario; a comma separates several
 *   node scripts/perf.mjs --scenario late --headed --gpu    real graphics card, visible window
 *   node scripts/perf.mjs --url http://localhost:1234/      a server that already runs instead of a fresh build;
 *                                                           given twice, the runs alternate between both
 *
 * Scenarios: start (first screen), play (normal play), late (the largest game a player can reach),
 * soak (late for five minutes, memory and object counts every 30 s after a garbage collection),
 * hidden (late, hidden and shown again), sim (the rules alone in Node, no browser needed), all.
 *
 *   --seconds n   timed seconds per run (2; with --gpu 10; soak 300)
 *   --runs n      runs per scenario (5)
 *   --headed      visible window                           --gpu         real graphics card, not software WebGL
 *   --uncapped    no limit to the screen's frame rate      --channel c   browser channel, e.g. chrome
 *   --profile     CPU profile with file:line               --json file   write everything as JSON
 *
 * Every number is printed as median [smallest .. largest] over the runs. "script" is the game's own
 * work in a frame, "render" is Babylon's scene.render(); both are measured on the clock. The numbers
 * with "Cpu" are CPU time of the page's main thread per frame and stay useful on a busy machine. Without
 * --gpu the picture would be drawn in software, slowly. So the canvas gets a quarter of the pixels in
 * each direction, draw calls and blurred panels are left out once the game is ready, and every frame
 * moves the game by exactly 1/60 s (soak: 1/20 s), which gives every run the same work. Trust counts,
 * CPU time and memory then, not the frame time. With --gpu the game runs on the clock and draws
 * everything; the frame time is limited by the screen unless --uncapped is given.
 *
 * The late game is the largest zoo the rules allow: full size, nine pens with 24 animals of 16
 * species, 16 workers, 40 visitors, every free tile built over.
 *
 * The build goes to node_modules/.perf-build, dist/ is not touched. Own port: 4893.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { cpus, loadavg } from "node:os";
import { basename, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, URL } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { build, createServer, preview } from "vite";

const GAME = "DerCooleZoo";
const PORT = 4893;
const CHANNEL = "";
const LOCALE = "de-DE";
const SAVE_KEY = "dercoolezoo.save.v1";

/** The largest zoo the rules allow, built with the player's own commands. */
function largestZoo(rules, species) {
  const g = rules.createGame("rabbit");
  g.coins = 100000; // what a long game earns; every purchase below is still paid
  g.stars = 5;
  while (rules.expand(g));
  const job = (kind, p) => {
    if (!rules.command(g, kind, p)) return false;
    for (let i = 0; i < 400 && g.keeper.task; i++) rules.advance(g, 0.25);
    return true;
  };
  job("repair", { x: 3, z: 3 });
  for (let pass = 0; pass < 6; pass++)
    for (const p of rules.points(g))
      if (["weed", "rock", "stump", "tree"].includes(rules.tile(g, p).object))
        job("clear", p);
  // The keeper waits on the main path, outside every building site.
  rules.command(g, "walk", { x: 6, z: 5 });
  rules.advance(g, 20);
  // Pens in three rows with one-tile lanes between them; p is the clicked tile (second cell of the pen).
  const sites = [
    [7, 0],
    [12, 0],
    [0, 6],
    [5, 6],
    [10, 6],
    [0, 11],
    [5, 11],
    [10, 11],
  ];
  const themes = [
    "grass",
    "water",
    "sand",
    "grass",
    "tropical",
    "snow",
    "sand",
    "grass",
  ];
  sites.forEach(([x, z], i) => {
    if (!rules.buildEnclosure(g, themes[i], 4, { x: x + 1, z: z + 1 }))
      throw new Error(`pen ${i} failed: ${g.message}`);
  });
  // Helpers come before the free ground is built over: a new helper needs a free tile off the paths.
  const team = [
    "keeper",
    "cleaner",
    "vendor",
    "keeper",
    "cleaner",
    "vendor",
    "keeper",
    "cleaner",
    "gardener",
    "keeper",
    "cleaner",
    "vendor",
    "keeper",
    "cleaner",
    "vendor",
    "keeper",
  ];
  for (const role of team) {
    rules.hire(g, role);
    rules.advance(g, 6);
  }
  const penCells = new Set(
    rules
      .pens(g)
      .flat()
      .map((p) => `${p.x},${p.z}`),
  );
  const free = () =>
    rules
      .points(g)
      .filter(
        (p) => !penCells.has(`${p.x},${p.z}`) && rules.tile(g, p).object === "",
      );
  // All lanes become paths; every second free tile beside a path carries a building.
  const props = [
    "bench",
    "popcorn",
    "flowers",
    "trampoline",
    "tree",
    "drinks",
    "picnic",
    "carousel",
    "bin",
    "icecream",
    "tower",
    "swing",
    "plush",
    "sandbox",
    "climbing",
    "slide",
    "donation",
    "souvenir",
  ];
  let n = 0;
  for (const p of free()) {
    const lane =
      p.z === 10 ||
      p.z === 15 ||
      p.x === 4 ||
      p.x === 9 ||
      p.x === 14 ||
      p.z === 4 ||
      p.z === 5;
    if (lane) rules.build(g, n % 3 ? "path" : "familypath", p);
    else rules.build(g, props[n % props.length], p);
    n++;
  }
  for (const s of [...species].sort((a, b) => b.cost - a.cost))
    rules.adopt(g, s.id);
  for (let again = true; again;) {
    again = false;
    for (const s of species) if (rules.adopt(g, s.id)) again = true;
  }
  g.open = true;
  g.ticket = 1;
  for (let i = 0; i < 180; i++) rules.tick(g, 0.5);
  // The rules admit up to 40 guests. Fill the free path tiles with the records tick() creates.
  const lanes = rules.points(g).filter((p) => rules.isPath(g, p));
  for (let i = 0; g.visitors.length < 40 && i < lanes.length * 7; i += 7) {
    const p = lanes[i % lanes.length];
    if (rules.occupied(g, p)) continue;
    const id = g.nextId++;
    g.visitors.push({
      ...p,
      id,
      type: id % 3 === 0 ? "fan" : id % 3 === 1 ? "parent" : "child",
      family: id,
      happiness: 55,
      hunger: 75,
      energy: 80,
      fun: 65,
      age: 0,
      duration: 135,
      route: [],
      activity: "wave",
    });
  }
  return g;
}

/** A normal evening: one more pen, a few animals, some things to do and two helpers. */
function smallZoo(rules) {
  const g = rules.createGame("rabbit");
  g.coins = 400;
  g.stars = 2;
  const job = (kind, p, id = 0) => {
    if (!rules.command(g, kind, p, id)) return false;
    for (let i = 0; i < 400 && g.keeper.task; i++) rules.advance(g, 0.25);
    return true;
  };
  job("repair", { x: 3, z: 3 });
  for (const p of rules.points(g))
    if (
      p.z >= 6 &&
      p.z <= 9 &&
      p.x < 9 &&
      ["weed", "rock", "stump", "tree"].includes(rules.tile(g, p).object)
    )
      job("clear", p);
  rules.command(g, "walk", { x: 6, z: 5 });
  rules.advance(g, 20);
  if (!rules.buildEnclosure(g, "grass", 4, { x: 5, z: 7 }))
    throw new Error("pen failed " + g.message);
  for (const id of ["goat", "guinea", "raccoon", "rabbit"]) rules.adopt(g, id);
  for (const [id, x, z] of [
    ["bench", 0, 6],
    ["popcorn", 1, 6],
    ["trampoline", 2, 6],
    ["flowers", 3, 6],
    ["bin", 3, 7],
  ])
    rules.build(g, id, { x, z });
  for (const role of ["keeper", "cleaner"]) rules.hire(g, role);
  g.open = true;
  rules.advance(g, 180);
  return g;
}

/** Saved games from the real rules, accepted by the game's own loader. */
async function buildSaves(load) {
  const rules = await load("/src/game.ts");
  const { species } = await load("/src/catalog.ts");
  const { exportGame, importGame } = await load("/src/storage.ts");
  const save = (zoo) => {
    const text = exportGame(zoo);
    if (!importGame(text))
      throw new Error("the loader rejected the saved game");
    return text;
  };
  return {
    start: null,
    play: save(smallZoo(rules)),
    late: save(largestZoo(rules, species)),
  };
}

/** The rules alone, continued from a saved game. */
async function stepper(load, save) {
  const { advance } = await load("/src/game.ts");
  const { importGame } = await load("/src/storage.ts");
  const zoo = importGame(save);
  return (dt) => advance(zoo, dt);
}

/** A saved zoo opens at once; only a new one asks for the first animal. */
const enterGame = () => Promise.resolve();

const HERE = fileURLToPath(new URL("..", import.meta.url));
const BUILD = join(HERE, "node_modules", ".perf-build");
const SCENARIOS = ["start", "play", "late", "soak", "hidden", "sim"];
const STEP = 1 / 60;
const SOAK_STEP = 1 / 20;
const VIEW = { width: 1280, height: 720 };

const { values: options } = parseArgs({
  options: {
    url: { type: "string", multiple: true },
    scenario: { type: "string", default: "all" },
    seconds: { type: "string" },
    runs: { type: "string", default: "5" },
    headed: { type: "boolean", default: false },
    gpu: { type: "boolean", default: false },
    uncapped: { type: "boolean", default: false },
    channel: { type: "string", default: CHANNEL },
    profile: { type: "boolean", default: false },
    json: { type: "string" },
    help: { type: "boolean", default: false },
  },
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// Software WebGL draws few frames a second. A game that catches up with the clock would then do far more
// work per frame than on a real screen, so every frame counts as exactly 1/60 s there.
const FIXED = !options.gpu;
/** Lets the page draw that many seconds of the game: on the clock, or in frames when the step is fixed. */
const play = (page, seconds) =>
  FIXED
    ? page.evaluate(
        (frames) => window.__perf.play(frames),
        Math.max(1, Math.round(seconds * 60)),
      )
    : wait(seconds * 1000);
const round = (value, digits = 2) => Number(value.toFixed(digits));

function quantile(values, share) {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0
  );
}

/**
 * Runs in the page before the game does: finds the scene and times every frame. Script time is the
 * work of an animation frame without `scene.render()`, render time is `scene.render()` itself.
 */
function probe({ step }) {
  const perf = {
    scene: null,
    recording: false,
    frames: [],
    longTasks: [],
    firstFrameAt: 0,
    readyAt: 0,
  };
  window.__perf = perf;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      perf.longTasks.push({ at: entry.startTime, ms: entry.duration });
  }).observe({ type: "longtask", buffered: true });

  const clock = performance.now.bind(performance);
  let game = clock();
  if (step) {
    const epoch = Date.now() - game;
    performance.now = () => game;
    Date.now = () => epoch + game;
    perf.setStep = (ms) => {
      step = ms;
    };
  }

  let stamp = -1;
  let work = 0;
  let render = 0;
  // Every scene adds itself to its engine's list. The first one is the game's; then the original comes back.
  const push = Array.prototype.push;
  Array.prototype.push = function (...items) {
    const scene = items[0];
    if (
      scene &&
      typeof scene.render === "function" &&
      typeof scene.getActiveMeshes === "function"
    ) {
      Array.prototype.push = push;
      perf.scene = scene;
      const draw = scene.render.bind(scene);
      scene.render = (...args) => {
        const from = clock();
        draw(...args);
        render += clock() - from;
        if (perf.firstFrameAt) return;
        perf.firstFrameAt = clock();
        // Same view and same layout with a sixteenth of the pixels: painting in software says nothing about a real screen.
        if (step) scene.getEngine().setHardwareScalingLevel(4);
        scene.executeWhenReady(() => {
          perf.readyAt = clock();
        });
      };
    }
    return push.apply(this, items);
  };

  let request = window.requestAnimationFrame.bind(window);
  // Frames one after the other without waiting for the picture to be painted, for long play in software.
  perf.hurry = async () => {
    const before = request;
    const { port1, port2 } = new window.MessageChannel();
    let queue = [];
    let turn = 0;
    port1.onmessage = () => {
      const now = queue;
      queue = [];
      turn++;
      for (const callback of now) callback(turn);
    };
    request = (callback) => {
      if (queue.push(callback) === 1) port2.postMessage(null);
      return 0;
    };
    // The game's next frame still waits for the browser. Only when it has come does the game run in the new loop.
    await new Promise((done) => before(done));
  };
  // While the page is hidden, waiting frames are kept back and handed on afterwards, as a browser does.
  let kept = null;
  perf.hide = (hide) => {
    const waiting = kept ?? [];
    kept = hide ? [] : null;
    for (const callback of waiting) window.requestAnimationFrame(callback);
  };
  window.requestAnimationFrame = (callback) => {
    if (kept) return kept.push(callback);
    return request((time) => {
      if (kept) {
        kept.push(callback);
        return;
      }
      if (time !== stamp) {
        if (perf.recording && stamp >= 0)
          perf.frames.push([time - stamp, work - render, render]);
        stamp = time;
        game += step;
        work = 0;
        render = 0;
      }
      const from = clock();
      callback(step ? game : time);
      work += clock() - from;
    });
  };

  const next = () => new Promise((done) => request(done));
  perf.play = async (frames) => {
    for (let i = 0; i < frames; i++) await next();
  };

  perf.objects = () => {
    const { scene } = perf;
    return {
      meshes: scene.meshes.length,
      transformNodes: scene.transformNodes.length,
      geometries: scene.geometries.length,
      materials: scene.materials.length,
      textures: scene.textures.length,
      lights: scene.lights.length,
      shadowMaps: scene.lights.reduce(
        (sum, light) => sum + (light.getShadowGenerators?.()?.size ?? 0),
        0,
      ),
      particleSystems: scene.particleSystems.length,
      activeMeshes: scene.getActiveMeshes().length,
    };
  };

  // Leaves out the draw calls themselves; everything the page computes for them still happens.
  perf.stopPainting = () => {
    const context = WebGL2RenderingContext.prototype;
    for (const name of [
      "drawElements",
      "drawArrays",
      "drawElementsInstanced",
      "drawArraysInstanced",
    ])
      context[name] = () => {};
  };

  // Counting costs time itself, so it is switched on for a few frames only, never while frames are timed.
  perf.count = async (frames) => {
    const context = WebGL2RenderingContext.prototype;
    const originals = {};
    let draws = 0;
    let triangles = 0;
    for (const [name, countAt, instancesAt] of [
      ["drawElements", 1, 0],
      ["drawArrays", 2, 0],
      ["drawElementsInstanced", 1, 4],
      ["drawArraysInstanced", 2, 3],
    ]) {
      const original = context[name];
      originals[name] = original;
      context[name] = function (...args) {
        draws++;
        triangles +=
          (args[countAt] / 3) * (instancesAt ? args[instancesAt] : 1);
        return original.apply(this, args);
      };
    }
    await next();
    draws = 0;
    triangles = 0;
    for (let i = 0; i < frames; i++) await next();
    Object.assign(context, originals);
    return {
      drawCalls: Math.round(draws / frames),
      triangles: Math.round(triangles / frames),
      ...perf.objects(),
    };
  };

  perf.renderer = () => {
    const gl = perf.scene.getEngine()._gl;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    );
  };
}

/** Raw and gzipped bytes of the build, without source maps. */
function bundleSize(dir) {
  const files = readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => entry.isFile() && !entry.name.endsWith(".map"));
  const sizes = files.map((entry) => {
    const data = readFileSync(join(entry.parentPath, entry.name));
    return {
      name: entry.name,
      raw: data.length,
      gzip: gzipSync(data, { level: 9 }).length,
    };
  });
  const sum = (key) => sizes.reduce((total, file) => total + file[key], 0);
  const main = sizes
    .filter((file) => file.name.endsWith(".js"))
    .sort((a, b) => b.raw - a.raw)[0];
  return {
    totalRaw: sum("raw"),
    totalGzip: sum("gzip"),
    largestJs: main?.name,
    largestJsRaw: main?.raw,
    largestJsGzip: main?.gzip,
  };
}

/** Self time per function, mapped back to the sources when the build has source maps. */
function hotFunctions(profile, dir) {
  const maps = new Map();
  const locate = ({ url, lineNumber, columnNumber, functionName }) => {
    const name = basename(url);
    if (dir && name.endsWith(".js") && !maps.has(name)) {
      const file = readdirSync(dir, { recursive: true }).find(
        (path) => basename(path) === `${name}.map`,
      );
      maps.set(
        name,
        file
          ? new SourceMap(JSON.parse(readFileSync(join(dir, file), "utf8")))
          : null,
      );
    }
    const entry = maps.get(name)?.findEntry(lineNumber, columnNumber);
    const label = entry?.name ?? functionName;
    if (!entry?.originalSource)
      return `${functionName || "(anonymous)"} ${name}:${lineNumber + 1}`;
    return `${label || "(anonymous)"} ${entry.originalSource.replace(/^(\.\.\/)+/, "").replace(/^node_modules\//, "")}:${entry.originalLine + 1}`;
  };
  const self = new Map();
  let total = 0;
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  profile.samples.forEach((id, i) => {
    const time = profile.timeDeltas[i];
    total += time;
    const key = locate(nodes.get(id).callFrame);
    self.set(key, (self.get(key) ?? 0) + time);
  });
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([where, time]) => ({
      where,
      percent: round((time / total) * 100, 1),
    }));
}

/** Bytes allocated per frame, including everything the garbage collector has already taken back. */
async function garbage(page, session, seconds) {
  await session.send("HeapProfiler.startSampling", {
    samplingInterval: 16384,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  await page.evaluate(() => {
    window.__perf.frames.length = 0;
    window.__perf.recording = true;
  });
  await play(page, seconds);
  const frames = await page.evaluate(() => {
    window.__perf.recording = false;
    return window.__perf.frames.length;
  });
  const { profile } = await session.send("HeapProfiler.stopSampling");
  const size = (node) =>
    node.selfSize + node.children.reduce((sum, child) => sum + size(child), 0);
  return size(profile.head) / Math.max(1, frames);
}

async function counters(session) {
  const { metrics } = await session.send("Performance.getMetrics");
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
}

/** Memory and object counts after a full garbage collection. */
async function census(page, session) {
  await session.send("HeapProfiler.collectGarbage");
  await session.send("HeapProfiler.collectGarbage");
  const now = await counters(session);
  return {
    heapMB: round(now.JSHeapUsedSize / 1048576),
    domNodes: now.Nodes,
    listeners: now.JSEventListeners,
    ...(await page.evaluate(() => window.__perf.objects())),
  };
}

async function openGame(browser, url, save, playing, fixed = FIXED) {
  const context = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    locale: LOCALE,
  });
  await context.addInitScript(probe, { step: fixed ? 1000 * STEP : 0 });
  if (save)
    await context.addInitScript(
      ([key, text]) =>
        sessionStorage.getItem(key) ??
        (sessionStorage.setItem(key, "set"), localStorage.setItem(key, text)),
      [SAVE_KEY, save],
    );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const session = await context.newCDPSession(page);
  // CPU time of the main thread instead of time on the clock: a busy machine hardly changes it.
  await session.send("Performance.enable", { timeDomain: "threadTicks" });
  await page.goto(url);
  await page.waitForFunction(() => window.__perf.readyAt > 0, undefined, {
    timeout: 120_000,
  });
  const load = await page.evaluate(() => {
    const { firstFrameAt, readyAt, longTasks } = window.__perf;
    const early = longTasks.filter((task) => task.at < readyAt);
    return {
      firstFrameMs: firstFrameAt,
      readyMs: readyAt,
      loadLongTasks: early.length,
      loadLongTaskMs: early.reduce((sum, task) => sum + task.ms, 0),
    };
  });
  if (playing) await enterGame(page);
  if (FIXED) {
    // Blurring what lies behind a panel takes seconds per frame in software and nothing worth measuring here.
    await page.addStyleTag({
      content: "* { backdrop-filter: none !important; }",
    });
    await play(page, 2 * STEP);
    await page.evaluate(() => window.__perf.stopPainting());
  }
  // Shaders of everything in view are compiled during the first seconds.
  await play(page, FIXED ? 1 : 3);
  return { context, page, session, load, errors };
}

/** One run of a scenario: load, timed frames, counts, garbage and memory. */
async function measure(browser, url, save, playing, seconds, dir) {
  const { context, page, session, load, errors } = await openGame(
    browser,
    url,
    save,
    playing,
  );
  const before = await counters(session);
  await page.evaluate(() => {
    window.__perf.frames.length = 0;
    window.__perf.longTasks.length = 0;
    window.__perf.recording = true;
  });
  if (options.profile) {
    await session.send("Profiler.enable");
    await session.send("Profiler.setSamplingInterval", { interval: 500 });
    await session.send("Profiler.start");
  }
  await play(page, seconds);
  const profile = options.profile
    ? (await session.send("Profiler.stop")).profile
    : null;
  const timed = await page.evaluate(() => {
    window.__perf.recording = false;
    return { frames: window.__perf.frames, longTasks: window.__perf.longTasks };
  });
  const after = await counters(session);
  if (timed.frames.length === 0) throw new Error("the game drew no frames");
  const column = (i) => timed.frames.map((frame) => frame[i]);
  const perFrame = (name, scale = 1) =>
    ((after[name] - before[name]) * scale) / timed.frames.length;
  const result = {
    ...load,
    frames: timed.frames.length,
    scriptCpuMs: perFrame("ScriptDuration", 1000),
    taskCpuMs: perFrame("TaskDuration", 1000),
    layoutAndStyleCpuMs:
      perFrame("LayoutDuration", 1000) + perFrame("RecalcStyleDuration", 1000),
    frameMedianMs: quantile(column(0), 0.5),
    frameP95Ms: quantile(column(0), 0.95),
    scriptMedianMs: quantile(column(1), 0.5),
    scriptP95Ms: quantile(column(1), 0.95),
    renderMedianMs: quantile(column(2), 0.5),
    renderP95Ms: quantile(column(2), 0.95),
    longTasks: timed.longTasks.length,
    layoutsPerFrame: perFrame("LayoutCount"),
    styleRecalcsPerFrame: perFrame("RecalcStyleCount"),
    ...(await page.evaluate(() => window.__perf.count(20))),
    garbageKBPerFrame:
      (await garbage(page, session, Math.min(seconds, FIXED ? 1 : 5))) / 1024,
    ...(await census(page, session)),
  };
  const renderer = await page.evaluate(() => window.__perf.renderer());
  await context.close();
  return {
    result,
    renderer,
    errors,
    hot: profile ? hotFunctions(profile, dir) : null,
  };
}

/** Long play in the late game; a leak shows as a steady rise after every garbage collection. */
async function soak(browser, url, save, seconds) {
  const { context, page, session, errors } = await openGame(
    browser,
    url,
    save,
    true,
  );
  const samples = [];
  // Larger steps than in the other scenarios, but still the game's own loop with every update and every picture.
  if (FIXED) {
    await page.evaluate((ms) => {
      window.__perf.setStep(ms);
      return window.__perf.hurry();
    }, SOAK_STEP * 1000);
  }
  for (let at = 0; at <= seconds; at += 30) {
    samples.push({ second: at, ...(await census(page, session)) });
    if (at % 60 === 0)
      console.error(
        `${new Date().toLocaleTimeString()} soak, ${at} of ${seconds} s, ${url}`,
      );
    if (at + 30 <= seconds)
      await play(page, FIXED ? (30 * STEP) / SOAK_STEP : 30);
    // The probe's own list would otherwise grow with every slow frame and look like a small leak.
    await page.evaluate(() => void (window.__perf.longTasks.length = 0));
  }
  const renderer = await page.evaluate(() => window.__perf.renderer());
  await context.close();
  const [first, last] = [
    samples[Math.min(1, samples.length - 1)],
    samples.at(-1),
  ];
  const result = Object.fromEntries(
    Object.keys(last).flatMap((key) =>
      key === "second" ? [] : [[`${key}Growth`, last[key] - first[key]]],
    ),
  );
  return { result, renderer, errors, samples };
}

/** Hides the page for a while: a real minimised window when headed, otherwise the page gets the same events and no frames. */
async function hidden(browser, url, save, seconds) {
  // On the real clock: the question is how the game takes the missing time.
  const { context, page, session, errors } = await openGame(
    browser,
    url,
    save,
    true,
    false,
  );
  const show = async (visible) => {
    if (options.headed) {
      const { windowId } = await session.send("Browser.getWindowForTarget");
      await session.send("Browser.setWindowBounds", {
        windowId,
        bounds: { windowState: visible ? "normal" : "minimized" },
      });
      return;
    }
    await page.evaluate(
      (state) => {
        Object.defineProperty(document, "visibilityState", {
          value: state,
          configurable: true,
        });
        Object.defineProperty(document, "hidden", {
          value: state === "hidden",
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        window.__perf.hide(state === "hidden");
      },
      visible ? "visible" : "hidden",
    );
  };
  await page.evaluate(() => {
    window.__perf.frames.length = 0;
    window.__perf.recording = true;
  });
  await show(false);
  await wait(seconds * 1000);
  await show(true);
  await wait(2000);
  const { frames, longTasks } = await page.evaluate(() => ({
    frames: window.__perf.frames,
    longTasks: window.__perf.longTasks.length,
  }));
  const renderer = await page.evaluate(() => window.__perf.renderer());
  await context.close();
  const gap = frames.findIndex((frame) => frame[0] > seconds * 500);
  const back = gap < 0 ? [] : frames.slice(gap + 1);
  const result = {
    framesWhileHidden: gap < 0 ? frames.length : 0,
    longestGapMs: Math.max(...frames.map((frame) => frame[0])),
    firstWorkAfterShowMs: gap < 0 ? 0 : frames[gap][1] + frames[gap][2],
    frameMedianAfterShowMs: quantile(
      back.map((frame) => frame[0]),
      0.5,
    ),
    longTasks,
  };
  return { result, renderer, errors };
}

/** Cost of one step of the rules alone, in Node and without a browser. */
function simulate(step) {
  const costs = [];
  for (let i = 0; i < 3000; i++) {
    const from = performance.now();
    step(STEP);
    if (i >= 600) costs.push((performance.now() - from) * 1000);
  }
  return {
    simMedianUs: quantile(costs, 0.5),
    simP95Us: quantile(costs, 0.95),
    simMeanUs: costs.reduce((sum, cost) => sum + cost, 0) / costs.length,
  };
}

/** Median and range of every number over all runs. */
function summarize(results) {
  return Object.fromEntries(
    Object.keys(results[0]).map((key) => {
      const values = results.map((result) => result[key]);
      return [
        key,
        {
          median: round(quantile(values, 0.5)),
          min: round(Math.min(...values)),
          max: round(Math.max(...values)),
        },
      ];
    }),
  );
}

function print(title, summary) {
  console.log(`\n${title}`);
  for (const [key, { median, min, max }] of Object.entries(summary))
    console.log(
      `  ${key.padEnd(24)} ${String(median).padStart(12)}   [${min} .. ${max}]`,
    );
}

if (options.help) {
  const text = readFileSync(fileURLToPath(import.meta.url), "utf8");
  const start = text.indexOf("/**");
  console.log(text.slice(start, text.indexOf("*/", start) + 2));
  process.exit(0);
}
const wanted =
  options.scenario === "all" ? SCENARIOS : options.scenario.split(",");
const runs = Number(options.runs);
const unknown = wanted.filter((name) => !SCENARIOS.includes(name));
if (
  unknown.length ||
  !Number.isInteger(runs) ||
  runs < 1 ||
  (options.seconds && !(Number(options.seconds) > 0))
) {
  console.error(
    `Unknown scenario or number. Scenarios: ${SCENARIOS.join(", ")}, all. See --help.`,
  );
  process.exit(2);
}

// The rules run in Node to build the saved games, so the measured zoo, tank or garden is one a player can reach.
const source = await createServer({
  root: HERE,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const report = {
  game: GAME,
  date: new Date().toISOString(),
  node: process.version,
  cpu: cpus()[0]?.model,
  cores: cpus().length,
  results: {},
};
let server;
let browser;
try {
  const load = (path) => source.ssrLoadModule(path);
  const saves = await buildSaves(load);
  if (wanted.includes("sim")) {
    for (const name of ["play", "late"]) {
      const results = [];
      for (let run = 0; run < runs; run++)
        results.push(simulate(await stepper(load, saves[name])));
      const summary = summarize(results);
      report.results[`sim-${name}`] = { summary, runs: results };
      print(`sim-${name}: rules only, in Node, ${runs} runs`, summary);
    }
  }
  const inBrowser = wanted.filter((name) => name !== "sim");
  let dir = null;
  if (!options.url) {
    dir = BUILD;
    await build({
      root: HERE,
      logLevel: "error",
      build: { outDir: dir, emptyOutDir: true, sourcemap: "hidden" },
    });
    report.bundle = bundleSize(dir);
    console.log("\nbundle", report.bundle);
  }
  if (inBrowser.length) {
    // The two headers give the page a finer clock.
    const headers = {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    };
    if (!options.url)
      server = await preview({
        root: HERE,
        logLevel: "error",
        build: { outDir: dir },
        preview: { host: "127.0.0.1", port: PORT, strictPort: true, headers },
      });
    const urls = options.url ?? [`http://127.0.0.1:${PORT}/`];
    const args = options.gpu
      ? ["--ignore-gpu-blocklist", "--enable-gpu"]
      : [
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--ignore-gpu-blocklist",
        ];
    if (options.uncapped)
      args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");
    browser = await chromium.launch({
      headless: !options.headed,
      channel: options.channel || undefined,
      args: [...args, "--mute-audio", "--enable-precise-memory-info"],
    });
    report.browser = browser.version();
    for (const name of inBrowser) {
      const seconds = Number(
        options.seconds ??
          (name === "soak"
            ? 300
            : FIXED && name !== "hidden"
              ? 2
              : name === "hidden"
                ? 5
                : 10),
      );
      const once = (url, turn) => {
        console.error(
          `${new Date().toLocaleTimeString()} ${name}, run ${Math.floor(turn / urls.length) + 1} of ${runs}, ${url}`,
        );
        if (name === "soak") return soak(browser, url, saves.late, seconds);
        if (name === "hidden") return hidden(browser, url, saves.late, seconds);
        return measure(
          browser,
          url,
          saves[name],
          name !== "start",
          seconds,
          dir,
        );
      };
      // With several addresses the runs alternate (A B A B ...), so a change in the machine's load hits all alike.
      const turns = Array.from({ length: runs }, () => urls).flat();
      const outcomes = [];
      // A soak compares memory and counts, not time, so its runs may share the machine.
      if (name === "soak")
        outcomes.push(...(await Promise.all(turns.map(once))));
      else
        for (const [turn, url] of turns.entries())
          outcomes.push(await once(url, turn));
      report.renderer = outcomes[0].renderer;
      const errors = outcomes.flatMap((outcome) => outcome.errors);
      if (errors.length)
        throw new Error(`errors in the page: ${errors.join(" | ")}`);
      urls.forEach((url, i) => {
        const own = outcomes.filter((_, turn) => turn % urls.length === i);
        const label = urls.length > 1 ? `${name} ${url}` : name;
        const summary = summarize(own.map((outcome) => outcome.result));
        report.results[label] = {
          summary,
          runs: own.map(({ result, samples }) => ({
            ...result,
            ...(samples && { samples }),
          })),
          hot: own[0].hot ?? undefined,
        };
        print(
          `${label}: ${own[0].renderer}, ${seconds} s, ${runs} runs`,
          summary,
        );
        for (const { where, percent } of own[0].hot ?? [])
          console.log(`  ${String(percent).padStart(5)} %  ${where}`);
      });
    }
  }
  report.loadAverage = loadavg().map((value) => round(value, 1));
  if (options.json)
    writeFileSync(options.json, `${JSON.stringify(report, null, 2)}\n`);
} finally {
  await browser?.close();
  await server?.close();
  await source.close();
}
