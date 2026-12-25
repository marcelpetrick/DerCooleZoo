// @vitest-environment happy-dom
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, vi } from "vitest";
import { createGame } from "../src/game";
import { createRenderer } from "../src/renderer";

const { created } = vi.hoisted(() => ({
  created: [] as { canvas: HTMLCanvasElement; options: unknown[] }[],
}));
// happy-dom has no WebGL. Keep the constructor contract of the real engine and
// render nothing; the browser scenarios cover the actual WebGL output.
vi.mock("@babylonjs/core/Engines/engine.js", async () => {
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  return {
    Engine: class extends NullEngine {
      readonly #canvas: HTMLCanvasElement;
      constructor(canvas: HTMLCanvasElement, ...options: unknown[]) {
        super();
        this.#canvas = canvas;
        created.push({ canvas, options });
      }
      override getRenderingCanvas() {
        return this.#canvas;
      }
    },
  };
});

test("without a supplied engine the zoo creates, controls and disposes its own", () => {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const listen = vi.spyOn(canvas, "addEventListener");
  const renderer = createRenderer(canvas, createGame(), vi.fn());
  expect(created).toHaveLength(1);
  expect(created[0].canvas).toBe(canvas);
  expect(created[0].options).toEqual([
    true,
    { preserveDrawingBuffer: true, stencil: true },
  ]);
  const camera = renderer.scene.activeCamera!;
  expect(camera.inputs.attachedToElement).toBe(true);
  // The zoo zooms by itself. Babylon's own wheel would also move the camera away
  // until parts of the zoo are cut off.
  expect(camera.inputs.attached).toHaveProperty("pointers");
  expect(camera.inputs.attached).not.toHaveProperty("mousewheel");
  expect(listen.mock.calls.map(([type]) => type)).toContain("wheel");
  const engine = renderer.scene.getEngine();
  expect(engine.isDisposed).toBe(false);
  renderer.dispose();
  expect(engine.isDisposed).toBe(true);
  canvas.remove();
});
