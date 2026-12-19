"use strict";

// The two mods build_map_list.js works with, cut to the parts it touches and
// ported from their Community Mods releases: System Sharing for Titans &
// Classic 2.0.9 (com.pa.conundrum.cShareSystems) in load_planet, and Shared
// Systems for Galactic War 1.3.0 (com.wondible.pa.gw_shared_systems) in gw_start.
// Changed from Shared Systems' Apache-2.0 files: cut down and rewritten for
// Node.js. Terms and sources for both mods are in THIRD-PARTY-NOTICES.md.

const { couiToFsPath, runSource } = require("./scene-loader.js");

const MAP_PACKS_ID = "/mods/gw_shared_systems/map_packs.js";
const DEFAULT_SYSTEMS_URL = "coui://ui/main/shared/default_systems.json";

// ui/mods/system_sharing/load_planet.js. Its tab keys are random digit strings
// too long to be array indexes, so tabs keep their insertion order, as here.
function installSystemSharing(ctx) {
  const { ko, model } = ctx;
  let nextKey = 0;

  // load_planet.js:19-39
  model.cShareSystems_tabsIndex = ko.observable({
    "my-systems": {
      key: "my-systems",
      name: "My Systems",
      systems: ko.observableArray(model.userSystems() || []),
    },
    "shared-systems": {
      key: "shared-systems",
      name: "Shared",
      systems: ko.observableArray([]),
    },
    "default-systems": {
      key: "default-systems",
      name: "PA",
      systems: ko.observableArray(model.premadeSystems()),
    },
  });

  const cShareSystems = {};

  // load_planet.js:207-224
  cShareSystems.addTab = function (tabName, systems) {
    nextKey++;
    const key = "tab-" + nextKey;
    const tabs = model.cShareSystems_tabsIndex();
    tabs[key] = {
      key: key,
      name: tabName,
      systems: ko.observableArray(systems),
    };
    model.cShareSystems_tabsIndex(tabs);
  };

  // load_planet.js:235-245
  model.userSystems.subscribe((systems) => {
    model.cShareSystems_tabsIndex()["my-systems"].systems(systems || []);
  });
  model.premadeSystems.subscribe((systems) => {
    model.cShareSystems_tabsIndex()["default-systems"].systems(systems || []);
  });

  // load_planet.js:305-339
  cShareSystems.load_pas = function (tabName, fileArray) {
    ctx.console.log("Loading map pack: " + tabName);
    let systems = [];
    let counter = fileArray.length;
    let systemIndex = 0;
    const sortIndex = {};

    for (const arrayItem in fileArray) {
      const fileName = fileArray[arrayItem];
      sortIndex[fileName] = systemIndex;
      systemIndex++;

      ctx.$.getJSON(fileName, function (data) {
        data.system_index = sortIndex[this.url];
        systems.push(data);
      })
        .fail(() => {
          ctx.console.log(tabName + " MAP FAILED TO LOAD: " + fileName);
        })
        .always(() => {
          counter--;
          if (counter <= 0) {
            systems = ctx._.sortBy(systems, "system_index");
            cShareSystems.addTab(tabName, systems);
          }
        });
    }
  };

  ctx.cShareSystems = cShareSystems;
  return cShareSystems;
}

// The fix-up map_packs.js:15-25 and template-loader.js apply to what they load.
function fixupForGalacticWar(ctx, system) {
  ctx.UberUtility.fixupPlanetConfig(system);
  system.surface_area = 0;
  system.planets.forEach((planet) => {
    if (planet.generator && planet.generator.biome != "gas") {
      system.surface_area +=
        4 * Math.PI * Math.pow(planet.generator.radius, 2) * 0.000001;
    }
  });
  return system;
}

function countMultiplanet(systems) {
  let multi = 0;
  systems.forEach((system) => {
    if (system.planets.length > 1) {
      multi++;
    }
  });
  return " (" + multi + ")";
}

function sharedSystemsForGalacticWar(ctx, settings) {
  const { $, ko } = ctx;
  const persisted = settings.persistedNames || ["Uber"];
  const userSystems = settings.userSystems || [];
  const packs = {};
  const injectionErrors = [];
  let module = null;
  let mapPacksLoaded;
  let premadeLoaded;
  let userLoaded;
  let optionsPromise;
  const fixup = (system) => fixupForGalacticWar(ctx, system);

  // map_packs.js:43-101
  const loadPack = function (tabName, progress) {
    if (packs[tabName].promise) {
      return packs[tabName].promise;
    }
    packs[tabName].promise = $.Deferred();
    const loadFiles = function () {
      const fileArray = packs[tabName].files;
      const fileCountSnapshot = fileArray.length;
      if (fileCountSnapshot < 1) {
        return ctx.setTimeout(loadFiles, 1000);
      }
      const requested = packs[tabName].requested;
      const systems = packs[tabName].systems;
      let counter = 0;

      const done = function () {
        counter--;
        progress(
          systems.length + "/" + fileCountSnapshot + countMultiplanet(systems)
        );
        if (counter <= 0) {
          if (packs[tabName].files.length > fileCountSnapshot) {
            return ctx.setTimeout(loadFiles, 1000);
          }
          systems.forEach(fixup);
          packs[tabName].promise.resolve(systems);
        }
      };

      progress("0/" + fileCountSnapshot);
      // var, as there: the 404 retry below reads the loop's last fileName.
      var fileName;
      for (const arrayItem in fileArray) {
        if (requested[arrayItem]) {
          continue;
        }
        requested[arrayItem] = true;
        counter++;
        fileName = fileArray[arrayItem];
        // done/fail act as jQuery 2.1.4's then(ok, fail) does here, whose
        // derived promise nothing reads.
        $.ajax({ url: fileName, dataType: "json", timeout: 15000 })
          .done((data) => {
            systems.push(data);
            done();
          })
          .fail((xhr) => {
            if (xhr.status == 404) {
              $.ajax({
                url: fileName.toLowerCase(),
                dataType: "json",
                timeout: 15000,
              })
                .then((data) => {
                  systems.push(data);
                })
                .always(done);
            } else {
              done();
            }
          });
      }
    };

    loadFiles();
    return packs[tabName].promise;
  };

  // map_packs.js:105-125. Appending a <script> runs it in the page's scope.
  const mapPackList = function () {
    if (mapPacksLoaded) {
      return mapPacksLoaded;
    }
    mapPacksLoaded = $.Deferred();
    $.when
      .apply(
        $,
        (ctx.scene_mod_list.load_planet || []).map((path) => {
          const promise = $.Deferred();
          $.get(path, null, null, "text")
            .then((contents) => {
              if (contents.match(/cShareSystems.load_pas\s*\(/)) {
                try {
                  runSource(ctx, contents, couiToFsPath(path));
                } catch (e) {
                  injectionErrors.push(e);
                }
              }
            })
            .always(() => {
              promise.resolve();
            });
          return promise;
        })
      )
      .always(() => {
        mapPacksLoaded.resolve(packs);
      });
    return mapPacksLoaded;
  };

  // Requiring map_packs.js (map_packs.js:27-41) is what creates cShareSystems
  // in gw_start.
  const define = function () {
    ctx.cShareSystems = ctx.cShareSystems || {};
    ctx.cShareSystems.load_pas = function (tabName, fileArray) {
      if (packs[tabName]) {
        packs[tabName].files = fileArray;
      } else {
        packs[tabName] = {
          files: fileArray,
          requested: [],
          systems: [],
          promise: null,
        };
      }
    };
    module = { mapPackList: mapPackList, loadPack: loadPack };
    return module;
  };

  // template-loader.js:179-202
  const premadeProgress = ko.observable("");
  const loadPremade = function () {
    if (premadeLoaded) {
      return premadeLoaded;
    }
    premadeLoaded = $.Deferred();
    const haveSystems = (systems) => {
      systems.forEach(fixup);
      premadeProgress(systems.length.toString() + countMultiplanet(systems));
      premadeLoaded.resolve(systems);
    };
    ctx.api.memory.load("default_systems").then((systems) => {
      if (systems && systems.length) {
        return haveSystems(systems);
      }
      $.ajax({
        url: DEFAULT_SYSTEMS_URL,
        dataType: "json",
        timeout: 15000,
      })
        .done(haveSystems)
        .fail(() => {
          premadeLoaded.reject();
        });
    });
    return premadeLoaded;
  };

  // user_systems.js:68-79. $.when of one array settles at once.
  const userProgress = ko.observable("");
  const loadUser = function (progress) {
    if (userLoaded) {
      return userLoaded;
    }
    progress("0/" + userSystems.length);
    userLoaded = $.Deferred();
    $.when([]).then(() => {
      progress(
        userSystems.length +
          "/" +
          userSystems.length +
          countMultiplanet(userSystems)
      );
      userLoaded.resolve(userSystems);
    });
    return userLoaded;
  };

  // template-loader.js:205-250. Each pack's load looks loadPack up on the
  // module when it is called.
  const loadOptions = function () {
    if (optionsPromise) {
      return optionsPromise;
    }
    const options = [
      {
        name: "Uber",
        progress: premadeProgress,
        loading: ko.observable(false),
        load: loadPremade,
      },
      {
        name: "My Systems",
        progress: userProgress,
        loading: ko.observable(false),
        load: () => loadUser(userProgress),
      },
    ];
    const packPromise = mapPackList().then((loaded) => {
      Object.keys(loaded).forEach((name) => {
        const progress = ko.observable("");
        options.push({
          name: name,
          progress: progress,
          loading: ko.observable(false),
          load: () => module.loadPack(name, progress),
        });
      });
    });
    optionsPromise = packPromise.then(() => options);
    return optionsPromise;
  };

  // ui/mods/gw_shared_systems/gw_start.js:1-47, the scene script. Its
  // requireGW([...], cb) runs cb via nextTick, setTimeout(fn, 4) (require.js:1754).
  const runScene = function () {
    const model = ctx.model;
    model.systemSources = ko.observableArray([]);
    model.persistedNames = ko.observable(persisted);
    model.selectedNames = ko.computed(() => {
      const names = [];
      model.systemSources().forEach((opt) => {
        if (opt.selected()) {
          names.push(opt.name);
        }
      });
      return names;
    });

    ctx.setTimeout(() => {
      loadOptions().then((options) => {
        model.selectedNames.subscribe((names) => {
          model.newGameSeed(Math.floor(Math.random() * 1000000).toString());
          model.persistedNames(names);
        });
        options.forEach((opt, i) => {
          opt.selected = ko.observable(
            model.persistedNames().indexOf(opt.name) != -1
          );
          opt.id = "system-group-" + i;
        });
        model.systemSources(options);
      });
    }, 4);
  };

  return {
    define: define,
    injectionErrors: injectionErrors,
    packs: packs,
    runScene: runScene,
    module: () => module,
  };
}

// require_contexts.js:1 makes requireGW in every scene. Its string form returns
// a defined module or throws this (thirdparty/require.js:140-142, 1391-1398).
function fakeRequireGW(modules) {
  return function (id) {
    const module = modules();
    if (typeof id === "string" && module[id]) {
      return module[id];
    }
    throw new Error(
      'Module name "' +
        id +
        '" has not been loaded yet for context: gw. Use require([])'
    );
  };
}

module.exports = {
  DEFAULT_SYSTEMS_URL,
  MAP_PACKS_ID,
  fakeRequireGW,
  fixupForGalacticWar,
  installSystemSharing,
  sharedSystemsForGalacticWar,
};
