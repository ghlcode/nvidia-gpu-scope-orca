const test = require("node:test");
const assert = require("node:assert/strict");
const child = require("node:child_process");
const { registerHooks } = require("node:module");
const { pathToFileURL } = require("node:url");
const host = require("./host.cjs");

const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id === "vscode") {
      return { shortCircuit: true, url: pathToFileURL(require.resolve("./host.cjs")).href };
    }
    return next(id, ctx);
  }
});
const { NvidiaProvider } = require("../out/providers/NvidiaProvider");
const { GpuMonitorService } = require("../out/core/GpuMonitorService");
const { StatusBarController } = require("../out/ui/StatusBarController");
const { DashboardProvider } = require("../out/ui/DashboardProvider");
hooks.deregister();

const row = '0, GPU-a, "RTX, Pro", 17, 512, 8192, 55, 23, 110';
const gpu = { index: 0, uuid: "a", name: "GPU A", utilization: 12, memoryUsedMiB: 512, memoryTotalMiB: 8192 };

test("one query per normal sample, including quoted names", async t => {
  const run = t.mock.method(child, "execFile", (_, args, opts, done) => done(null, row, ""));
  const [sample] = await new NvidiaProvider().getGpus();
  assert.equal(sample.name, "RTX, Pro");
  assert.equal(sample.powerLimit, 110);
  assert.equal(run.mock.callCount(), 1);
});

test("skip malformed diagnostic lines and reuse a supported fallback", async t => {
  const run = t.mock.method(child, "execFile", (_, [fields], opts, done) => {
    if (fields.includes("power.draw")) return done({ code: 2 }, "not a valid field", "");
    done(null, "Warning: old driver\n0, GPU-b, Basic, 8, 100, 200", "");
  });
  const provider = new NvidiaProvider();
  const data = await provider.getGpus();
  assert.deepEqual(data.map(g => g.uuid), ["GPU-b"]);
  assert.equal((await provider.getGpus())[0].powerDraw, undefined);
  assert.equal(run.mock.callCount(), 3);
});

test("do not repeat a timed out query", async t => {
  const run = t.mock.method(child, "execFile", (_, args, opts, done) => done({ killed: true }, "", ""));
  await assert.rejects(new NvidiaProvider().getGpus(), /timed out/);
  assert.equal(run.mock.callCount(), 1);
});

test("concurrent refreshes wait for the same result and discard removed GPU history", async t => {
  let finish;
  const monitor = new GpuMonitorService({ getGpus: () => new Promise(resolve => { finish = resolve; }) });
  t.after(() => monitor.dispose());
  const first = monitor.refresh();
  const next = monitor.refresh();
  assert.equal(next, first);
  finish([gpu]);
  await next;
  assert.equal(monitor.getHistory("a").length, 1);
  const refresh = monitor.refresh();
  finish([]);
  await refresh;
  assert.equal(monitor.getHistory("a").length, 0);
});

test("a configuration change cannot restart stopped monitoring", t => {
  let calls = 0;
  const monitor = new GpuMonitorService({ getGpus: async () => { calls++; return []; } });
  t.after(() => monitor.dispose());
  monitor.start();
  monitor.stop();
  monitor.restart();
  assert.equal(calls, 1);
  assert.equal(monitor.timer, undefined);
});

test("show stale data with a warning and clear it immediately after recovery", t => {
  const updates = new host.EventEmitter();
  const item = host.window.createStatusBarItem();
  t.mock.method(host.window, "createStatusBarItem", () => item);
  const bar = new StatusBarController({ onDidUpdate: updates.event });
  t.after(() => bar.dispose());
  updates.fire({ gpus: [gpu] });
  updates.fire({ gpus: [gpu], error: "driver unavailable" });
  assert.match(item.text, /warning/);
  assert.match(item.tooltip, /driver unavailable/);
  updates.fire({ gpus: [gpu] });
  assert.match(item.tooltip.value, /12%/);
});

test("dashboard skips hidden views, and posts only live readings when ready", () => {
  const updates = new host.EventEmitter();
  const messages = [];
  let ready, visible;
  const dashboard = new DashboardProvider({ onDidUpdate: updates.event, gpus: [gpu], getHistory: () => [] }, {});
  const view = {
    visible: false,
    webview: { asWebviewUri: () => "media", postMessage: data => messages.push(data), onDidReceiveMessage: cb => { ready = cb; return { dispose() {} }; } },
    onDidDispose: () => ({ dispose() {} }), onDidChangeVisibility: cb => { visible = cb; return { dispose() {} }; }
  };
  dashboard.resolveWebviewView(view);
  updates.fire();
  assert.equal(messages.length, 0);
  ready({ type: "ready" });
  view.visible = true;
  visible();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].gpus[0].uuid, "a");
  assert.equal("histories" in messages[0], false);
  dashboard.dispose();
  updates.fire();
  assert.equal(messages.length, 1);
});
