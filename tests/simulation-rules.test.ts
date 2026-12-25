// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from "vitest";
import {
  activeEvent,
  addAnimal,
  adopt,
  advance,
  animalRoutine,
  build,
  buildEnclosure,
  command,
  createGame,
  expand,
  fence,
  habitat,
  homeFor,
  paint,
  points,
  random,
  startEvent,
  tick,
  tile,
  visit,
  welfare,
  type Game,
  type Visitor,
  type Worker,
} from "../src/game";
import { exportGame, importGame } from "../src/storage";
import { equal } from "../src/world";

function guest(g: Game, x: number, z: number, more: Partial<Visitor> = {}) {
  const id = g.nextId++;
  const visitor: Visitor = {
    id,
    family: id,
    x,
    z,
    type: "parent",
    happiness: 55,
    hunger: 75,
    energy: 90,
    fun: 65,
    age: 0,
    duration: 60,
    route: [],
    activity: "watch",
    ...more,
  };
  g.visitors.push(visitor);
  return visitor;
}
function helper(g: Game, x: number, z: number, role: Worker["role"]): Worker {
  const worker: Worker = { id: g.nextId++, x, z, role, task: null };
  g.workers.push(worker);
  return worker;
}

describe("adopting", () => {
  test("needs the adoption price even when a fitting home is ready", () => {
    const g = createGame();
    g.coins = 25;
    expect(buildEnclosure(g, "grass", 4, { x: 9, z: 7 })).toBe(true);
    expect(g.coins).toBe(0);
    expect(homeFor(g, "goat")).toBeDefined();
    expect(adopt(g, "goat")).toBe(false);
    expect(g.message).toBe("noCoins");
    expect(g.animals).toHaveLength(1);
    expect(g.counters.adopted).toBeUndefined();
    g.coins = 25;
    expect(adopt(g, "goat")).toBe(true);
    expect(g.coins).toBe(0);
    expect(g.animals.map((a) => a.species)).toEqual(["rabbit", "goat"]);
  });
});

describe("keeper work next to a gate", () => {
  test("the keeper stays put after a job when every way out is taken", () => {
    const g = createGame();
    const animal = g.animals[0];
    Object.assign(g.keeper, { x: 4, z: 3 });
    tile(g, { x: 3, z: 3 }).object = "rock";
    tile(g, { x: 5, z: 3 }).object = "rock";
    helper(g, 4, 4, "vendor");
    animal.joy = 10;
    expect(command(g, "pet", animal, animal.id)).toBe(true);
    advance(g, 1);
    expect(g.counters.pet).toBe(1);
    expect(animal.joy).toBeGreaterThan(99);
    expect(g.keeper).toMatchObject({ x: 4, z: 3, task: null });
  });

  test("steps out onto the path when the gateway is free", () => {
    const g = createGame();
    const animal = g.animals[0];
    Object.assign(g.keeper, { x: 4, z: 3 });
    expect(command(g, "pet", animal, animal.id)).toBe(true);
    advance(g, 0.75);
    expect(g.counters.pet).toBe(1);
    expect(g.keeper.task).toMatchObject({
      kind: "walk",
      target: { x: 4, z: 4 },
      animal: 0,
      carrying: "",
    });
    advance(g, 1.5);
    expect(g.keeper).toMatchObject({ x: 4, z: 4, task: null });
  });

  test("a blocked detour is dropped when the keeper already stands beside the animal", () => {
    const g = createGame();
    const animal = g.animals[0];
    Object.assign(g.keeper, { x: 4, z: 3 });
    expect(command(g, "pet", animal, animal.id)).toBe(true);
    g.keeper.task!.route = [{ x: 5, z: 3 }];
    tile(g, { x: 5, z: 3 }).object = "rock";
    tick(g, 0.5);
    tick(g, 0.1);
    expect(g.keeper.task?.route).toEqual([]);
    expect(g.keeper).toMatchObject({ x: 4, z: 3 });
    expect(g.counters.pet).toBeUndefined();
    tick(g, 0.2);
    expect(g.counters.pet).toBe(1);
  });
});

describe("hired carers", () => {
  test("leave an animal alone while the player's keeper is coming to pet it", () => {
    const decide = (petting: boolean) => {
      const g = createGame();
      const animal = g.animals[0];
      animal.hunger = 10;
      const carer = helper(g, 7, 5, "keeper");
      if (petting) expect(command(g, "pet", animal, animal.id)).toBe(true);
      g.time = 1.9;
      tick(g, 0.25);
      return carer.task?.kind;
    };
    expect(decide(false)).toBe("feed");
    expect(decide(true)).toBeUndefined();
  });
});

describe("guests", () => {
  test("walk around an animal standing on the path", () => {
    const g = createGame();
    g.open = true;
    Object.assign(g.animals[0], { x: 3, z: 4 });
    const v = guest(g, 4, 4, { age: 100, duration: 10 });
    visit(g, v, 0.1);
    expect(v.activity).toBe("leave");
    expect(v.route).toHaveLength(5);
    expect(v.route.at(-1)).toEqual({ x: 1, z: 4 });
    expect(v.route.some((p) => equal(p, g.animals[0]))).toBe(false);
  });

  test("a child without a parent still enjoys the playground", () => {
    const g = createGame();
    g.open = true;
    tile(g, { x: 7, z: 6 }).object = "trampoline";
    const child = guest(g, 7, 5, { type: "child", fun: 50 });
    const loner = guest(g, 0, 5, { happiness: 40 });
    visit(g, child, 1);
    expect(child.activity).toBe("jump");
    expect(child.fun).toBeCloseTo(57.6);
    expect(child.duration).toBeCloseTo(60.3);
    // Only the child's own parent shares the joy, not an unrelated adult.
    expect(loner).toMatchObject({ happiness: 40, duration: 60 });
  });

  test("photo days raise the chance of a donation at the same moment", () => {
    const donations = (seed: number, photo: boolean) => {
      const g = createGame();
      g.open = true;
      g.time = 12;
      if (photo) startEvent(g, "photo");
      const v = guest(g, 4, 5, { happiness: 75 });
      g.seed = seed;
      visit(g, v, 0.5);
      expect(g.coins).toBe(g.income.donations);
      return g.income.donations;
    };
    // The rabbit's chance is 0.1, plus 0.15 for the box beside its pen.
    const draw = (seed: number) => {
      const g = createGame();
      g.seed = seed;
      return random(g);
    };
    const seeds = Array.from({ length: 5000 }, (_, i) => i * 7919);
    const between = seeds.find((s) => draw(s) > 0.26 && draw(s) < 0.39)!;
    const low = seeds.find((s) => draw(s) < 0.24 && draw(s) > 0.11)!;
    const high = seeds.find((s) => draw(s) > 0.41)!;
    expect([donations(low, false), donations(low, true)]).toEqual([1, 1]);
    expect([donations(between, false), donations(between, true)]).toEqual([
      0, 1,
    ]);
    expect([donations(high, false), donations(high, true)]).toEqual([0, 0]);
  });

  test("stay where they are when no other path tile is free", () => {
    const g = createGame();
    g.open = true;
    for (const p of points(g))
      if (tile(g, p).object.includes("path")) tile(g, p).object = "";
    const v = guest(g, 1, 4);
    g.time = 4;
    visit(g, v, 0.5);
    expect(v.route).toEqual([]);
    expect(v).toMatchObject({ x: 1, z: 4, activity: "watch" });
    tile(g, { x: 2, z: 4 }).object = "path";
    visit(g, v, 0.5);
    expect(v.route).toEqual([{ x: 2, z: 4 }]);
  });
});

describe("homes", () => {
  test("all animals of a pen share its space", () => {
    const g = createGame();
    const [rabbit] = g.animals;
    // Nine tiles: three for the rabbit, four for a goat and two too few for more.
    addAnimal(g, "goat", { x: 3, z: 1 });
    expect(habitat(g, rabbit).space).toBe(true);
    const spacious = welfare(g, rabbit);
    addAnimal(g, "rabbit", { x: 5, z: 1 });
    expect(g.animals.map((a) => habitat(g, a).space)).toEqual([
      false,
      false,
      false,
    ]);
    expect(welfare(g, rabbit)).toBeLessThan(spacious);
  });

  test("a new animal moves to a tile without things and without neighbours", () => {
    const g = createGame();
    const first = homeFor(g, "rabbit")!;
    Object.assign(g.animals[0], first);
    const second = homeFor(g, "rabbit")!;
    expect(second).not.toEqual(first);
    tile(g, second).object = "flowers";
    const third = homeFor(g, "rabbit")!;
    expect([first, second]).not.toContainEqual(third);
    expect(tile(g, third).object).toBe("");
    g.coins = 100;
    expect(adopt(g, "rabbit")).toBe(true);
    expect(g.animals[1]).toMatchObject(third);
  });

  test("the gate of a new home opens to a path, even if other ground is nearer to the entrance", () => {
    const g = createGame();
    g.coins = 100;
    for (const p of points(g)) if (p.z >= 6) tile(g, p).object = "";
    tile(g, { x: 8, z: 10 }).object = "path";
    expect(buildEnclosure(g, "grass", 3, { x: 8, z: 8 })).toBe(true);
    const gates = Object.entries(g.fences).filter(
      ([edge, kind]) => kind === "gate" && edge !== "4,3|4,4",
    );
    expect(gates).toEqual([["8,10|8,9", "gate"]]);
  });
});

test("walking over weeds does not clear them", () => {
  const g = createGame();
  const weed = { x: 1, z: 6 };
  tile(g, weed).object = "weed";
  expect(command(g, "walk", weed)).toBe(true);
  advance(g, 3);
  expect(g.keeper).toMatchObject({ ...weed, task: null });
  expect(tile(g, weed).object).toBe("weed");
  expect(g.counters.clear).toBeUndefined();
});

test("a guest who swaps places with the keeper goes on with the rest of the way", () => {
  const g = createGame();
  g.open = true;
  Object.assign(g.keeper, { x: 3, z: 4 });
  const v = guest(g, 2, 4);
  v.route = [
    { x: 3, z: 4 },
    { x: 4, z: 4 },
  ];
  g.keeper.task = {
    kind: "walk",
    target: { x: 1, z: 4 },
    animal: 0,
    route: [
      { x: 2, z: 4 },
      { x: 1, z: 4 },
    ],
    progress: 0.4,
    carrying: "",
  };
  tick(g, 0.25);
  expect(g.keeper).toMatchObject({ x: 2, z: 4 });
  expect(v).toMatchObject({ x: 3, z: 4, route: [{ x: 4, z: 4 }] });
});

test("only a vendor beside the stand itself makes a sale more rewarding", () => {
  const sale = (vendor: { x: number; z: number }) => {
    const g = createGame();
    g.open = true;
    tile(g, { x: 2, z: 6 }).object = "popcorn";
    tile(g, { x: 1, z: 6 }).object = "bench";
    helper(g, vendor.x, vendor.z, "vendor");
    const v = guest(g, 2, 5, { hunger: 20 });
    visit(g, v, 0.25);
    return g.income.sales;
  };
  expect(sale({ x: 3, z: 6 })).toBe(3);
  // Beside the bench, two steps away from the popcorn.
  expect(sale({ x: 1, z: 5 })).toBe(2);
});

test("a tidy zoo counts for the stars only while it is tidy", () => {
  const stars = (dirt: number) => {
    const g = createGame();
    for (const t of g.tiles) if (!t.object.includes("path")) t.object = "";
    // Two goals and five buildings lack just the bonus for a tidy zoo.
    for (let x = 0; x < 5; x++) tile(g, { x, z: 9 }).object = "bench";
    g.goals = ["clear", "repair"];
    g.counters.clean = 1;
    tile(g, { x: 8, z: 8 }).dirt = dirt;
    tick(g, 0.25);
    return g.stars;
  };
  expect(stars(0)).toBe(2);
  expect(stars(1)).toBe(1);
});

test("an event number from a newer version counts as no event", () => {
  const g = createGame();
  startEvent(g, "sunny");
  expect(activeEvent(g)).toBe("sunny");
  g.counters.eventType = 99;
  expect(activeEvent(g)).toBe("");
});

describe("thirsty and curious animals", () => {
  test("walk toward the nearest of several troughs", () => {
    const g = createGame();
    const a = g.animals[0];
    Object.assign(a, { x: 3, z: 1, water: 20 });
    tile(g, { x: 5, z: 3 }).object = "trough";
    g.time = 4;
    animalRoutine(g, a, 3.9);
    expect(a).toMatchObject({ x: 4, z: 1, water: 20 });
    g.time = 8;
    animalRoutine(g, a, 7.9);
    expect(a.water).toBe(100);
  });

  test("wait in place when something blocks the way to the water", () => {
    const g = createGame();
    const a = g.animals[0];
    Object.assign(a, { x: 3, z: 1, water: 20 });
    tile(g, { x: 4, z: 1 }).object = "rock";
    g.time = 4;
    animalRoutine(g, a, 3.9);
    expect(a).toMatchObject({ x: 3, z: 1, water: 20 });
  });

  test("start swimming as soon as a stroll leads into a pond", () => {
    const g = createGame();
    const a = g.animals[0];
    tile(g, { x: 4, z: 1 }).terrain = "water";
    tile(g, { x: 4, z: 3 }).terrain = "water";
    g.time = 36;
    animalRoutine(g, a, 35.9);
    expect(a.x).toBe(4);
    expect([1, 3]).toContain(a.z);
    expect(a.activity).toBe("swim");
  });
});

test("a legacy donation box stays when there is no free spot to move it to", () => {
  const box = { x: 5, z: 3 };
  const reopen = (crowded: boolean) => {
    const g = createGame();
    tile(g, { x: 6, z: 3 }).object = "";
    tile(g, box).object = "donation";
    if (crowded)
      for (const p of points(g))
        if (!equal(p, box) && tile(g, p).object === "")
          tile(g, p).object = "rock";
    // The animal keeps its own free tile.
    tile(g, g.animals[0]).object = "";
    return importGame(exportGame(g))!;
  };
  const before = createGame().revision;
  const roomy = reopen(false);
  expect(tile(roomy, box).object).toBe("");
  expect(roomy.revision).toBe(before + 1);
  const crowded = reopen(true);
  expect(tile(crowded, box).object).toBe("donation");
  expect(crowded.tiles.filter((t) => t.object === "donation")).toHaveLength(1);
  expect(crowded.revision).toBe(before);
});

test("fences between two tiles can be swapped but never doubled", () => {
  const g = createGame();
  g.coins = 10;
  const a = { x: 8, z: 8 },
    b = { x: 9, z: 8 };
  expect(fence(g, a, b, "fence")).toBe(true);
  expect(g.coins).toBe(9);
  expect(fence(g, b, a, "fence")).toBe(false);
  expect(g.message).toBe("occupied");
  expect(fence(g, b, a, "highfence")).toBe(true);
  expect(g.coins).toBe(6);
  expect(g.fences["8,8|9,8"]).toBe("highfence");
  expect(fence(g, a, b, "remove")).toBe(true);
  expect(g.message).toBe("fenceRemoved");
  expect(fence(g, a, b, "remove")).toBe(false);
  expect(g.coins).toBe(6);
});

// The renderer rebuilds the zoo when the revision changes. A forgotten change
// would leave the old picture on the screen.
test.each<[string, (g: Game) => unknown]>([
  ["a new animal", (g) => addAnimal(g, "goat", { x: 3, z: 1 })],
  ["a building", (g) => build(g, "bench", { x: 2, z: 7 })],
  ["new ground", (g) => paint(g, "sand", { x: 2, z: 7 })],
  ["a new fence", (g) => fence(g, { x: 2, z: 7 }, { x: 2, z: 8 }, "fence")],
  [
    "a removed fence",
    (g) => fence(g, { x: 3, z: 3 }, { x: 3, z: 4 }, "remove"),
  ],
  ["a ready-made home", (g) => buildEnclosure(g, "grass", 3, { x: 9, z: 7 })],
  ["more land", (g) => expand(g)],
  [
    "a finished job",
    (g) => {
      g.keeper.task = {
        kind: "clear",
        target: { x: 2, z: 6 },
        animal: 0,
        route: [],
        progress: 100,
        carrying: "",
      };
      tick(g, 0.25);
      expect(g.keeper.task).toBeNull();
    },
  ],
  [
    "droppings",
    (g) => {
      g.animals[0].digestion = 0.1;
      tick(g, 0.25);
      expect(tile(g, g.animals[0]).dirt).toBe(1);
    },
  ],
  [
    "litter",
    (g) => {
      const visitor = guest(g, 3, 4);
      g.open = true;
      g.time = 27;
      visit(g, visitor, 0.25);
      expect(g.tiles.some((t) => t.dirt > 0)).toBe(true);
    },
  ],
])("%s is drawn at once", (_, change) => {
  const g = createGame();
  g.coins = 500;
  g.stars = 3;
  tile(g, { x: 2, z: 7 }).object = "";
  const before = g.revision;
  change(g);
  expect(g.revision).toBeGreaterThan(before);
});
