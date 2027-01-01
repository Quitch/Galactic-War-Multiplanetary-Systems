"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { plain } = require("../scripts/lib/scene-loader.js");
const {
  MODS,
  SINGLE,
  TABS,
  TAB_CACHE_KEY,
  gwStartScene,
  loadPlanetScene,
  names,
  packUrl,
  planet,
  system,
} = require("../scripts/lib/scenes.js");

const MOD_NAME = "Single & Multiplanetary System Tab";
const NO_PLANETS = MOD_NAME + ": no planets in " + packUrl("empty.pas");
const SIGNATURE =
  "com.pa.conundrum.cShareSystems@2.0.9,com.pa.quitch.galactic-war-multiplanetary-systems-dev@3.0.2";

function packFiles() {
  return {
    "crater.pas": system("Crater", [planet(21, { start: true })]),
    "pair.pas": system("Pair", [planet(22, { start: true }), planet(23)]),
    "duel.pas": system("Duel", [
      planet(24, { start: true }),
      planet(25, { start: true }),
    ]),
    "empty.pas": system("Empty", []),
  };
}

const FIRST_VISIT_TABS = {
  [packUrl("crater.pas")]: [2],
  [packUrl("pair.pas")]: [0],
  [packUrl("duel.pas")]: [0, 1],
  [packUrl("empty.pas")]: [],
};

function visit(options, files) {
  const scene = gwStartScene(options);
  scene.defaults([system("Shard", [planet(11, { start: true })])]);
  scene.addFiles(files || packFiles());
  scene.loadMod();
  scene.settle();
  return scene;
}

function tabFiles(scene) {
  return TABS.map((name) => plain(scene.sharedSystems.packs[name].files));
}

describe("the tab cache in Galactic War", () => {
  it("records each file's tabs on the first visit", () => {
    const scene = visit();

    const cache = scene.tabCache();
    assert.equal(typeof cache.format, "number");
    assert.equal(cache.mods, SIGNATURE);
    assert.deepEqual(cache.tabs, FIRST_VISIT_TABS);
    assert.deepEqual(tabFiles(scene), [
      [packUrl("pair.pas"), packUrl("duel.pas")],
      [packUrl("duel.pas")],
      [packUrl("crater.pas")],
    ]);
  });

  for (const [when, mods] of [
    ["with the same mods", MODS],
    ["with the same mods listed in another order", MODS.slice().reverse()],
  ]) {
    it("fills the same tabs without fetching on a later visit " + when, () => {
      const first = visit();
      const writes = first.storage.writes;

      const later = visit({ storage: first.storage, mods: mods });

      assert.deepEqual(later.packRequests(), []);
      assert.deepEqual(tabFiles(later), tabFiles(first));
      assert.equal(later.storage.writes, writes);
    });
  }

  it("scans everything again when a mod's version changes", () => {
    const first = visit();
    const mods = [MODS[0], Object.assign({}, MODS[1], { version: "3.0.3" })];

    const later = visit({ storage: first.storage, mods: mods });

    assert.equal(later.packRequests().length, 4);
    assert.equal(
      later.tabCache().mods,
      SIGNATURE.replace("-dev@3.0.2", "-dev@3.0.3")
    );
  });

  it("fetches only new files, and forgets removed ones", () => {
    const first = visit();
    const files = packFiles();
    delete files["pair.pas"];
    files["mesa.pas"] = system("Mesa", [planet(26)]);

    const later = visit({ storage: first.storage }, files);

    assert.deepEqual(later.packRequests(), [packUrl("mesa.pas")]);
    assert.deepEqual(later.tabCache().tabs, {
      [packUrl("crater.pas")]: [2],
      [packUrl("duel.pas")]: [0, 1],
      [packUrl("empty.pas")]: [],
      [packUrl("mesa.pas")]: [2],
    });
  });

  it("retries a file it could not read", () => {
    const files = Object.assign({ "gone.pas": undefined }, packFiles());
    const first = visit({}, files);

    assert.deepEqual(first.tabCache().tabs, FIRST_VISIT_TABS);

    const later = visit({ storage: first.storage }, files);

    assert.deepEqual(later.packRequests(), [packUrl("gone.pas")]);
  });

  it("fetches a file again when its entry is damaged", () => {
    const first = visit();
    const cache = first.tabCache();
    cache.tabs[packUrl("crater.pas")] = [TABS.length];
    cache.tabs[packUrl("pair.pas")] = "0";
    first.storage.set(TAB_CACHE_KEY, JSON.stringify(cache));

    const later = visit({ storage: first.storage });

    assert.deepEqual(later.packRequests(), [
      packUrl("crater.pas"),
      packUrl("pair.pas"),
    ]);
    assert.deepEqual(later.tabCache().tabs, FIRST_VISIT_TABS);
  });

  it("ignores a cache in another format", () => {
    const first = visit();
    const cache = first.tabCache();
    cache.format += 1;
    first.storage.set(TAB_CACHE_KEY, JSON.stringify(cache));

    const later = visit({ storage: first.storage });

    assert.equal(later.packRequests().length, 4);
    assert.deepEqual(later.console.warn, [NO_PLANETS]);
    assert.equal(later.tabCache().format, cache.format - 1);
  });

  it("ignores an unreadable cache, with a warning", () => {
    const first = visit();
    first.storage.set(TAB_CACHE_KEY, "{not json");

    const later = visit({ storage: first.storage });

    assert.equal(later.packRequests().length, 4);
    assert.equal(later.console.warn.length, 2);
    assert.match(
      later.console.warn[0],
      /^Single & Multiplanetary System Tab: ignoring an unreadable tab cache - SyntaxError: /
    );
    assert.deepEqual(later.tabCache().tabs, FIRST_VISIT_TABS);
  });

  it("is neither read nor written when the mod list cannot be read", () => {
    const first = visit();
    const writes = first.storage.writes;
    const later = gwStartScene({ storage: first.storage });
    later.engine.handlers["mods.getMountedMods"] = () => {
      throw new Error("engine unavailable");
    };
    later.addFiles(packFiles());

    later.loadMod();
    later.settle();

    assert.equal(later.packRequests().length, 4);
    assert.equal(later.storage.writes, writes);
    assert.deepEqual(tabFiles(later), tabFiles(first));
  });

  it("keys entries by the sorted identifier@version of every mounted client mod", () => {
    const scene = visit({
      mods: [
        { identifier: "z.pack", version: "1" },
        { identifier: "a.pack", version: "2.1" },
      ],
    });

    assert.equal(scene.tabCache().mods, "a.pack@2.1,z.pack@1");
  });

  it("does not stop delivery when storage is full", () => {
    const scene = gwStartScene();
    scene.storage.full = true;
    scene.defaults([system("Shard", [planet(11, { start: true })])]);
    scene.addFiles(packFiles());

    scene.loadMod();
    scene.settle();

    assert.equal(scene.console.warn.length, 2);
    assert.match(
      scene.console.warn[1],
      /^Single & Multiplanetary System Tab: could not cache the tab sorting - QuotaExceededError: /
    );
    assert.deepEqual(tabFiles(scene)[2], [packUrl("crater.pas")]);
  });
});

describe("the tab cache in skirmish", () => {
  it("is not read, since addTab needs the parsed systems, but is written", () => {
    const first = visit();
    const writes = first.storage.writes;

    const scene = loadPlanetScene({ storage: first.storage });
    scene.addFiles(packFiles());
    scene.loadMod();
    scene.settle();

    assert.equal(scene.packRequests().length, 4);
    assert.deepEqual(names(scene.tab(SINGLE)), ["Crater"]);
    assert.equal(scene.storage.writes, writes + 1);
    assert.deepEqual(scene.tabCache().tabs, FIRST_VISIT_TABS);
  });
});
