"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  MULTI,
  SINGLE,
  SPAWNS,
  gwStartScene,
  loadPlanetScene,
  names,
  packUrl,
  planet,
  system,
} = require("../scripts/lib/scenes.js");

function addPackFiles(scene) {
  scene.addFiles({
    "crater.pas": system("Crater", [planet(21, { start: true })]),
    "duel.pas": system("Duel", [
      planet(24, { start: true }),
      planet(25, { start: true }),
    ]),
  });
}

function warScene(options) {
  const scene = gwStartScene(options);
  scene.defaults([system("Shard", [planet(11, { start: true })])]);
  addPackFiles(scene);
  return scene;
}

const PACK_URLS = [packUrl("crater.pas"), packUrl("duel.pas")];

describe("loading into Galactic War", () => {
  it("does nothing before cShareSystems exists, leaving the work to the injected pass", () => {
    const scene = warScene({ mapPacksDefined: false });

    scene.loadMod();
    scene.settle();

    assert.deepEqual(scene.engine.calls, []);
    assert.deepEqual(scene.network.requests, []);

    scene.sharedSystems.define();
    scene.runSharedSystems();
    scene.settle();
    scene.select([SINGLE]);

    assert.deepEqual(names(scene.load(SINGLE).systems), ["Crater", "Shard"]);
    assert.deepEqual(scene.sharedSystems.injectionErrors, []);
  });

  it("does the work once when its own pass and the injected one both run", () => {
    const scene = warScene();
    scene.loadMod();
    const registered = scene.sharedSystems.packs[SINGLE].files;
    scene.runSharedSystems();
    scene.settle();

    assert.deepEqual(scene.engine.calls.sort(), [
      "file.list",
      "memory.load",
      "mods.getMountedMods",
    ]);
    assert.deepEqual(scene.packRequests(), PACK_URLS);
    assert.equal(scene.sharedSystems.packs[SINGLE].files, registered);
  });
});

describe("loading into skirmish system selection", () => {
  it("creates each tab once when the scene loads it twice", () => {
    const scene = loadPlanetScene();
    addPackFiles(scene);

    scene.loadMod();
    scene.loadMod();
    scene.settle();

    assert.deepEqual(scene.tabNames(), [
      "My Systems",
      "Shared",
      "PA",
      MULTI,
      SPAWNS,
      SINGLE,
    ]);
    assert.deepEqual(scene.packRequests(), PACK_URLS);
  });

  it("logs an error that escapes the setup, and does not throw it", () => {
    const scene = loadPlanetScene();
    scene.ctx.cShareSystems = {};

    scene.loadMod();

    assert.equal(
      scene.console.error[0],
      "TypeError: cShareSystems.load_pas is not a function"
    );
    assert.match(
      scene.console.error[1],
      /^Single & Multiplanetary System Tab: TypeError: cShareSystems.load_pas is not a function\n\s+at /
    );
  });
});
