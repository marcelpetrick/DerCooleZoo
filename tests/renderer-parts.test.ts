// @vitest-environment happy-dom
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * All parts of one shape and colour share a hidden template, and standing things
 * keep a frozen place until the zoo is built again. Nobody may notice either.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import {
  Matrix,
  Quaternion,
  Vector3,
} from "@babylonjs/core/Maths/math.vector.js";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { buildings, roles, species, terrains } from "../src/catalog";
import {
  addAnimal,
  createGame,
  points,
  tile,
  type Game,
  type Visitor,
} from "../src/game";
import { createRenderer, type ZooRenderer } from "../src/renderer";
import { edgeKey, type Point } from "../src/world";

let now = 0;
const resources: { renderer: ZooRenderer; engine: NullEngine }[] = [];
beforeEach(() => {
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => {
  for (const { renderer, engine } of resources) {
    renderer.dispose();
    engine.dispose();
  }
  resources.length = 0;
  vi.restoreAllMocks();
});
function setup(game = createGame()) {
  const engine = new NullEngine({
    renderWidth: 1200,
    renderHeight: 800,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  const select = vi.fn();
  const renderer = createRenderer(
    document.createElement("canvas"),
    game,
    select,
    engine,
  );
  resources.push({ renderer, engine });
  const scene = renderer.scene;
  const named = (name: string) => scene.meshes.filter((m) => m.name === name);
  const frame = (ms = 50) => {
    now += ms;
    renderer.render();
  };
  return { game, engine, renderer, scene, select, named, frame };
}
const guest = (id: number, at: Point): Visitor => ({
  id,
  ...at,
  type: (["child", "parent", "fan"] as const)[id % 3],
  family: id,
  happiness: 70,
  hunger: 70,
  energy: 70,
  fun: 70,
  age: 1,
  duration: 60,
  route: [],
  activity: "watch",
});
/** Everything the catalog offers on the largest land; "full" uses all of it. */
function bigZoo(full: boolean): Game {
  const game = createGame();
  game.size = 16;
  const things = [
    ...buildings.map((b) => b.id),
    ...["weed", "rock", "stump", "litter", "entrance", ""],
  ];
  game.tiles = Array.from({ length: 256 }, (_, i) => ({
    terrain: terrains[i % terrains.length],
    object: full || i < 128 ? things[i % things.length] : "",
    dirt: i % 5,
  }));
  game.fences = {};
  for (let x = 0; x < 15; x++)
    for (let z = 0; z < (full ? 16 : 8); z++)
      game.fences[edgeKey({ x, z }, { x: x + 1, z })] = (
        ["fence", "highfence", "gate"] as const
      )[(x + z) % 3];
  game.animals = [];
  const land = points(game);
  for (let round = 0; round < (full ? 2 : 1); round++)
    for (const [i, s] of species.entries())
      addAnimal(game, s.id, land[round * 40 + i]);
  // Hearts have a shape of their own; content animals show none.
  for (const animal of game.animals) animal.joy = 60;
  game.workers = Array.from({ length: full ? 16 : 8 }, (_, i) => ({
    id: 500 + i,
    ...land[200 + i],
    role: roles[i % roles.length],
    task: null,
  }));
  game.visitors = Array.from({ length: full ? 40 : 20 }, (_, i) =>
    guest(600 + i, land[100 + i]),
  );
  return game;
}
const isTemplate = (mesh: AbstractMesh) => mesh.name.startsWith("template-");
function census({ scene }: ZooRenderer) {
  return {
    meshes: scene.meshes.length,
    nodes: scene.transformNodes.length,
    geometries: scene.geometries.length,
    materials: scene.materials.length,
    templates: scene.meshes.filter(isTemplate).length,
    // What a template remembers must shrink again as well.
    instances: scene.meshes
      .filter(isTemplate)
      .reduce((sum, mesh) => sum + (mesh as Mesh).instances.length, 0),
  };
}
/** The place a part should have according to its own and its parents' numbers. */
function placeOf(node: TransformNode): Matrix {
  const own = Matrix.Compose(
    node.scaling,
    Quaternion.FromEulerVector(node.rotation),
    node.position,
  );
  return node.parent
    ? own.multiply(placeOf(node.parent as TransformNode))
    : own;
}
function misplaced(nodes: TransformNode[]): string[] {
  return nodes
    .filter((node) => {
      const expected = placeOf(node).asArray();
      return node
        .getWorldMatrix()
        .asArray()
        .some((value, i) => Math.abs(value - expected[i]) > 1e-4);
    })
    .map((node) => node.name);
}

describe("shared shapes", () => {
  test(
    "a full zoo has thousands of parts but hardly more shapes than half a zoo",
    { timeout: 600_000 },
    () => {
      const half = setup(bigZoo(false));
      const full = setup(bigZoo(true));
      half.frame();
      full.frame();
      const [few, many] = [census(half.renderer), census(full.renderer)];
      expect(many.meshes).toBeGreaterThan(4000);
      expect(many.meshes).toBeGreaterThan(few.meshes * 1.5);
      // Some rare pairs of shape and colour appear only in the full zoo.
      expect(many.templates).toBeLessThan(few.templates + 5);
      expect(many.templates).toBeLessThan(160);
      // Only the player's ring and marker have a shape of their own.
      expect(many.geometries).toBe(many.templates + 2);
    },
  );

  test(
    "building the zoo again and again leaves nothing behind",
    { timeout: 600_000 },
    () => {
      const { game, renderer, frame } = setup(bigZoo(true));
      frame();
      const before = census(renderer);
      for (let round = 0; round < 5; round++) {
        game.revision++;
        frame();
      }
      expect(census(renderer)).toEqual(before);
    },
  );

  test("animals, guests, helpers and celebrations that leave are forgotten", () => {
    const { game, renderer, frame } = setup();
    const visit = (id: number) => {
      game.visitors = [guest(id, { x: 2, z: 4 })];
      game.workers = [
        { id: id + 1000, x: 3, z: 4, role: "cleaner", task: null },
      ];
      game.animals[0].hunger = id % 2 ? 10 : 70;
      game.counters.eventIndex = id;
      game.counters.eventType = 5;
      frame();
      game.visitors = [];
      game.workers = [];
      frame(9000);
    };
    // Ten guests wear every colour and have every need once.
    for (let id = 1; id <= 10; id++) visit(id);
    const before = census(renderer);
    for (let id = 11; id <= 20; id++) visit(id);
    expect(census(renderer)).toEqual(before);
  });

  test("closing the zoo removes every part and every template", () => {
    const { renderer, scene, frame } = setup(bigZoo(true));
    frame();
    renderer.dispose();
    expect(census(renderer)).toEqual({
      meshes: 0,
      nodes: 0,
      geometries: 0,
      materials: 0,
      templates: 0,
      instances: 0,
    });
    expect(scene.isDisposed).toBe(true);
  });

  test("every template is hidden, cannot be clicked and is lit like a stretched shape", () => {
    const { scene, frame } = setup(bigZoo(true));
    frame();
    const templates = scene.meshes.filter(isTemplate) as Mesh[];
    expect(templates.length).toBeGreaterThan(50);
    for (const template of templates) {
      expect(template.isVisible, template.name).toBe(false);
      expect(template.isPickable, template.name).toBe(false);
      // Without this Babylon leaves out the correction of light on stretched
      // parts, and nearly all parts are stretched.
      expect(template.nonUniformScaling, template.name).toBe(true);
    }
  });
});

describe("parts stay individual", () => {
  test("every part of a full zoo has a real size and a real place", () => {
    const { scene, frame } = setup(bigZoo(true));
    frame();
    const broken = scene.meshes.filter(
      (mesh) =>
        !mesh.scaling.asArray().every((n) => Number.isFinite(n) && n > 0) ||
        !mesh.position.asArray().every(Number.isFinite),
    );
    expect(broken.map((mesh) => mesh.name)).toEqual([]);
  });

  test("one tile gets a new colour, its neighbours keep theirs", () => {
    const { game, named, frame } = setup();
    for (const p of points(game))
      Object.assign(tile(game, p), { terrain: "grass", object: "" });
    game.revision++;
    frame();
    const colors = () =>
      new Map(
        named("tile").map((mesh) => [
          `${mesh.metadata.tile.x},${mesh.metadata.tile.z}`,
          mesh.material!.name,
        ]),
      );
    const before = colors();
    expect(new Set(before.values()).size).toBe(1);
    tile(game, { x: 7, z: 8 }).terrain = "sand";
    game.revision++;
    frame();
    const after = colors();
    expect(after.get("7,8")).toBe("#e8d39d");
    before.delete("7,8");
    after.delete("7,8");
    expect(after).toEqual(before);
  });

  test("a sleeping animal closes only its own eyes", () => {
    const { game, scene, frame } = setup();
    addAnimal(game, "rabbit", { x: 3, z: 1 });
    const [sleeper, neighbour] = game.animals;
    sleeper.activity = "sleep";
    neighbour.activity = "play";
    frame();
    const parts = (id: number, name: string) =>
      scene
        .getTransformNodeByName(`animal-${id}`)!
        .getChildMeshes()
        .filter((mesh) => mesh.name === name);
    const eyes = (id: number) =>
      parts(id, "animal-eye").map((mesh) => mesh.scaling.y);
    const sparkles = (id: number) =>
      parts(id, "eye-sparkle").map((mesh) => mesh.isEnabled());
    expect(eyes(sleeper.id)).toEqual([0.018, 0.018]);
    expect(eyes(neighbour.id)).toEqual([0.1, 0.1]);
    expect(sparkles(sleeper.id)).toEqual([false, false]);
    expect(sparkles(neighbour.id)).toEqual([true, true]);
    expect(parts(neighbour.id, "animal-heart")[0].isEnabled()).toBe(true);
    expect(parts(sleeper.id, "animal-heart")[0].isEnabled()).toBe(false);
  });
});

describe("clicking", () => {
  test.each([
    ["an animal", "animal-body"],
    ["a weed", "weed-leaf"],
    ["a fence", "fence-rail"],
    ["a gate", "gate"],
    ["the ground", "tile"],
  ])(
    "%s selects its own tile, also after the zoo was built again",
    (_, name) => {
      const { game, engine, scene, select, named, frame } = setup();
      frame();
      const click = () => {
        const viewport = scene.activeCamera!.viewport.toGlobal(
          engine.getRenderWidth(),
          engine.getRenderHeight(),
        );
        // Take the parts that nothing else covers on the screen.
        let clicked = 0;
        for (const mesh of named(name)) {
          const screen = Vector3.Project(
            mesh.getBoundingInfo().boundingBox.centerWorld,
            Matrix.Identity(),
            scene.getTransformMatrix(),
            viewport,
          );
          const pick = scene.pick(screen.x, screen.y);
          if (pick.pickedMesh !== mesh) continue;
          scene.pointerX = screen.x;
          scene.pointerY = screen.y;
          scene.simulatePointerDown(pick, { button: 0 });
          scene.simulatePointerUp(pick, { button: 0 });
          expect(select).toHaveBeenLastCalledWith(mesh.metadata.tile);
          clicked++;
        }
        return clicked;
      };
      const first = click();
      expect(first).toBeGreaterThan(0);
      expect(select).toHaveBeenCalledTimes(first);
      game.revision++;
      frame(0);
      expect(click()).toBe(first);
    },
  );

  test("no template stands in the way of the first tile", () => {
    const { renderer, engine, scene, select, frame } = setup();
    frame();
    const screen = Vector3.Project(
      new Vector3(0, 0.05, 0),
      Matrix.Identity(),
      scene.getTransformMatrix(),
      scene.activeCamera!.viewport.toGlobal(
        engine.getRenderWidth(),
        engine.getRenderHeight(),
      ),
    );
    scene.pointerX = screen.x;
    scene.pointerY = screen.y;
    for (const placing of [false, true]) {
      renderer.setPlacementMode(placing);
      const pick = scene.pick(screen.x, screen.y);
      expect(isTemplate(pick.pickedMesh!)).toBe(false);
      scene.simulatePointerDown(pick, { button: 0 });
      scene.simulatePointerUp(pick, { button: 0 });
      expect(select).toHaveBeenLastCalledWith({ x: 0, z: 0 });
    }
    expect(select).toHaveBeenCalledTimes(2);
  });
});

describe("frozen places", () => {
  const standing = (renderer: ZooRenderer) =>
    renderer.scene.getTransformNodeByName("world")!.getChildMeshes();

  test("everything on the land stands exactly where it was put", () => {
    const { renderer, frame, named } = setup(bigZoo(true));
    frame();
    const parts = standing(renderer);
    expect(parts.length).toBeGreaterThan(1500);
    expect(parts.every((mesh) => mesh.isWorldMatrixFrozen)).toBe(true);
    // The food in a bowl hangs below a small node of its own.
    expect(parts.some((mesh) => mesh.name.startsWith("feeder-need-"))).toBe(
      true,
    );
    expect(named("tile")).toHaveLength(256);
    expect(misplaced(parts)).toEqual([]);
  });

  test("a repaired fence, new ground and more land are shown in their new places", () => {
    const { game, renderer, named, frame } = setup();
    frame();
    const broken = named("damaged-fence").map((mesh) =>
      mesh.getWorldMatrix().asArray().slice(),
    );
    expect(broken).toHaveLength(2);
    game.counters.repaired = 1;
    game.size = 14;
    game.tiles = Array.from({ length: 196 }, () => ({
      terrain: "sand" as const,
      object: "tree",
      dirt: 0,
    }));
    game.revision++;
    frame();
    expect(named("damaged-fence")).toEqual([]);
    const at = { x: 3, z: 3 };
    const repaired = named("fence-rail").filter(
      (mesh) => mesh.metadata.tile.x === at.x && mesh.metadata.tile.z === at.z,
    );
    // Straight rails point along the fence without any tilt.
    const across = repaired.filter((mesh) => mesh.position.z === 3.5);
    expect(across).toHaveLength(2);
    for (const [i, mesh] of across.entries()) {
      expect(mesh.getWorldMatrix().asArray()[1]).toBeCloseTo(0, 10);
      expect(broken[i][1]).not.toBeCloseTo(0, 2);
    }
    expect(
      named("tile")
        .map((mesh) => mesh.getAbsolutePosition().x)
        .reduce((a, b) => Math.max(a, b)),
    ).toBe(13);
    expect(misplaced(standing(renderer))).toEqual([]);
  });

  test("animals, people, thoughts and celebrations keep moving", () => {
    const { game, scene, frame } = setup();
    game.visitors = [guest(100, { x: 2, z: 4 })];
    game.visitors[0].activity = "jump";
    game.workers = [{ id: 200, x: 6, z: 4, role: "cleaner", task: null }];
    game.animals[0].hunger = 10;
    frame();
    game.counters.adopted = 1;
    frame();
    const moving = [
      "keeper",
      `animal-${game.animals[0].id}`,
      "visitor-100",
      "worker-200",
      `bubble-animal-${game.animals[0].id}`,
      "arrival-transporter",
      "celebration",
    ].map((name) => scene.getTransformNodeByName(name)!);
    const parts = moving.flatMap((node) => [node, ...node.getChildMeshes()]);
    expect(parts.some((node) => node instanceof InstancedMesh)).toBe(true);
    expect(parts.filter((node) => node.isWorldMatrixFrozen)).toEqual([]);
    const places = () =>
      moving.map((node) => {
        const child = node.getChildMeshes()[0];
        return child.getWorldMatrix().asArray().slice().join();
      });
    const before = places();
    game.keeper.x = 3;
    game.workers[0].x = 7;
    game.time += 1;
    frame(500);
    const after = places();
    moving.forEach((node, i) => {
      // The first child of the celebration is its transporter.
      expect(after[i], node.name).not.toBe(before[i]);
    });
    expect(misplaced(parts)).toEqual([]);
  });
});

test("the engine hears where each picture begins and ends", () => {
  // Babylon clears up after removed meshes at the end of a picture. Without that
  // signal the clean-up jobs pile up and memory grows for as long as the zoo runs.
  const { engine, scene, frame } = setup();
  const order: string[] = [];
  engine.onBeginFrameObservable.add(() => order.push("begin"));
  scene.onAfterRenderObservable.add(() => order.push("picture"));
  engine.onEndFrameObservable.add(() => order.push("end"));
  frame();
  frame();
  expect(order).toEqual(["begin", "picture", "end", "begin", "picture", "end"]);
});

test("after a drag the camera glides equally long on slow and fast screens", () => {
  /** Milliseconds until nine tenths of the glide are done, and its whole length. */
  const glide = (frameMs: number) => {
    const { scene, frame } = setup();
    const camera = scene.activeCamera as ArcRotateCamera;
    for (let i = 0; i < 5; i++) frame(frameMs);
    const from = camera.alpha;
    const path: number[] = [];
    // What Babylon's pointer input adds during a drag.
    camera.movement.rotationAccumulatedPixels.x = 100;
    for (let ms = 0; ms < 5000; ms += frameMs) {
      frame(frameMs);
      path.push(camera.alpha - from);
    }
    const length = path.at(-1)!;
    const done = path.findIndex((way) => way >= length * 0.9) + 1;
    return { length, ms: done * frameMs };
  };
  const slow = glide(1000 / 15),
    usual = glide(1000 / 60),
    fast = glide(1000 / 144);
  expect(usual.length).toBeGreaterThan(0.1);
  for (const other of [slow, fast]) {
    expect(other.length / usual.length).toBeCloseTo(1, 1);
    // One picture of the slow screen is already 67 ms.
    expect(Math.abs(other.ms - usual.ms)).toBeLessThan(80);
  }
});
