// @vitest-environment happy-dom
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the players actually read and click, panel by panel. Update a snapshot
 * only together with a deliberate change of the interface or its texts.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { mount } from "../src/app";
import {
  buildEnclosure,
  command,
  createGame,
  points,
  startEvent,
  tile,
} from "../src/game";
import { t } from "../src/i18n";
import { save } from "../src/storage";

let app: ReturnType<typeof mount>;
let engine: NullEngine;
let root: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
});
afterEach(() => {
  app.dispose();
  engine.dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});
function open(prepare?: (game: ReturnType<typeof createGame>) => void) {
  if (prepare) {
    const game = createGame("goat");
    prepare(game);
    save(game, localStorage);
  }
  root = document.createElement("div");
  document.body.append(root);
  engine = new NullEngine();
  app = mount(root, { engine, schedule: false });
}
/** One tag or text per line; the version changes with every release. */
function markup(selector: string): string[] {
  const element = root.querySelector(selector)!;
  // Screen readers get exactly the text that the mouse tooltip shows.
  for (const child of element.querySelectorAll("[data-action]"))
    expect(child.getAttribute("aria-description")).toBe(
      child.getAttribute("title"),
    );
  return element.outerHTML
    .replace(/ aria-description="[^"]*"/g, "")
    .replace(/v\d+\.\d+\.\d+/, "vX.Y.Z")
    .split(/(?=<)/)
    .filter((part) => !/^<\/[a-z0-9]+>\s*$/.test(part))
    .map((part) => part.trim());
}

test("the first visit asks for a starter animal", () => {
  open();
  expect(markup("#modal")).toMatchSnapshot();
  expect(markup(".topbar")).toMatchSnapshot();
  expect(markup(".rail")).toMatchSnapshot();
  expect(markup(".world-label")).toMatchSnapshot();
  expect(markup(".camera")).toMatchSnapshot();
  expect(markup(".bottom")).toMatchSnapshot();
  expect(root.querySelector<HTMLElement>("#next-task")!.hidden).toBe(true);
});

test.each(["inspect", "animals", "staff", "goals", "book", "settings", "help"])(
  "the %s panel of a small zoo",
  (tab) => {
    open((game) => {
      game.stars = 2;
      game.coins = 60;
      game.goals = ["clear", "feed"];
      game.income = { tickets: 11, donations: 7, sales: 5 };
      buildEnclosure(game, "earth", 4, { x: 9, z: 7 });
    });
    app.action(`tab:${tab}`);
    expect(markup("#panel")).toMatchSnapshot();
    expect(
      [...root.querySelectorAll(".rail .active")].map((element) =>
        element.getAttribute("data-action"),
      ),
    ).toEqual([`tab:${tab}`]);
  },
);

test.each([
  "enclosures",
  "objects",
  "paths",
  "shops",
  "playground",
  "habitat",
  "fences",
])("the %s catalog", (category) => {
  open((game) => {
    game.stars = 2;
  });
  app.action("tab:build");
  app.action(`category:${category}`);
  expect(markup("#panel")).toMatchSnapshot();
});

test("a needy animal and the jobs around it", () => {
  open((game) => {
    Object.assign(game.animals[0], { hunger: 20, water: 49, joy: 50 });
    tile(game, { x: 5, z: 1 }).dirt = 2;
  });
  app.select({ x: 4, z: 2 });
  expect(markup("#panel")).toMatchSnapshot();
  app.game.coins = 0;
  app.action("care:feed");
  expect(markup(".keeper-card")).toMatchSnapshot();
  expect(markup(".care-buttons")).toMatchSnapshot();
  expect(root.querySelector("#keeper-status")!.textContent).toMatchSnapshot();
});

test("what can be done with each kind of tile", () => {
  open((game) => {
    game.coins = 2;
    game.keeper.task = null;
    for (const p of points(game))
      if (p.z >= 8) Object.assign(tile(game, p), { object: "", dirt: 0 });
    tile(game, { x: 1, z: 9 }).object = "tree";
    tile(game, { x: 2, z: 9 }).object = "bench";
    tile(game, { x: 3, z: 9 }).terrain = "snow";
    tile(game, { x: 4, z: 9 }).object = "rock";
    tile(game, { x: 5, z: 9 }).object = "litter";
  });
  const actions = (x: number, z: number) => {
    app.select({ x, z });
    app.action("cancelTask");
    return [
      root.querySelector(".selection h3")!.textContent,
      ...[...root.querySelectorAll(".selection p")].map(
        (element) => element.textContent,
      ),
      ...[...root.querySelectorAll<HTMLButtonElement>(".selection button")].map(
        (button) =>
          `${button.dataset.action}${button.disabled ? " (off)" : ""}: ${button.textContent}`,
      ),
    ];
  };
  const spots = [
    [1, 9],
    [2, 9],
    [3, 9],
    [4, 9],
    [5, 9],
    [3, 2],
    [5, 2],
    [3, 3],
    [2, 4],
  ];
  expect(spots.map(([x, z]) => actions(x, z))).toMatchSnapshot();
  app.game.coins = 1;
  expect(actions(3, 9)).toContain("care:plant (off): 🌼 Plant flowers · 2 🪙");
});

test("status line, statistics, hints and announcements follow the zoo", () => {
  open((game) => {
    game.coins = 7.9;
    game.stars = 3;
    game.goals = ["clear"];
  });
  const status = () => {
    app.step(0);
    return Object.fromEntries(
      [
        "#stats",
        "#world-hint",
        "#keeper-status",
        "#toast",
        "#next-task",
        "#zoo-event",
      ].map((id) => [id, root.querySelector(id)!.textContent]),
    );
  };
  expect(status()).toMatchSnapshot();
  app.action("gate");
  expect(status()).toMatchSnapshot();
  for (const tool of [
    "tool:build:bench",
    "tool:terrain:snow",
    "tool:fence:removefence",
    "tool:enclosure:tropical-4",
  ]) {
    app.action(tool);
    expect(status()["#world-hint"]).toMatchSnapshot();
  }
  app.action("tab:inspect");
  command(app.game, "feed", app.game.animals[0], app.game.animals[0].id);
  expect(status()["#keeper-status"]).toMatchSnapshot();
  const celebrating = () =>
    root.querySelector("#zoo-event")!.classList.contains("celebrating");
  startEvent(app.game, "birthday");
  expect(status()["#zoo-event"]).toMatchSnapshot();
  expect(celebrating()).toBe(true);
  startEvent(app.game, "sunny");
  expect(status()["#zoo-event"]).toMatchSnapshot();
  expect(celebrating()).toBe(false);
  app.action("pause");
  expect(markup(".top-actions")).toMatchSnapshot();
});

test("a picture in which nothing happens leaves the page alone", () => {
  open((game) => {
    game.paused = true;
  });
  app.step(0);
  // Every text and element, in order: a rewritten text is a new node.
  const nodes = () => {
    const walker = document.createTreeWalker(root);
    const found: Node[] = [];
    while (walker.nextNode()) found.push(walker.currentNode);
    return found;
  };
  const before = nodes();
  for (let i = 0; i < 3; i++) app.step(1 / 60);
  const after = nodes();
  expect(after).toHaveLength(before.length);
  expect(
    after
      .filter((node, i) => node !== before[i])
      .map((node) => node.parentElement!.outerHTML),
  ).toEqual([]);
  // A change is still shown at once, and also when it is taken back.
  const coins = () => root.querySelector('[data-testid="coins"]')!.textContent;
  app.game.coins = 12;
  app.step(0);
  expect(coins()).toBe("12");
  app.game.coins = 0;
  app.step(0);
  expect(coins()).toBe("0");
  expect(root.querySelector(".stat")!.getAttribute("title")).toBe(
    t("en", "tip.stats"),
  );
});

test("starting over needs a confirmation", () => {
  open((game) => {
    game.coins = 33;
  });
  // A stray confirmation without the question changes nothing.
  app.action("confirmReset");
  expect(root.querySelector("[role=dialog]")).toBeNull();
  app.action("reset");
  expect(markup("#modal")).toMatchSnapshot();
  app.action("cancelReset");
  expect(root.querySelector("#modal")!.innerHTML).toBe("");
  app.action("confirmReset");
  expect(root.querySelector("[role=dialog]")).toBeNull();
  expect(app.game.coins).toBe(33);
  app.action("reset");
  app.action("confirmReset");
  expect(root.querySelector(".starters")).not.toBeNull();
  app.action("starter:pig");
  expect(
    root
      .querySelector('[data-action="starter:pig"]')!
      .getAttribute("aria-pressed"),
  ).toBe("true");
  app.action("start");
  expect(app.game.animals[0].species).toBe("pig");
  expect(app.game.coins).toBe(0);
});
