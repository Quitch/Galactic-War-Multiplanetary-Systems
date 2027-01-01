"use strict";

// The two scenes build_map_list.js runs in, assembled from the fakes in
// stock.js and shared-systems.js, plus builders for systems in the shape PA
// keeps them on disk (planet, position_x) so the fakes do the fix-up.

const {
  clockOf,
  createContext,
  loadScene,
  modinfo,
} = require("./scene-loader.js");
const stock = require("./stock.js");
const shared = require("./shared-systems.js");

const SETTLE_MS = 5000;
const PACK_ROOT = "/ui/mods/test.pack/systems/";
const SELF_URL = modinfo().scenes.load_planet[0];
const TAB_CACHE_KEY = "gw_multiplanetary_systems_tab_cache";
const MULTI = "Multiplanetary Systems";
const SPAWNS = "Multiplanetary Spawns";
const SINGLE = "Single Planet Systems";
const TABS = [MULTI, SPAWNS, SINGLE];
const MODS = [
  { identifier: "com.pa.conundrum.cShareSystems", version: "2.0.9" },
  {
    identifier: "com.pa.quitch.galactic-war-multiplanetary-systems-dev",
    version: "3.0.2",
  },
];

function planet(seed, options) {
  const settings = options || {};
  return {
    name: "Planet " + seed,
    mass: 5000,
    position_x: 20000,
    position_y: 0,
    velocity_x: 0,
    velocity_y: 150,
    required_thrust_to_move: 0,
    starting_planet: Boolean(settings.start),
    planet: {
      seed: seed,
      radius: settings.radius || 400,
      heightRange: 25,
      waterHeight: 35,
      temperature: 50,
      metalDensity: 50,
      metalClusters: 50,
      biomeScale: 50,
      biome: settings.biome || "earth",
    },
  };
}

function system(name, planets, extra) {
  return Object.assign(
    { name: name, description: "", players: [2, 4], planets: planets },
    extra
  );
}

function names(systems) {
  return Array.from(systems, (one) => one.name);
}

function packUrl(file) {
  return "coui:/" + PACK_ROOT + file;
}

function baseScene(settings) {
  const ctx = createContext();
  const clock = clockOf(ctx);
  const network = stock.fakeNetwork(ctx, clock);
  const engine = stock.fakeEngine(clock);
  const state = {
    memory: new Map(),
    listing: (settings.listing || []).slice(),
    mods: settings.mods || MODS,
  };
  const storage = settings.storage || stock.fakeStorage();

  stock.serveEngine(engine, state);
  // localization.js:49-55 with no translation: the text after the tag.
  ctx.loc = (text) => (text.startsWith("!LOC:") ? text.slice(5).trim() : text);
  ctx.$ = network.jquery();
  ctx.api = stock.stockApi(ctx, engine);
  ctx.localStorage = storage.api;
  ctx.UberUtility = { fixupPlanetConfig: stock.fixupPlanetConfig };

  const scene = {
    ctx: ctx,
    clock: clock,
    console: ctx.console.lines,
    engine: engine,
    network: network,
    state: state,
    storage: storage,
    // Each file is listed under /ui/mods/ and served at its coui:// URL; one
    // given as undefined is listed but not found.
    addFiles: (files) => {
      Object.keys(files).forEach((file) => {
        state.listing.push(PACK_ROOT + file);
        if (files[file] !== undefined) {
          network.serve(packUrl(file), files[file]);
        }
      });
    },
    // main.js stores default_systems.json in memory as JSON.stringify gives it.
    defaults: (systems) => {
      state.memory.set("default_systems", JSON.stringify(systems));
    },
    packRequests: () =>
      network.requests.filter((url) => url.startsWith("coui:/" + PACK_ROOT)),
    tabCache: () => JSON.parse(storage.get(TAB_CACHE_KEY)),
    settle: (ms) => {
      clock.tick(ms === undefined ? SETTLE_MS : ms);
    },
  };
  return scene;
}

function loadPlanetScene(options) {
  const scene = baseScene(options || {});
  const { ctx } = scene;
  const { ko } = ctx;

  stock.installMemoryExtender(ctx);
  // load_planet.js:164-166. The db extender gives userSystems its ready
  // deferred (ko_utility.js:71), resolved with the read rows or rejected bare.
  const userSystems = ko.observableArray([]);
  userSystems.ready = ctx.$.Deferred();
  ctx.model = {
    userSystems: userSystems,
    premadeSystems: ko
      .observableArray([])
      .extend({ memory: "default_systems" }),
  };
  // System Sharing's priority 99 runs it before this mod's 100.
  shared.installSystemSharing(ctx);

  scene.loadMod = () => loadScene(ctx, "load_planet");
  scene.readUserSystems = (systems) => {
    userSystems(systems);
    userSystems.ready.resolve(userSystems.peek());
  };
  scene.failUserSystems = () => {
    userSystems.ready.reject();
  };
  scene.tabNames = () =>
    Object.values(ctx.model.cShareSystems_tabsIndex()).map((tab) => tab.name);
  scene.tab = (name) => {
    const tab = Object.values(ctx.model.cShareSystems_tabsIndex()).find(
      (one) => one.name === name
    );
    return tab && tab.systems();
  };
  return scene;
}

function gwStartScene(options) {
  const settings = options || {};
  const scene = baseScene(settings);
  const { ctx } = scene;

  // gw_start.js:264, created before the scene's mods load.
  ctx.model = { newGameSeed: ctx.ko.observable("123456") };
  ctx.scene_mod_list = {
    load_planet: modinfo().scenes.load_planet.slice(),
    gw_start: modinfo().scenes.gw_start.slice(),
  };
  const sharedSystems = shared.sharedSystemsForGalacticWar(ctx, settings);
  ctx.requireGW = shared.fakeRequireGW(() => {
    const module = sharedSystems.module();
    return module ? { [shared.MAP_PACKS_ID]: module } : {};
  });
  // Shared Systems' template-loader.js shadow requires map_packs.js before
  // stock gw_start.js loads the scene's mods.
  if (settings.mapPacksDefined !== false) {
    sharedSystems.define();
  }

  scene.sharedSystems = sharedSystems;
  scene.loadMod = () => loadScene(ctx, "gw_start");
  scene.runSharedSystems = sharedSystems.runScene;
  scene.option = (name) =>
    ctx.model.systemSources().find((option) => option.name === name);
  scene.select = (selected) => {
    ctx.model.systemSources().forEach((option) => {
      option.selected(selected.includes(option.name));
    });
  };
  // A source's load() as Shared Systems' loadSelectedSources calls it.
  scene.load = (name, ms) => {
    const outcome = { settled: false, systems: undefined };
    scene
      .option(name)
      .load()
      .done((systems) => {
        outcome.settled = true;
        outcome.systems = systems;
      });
    scene.settle(ms);
    return outcome;
  };
  return scene;
}

module.exports = {
  MODS,
  MULTI,
  PACK_ROOT,
  SELF_URL,
  SINGLE,
  SPAWNS,
  TABS,
  TAB_CACHE_KEY,
  gwStartScene,
  loadPlanetScene,
  names,
  packUrl,
  planet,
  system,
};
