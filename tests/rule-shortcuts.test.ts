// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules take short cuts, because they run many times in every picture. Each
 * short cut is compared here with the plain, slow way of saying the same thing.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAnimal, createGame, nearby, points, welfare } from "../src/game";
import * as world from "../src/world";
import {
  distance,
  edgeKey,
  enclosure,
  inside,
  key,
  neighbors,
  type Point,
} from "../src/world";

type Fences = Parameters<typeof enclosure>[2];
afterEach(() => {
  vi.restoreAllMocks();
});

const plainEdgeKey = (a: Point, b: Point): string =>
  [key(a), key(b)].sort().join("|");
function plainEnclosure(at: Point, size: number, fences: Fences): Point[] {
  const visited = new Set([key(at)]);
  const region = [at];
  for (let i = 0; i < region.length; i++)
    for (const n of neighbors(region[i])) {
      if (fences[plainEdgeKey(region[i], n)]) continue;
      if (!inside(n, size)) return [];
      if (!visited.has(key(n))) {
        visited.add(key(n));
        region.push(n);
      }
    }
  return region;
}
/** Every tile of a square land, with a border of one tile around it. */
const withBorder = (size: number): Point[] =>
  Array.from({ length: (size + 2) ** 2 }, (_, i) => ({
    x: (i % (size + 2)) - 1,
    z: Math.floor(i / (size + 2)) - 1,
  }));
function dice(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test("a fence has one name from both sides, also at the border and beyond ten tiles", () => {
  const wrong: string[] = [];
  for (const a of withBorder(16))
    for (const b of [a, ...neighbors(a)])
      if (
        edgeKey(a, b) !== plainEdgeKey(a, b) ||
        edgeKey(b, a) !== plainEdgeKey(a, b)
      )
        wrong.push(`${key(a)} to ${key(b)}`);
  expect(wrong).toEqual([]);
  // Saved zoos contain these names, so the order of text counts, not of numbers.
  expect(edgeKey({ x: 9, z: 0 }, { x: 10, z: 0 })).toBe("10,0|9,0");
  expect(edgeKey({ x: 0, z: 5 }, { x: -1, z: 5 })).toBe("-1,5|0,5");
});

describe("finding the pen around a tile", () => {
  test.each([8, 12, 16])(
    "gives the same tiles in the same order for random fences on land %i tiles wide",
    (size) => {
      const roll = dice(size);
      const kinds = ["fence", "highfence", "gate"] as const;
      const land = withBorder(size);
      let closed = 0;
      const wrong: string[] = [];
      for (let round = 0; round < 24; round++) {
        const fences: Fences = {};
        const density = 0.35 + (round % 6) * 0.1;
        for (const a of land)
          for (const b of neighbors(a))
            if ((inside(a, size) || inside(b, size)) && roll() < density / 2)
              fences[plainEdgeKey(a, b)] = kinds[Math.floor(roll() * 3)];
        // The start may also lie on the border around the land.
        for (const at of land) {
          const pen = enclosure(at, size, fences);
          if (pen.length > 1) closed++;
          if (
            JSON.stringify(pen) !==
            JSON.stringify(plainEnclosure(at, size, fences))
          )
            wrong.push(`round ${round} from ${key(at)}`);
        }
      }
      expect(wrong).toEqual([]);
      expect(closed).toBeGreaterThan(100);
    },
  );

  test("fences around all land make one big pen", () => {
    const fences: Fences = {};
    for (const a of withBorder(16))
      for (const b of neighbors(a))
        if (inside(a, 16) !== inside(b, 16)) fences[edgeKey(a, b)] = "fence";
    const pen = enclosure({ x: 15, z: 0 }, 16, fences);
    expect(new Set(pen.map(key)).size).toBe(256);
    expect(pen).toEqual(plainEnclosure({ x: 15, z: 0 }, 16, fences));
  });
});

test.each([8, 10, 12, 14, 16])(
  "the tiles near every place are the old ones in the old order on land %i tiles wide",
  (size) => {
    const g = createGame();
    g.size = size;
    g.tiles = Array.from({ length: size * size }, () => ({
      terrain: "grass" as const,
      object: "",
      dirt: 0,
    }));
    const all = points(g);
    const wrong: string[] = [];
    for (const at of all)
      for (const steps of [0, 1, 2, 3])
        if (
          JSON.stringify(nearby(g, at, steps)) !==
          JSON.stringify(all.filter((p) => distance(p, at) <= steps))
        )
          wrong.push(`${steps} steps from ${key(at)}`);
    expect(wrong).toEqual([]);
  },
);

test("rating an animal's life searches its pen only once", () => {
  const g = createGame();
  addAnimal(g, "goat", { x: 3, z: 1 });
  const search = vi.spyOn(world, "enclosure");
  welfare(g, g.animals[0]);
  expect(search).toHaveBeenCalledTimes(1);
});
