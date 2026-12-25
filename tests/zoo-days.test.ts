// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Complete zoo days. The simulation is deterministic, so a diary of the same
 * zoo must not change unless a rule or a balance value is changed on purpose.
 * The random seed is part of the diary: one extra or missing decision shows.
 */
import { expect, test } from "vitest";
import {
  activeEvent,
  addAnimal,
  adopt,
  advance,
  attractiveness,
  buildEnclosure,
  command,
  createGame,
  friendlyEvents,
  goals,
  habitat,
  hire,
  homeFor,
  naturalTile,
  startEvent,
  tile,
  welfare,
  type Game,
} from "../src/game";
import { species } from "../src/catalog";

const round = (value: number) => Number(value.toFixed(3));
function diary(g: Game): string[] {
  const place = (p: { x: number; z: number }) => `${p.x},${p.z}`;
  return [
    `${round(g.time)}s seed ${g.seed} coins ${g.coins} stars ${g.stars} revision ${g.revision} "${g.message}" "${g.event}"`,
    `income ${g.income.tickets}/${g.income.donations}/${g.income.sales} attraction ${attractiveness(g)} ${activeEvent(g) || "quiet"}`,
    `goals ${g.goals.join(" ")}`,
    `counters ${Object.entries(g.counters)
      .filter(([id]) => !/^happy\d/.test(id))
      .map(([id, n]) => `${id}:${round(n)}`)
      .sort()
      .join(" ")}`,
    `keeper ${place(g.keeper)} ${g.keeper.task?.kind ?? "ready"}`,
    ...g.workers.map((w) => `${w.role} ${place(w)} ${w.task?.kind ?? "ready"}`),
    ...g.animals.map(
      (a) =>
        `${a.species} ${place(a)} ${a.activity} ${[a.hunger, a.water, a.joy, a.digestion, welfare(g, a)].map(round).join("/")}`,
    ),
    ...g.visitors.map(
      (v) =>
        `${v.type} ${place(v)} ${v.activity} ${[v.happiness, v.hunger, v.energy, v.fun, v.age, v.duration].map(round).join("/")}`,
    ),
    `mess ${g.tiles.flatMap((t, i) => (t.dirt || t.object === "litter" ? [`${i}:${t.dirt}${t.object}`] : [])).join(" ")}`,
  ];
}

test("the first minutes of a new zoo", () => {
  const g = createGame("goat");
  const days: string[][] = [diary(g)];
  command(g, "clear", { x: 2, z: 6 });
  advance(g, 6);
  command(g, "repair", { x: 3, z: 3 });
  advance(g, 6);
  command(g, "feed", g.animals[0], g.animals[0].id);
  advance(g, 8);
  g.open = true;
  for (let i = 0; i < 5; i++) {
    advance(g, 20);
    days.push(diary(g));
  }
  expect(days).toMatchSnapshot();
});

test("a busy zoo with helpers, stalls, playgrounds and pigs", () => {
  const g = createGame("pig");
  g.coins = 500;
  g.stars = 3;
  buildEnclosure(g, "earth", 4, { x: 9, z: 7 });
  adopt(g, "pig");
  for (const [x, z, object] of [
    [2, 3, "popcorn"],
    [6, 6, "trampoline"],
    [4, 6, "bench"],
    [0, 3, "bin"],
    [7, 3, "drinks"],
  ] as const)
    tile(g, { x, z }).object = object;
  for (const role of ["keeper", "cleaner", "gardener", "vendor"] as const)
    expect(hire(g, role)).toBe(true);
  g.open = true;
  const days: string[][] = [diary(g)];
  for (let i = 0; i < 6; i++) {
    advance(g, 15);
    days.push(diary(g));
  }
  expect(days).toMatchSnapshot();
});

test.each(friendlyEvents)("a %s day", (event) => {
  const g = createGame("raccoon");
  g.coins = 20;
  g.open = true;
  advance(g, 20);
  startEvent(g, event);
  const days = [diary(g)];
  advance(g, 12);
  days.push(diary(g));
  advance(g, 9);
  days.push(diary(g));
  expect(days).toMatchSnapshot();
});

test.each([1, 6, 12])("ticket price %i sets the pace of arrivals", (ticket) => {
  const g = createGame();
  g.ticket = ticket;
  g.open = true;
  const arrivals: string[] = [];
  for (let i = 0; i < 240; i++) {
    const before = g.nextId;
    advance(g, 0.25);
    if (g.nextId !== before)
      arrivals.push(`${round(g.time)}s +${g.nextId - before}`);
  }
  expect({ arrivals, tickets: g.income.tickets }).toMatchSnapshot();
});

test("goals become due at their exact limits and pay once", () => {
  const due = (change: (g: Game) => void) => {
    const g = createGame();
    change(g);
    goals(g);
    const first = `${g.goals.join()} +${g.coins}`;
    goals(g);
    expect(`${g.goals.join()} +${g.coins}`).toBe(first);
    return first;
  };
  expect(due(() => {})).toBe(" +0");
  expect(due((g) => (g.counters.clear = 1))).toBe("clear +1");
  expect(due((g) => (g.counters.repaired = 1))).toBe("repair +1");
  expect(due((g) => (g.counters.feed = 1))).toBe("feed +1");
  expect(due((g) => (g.open = true))).toBe("open +1");
  expect(due((g) => (g.counters.bench = 1))).toBe("bench +3");
  expect(due((g) => (g.counters.happy = 2))).toBe(" +0");
  expect(due((g) => (g.counters.happy = 3))).toBe("happy +3");
  expect(due((g) => (g.income.donations = 19))).toBe(" +0");
  expect(due((g) => (g.income.donations = 20))).toBe("donations +3");
  expect(due((g) => (g.counters.popcorn = 1))).toBe("popcorn +3");
  expect(due((g) => addAnimal(g, "pig", { x: 3, z: 1 }))).toBe(
    "secondAnimal +3",
  );
  expect(due((g) => (g.stars = 2))).toBe("stars +3");
});

test("wild land always grows the same way", () => {
  const letters: Record<string, string> = {
    "": ".",
    stump: "s",
    rock: "r",
    tree: "T",
    weed: "w",
  };
  const map = Array.from({ length: 16 }, (_, z) =>
    Array.from({ length: 16 }, (_, x) => {
      const { terrain, object, dirt } = naturalTile(x, z);
      expect([terrain, dirt]).toEqual(["grass", 0]);
      return letters[object];
    }).join(""),
  );
  expect(map).toMatchSnapshot();
});

test("what every species thinks of the starter enclosure", () => {
  const opinions = species.map((s) => {
    const g = createGame();
    g.animals[0].species = s.id;
    const missing = Object.entries(habitat(g, g.animals[0]))
      .filter(([, fine]) => !fine)
      .map(([need]) => need);
    return `${s.id}: ${missing.join(" ") || "happy"} | ${round(welfare(g, g.animals[0]))}%`;
  });
  expect(opinions).toMatchSnapshot();
});

test.each([
  ["grass", 3],
  ["earth", 4],
  ["sand", 3],
  ["water", 4],
  ["water", 3],
  ["snow", 4],
  ["tropical", 3],
  ["tropical", 4],
] as const)("the plan of a ready-made %s home of size %i", (theme, size) => {
  const g = createGame();
  g.coins = 100;
  expect(buildEnclosure(g, theme, size, { x: 9, z: 7 })).toBe(true);
  const plan = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => {
      const t = tile(g, { x: 8 + column, z: 6 + row });
      return t.object ? `${t.terrain}+${t.object}` : t.terrain;
    }).join(" "),
  );
  const added = Object.entries(g.fences)
    .filter(([edge]) => !(edge in createGame().fences))
    .map(([edge, kind]) => `${edge} ${kind}`)
    .sort();
  expect({ plan, added, coins: g.coins }).toMatchSnapshot();
  expect(
    species.filter((s) => homeFor(g, s.id)).map((s) => s.id),
  ).toMatchSnapshot();
});
