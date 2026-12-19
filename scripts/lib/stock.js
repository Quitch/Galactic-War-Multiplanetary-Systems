"use strict";

// Fakes of the base game pieces build_map_list.js meets: jQuery's Deferred and
// ajax, Coherent's promise and engine.call, the api.* wrappers over it,
// localStorage, UberUtility, and ko.extenders.memory. Each follows the stock
// file named beside it. Line numbers are in the game install's ui/main/shared/js.

const fs = require("node:fs");
const vm = require("node:vm");

const { REPO_ROOT, couiToFsPath } = require("./scene-loader.js");

const REQUEST_MS = 1;
const ENGINE_MS = 1;

// Ported from jQuery v2.1.4 (c) jQuery Foundation, MIT licence (see
// THIRD-PARTY-NOTICES.md), thirdparty/jquery-2.1.4.js:3066-3378. Callbacks
// fire synchronously and a throw abandons the rest of the list.
function Callbacks(flags) {
  const options = {};
  flags.split(" ").forEach((flag) => {
    options[flag] = true;
  });

  let memory;
  let fired;
  let firing;
  let firingStart;
  let firingLength;
  let firingIndex;
  let list = [];
  let stack = !options.once && [];

  const fire = (data) => {
    memory = options.memory && data;
    fired = true;
    firingIndex = firingStart || 0;
    firingStart = 0;
    firingLength = list.length;
    firing = true;
    for (; firingIndex < firingLength; firingIndex++) {
      if (!list) {
        break;
      }
      list[firingIndex].apply(data[0], data[1]);
    }
    firing = false;
    if (list) {
      if (stack) {
        if (stack.length) {
          fire(stack.shift());
        }
      } else if (memory) {
        list = [];
      } else {
        self.disable();
      }
    }
  };

  const self = {
    add: function () {
      if (list) {
        const start = list.length;
        (function add(args) {
          Array.prototype.forEach.call(args, (arg) => {
            if (typeof arg === "function") {
              list.push(arg);
            } else if (arg && arg.length && typeof arg !== "string") {
              add(arg);
            }
          });
        })(arguments);
        if (firing) {
          firingLength = list.length;
        } else if (memory) {
          firingStart = start;
          fire(memory);
        }
      }
      return this;
    },
    disable: function () {
      list = stack = memory = undefined;
      return this;
    },
    lock: function () {
      stack = undefined;
      if (!memory) {
        self.disable();
      }
      return this;
    },
    fireWith: function (context, args) {
      if (list && (!fired || stack)) {
        args = args || [];
        args = [context, args.slice ? args.slice() : args];
        if (firing) {
          stack.push(args);
        } else {
          fire(args);
        }
      }
      return this;
    },
  };
  return self;
}

function Deferred(func) {
  const tuples = [
    {
      action: "resolve",
      add: "done",
      list: Callbacks("once memory"),
      state: "resolved",
    },
    {
      action: "reject",
      add: "fail",
      list: Callbacks("once memory"),
      state: "rejected",
    },
    { action: "notify", add: "progress", list: Callbacks("memory") },
  ];
  let state = "pending";
  const deferred = {};
  const promise = {
    state: function () {
      return state;
    },
    always: function () {
      deferred.done(arguments).fail(arguments);
      return this;
    },
    then: function () {
      let fns = arguments;
      return Deferred((newDefer) => {
        tuples.forEach((tuple, i) => {
          const fn = typeof fns[i] === "function" && fns[i];
          deferred[tuple.add](function () {
            const returned = fn && fn.apply(this, arguments);
            if (returned && typeof returned.promise === "function") {
              returned
                .promise()
                .done(newDefer.resolve)
                .fail(newDefer.reject)
                .progress(newDefer.notify);
            } else {
              newDefer[tuple.action + "With"](
                this === promise ? newDefer.promise() : this,
                fn ? [returned] : arguments
              );
            }
          });
        });
        fns = null;
      }).promise();
    },
    promise: function (obj) {
      return obj != null ? Object.assign(obj, promise) : promise;
    },
  };
  promise.pipe = promise.then;

  tuples.forEach((tuple, i) => {
    const list = tuple.list;
    const stateString = tuple.state;
    promise[tuple.add] = list.add;
    if (stateString) {
      list.add(
        () => {
          state = stateString;
        },
        tuples[i ^ 1].list.disable,
        tuples[2].list.lock
      );
    }
    deferred[tuple.action] = function () {
      deferred[tuple.action + "With"](
        this === deferred ? promise : this,
        arguments
      );
      return this;
    };
    deferred[tuple.action + "With"] = list.fireWith;
  });

  promise.promise(deferred);
  if (func) {
    func.call(deferred, deferred);
  }
  return deferred;
}

function when(subordinate) {
  const resolveValues = Array.prototype.slice.call(arguments);
  const length = resolveValues.length;
  let remaining =
    length !== 1 || (subordinate && typeof subordinate.promise === "function")
      ? length
      : 0;
  const deferred = remaining === 1 ? subordinate : Deferred();
  let progressValues;
  let progressContexts;
  let resolveContexts;

  const updateFunc = (i, contexts, values) =>
    function (value) {
      contexts[i] = this;
      values[i] =
        arguments.length > 1 ? Array.prototype.slice.call(arguments) : value;
      if (values === progressValues) {
        deferred.notifyWith(contexts, values);
      } else if (!--remaining) {
        deferred.resolveWith(contexts, values);
      }
    };

  if (length > 1) {
    progressValues = new Array(length);
    progressContexts = new Array(length);
    resolveContexts = new Array(length);
    for (let i = 0; i < length; i++) {
      if (resolveValues[i] && typeof resolveValues[i].promise === "function") {
        resolveValues[i]
          .promise()
          .done(updateFunc(i, resolveContexts, resolveValues))
          .fail(deferred.reject)
          .progress(updateFunc(i, progressContexts, progressValues));
      } else {
        --remaining;
      }
    }
  }

  if (!remaining) {
    deferred.resolveWith(resolveContexts, resolveValues);
  }
  return deferred.promise();
}

// Answers requests on the clock. coui:// paths that exist in this repo are
// served from disk, as PA's file system mounts the mod; anything else is a
// 404 unless serve() registered it.
function fakeNetwork(ctx, clock) {
  const parse = vm.runInContext("JSON.parse", ctx);
  const files = new Map();
  const delays = new Map();
  const requests = [];

  const body = (url) => {
    if (files.has(url)) {
      return files.get(url);
    }
    if (url.startsWith("coui://")) {
      const fsPath = couiToFsPath(url);
      if (fsPath.startsWith(REPO_ROOT) && fs.existsSync(fsPath)) {
        return fs.readFileSync(fsPath, "utf8");
      }
    }
    return undefined;
  };

  // The shape of jQuery.ajax's jqXHR (jquery-2.1.4.js:7933, 8141, 8264-8266):
  // callbacks run with the settings as `this`, fail gets (jqXHR, status, error).
  const ajax = (options) => {
    const settings = Object.assign({}, options);
    const deferred = Deferred();
    const jqXHR = deferred.promise({ status: 0 });
    jqXHR.done(settings.success).fail(settings.error);
    requests.push(settings.url);
    clock.setTimeout(
      () => {
        const text = body(settings.url);
        if (text === undefined) {
          jqXHR.status = 404;
          deferred.rejectWith(settings, [jqXHR, "error", "Not Found"]);
          return;
        }
        jqXHR.status = 200;
        if (settings.dataType !== "json") {
          deferred.resolveWith(settings, [text, "success", jqXHR]);
          return;
        }
        let data;
        try {
          data = parse(text);
        } catch (e) {
          deferred.rejectWith(settings, [jqXHR, "parsererror", e]);
          return;
        }
        deferred.resolveWith(settings, [data, "success", jqXHR]);
      },
      delays.get(settings.url) || REQUEST_MS
    );
    return jqXHR;
  };

  // jQuery.get and getJSON, jquery-2.1.4.js:8293-8318
  const shorthand = (dataType) => (url, data, callback, type) => {
    if (typeof data === "function") {
      type = type || callback;
      callback = data;
      data = undefined;
    }
    return ajax({
      url: url,
      dataType: dataType || type,
      data: data,
      success: callback,
    });
  };

  return {
    requests: requests,
    serve: (url, content, ms) => {
      files.set(
        url,
        typeof content === "string" ? content : JSON.stringify(content)
      );
      if (ms !== undefined) {
        delays.set(url, ms);
      }
    },
    delay: (url, ms) => {
      delays.set(url, ms);
    },
    jquery: () => ({
      Deferred: Deferred,
      when: when,
      ajax: ajax,
      get: shorthand(),
      getJSON: shorthand("json"),
    }),
  };
}

// coherent.js:145-248, the promise engine.call returns. Handlers added after
// it settles run on a later tick; a then() handler's throw becomes a rejection.
function Emitter() {
  this.events = {};
}

Emitter.prototype.on = function (name, code, context) {
  let handlers = this.events[name];
  if (handlers === undefined) {
    handlers = [];
    this.events[name] = handlers;
  }
  handlers.push({ code: code, context: context || this });
};

Emitter.prototype.trigger = function (name, result) {
  (this.events[name] || []).forEach((handler) => {
    handler.code.call(handler.context, result);
  });
};

Emitter.prototype.merge = function (emitter) {
  Object.keys(emitter.events).forEach((name) => {
    this.events[name] = (this.events[name] || []).concat(emitter.events[name]);
  });
};

function CoherentPromise(clock) {
  this.clock = clock;
  this.emitter = new Emitter();
  this.state = "pending";
  this.result = null;
}

CoherentPromise.prototype.resolve = function (result) {
  this.state = "fulfilled";
  this.result = result;
  this.emitter.trigger("fulfilled", result);
};

CoherentPromise.prototype.reject = function (result) {
  this.state = "broken";
  this.result = result;
  this.emitter.trigger("broken", result);
};

CoherentPromise.prototype.success = function (code, context) {
  if (this.state !== "fulfilled") {
    this.emitter.on("fulfilled", code, context);
  } else {
    this.clock.setTimeout(() => code.call(context || this, this.result));
  }
  return this;
};

CoherentPromise.prototype.otherwise = function (code, context) {
  if (this.state !== "broken") {
    this.emitter.on("broken", code, context);
  } else {
    this.clock.setTimeout(() => code.call(context || this, this.result));
  }
  return this;
};

CoherentPromise.prototype.always = function (code, context) {
  this.success(code, context);
  this.otherwise(code, context);
  return this;
};

CoherentPromise.prototype.merge = function (other) {
  if (this.state === "pending") {
    this.emitter.merge(other.emitter);
  } else {
    (other.emitter.events[this.state] || []).forEach((handler) => {
      handler.code.call(handler.context, this.result);
    });
  }
};

CoherentPromise.prototype.makeChain = function (code, promise, ok) {
  return function (result) {
    try {
      const handlerResult = code.call(this, result);
      if (handlerResult instanceof CoherentPromise) {
        handlerResult.merge(promise);
      } else if (this.state === ok) {
        promise.resolve(handlerResult);
      } else {
        promise.reject(handlerResult);
      }
    } catch (error) {
      promise.reject(error);
    }
  };
};

CoherentPromise.prototype.then = function (callback, errback) {
  const promise = new CoherentPromise(this.clock);
  const passOn = () => this;
  this.success(this.makeChain(callback || passOn, promise, "fulfilled"), this);
  this.otherwise(this.makeChain(errback || passOn, promise, "broken"), this);
  return promise;
};

const NEVER = Symbol("never answers");

// engine.call (coherent.js:448-459) answered on the clock by a handler per call
// name. A handler's throw rejects the call; NEVER leaves it pending.
function fakeEngine(clock) {
  const handlers = {};
  const calls = [];
  return {
    NEVER: NEVER,
    calls: calls,
    handlers: handlers,
    createDeferred: () => new CoherentPromise(clock),
    call: (name, ...args) => {
      calls.push(name);
      const deferred = new CoherentPromise(clock);
      clock.setTimeout(() => {
        let result;
        try {
          result = handlers[name](...args);
        } catch (e) {
          deferred.reject(e);
          return;
        }
        if (result !== NEVER) {
          deferred.resolve(result);
        }
      }, ENGINE_MS);
      return deferred;
    },
  };
}

function stockApi(ctx, engine) {
  const parse = vm.runInContext("JSON.parse", ctx);
  return {
    file: {
      // api/file.js:117-127
      list: (root, recurse) =>
        engine
          .call("file.list", String(root), !!recurse)
          .then(function (files) {
            if (files && files !== "") {
              return parse(files);
            }
            const promise = engine.createDeferred();
            promise.reject(root + " is not listable");
            return promise;
          }),
    },
    memory: {
      // api/memory.js:6-26
      store: (key, value, returnOld) =>
        engine
          .call(
            "memory.store",
            String(key),
            value === undefined || value === null ? "" : JSON.stringify(value),
            !!returnOld
          )
          .then((oldValue) => (oldValue === "" ? null : parse(oldValue))),
      load: (key) =>
        engine
          .call("memory.load", String(key))
          .then((value) => (value === "" ? null : parse(value))),
    },
    mods: {
      // api/mods.js:11-24
      getMounted: (context, raw) =>
        engine
          .call("mods.getMountedMods", context, !!raw)
          .then(function (data) {
            try {
              return parse(data).mounted_mods || [];
            } catch (e) {
              ctx.console.error("mods.getMountedMods: JSON parsing error");
              ctx.console.error(data);
              return [];
            }
          }),
    },
  };
}

// The engine side of api.memory, api.file.list, and api.mods.getMounted.
function serveEngine(engine, state) {
  engine.handlers["memory.load"] = (key) =>
    state.memory.has(key) ? state.memory.get(key) : "";
  engine.handlers["memory.store"] = (key, value) => {
    const old = state.memory.has(key) ? state.memory.get(key) : "";
    state.memory.set(key, value);
    return old;
  };
  engine.handlers["file.list"] = () =>
    state.listing ? JSON.stringify(state.listing) : "";
  engine.handlers["mods.getMountedMods"] = () =>
    JSON.stringify({ mounted_mods: state.mods });
}

function fakeStorage(items) {
  const store = new Map(Object.entries(items || {}));
  const storage = {
    writes: 0,
    full: false,
    get: (key) => (store.has(key) ? store.get(key) : null),
    set: (key, value) => store.set(key, value),
    api: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => {
        if (storage.full) {
          throw new DOMException(
            "Setting the value of '" + key + "' exceeded the quota.",
            "QuotaExceededError"
          );
        }
        storage.writes++;
        store.set(key, String(value));
      },
    },
  };
  return storage;
}

// uber_utility.js:207-228
function fixupPlanetConfig(system) {
  for (const planet of Array.from(system.planets || [])) {
    if (Object.prototype.hasOwnProperty.call(planet, "position_x")) {
      planet.position = [planet.position_x, planet.position_y];
      delete planet.position_x;
      delete planet.position_y;
    }
    if (Object.prototype.hasOwnProperty.call(planet, "velocity_x")) {
      planet.velocity = [planet.velocity_x, planet.velocity_y];
      delete planet.velocity_x;
      delete planet.velocity_y;
    }
    if (Object.prototype.hasOwnProperty.call(planet, "planet")) {
      planet.generator = planet.planet;
      delete planet.planet;
    }
  }
  return system;
}

// ko_utility.js:126-144
function installMemoryExtender(ctx) {
  ctx.ko.extenders.memory = function (target, option) {
    let loading = false;
    target.subscribe((newValue) => {
      if (!loading) {
        ctx.api.memory.store(option, newValue, false);
      }
    });
    loading = true;
    ctx.api.memory.load(option).then((newValue) => {
      target(newValue);
      loading = false;
    });
    return target;
  };
}

module.exports = {
  NEVER,
  fakeEngine,
  fakeNetwork,
  fakeStorage,
  fixupPlanetConfig,
  installMemoryExtender,
  serveEngine,
  stockApi,
};
