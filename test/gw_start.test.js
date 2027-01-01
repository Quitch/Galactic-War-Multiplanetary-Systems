"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { modinfo, plain } = require("../scripts/lib/scene-loader.js");
const {
  DEFAULT_SYSTEMS_URL,
  fixupForGalacticWar,
} = require("../scripts/lib/shared-systems.js");
const { NEVER } = require("../scripts/lib/stock.js");
const {
  MULTI,
  SELF_URL,
  SINGLE,
  SPAWNS,
  TABS,
  gwStartScene,
  names,
  packUrl,
  planet,
  system,
} = require("../scripts/lib/scenes.js");

const MOD_NAME = "Single & Multiplanetary System Tab";

// PA's own systems, as default_systems.json holds them.
function paSystems() {
  return [
    system("Shard", [planet(11, { start: true })]),
    system("Lone", [planet(12, { start: true })]),
    system("Binary", [planet(13, { start: true }), planet(14)]),
    system("Twins", [
      planet(15, { start: true }),
      planet(16, { start: true }),
      planet(17),
    ]),
    system("Void", []),
  ];
}

function packFiles() {
  return {
    "crater.pas": system("Crater", [planet(21, { start: true })]),
    "pair.pas": system("Pair", [planet(22, { start: true }), planet(23)]),
    "duel.pas": system("Duel", [
      planet(24, { start: true }),
      planet(25, { start: true }),
    ]),
    "readme.txt": "not a system",
  };
}

function warScene(options) {
  const scene = gwStartScene(options);
  scene.defaults(paSystems());
  scene.addFiles(packFiles());
  return scene;
}

function openSetupScreen(scene, order) {
  if (order === "mod first") {
    scene.loadMod();
    scene.runSharedSystems();
  } else {
    scene.runSharedSystems();
    scene.loadMod();
  }
  scene.settle();
}

function openedWar(options) {
  const scene = warScene(options);
  openSetupScreen(scene);
  return scene;
}

describe("PA systems in the Galactic War tabs", () => {
  for (const order of ["mod first", "Shared Systems first"]) {
    it("adds them to every tab with this mod's scene script " + order, () => {
      const scene = warScene();
      openSetupScreen(scene, order);

      const loaded = TABS.map((tab) => {
        scene.select([tab]);
        return names(scene.load(tab).systems);
      });

      assert.deepEqual(loaded, [
        ["Pair", "Duel", "Binary", "Twins"],
        ["Duel", "Twins"],
        ["Crater", "Shard", "Lone"],
      ]);
      assert.deepEqual(scene.sharedSystems.injectionErrors, []);
    });
  }

  it("fixes them up as Shared Systems does its own, and reports the count", () => {
    const scene = openedWar();
    scene.select([MULTI]);

    const systems = scene.load(MULTI).systems;

    const expected = paSystems()
      .slice(2, 4)
      .map((one) => fixupForGalacticWar(scene.ctx, one));
    assert.deepEqual(plain(systems.slice(2)), expected);
    assert.equal(scene.option(MULTI).progress(), "4/4 (4)");
  });

  it("reads default_systems.json while memory does not hold it yet", () => {
    const scene = gwStartScene();
    scene.addFiles(packFiles());
    scene.network.serve(DEFAULT_SYSTEMS_URL, paSystems());
    openSetupScreen(scene);
    scene.select([SINGLE]);

    assert.deepEqual(names(scene.load(SINGLE).systems), [
      "Crater",
      "Shard",
      "Lone",
    ]);
    assert.deepEqual(scene.console.warn, []);
  });

  it("warns and goes on without them when default_systems.json cannot be read", () => {
    const scene = gwStartScene();
    scene.addFiles(packFiles());
    openSetupScreen(scene);
    scene.select([SINGLE]);

    assert.deepEqual(names(scene.load(SINGLE).systems), ["Crater"]);
    assert.deepEqual(scene.console.warn, [
      MOD_NAME + ": could not read " + DEFAULT_SYSTEMS_URL + " - error",
    ]);
  });

  it("warns when default_systems.json holds no systems", () => {
    const scene = gwStartScene();
    scene.addFiles(packFiles());
    scene.network.serve(DEFAULT_SYSTEMS_URL, []);
    openSetupScreen(scene);
    scene.select([SINGLE]);

    assert.deepEqual(names(scene.load(SINGLE).systems), ["Crater"]);
    assert.deepEqual(scene.console.warn, [
      MOD_NAME + ": no systems in " + DEFAULT_SYSTEMS_URL,
    ]);
  });

  it("stops waiting for them after 30 seconds", () => {
    const scene = warScene();
    scene.engine.handlers["memory.load"] = () => NEVER;
    openSetupScreen(scene);
    scene.select([SINGLE]);

    const outcome = scene.load(SINGLE);
    assert.equal(outcome.settled, false);

    scene.settle(30000);

    assert.deepEqual(names(outcome.systems), ["Crater"]);
    assert.deepEqual(scene.console.warn, [
      MOD_NAME + ": timed out reading default_systems",
    ]);
  });

  it("are left out, with a warning, when Shared Systems' map packs cannot be reached", () => {
    const scene = warScene({ mapPacksDefined: false });
    const registered = [];
    scene.ctx.cShareSystems = {
      load_pas: (name, urls) => registered.push([name, urls]),
    };

    scene.loadMod();
    scene.settle();

    assert.deepEqual(scene.console.warn, [
      MOD_NAME +
        ": could not reach Shared Systems for Galactic War's map packs",
    ]);
    assert.ok(!scene.engine.calls.includes("memory.load"));
    assert.deepEqual(plain(registered), [
      [MULTI, [packUrl("pair.pas"), packUrl("duel.pas")]],
      [SPAWNS, [packUrl("duel.pas")]],
      [SINGLE, [packUrl("crater.pas")]],
      [MULTI, [packUrl("pair.pas"), packUrl("duel.pas")]],
      [SPAWNS, [packUrl("duel.pas")]],
      [SINGLE, [packUrl("crater.pas")]],
    ]);
  });
});

describe("a PA system that a map pack also ships", () => {
  it("is dropped from the tab, which keeps the pack's copy", () => {
    const scene = warScene();
    scene.addFiles({
      "shard.pas": system("Shard", [planet(11, { start: true })], {
        description: "pack copy",
      }),
    });
    openSetupScreen(scene);
    scene.select([SINGLE]);

    const systems = scene.load(SINGLE).systems;

    assert.deepEqual(names(systems), ["Crater", "Shard", "Lone"]);
    assert.equal(systems[1].description, "pack copy");
  });

  it("stays beside the pack's copy when the pack changed a planet's radius", () => {
    const scene = warScene();
    scene.addFiles({
      "shard.pas": system("Shard", [planet(11, { start: true, radius: 500 })]),
    });
    openSetupScreen(scene);
    scene.select([SINGLE]);

    assert.deepEqual(names(scene.load(SINGLE).systems), [
      "Crater",
      "Shard",
      "Shard",
      "Lone",
    ]);
  });
});

describe("other selected sources", () => {
  it("supply the systems they hold, which the tab then leaves out", () => {
    const scene = warScene();
    scene.addFiles({
      "shard.pas": system("Shard", [planet(11, { start: true })]),
    });
    openSetupScreen(scene);
    scene.select([SINGLE, "Uber"]);

    assert.deepEqual(names(scene.load(SINGLE).systems), ["Crater"]);
    assert.deepEqual(names(scene.load("Uber").systems), [
      "Shard",
      "Lone",
      "Binary",
      "Twins",
      "Void",
    ]);
  });

  it("include this mod's earlier tabs, so a shared system goes to the first", () => {
    const scene = openedWar();
    scene.select([MULTI, SPAWNS]);

    assert.deepEqual(names(scene.load(MULTI).systems), [
      "Pair",
      "Duel",
      "Binary",
      "Twins",
    ]);
    assert.deepEqual(names(scene.load(SPAWNS).systems), []);

    scene.select([SPAWNS]);

    assert.deepEqual(names(scene.load(SPAWNS).systems), ["Duel", "Twins"]);
  });

  for (const [failure, load, waitMs] of [
    [
      "throws",
      () => {
        throw new Error("no such source");
      },
      0,
    ],
    ["gives no promise", () => undefined, 0],
    ["rejects", (scene) => scene.ctx.$.Deferred().reject("offline"), 0],
    ["never answers", (scene) => scene.ctx.$.Deferred(), 30000],
  ]) {
    it("cannot hold the tab when one " + failure, () => {
      const scene = openedWar();
      scene.ctx.model.systemSources.push({
        name: "Remote",
        selected: scene.ctx.ko.observable(true),
        load: () => load(scene),
      });
      scene.select([SINGLE, "Remote"]);

      const outcome = scene.load(SINGLE);
      scene.settle(waitMs);

      assert.deepEqual(names(outcome.systems), ["Crater", "Shard", "Lone"]);
    });
  }

  it("that throws is logged", () => {
    const scene = openedWar();
    scene.ctx.model.systemSources.push({
      name: "Remote",
      selected: scene.ctx.ko.observable(true),
      load: () => {
        throw new Error("no such source");
      },
    });
    scene.select([SINGLE, "Remote"]);

    scene.load(SINGLE);

    assert.equal(scene.console.error[0], "Error: no such source");
    assert.match(
      scene.console.error[1],
      /^Single & Multiplanetary System Tab: Error: no such source\n/
    );
  });
});

describe("the loadPack hook", () => {
  it("gives the same systems on every load and leaves the pack's own list alone", () => {
    const scene = openedWar();
    scene.select([SINGLE]);

    const first = names(scene.load(SINGLE).systems);
    const second = names(scene.load(SINGLE).systems);

    assert.deepEqual(first, ["Crater", "Shard", "Lone"]);
    assert.deepEqual(second, first);
    assert.deepEqual(names(scene.sharedSystems.packs[SINGLE].systems), [
      "Crater",
    ]);
  });

  it("passes another map pack's load through untouched", () => {
    const scene = warScene();
    scene.runSharedSystems();
    scene.loadMod();
    scene.ctx.cShareSystems.load_pas("Craters", [packUrl("crater.pas")]);
    scene.settle();
    scene.select(["Craters"]);

    const outcome = scene.load("Craters");

    assert.equal(
      scene.option("Craters").load(),
      scene.sharedSystems.packs.Craters.promise
    );
    assert.deepEqual(names(outcome.systems), ["Crater"]);
  });
});

describe("tab delivery in Galactic War", () => {
  it("registers the tabs before the script returns and fills those arrays", () => {
    const scene = warScene();
    scene.loadMod();
    const packs = scene.sharedSystems.packs;
    const registered = TABS.map((name) => packs[name].files);

    assert.deepEqual(Object.keys(packs), TABS);
    assert.deepEqual(plain(registered), [[], [], []]);

    scene.settle();

    TABS.forEach((name, index) => {
      assert.equal(packs[name].files, registered[index]);
    });
    assert.deepEqual(plain(registered), [
      [packUrl("pair.pas"), packUrl("duel.pas")],
      [packUrl("duel.pas")],
      [packUrl("crater.pas")],
    ]);
  });

  it("pads a tab no map pack matches with this file, so its pack settles empty", () => {
    const scene = gwStartScene();
    scene.defaults(paSystems());
    scene.addFiles({
      "crater.pas": system("Crater", [planet(21, { start: true })]),
    });
    openSetupScreen(scene);
    scene.select([MULTI]);

    assert.deepEqual(modinfo().scenes.gw_start, [SELF_URL]);
    assert.deepEqual(plain(scene.sharedSystems.packs[MULTI].files), [SELF_URL]);
    assert.deepEqual(plain(scene.sharedSystems.packs[SPAWNS].files), [
      SELF_URL,
    ]);
    assert.deepEqual(scene.console.warn, [
      MOD_NAME +
        ": " +
        MULTI +
        " matched no map pack systems, padding it so the pack settles",
      MOD_NAME +
        ": " +
        SPAWNS +
        " matched no map pack systems, padding it so the pack settles",
    ]);
    assert.deepEqual(names(scene.load(MULTI).systems), ["Binary", "Twins"]);
  });

  it("does not rebuild the galaxy, or lose a typed seed, when the scan ends", () => {
    const scene = warScene();
    ["crater.pas", "pair.pas", "duel.pas"].forEach((file) => {
      scene.network.delay(packUrl(file), 500);
    });
    scene.runSharedSystems();
    scene.loadMod();
    scene.settle(100);
    const { model } = scene.ctx;
    let notified = 0;
    model.systemSources.subscribe(() => notified++);
    model.newGameSeed("4242");

    assert.deepEqual(plain(scene.sharedSystems.packs[SINGLE].files), []);

    scene.settle();

    assert.deepEqual(plain(scene.sharedSystems.packs[SINGLE].files), [
      packUrl("crater.pas"),
    ]);
    assert.equal(notified, 0);
    assert.equal(model.newGameSeed(), "4242");
  });
});
