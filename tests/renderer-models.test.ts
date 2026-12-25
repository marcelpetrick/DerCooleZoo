// @vitest-environment happy-dom
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The look of the zoo, model by model. Every shape is procedural, so a changed
 * sign, size or colour is a visible change for the players. The snapshots list
 * each part with its colour, position, rotation and scale; update them only
 * together with a deliberate change of the artwork.
 */
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { buildings, roles, species, terrains } from "../src/catalog";
import {
  addAnimal,
  createGame,
  points,
  tile,
  type Game,
  type Task,
  type Visitor,
} from "../src/game";
import { createRenderer, type ZooRenderer } from "../src/renderer";

let now = 0;
let engine: NullEngine;
let renderer: ZooRenderer;
let game: Game;
const spot = { x: 7, z: 8 };

beforeAll(() => {
  vi.spyOn(performance, "now").mockImplementation(() => now);
  engine = new NullEngine();
  game = createGame();
  renderer = createRenderer(
    document.createElement("canvas"),
    game,
    vi.fn(),
    engine,
  );
});
afterAll(() => {
  renderer.dispose();
  engine.dispose();
  vi.restoreAllMocks();
});

const digits = (values: number[]) =>
  values.map((value) => Number(value.toFixed(3)) + 0).join(" ");
function line(mesh: AbstractMesh): string {
  const part = [
    mesh.name,
    mesh.material?.name ?? "-",
    `at ${digits(mesh.position.asArray())}`,
    `size ${digits(mesh.scaling.asArray())}`,
  ];
  const turn = digits(mesh.rotation.asArray());
  if (turn !== "0 0 0") part.push(`turn ${turn}`);
  part.push(`${mesh.getTotalVertices()} points`);
  return part.join(" | ");
}
/** Everything drawn for one tile, except figures. */
function onTile(at = spot): string[] {
  const world = renderer.scene.getTransformNodeByName("world")!;
  return world
    .getChildMeshes()
    .filter(
      (mesh) =>
        mesh.name !== "diorama-earth" &&
        mesh.metadata?.tile.x === at.x &&
        mesh.metadata.tile.z === at.z,
    )
    .map(line);
}
const parts = (node: TransformNode) => node.getChildMeshes().map(line);
function clear(): void {
  for (const p of points(game))
    Object.assign(tile(game, p), { terrain: "grass", object: "", dirt: 0 });
  game.fences = {};
}

describe("land", () => {
  test("every kind of ground and path has its own colour", () => {
    clear();
    terrains.forEach((terrain, x) => {
      tile(game, { x, z: 9 }).terrain = terrain;
    });
    const paths = [
      "path",
      "stonepath",
      "woodpath",
      "familypath",
      "entrance",
    ] as const;
    paths.forEach((object, x) => {
      tile(game, { x, z: 11 }).object = object;
    });
    renderer.rebuild();
    expect(
      terrains.map((terrain, x) => [terrain, ...onTile({ x, z: 9 })]),
    ).toMatchSnapshot();
    expect(
      paths.map((object, x) => [object, ...onTile({ x, z: 11 }).slice(0, 3)]),
    ).toMatchSnapshot();
    expect(
      line(renderer.scene.getMeshByName("diorama-earth")!),
    ).toMatchSnapshot();
  });

  test("grass tufts grow only on some open meadow tiles", () => {
    clear();
    renderer.rebuild();
    const tufted = () =>
      points(game).filter((p) =>
        onTile(p).some((part) => part.startsWith("wild-grass-tuft")),
      );
    expect(tufted()).toEqual(
      points(game).filter((p) => (p.x * 7 + p.z * 3) % 5 === 0),
    );
    expect(onTile({ x: 5, z: 0 })).toMatchSnapshot();
    tile(game, { x: 5, z: 0 }).terrain = "sand";
    tile(game, { x: 0, z: 0 }).object = "path";
    tile(game, { x: 1, z: 1 }).object = "bench";
    renderer.rebuild();
    for (const p of [
      { x: 5, z: 0 },
      { x: 0, z: 0 },
      { x: 1, z: 1 },
    ])
      expect(tufted()).not.toContainEqual(p);
  });

  test("mess is paper on paths and in bins, droppings elsewhere, four pieces at most", () => {
    clear();
    const cases = [
      ["", 5],
      ["path", 2],
      ["bin", 3],
      ["litter", 1],
    ] as const;
    cases.forEach(([object, dirt], x) => {
      Object.assign(tile(game, { x: x + 1, z: 10 }), { object, dirt });
    });
    renderer.rebuild();
    expect(
      cases.map(([object, dirt], x) => [
        `${object || "meadow"} with ${dirt}`,
        ...onTile({ x: x + 1, z: 10 }).filter((part) =>
          /dropping|paper/.test(part),
        ),
      ]),
    ).toMatchSnapshot();
  });

  test("fences, gates and the broken starter rail in both directions", () => {
    clear();
    game.fences = {
      "8,8|9,8": "fence",
      "8,8|8,9": "highfence",
      "2,8|2,9": "gate",
      "2,8|3,8": "highfence",
      "-1,6|0,6": "fence",
      "11,7|12,7": "fence",
    };
    renderer.rebuild();
    const fenceParts = (p: { x: number; z: number }) =>
      onTile(p).filter((part) => /fence|gate/.test(part));
    expect({
      corner: fenceParts({ x: 8, z: 8 }),
      gate: fenceParts({ x: 2, z: 8 }),
      left: fenceParts({ x: 0, z: 6 }),
      right: fenceParts({ x: 11, z: 7 }),
    }).toMatchSnapshot();
    game.fences = { "3,3|3,4": "fence" };
    renderer.rebuild();
    expect(fenceParts({ x: 3, z: 3 })).toMatchSnapshot();
    game.counters.repaired = 1;
    renderer.rebuild();
    expect(
      fenceParts({ x: 3, z: 3 }).filter((part) => part.includes("damaged")),
    ).toEqual([]);
    delete game.counters.repaired;
  });
});

describe("things on the land", () => {
  test.each([
    ...buildings.filter((b) => b.kind !== "path").map((b) => b.id),
    "weed",
    "rock",
    "stump",
    "litter",
    "entrance",
  ])("%s", (id) => {
    clear();
    tile(game, spot).object = id;
    renderer.rebuild();
    expect(onTile()).toMatchSnapshot();
  });

  test("weeds sprout an extra bush on every third diagonal", () => {
    clear();
    for (const x of [6, 7, 8]) tile(game, { x, z: 9 }).object = "weed";
    renderer.rebuild();
    expect(
      [6, 7, 8].map((x) => onTile({ x, z: 9 }).slice(6).join()),
    ).toMatchSnapshot();
  });
});

describe("figures", () => {
  test.each(species.map((s) => s.id))("%s", (id) => {
    const animal = game.animals[0];
    animal.species = id;
    renderer.rebuild();
    const node = renderer.scene.getTransformNodeByName(`animal-${animal.id}`)!;
    expect(node.position.asArray()).toEqual([animal.x, 0, animal.z]);
    expect(parts(node)).toMatchSnapshot();
  });

  test("the player's keeper, helpers and guests", () => {
    game.workers = roles.map((role, i) => ({
      id: 100 + i,
      x: i,
      z: 5,
      role,
      task: null,
    }));
    game.visitors = (["child", "parent", "fan"] as const).map((type, i) => ({
      ...visitor(),
      id: 200 + i,
      x: i,
      z: 4,
      type,
    }));
    renderer.rebuild();
    const look = (name: string) => {
      const node = renderer.scene.getTransformNodeByName(name)!;
      return [
        `height ${digits(node.scaling.asArray())}`,
        `bubble ${digits(
          renderer.scene
            .getTransformNodeByName(`bubble-${name}`)!
            .scaling.asArray(),
        )}`,
        ...parts(node),
      ];
    };
    expect(look("keeper")).toMatchSnapshot();
    expect(look("worker-100")).toMatchSnapshot();
    expect(look("visitor-200")).toMatchSnapshot();
    // The other helpers and guests differ in shirt colour and height only.
    const shirt = (name: string) =>
      look(name).filter((part) => /height|person-body/.test(part));
    expect(
      ["worker-101", "worker-102", "worker-103", "visitor-201", "visitor-202"]
        .map(shirt)
        .flat(),
    ).toMatchSnapshot();
    game.workers = [];
    game.visitors = [];
  });
});

function visitor(): Visitor {
  return {
    id: 300,
    family: 300,
    x: 2,
    z: 4,
    type: "parent",
    happiness: 60,
    hunger: 90,
    energy: 90,
    fun: 90,
    age: 1,
    duration: 60,
    route: [],
    activity: "watch",
  };
}

describe("thought bubbles", () => {
  const icon = (figure: string) => {
    renderer.render();
    const node = renderer.scene.getTransformNodeByName(`bubble-icon-${figure}`);
    return node ? parts(node) : [];
  };
  test.each([
    ["rabbit", "greens"],
    ["pig", "grain"],
    ["raccoon", "fruit"],
    ["otter", "fish"],
    ["fox", "meat"],
  ])("a hungry %s thinks of %s", (id) => {
    const animal = game.animals[0];
    Object.assign(animal, { species: id, hunger: 39, water: 90, joy: 60 });
    expect(icon(`animal-${animal.id}`)).toMatchSnapshot();
    animal.hunger = 40;
    expect(icon(`animal-${animal.id}`)).toEqual([]);
  });

  test("animals show thirst, affection and boredom only past their limits", () => {
    const animal = game.animals[0];
    const name = `animal-${animal.id}`;
    const think = (state: Partial<typeof animal>) => {
      Object.assign(
        animal,
        { hunger: 90, water: 90, joy: 60, activity: "idle" },
        state,
      );
      return icon(name).map((part) => part.split(" | ")[0]);
    };
    expect(think({})).toEqual([]);
    expect(think({ water: 40 })).toEqual([]);
    expect(think({ water: 39 })).toEqual([
      "need-water",
      "water-drop-tip",
      "water-sparkle",
    ]);
    expect(think({ joy: 70 })).toEqual([]);
    expect(think({ joy: 71 })).toEqual(["need-heart"]);
    expect(think({ joy: 40 })).toEqual([]);
    expect(think({ joy: 39 })[0]).toBe("need-play");
    expect(think({ hunger: 1, activity: "sleep" })[0]).toBe("need-rest");
    think({ water: 39 });
    expect(icon(name)).toMatchSnapshot();
    think({ joy: 71 });
    expect(icon(name)).toMatchSnapshot();
  });

  test("guests show one need at a time, the most urgent first", () => {
    game.visitors = [visitor()];
    const guest = game.visitors[0];
    const think = (state: Partial<Visitor>) => {
      Object.assign(
        guest,
        { hunger: 90, energy: 90, fun: 90, happiness: 60 },
        state,
      );
      return icon("visitor-300").map((part) => part.split(" | ")[0]);
    };
    expect(think({ hunger: 35, energy: 35, fun: 35, happiness: 75 })).toEqual(
      [],
    );
    expect(think({ happiness: 76 })).toEqual(["need-heart"]);
    expect(think({ happiness: 76, fun: 34 })[0]).toBe("need-play");
    expect(icon("visitor-300")).toMatchSnapshot();
    expect(think({ fun: 34, energy: 34 })[0]).toBe("need-rest");
    expect(icon("visitor-300")).toMatchSnapshot();
    expect(think({ energy: 34, hunger: 34 })[0]).toBe("need-snack");
    expect(icon("visitor-300")).toMatchSnapshot();
    game.visitors = [];
  });

  test.each([
    ["feed", "greens", "need-food"],
    ["feed", "fish", "need-fish"],
    ["pet", "", "need-heart"],
    ["plant", "", "need-plant"],
    ["clean", "", "need-clean"],
    ["clear", "", "need-clean"],
    ["repair", "", "need-work"],
  ] as const)("a keeper who will %s %s shows it", (kind, carrying, first) => {
    game.keeper.task = {
      kind,
      carrying,
      animal: 0,
      target: { x: 2, z: 5 },
      route: [],
      progress: 0,
    } satisfies Task;
    const shown = icon("keeper");
    expect(shown[0].split(" | ")[0]).toBe(first);
    expect(shown).toMatchSnapshot();
    const tool = renderer.scene.getTransformNodeByName("tool-keeper")!;
    expect(tool.isEnabled()).toBe(
      ["plant", "clean", "clear", "repair"].includes(kind),
    );
    game.keeper.task = null;
    expect(icon("keeper")).toEqual([]);
    expect(tool.isEnabled()).toBe(false);
  });
});

test.each([
  ["school", 0],
  ["sunny", 2],
  ["photo", 4],
  ["balloon", 5],
] as const)("the %s event decorates the entrance", (_, eventType) => {
  game.counters.eventIndex = (game.counters.eventIndex ?? 0) + 1;
  game.counters.eventType = eventType;
  renderer.render();
  now += 1000;
  renderer.render();
  const node = renderer.scene.getTransformNodeByName("celebration")!;
  expect(parts(node)).toMatchSnapshot();
  expect(digits(node.rotation.asArray())).toMatchSnapshot();
});

test("a new animal arrives by van, hops out of its crate and the van drives on", () => {
  addAnimal(game, "goat", { x: 4, z: 1 });
  game.counters.adopted = 1;
  renderer.render();
  const node = renderer.scene.getTransformNodeByName("celebration")!;
  const van = renderer.scene.getTransformNodeByName("arrival-transporter")!;
  const crate = renderer.scene.getMeshByName("arrival-crate")!;
  const goat = renderer.scene.getTransformNodeByName(
    `animal-${game.animals[1].id}`,
  )!;
  expect(parts(van)).toMatchSnapshot();
  const film: string[] = [];
  for (const seconds of [0, 1, 2, 2.5, 3, 3.5, 4, 6, 7]) {
    now += seconds * 1000 - Number(film.at(-1)?.split("s")[0] ?? 0) * 1000;
    renderer.render();
    film.push(
      `${seconds}s | van ${digits(van.position.asArray())} | crate ${digits(
        crate.position.asArray(),
      )} size ${digits([crate.scaling.x])} | goat ${digits([goat.scaling.y])}`,
    );
  }
  expect(film).toMatchSnapshot();
  expect(node.isDisposed()).toBe(false);
  now += 1100;
  renderer.render();
  expect(node.isDisposed()).toBe(true);
  expect(renderer.scene.getMeshByName("arrival-crate")).toBeNull();
});
