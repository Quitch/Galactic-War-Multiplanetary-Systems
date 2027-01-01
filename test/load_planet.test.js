"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  MULTI,
  SINGLE,
  SPAWNS,
  loadPlanetScene,
  names,
  packUrl,
  planet,
  system,
} = require("../scripts/lib/scenes.js");

const MOD_NAME = "Single & Multiplanetary System Tab";

function packFiles() {
  return {
    "crater.pas": system("Crater", [planet(21, { start: true })]),
    "pair.pas": system("Pair", [planet(22, { start: true }), planet(23)]),
    "duel.pas": system("Duel", [
      planet(24, { start: true }),
      planet(25, { start: true }),
    ]),
    "empty.pas": system("Empty", []),
    "broken.pas": { name: "Broken" },
    "readme.txt": "not a system",
  };
}

function paSystems() {
  return [
    system("Shard", [planet(11, { start: true })]),
    system("Binary", [planet(13, { start: true }), planet(14)]),
    system("Twins", [
      planet(15, { start: true }),
      planet(16, { start: true }),
      planet(17),
    ]),
    system("Void", []),
  ];
}

function mySystems() {
  return [
    system("Home", [planet(31, { start: true })]),
    system("Base", [planet(32, { start: true }), planet(33, { start: true })]),
  ];
}

function skirmishScene() {
  const scene = loadPlanetScene();
  scene.defaults(paSystems());
  scene.addFiles(packFiles());
  return scene;
}

function tabs(scene) {
  return {
    [MULTI]: names(scene.tab(MULTI)),
    [SPAWNS]: names(scene.tab(SPAWNS)),
    [SINGLE]: names(scene.tab(SINGLE)),
  };
}

const ALL_SYSTEMS = {
  [MULTI]: ["Pair", "Duel", "Binary", "Twins", "Base"],
  [SPAWNS]: ["Duel", "Twins", "Base"],
  [SINGLE]: ["Crater", "Shard", "Home"],
};

describe("map pack systems in skirmish", () => {
  it("go into each tab they match, a multi-spawn system into two", () => {
    const scene = loadPlanetScene();
    scene.addFiles(packFiles());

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
    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Pair", "Duel"],
      [SPAWNS]: ["Duel"],
      [SINGLE]: ["Crater"],
    });
    assert.deepEqual(scene.packRequests(), [
      packUrl("crater.pas"),
      packUrl("pair.pas"),
      packUrl("duel.pas"),
      packUrl("empty.pas"),
      packUrl("broken.pas"),
    ]);
    assert.deepEqual(scene.console.warn, [
      MOD_NAME + ": no planets in " + packUrl("empty.pas"),
      MOD_NAME + ": no planets in " + packUrl("broken.pas"),
    ]);
  });

  it("keep the listing order when the files arrive out of order", () => {
    const scene = loadPlanetScene();
    scene.addFiles(packFiles());
    scene.addFiles({ "mesa.pas": system("Mesa", [planet(26)]) });
    scene.network.delay(packUrl("crater.pas"), 40);
    scene.network.delay(packUrl("pair.pas"), 30);
    scene.network.delay(packUrl("duel.pas"), 20);

    scene.loadMod();
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Pair", "Duel"],
      [SPAWNS]: ["Duel"],
      [SINGLE]: ["Crater", "Mesa"],
    });
  });

  it("leave no tab missing when none of them matches it", () => {
    const scene = loadPlanetScene();
    scene.addFiles({ "crater.pas": packFiles()["crater.pas"] });

    scene.loadMod();
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: [],
      [SPAWNS]: [],
      [SINGLE]: ["Crater"],
    });
  });

  it("are delivered without a file that cannot be read, which is logged", () => {
    const scene = loadPlanetScene();
    scene.addFiles({ "gone.pas": undefined });
    scene.addFiles(packFiles());

    scene.loadMod();
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Pair", "Duel"],
      [SPAWNS]: ["Duel"],
      [SINGLE]: ["Crater"],
    });
    assert.equal(
      scene.console.warn[0],
      MOD_NAME + ": could not read " + packUrl("gone.pas") + " - error"
    );
  });

  it("are skipped, with a warning, when /ui/mods/ cannot be listed", () => {
    const scene = skirmishScene();
    scene.state.listing = null;

    scene.loadMod();
    scene.readUserSystems(mySystems());
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Binary", "Twins", "Base"],
      [SPAWNS]: ["Twins", "Base"],
      [SINGLE]: ["Shard", "Home"],
    });
    assert.deepEqual(scene.console.warn, [
      MOD_NAME + ": could not list /ui/mods/ - /ui/mods/ is not listable",
    ]);
  });
});

describe("PA systems and My Systems in skirmish", () => {
  it("follow the map pack systems, PA first, once both are read", () => {
    const scene = skirmishScene();

    scene.loadMod();
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Pair", "Duel"],
      [SPAWNS]: ["Duel"],
      [SINGLE]: ["Crater"],
    });

    scene.readUserSystems(mySystems());

    assert.deepEqual(tabs(scene), ALL_SYSTEMS);
  });

  it("wait for tabs created after both reads, then stop listening", () => {
    const scene = skirmishScene();
    Object.keys(packFiles()).forEach((file) => {
      scene.network.delay(packUrl(file), 100);
    });
    const tabsIndex = scene.ctx.model.cShareSystems_tabsIndex;

    scene.loadMod();
    scene.readUserSystems(mySystems());
    scene.settle(50);

    assert.equal(scene.tab(SINGLE), undefined);
    assert.equal(tabsIndex.getSubscriptionsCount(), 1);

    scene.settle();

    assert.deepEqual(tabs(scene), ALL_SYSTEMS);
    assert.equal(tabsIndex.getSubscriptionsCount(), 0);
  });

  it("are read at once when PA's systems are loaded before the mod", () => {
    const scene = skirmishScene();
    scene.settle();

    scene.loadMod();
    scene.readUserSystems(mySystems());
    scene.settle();

    assert.deepEqual(tabs(scene), ALL_SYSTEMS);
  });

  it("include the PA systems when My Systems cannot be read", () => {
    const scene = skirmishScene();

    scene.loadMod();
    scene.failUserSystems();
    scene.settle();

    assert.deepEqual(tabs(scene), {
      [MULTI]: ["Pair", "Duel", "Binary", "Twins"],
      [SPAWNS]: ["Duel", "Twins"],
      [SINGLE]: ["Crater", "Shard"],
    });
  });
});

describe("a PA system that a map pack also ships, in skirmish", () => {
  for (const [change, radius] of [
    ["the same", 400],
    ["with a changed radius", 500],
  ]) {
    it("is replaced by the pack's copy, " + change, () => {
      const scene = skirmishScene();
      scene.addFiles({
        "shard.pas": system("Shard", [planet(11, { start: true, radius })], {
          description: "pack copy",
        }),
      });

      scene.loadMod();
      scene.readUserSystems(mySystems());
      scene.settle();

      const single = scene.tab(SINGLE);
      assert.deepEqual(names(single), ["Crater", "Shard", "Home"]);
      assert.equal(single[1].description, "pack copy");
    });
  }

  it("is not looked for in My Systems", () => {
    const scene = skirmishScene();

    scene.loadMod();
    scene.readUserSystems([packFiles()["crater.pas"]]);
    scene.settle();

    assert.deepEqual(names(scene.tab(SINGLE)), ["Crater", "Shard", "Crater"]);
  });
});
