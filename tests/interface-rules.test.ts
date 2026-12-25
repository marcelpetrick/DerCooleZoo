// @vitest-environment happy-dom
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { mount } from "../src/app";
import * as zooAudio from "../src/audio";
import * as zooRules from "../src/game";
import {
  addAnimal,
  adopt,
  attractiveness,
  buildEnclosure,
  createGame,
  points,
  startEvent,
  tile,
  type Visitor,
} from "../src/game";
import { t } from "../src/i18n";
import { exportGame, load, save } from "../src/storage";
const resources: ReturnType<typeof mount>[] = [];
const engines: NullEngine[] = [];
beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  for (const app of resources) app.dispose();
  resources.length = 0;
  for (const engine of engines) engine.dispose();
  engines.length = 0;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});
function setup(start = true) {
  const root = document.createElement("div");
  document.body.append(root);
  const engine = new NullEngine();
  engines.push(engine);
  const app = mount(root, { engine, schedule: false });
  resources.push(app);
  if (start) app.action("start");
  const click = (action: string) =>
    root.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click();
  const jobs = (kind: string) =>
    [
      ...root.querySelectorAll<HTMLElement>(`[data-action^="job:${kind}:"]`),
    ].map((element) => element.dataset.action);
  return { root, app, click, jobs };
}
function cues() {
  const update = vi.fn();
  vi.spyOn(zooAudio, "createAudio").mockReturnValue({
    unlock: vi.fn(),
    update,
    dispose: vi.fn(),
  });
  return () => update.mock.calls.map((call) => String(call[2]).split(":")[0]);
}

test.each([
  ["de-AT", "de", "Wer zieht"],
  ["DE", "de", "Wer zieht"],
  ["en-GB", "en", "Who moves in first"],
  ["fr", "en", "Who moves in first"],
])("a %s browser starts the zoo in %s", (browser, language, greeting) => {
  vi.spyOn(navigator, "language", "get").mockReturnValue(browser);
  const { root, app } = setup(false);
  expect(app.game.language).toBe(language);
  expect(document.documentElement.lang).toBe(language);
  expect(root.querySelector("[role=dialog]")!.textContent).toContain(greeting);
});

describe("keeper job list", () => {
  test("asks once per hungry enclosure and only while the keeper can get there", () => {
    const { app, jobs } = setup();
    const g = app.game;
    g.coins = 1000;
    buildEnclosure(g, "earth", 4, { x: 9, z: 7 });
    expect(adopt(g, "pig")).toBe(true);
    const [rabbit, pig] = g.animals;
    addAnimal(g, "rabbit", { x: 4, z: 1 });
    for (const a of g.animals) a.hunger = 10;
    app.action("tab:inspect");
    expect(jobs("feed")).toEqual([
      `job:feed:${rabbit.id}`,
      `job:feed:${pig.id}`,
    ]);
    for (const [edge, kind] of Object.entries(g.fences))
      if (kind === "gate" && edge !== "4,3|4,4") g.fences[edge] = "highfence";
    g.revision++;
    app.action("tab:inspect");
    expect(jobs("feed")).toEqual([`job:feed:${rabbit.id}`]);
  });

  test("offers the mess and the weeds closest to the keeper first", () => {
    const { app, jobs } = setup();
    const g = app.game;
    for (const p of points(g))
      if (tile(g, p).object === "weed") tile(g, p).object = "";
    tile(g, { x: 7, z: 4 }).dirt = 1;
    tile(g, { x: 3, z: 5 }).object = "litter";
    tile(g, { x: 7, z: 6 }).object = "weed";
    tile(g, { x: 0, z: 6 }).object = "weed";
    g.revision++;
    app.action("tab:inspect");
    expect(jobs("clean")).toEqual(["job:clean:3,5"]);
    expect(jobs("clear")).toEqual(["job:clear:0,6"]);
    Object.assign(g.keeper, { x: 7, z: 5 });
    g.revision++;
    app.action("tab:inspect");
    expect(jobs("clean")).toEqual(["job:clean:7,4"]);
    expect(jobs("clear")).toEqual(["job:clear:7,6"]);
  });
});

test("an animal profile marks what its enclosure is still missing", () => {
  const { root, app } = setup();
  const g = app.game;
  app.select({ ...g.animals[0] });
  const needs = () =>
    [...root.querySelectorAll(".needs span")].map((element) => [
      element.className,
      element.textContent!.slice(0, 1),
    ]);
  expect(needs()).toHaveLength(8);
  expect(needs().every(([kind, mark]) => kind === "ok" && mark === "✓")).toBe(
    true,
  );
  for (const p of points(g)) tile(g, p).terrain = "sand";
  app.step(0);
  expect(needs().filter(([kind]) => kind === "warn")).toEqual([["warn", "○"]]);
  expect(root.querySelector(".needs .warn")!.textContent).toBe("○ Ground");
});

test("clicking the broken fence sends the keeper to repair it", () => {
  const { app } = setup();
  app.select({ x: 3, z: 3 });
  expect(app.game.keeper.task).toMatchObject({
    kind: "repair",
    target: { x: 3, z: 3 },
  });
});

test("an enclosure that does not fit keeps the tool ready for another try", () => {
  const { root, app, click } = setup();
  const g = app.game;
  g.coins = 100;
  click("tab:build");
  click("tool:enclosure:grass-3");
  app.select({ x: 4, z: 4 });
  expect(g.message).toBe("noSpace");
  expect(g.coins).toBe(100);
  const canvas = root.querySelector<HTMLElement>("#world")!;
  expect(canvas.style.cursor).toBe("crosshair");
  expect(root.querySelector(".chips")).not.toBeNull();
  for (const p of [6, 7, 8, 9, 10].flatMap((x) =>
    [6, 7, 8, 9].map((z) => ({ x, z })),
  ))
    tile(g, p).object = "";
  app.select({ x: 8, z: 7 });
  expect(g.message).toBe("enclosureBuilt");
  expect(g.coins).toBe(85);
  expect(canvas.style.cursor).toBe("pointer");
  expect(root.querySelector('[data-action="adopt:rabbit"]')).not.toBeNull();
});

test("adopting without enough coins explains the price and stays in the catalog", () => {
  const { root, app, click } = setup();
  const g = app.game;
  g.coins = 25;
  buildEnclosure(g, "grass", 4, { x: 9, z: 7 });
  click("tab:animals");
  click("adopt:goat");
  expect(g.message).toBe("noCoins");
  expect(g.animals).toHaveLength(1);
  expect(root.querySelector("#toast")!.textContent).toMatch(/coins/i);
  expect(root.querySelector('[data-action="adopt:goat"]')).not.toBeNull();
  expect(root.querySelector(".chips")).toBeNull();
});

test("playing children laugh at most every ten seconds, also after loading an older zoo", () => {
  const played = cues();
  const { app, root, click } = setup();
  const g = app.game;
  const laughs = () => {
    // Repeated volume updates resend the current cue; count each cue once.
    const all = played();
    return all.filter((id, i) => id === "laugh" && all[i - 1] !== "laugh")
      .length;
  };
  const child = (activity: string): Visitor => ({
    id: 900,
    family: 900,
    x: 7,
    z: 5,
    type: "child",
    happiness: 60,
    hunger: 80,
    energy: 80,
    fun: 60,
    age: 1,
    duration: 60,
    route: [],
    activity,
  });
  g.time = 11;
  g.visitors.push(child("watch"));
  app.step(0);
  expect(laughs()).toBe(0);
  g.visitors[0].activity = "jump";
  app.step(0);
  expect(laughs()).toBe(1);
  g.time = 20;
  app.step(0);
  expect(laughs()).toBe(1);
  g.time = 21;
  app.step(0);
  expect(laughs()).toBe(2);
  // An imported zoo restarts the clock instead of staying silent until 31 s.
  const older = createGame();
  older.time = 2;
  click("settings");
  root.querySelector<HTMLTextAreaElement>("#save-data")!.value =
    exportGame(older);
  click("import");
  g.visitors.push(child("jump"));
  g.time = 11;
  app.step(0);
  expect(laughs()).toBe(2);
  g.time = 12;
  app.step(0);
  expect(laughs()).toBe(3);
});

describe("sounds of the zoo", () => {
  function listen() {
    const update = vi.fn();
    vi.spyOn(zooAudio, "createAudio").mockReturnValue({
      unlock: vi.fn(),
      update,
      dispose: vi.fn(),
    });
    /** The current sound with its number, which grows with every new sound. */
    return () => String(update.mock.calls.at(-1)?.[2]);
  }
  test("more land, a new star and a special day are heard once", () => {
    const current = listen();
    const { app } = setup();
    const g = app.game;
    g.coins = 1000;
    const changes: [string, () => void][] = [
      ["expansion", () => app.action("expand")],
      ["unlock", () => (g.stars = 2)],
      ["balloon", () => startEvent(g, "balloon")],
    ];
    for (const [sound, change] of changes) {
      change();
      app.step(0);
      const heard = current();
      expect(heard.split(":")[0]).toBe(sound);
      app.step(0);
      expect(current()).toBe(heard);
    }
  });
  test("a loaded zoo does not greet animals that moved in long ago", () => {
    const current = listen();
    const g = createGame();
    g.counters.adopted = 3;
    g.time = 1;
    save(g, localStorage);
    const { app } = setup(false);
    app.step(0);
    expect(app.game.counters.adopted).toBe(3);
    expect(current()).not.toContain("arrival");
  });
});

test("whatever a click builds is saved at once", () => {
  const { app, click } = setup();
  const at = { x: 2, z: 7 };
  tile(app.game, at).object = "";
  app.game.coins = 20;
  click("tab:build");
  click("category:objects");
  click("tool:build:bench");
  app.select(at);
  expect(tile(load(localStorage)!, at).object).toBe("bench");
});

test("a fence begins anew after another tool was chosen", () => {
  const { app, click } = setup();
  const g = app.game;
  g.coins = 100;
  click("tab:build");
  click("category:fences");
  click("tool:fence:fence");
  app.select({ x: 1, z: 8 });
  expect(g.message).toBe("chooseNeighbor");
  const before = { ...g.fences };
  click("tool:fence:gate");
  app.select({ x: 2, z: 8 });
  expect(g.fences).toEqual(before);
  app.select({ x: 3, z: 8 });
  expect(g.fences).toEqual({ ...before, "2,8|3,8": "gate" });
});

test("the buttons beside the zoo zoom in and out by the same step", () => {
  const { app, click } = setup();
  const height = () => app.renderer.scene.activeCamera!.orthoTop!;
  const start = height();
  click("zoomIn");
  expect(height()).toBeCloseTo(start - 1);
  click("zoomOut");
  click("zoomOut");
  expect(height()).toBeCloseTo(start + 1);
});

test("the help on each care button describes this button, also after the repair", () => {
  const { root, app } = setup();
  const g = app.game;
  g.counters.repaired = 1;
  tile(g, { x: 3, z: 1 }).dirt = 1;
  app.select({ ...g.animals[0] });
  for (const care of ["feed", "pet", "clean"])
    expect(
      root
        .querySelector(`[data-action="care:${care}"]`)!
        .getAttribute("aria-description"),
    ).toContain(t("en", `tip.${care}`));
});

test("a closed zoo no longer listens to clicks", () => {
  const { app, click } = setup();
  click("gate");
  expect(app.game.open).toBe(true);
  app.dispose();
  resources.pop();
  click("gate");
  expect(app.game.open).toBe(true);
});

describe("advice on the ticket price", () => {
  /** A zoo worth four coins, so that one and a half times as much is a whole price. */
  function worthFour() {
    const zoo = setup();
    const g = zoo.app.game;
    const meadow = points(g).filter((p) => tile(g, p).object === "");
    while (attractiveness(g) < 4) tile(g, meadow.pop()!).object = "bench";
    expect(attractiveness(g)).toBe(4);
    return zoo;
  }
  const advice = (root: HTMLElement) =>
    root.querySelector("#ticket-feedback")!.textContent;

  test.each([
    [1, "ui.priceCheap"],
    [3, "ui.priceCheap"],
    [4, "ui.priceFair"],
    [5, "ui.priceHigh"],
    [6, "ui.priceHigh"],
    [7, "ui.priceExpensive"],
    [20, "ui.priceExpensive"],
  ])("%i coins", (price, level) => {
    const { root, app } = worthFour();
    const expected = `${t("en", level)} · ${t("en", "ui.recommended")}: 4 🪙`;
    // Moving the slider changes the open panel.
    const slider = root.querySelector<HTMLInputElement>("#ticket")!;
    slider.value = String(price);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(app.game.ticket).toBe(price);
    expect(advice(root)).toBe(expected);
    // Opening the panel again writes it anew.
    app.action("tab:build");
    expect(root.querySelector("#ticket-feedback")).toBeNull();
    app.action("tab:inspect");
    expect(advice(root)).toBe(expected);
  });

  test("rates the zoo only once per picture", () => {
    const { app } = worthFour();
    const rating = vi.spyOn(zooRules, "attractiveness");
    app.step(0);
    expect(rating).toHaveBeenCalledTimes(1);
  });
});
