"use strict";

// Runs shipped scene scripts the way a PA scene does. Each context is one scene's
// global scope: a top-level var or function becomes a global, so a load guard
// works as it does in game, and lodash 3.9.3 and knockout 3.5.1 (the versions PA
// ships) are loaded into the same scope. The scope has no timers of its own:
// setTimeout runs on a manual clock that the test advances. Objects a script
// builds belong to the context's realm, so pass them through plain() before
// assert.deepEqual.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const COUI_PREFIX = "coui://";

function librarySource(id) {
  const file = require.resolve(id);
  return new vm.Script(fs.readFileSync(file, "utf8"), { filename: file });
}

const lodash = librarySource("lodash");
const knockout = librarySource("knockout");
const clocks = new WeakMap();

function modinfo() {
  return JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "modinfo.json"), "utf8")
  );
}

function couiToFsPath(entry) {
  if (!entry.startsWith(COUI_PREFIX)) {
    throw new Error("scene-loader: not a coui:// entry: " + entry);
  }
  return path.resolve(REPO_ROOT, entry.slice(COUI_PREFIX.length));
}

// PA keeps only the first console argument per line, and so does this.
function fakeConsole() {
  const lines = { log: [], error: [], warn: [] };
  return {
    lines: lines,
    log: (first) => lines.log.push(String(first)),
    error: (first) => lines.error.push(String(first)),
    warn: (first) => lines.warn.push(String(first)),
  };
}

// Timers fire only from tick(), in due order, including timers that a firing
// timer sets within the same tick.
function fakeClock() {
  let now = 0;
  let nextId = 0;
  let timers = [];

  const nextDue = (end) => {
    let due = null;
    timers.forEach((timer) => {
      if (timer.at <= end && (!due || timer.at < due.at)) {
        due = timer;
      }
    });
    return due;
  };

  return {
    setTimeout: (fn, ms) => {
      nextId++;
      timers.push({ id: nextId, at: now + (ms || 0), fn: fn });
      return nextId;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
    tick: (ms) => {
      const end = now + ms;
      for (let timer = nextDue(end); timer; timer = nextDue(end)) {
        timers = timers.filter((other) => other !== timer);
        now = timer.at;
        timer.fn();
      }
      now = end;
    },
  };
}

// `stubs` are the engine globals the test supplies (model, $, api...). A stub
// given as undefined is left absent.
function createContext(stubs) {
  const clock = fakeClock();
  const ctx = {
    console: fakeConsole(),
    loc: (text) => text,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  };
  Object.keys(stubs || {}).forEach((name) => {
    if (stubs[name] === undefined) {
      delete ctx[name];
    } else {
      ctx[name] = stubs[name];
    }
  });
  ctx.window = ctx;
  vm.createContext(ctx);
  lodash.runInContext(ctx);
  knockout.runInContext(ctx);
  clocks.set(ctx, clock);
  return ctx;
}

function clockOf(ctx) {
  return clocks.get(ctx);
}

function fileSource(entry) {
  const fsPath = entry.startsWith(COUI_PREFIX)
    ? couiToFsPath(entry)
    : path.join(REPO_ROOT, entry);
  return { fsPath: fsPath, text: fs.readFileSync(fsPath, "utf8") };
}

// Runs source text in the context as an inline <script> would, under the
// file's own path so coverage counts it against the shipped file.
function runSource(ctx, text, fsPath) {
  vm.runInContext(text, ctx, { filename: fsPath });
  return ctx;
}

function loadFile(ctx, entry) {
  const source = fileSource(entry);
  return runSource(ctx, source.text, source.fsPath);
}

// The scene's scripts in modinfo.json order. Stylesheets are skipped.
function loadScene(ctx, scene) {
  const files = modinfo().scenes[scene];
  if (!files) {
    throw new Error("scene-loader: modinfo.json has no scene " + scene);
  }
  files
    .filter((entry) => entry.endsWith(".js"))
    .forEach((entry) => loadFile(ctx, entry));
  return ctx;
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

module.exports = {
  REPO_ROOT,
  clockOf,
  couiToFsPath,
  createContext,
  fakeConsole,
  loadFile,
  loadScene,
  modinfo,
  plain,
  runSource,
};
