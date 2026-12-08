"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  createWorkshopDirectClient,
} = require("../electron/workshop-direct-client.cjs");
const {
  attachDirectWorker,
  METHODS,
} = require("../electron/workshop-direct-worker.cjs");
const { HttpError } = require("../electron/workshop-http.cjs");

function fixture(handler, options = {}) {
  let forks = 0;
  let child;
  const events = [];
  let exits = 0;
  const client = createWorkshopDirectClient({
    scriptPath: "fixture-only.cjs",
    timeoutMs: options.timeoutMs ?? 200,
    onEvent: (event) => events.push(event),
    onExit: () => exits++,
    fork: (script, args, forkOptions) => {
      forks++;
      assert.equal(forkOptions.serviceName, "IRONCLAD Workshop Download");
      child = new EventEmitter();
      child.postMessage = (message) => handler(child, message);
      child.kill = () => child.emit("exit", 0);
      if (!options.noSpawn) queueMicrotask(() => child.emit("spawn"));
      return child;
    },
  });
  return {
    client,
    events,
    get exits() {
      return exits;
    },
    get child() {
      return child;
    },
    get forks() {
      return forks;
    },
  };
}

test("requests are answered by id and events go to the event callback", async () => {
  const f = fixture((child, message) => {
    child.emit("message", { event: "progress", jobId: "j", stage: "download" });
    child.emit("message", {
      id: message.id,
      result: { method: message.method, args: message.args },
    });
  });
  assert.deepEqual(await f.client.call("details", ["1"]), {
    method: "details",
    args: [["1"]],
  });
  assert.deepEqual(f.events, [
    { event: "progress", jobId: "j", stage: "download" },
  ]);
  await assert.rejects(f.client.call("eval", "x"), /不支持/);
  assert.equal(f.forks, 1);
  f.client.dispose();
});

test("worker errors keep their code; a silent worker times out except for downloads", async () => {
  const f = fixture((child, message) => {
    if (message.method === "connect")
      child.emit("message", {
        id: message.id,
        error: "登录已失效",
        code: "DIRECT_TOKEN_INVALID",
        diagnostic: { kind: "message", key: "登录已失效，请重新登录 Steam 账号。", values: [] },
      });
    if (message.method === "download")
      setTimeout(
        () => child.emit("message", { id: message.id, result: { files: 1 } }),
        300,
      );
  });
  await assert.rejects(f.client.call("connect", {}), {
    message: "登录已失效",
    code: "DIRECT_TOKEN_INVALID",
    diagnostic: { kind: "message", key: "登录已失效，请重新登录 Steam 账号。", values: [] },
  });
  await assert.rejects(f.client.call("status"), { code: "DIRECT_TIMEOUT" });
  assert.deepEqual(await f.client.call("download", {}), { files: 1 });
  f.client.dispose();
});

test("a worker that exits fails every pending request and the next call starts a new one", async () => {
  const f = fixture(() => {});
  const pending = f.client.call("download", {});
  await new Promise((resolve) => setImmediate(resolve));
  f.child.emit("exit", 1);
  await assert.rejects(pending, { code: "DIRECT_WORKER_EXITED" });
  assert.equal(f.exits, 1);
  assert.equal(f.client.running(), false);
  const second = fixture((child, message) =>
    child.emit("message", { id: message.id, result: "ok" }),
  );
  assert.equal(await second.client.call("status"), "ok");
  second.client.dispose();
});

test("a worker that never starts is abandoned and can be retried", async () => {
  const f = fixture(() => {}, { noSpawn: true, timeoutMs: 20 });
  await assert.rejects(f.client.call("status"), /超时/);
  await assert.rejects(f.client.call("status"), /超时/);
  assert.equal(f.forks, 2);
  f.client.dispose();
});

test("the worker answers only known methods and never leaks unexpected error codes", async () => {
  const port = new EventEmitter();
  const replies = [];
  port.postMessage = (message) => replies.push(message);
  const engine = attachDirectWorker(port, {
    httpRequest: async () =>
      Buffer.from('{"response":{"publishedfiledetails":[]}}'),
  });
  const ask = async (data) => {
    port.emit("message", { data });
    await new Promise((resolve) => setTimeout(resolve, 10));
    return replies.at(-1);
  };
  assert.deepEqual(await ask({ id: 1, method: "details", args: [["1"]] }), {
    id: 1,
    result: [],
  });
  assert.deepEqual(await ask({ id: 2, method: "details", args: [["x"]] }), {
    id: 2,
    error: "工坊物品 ID 无效。",
    code: "DIRECT_INVALID",
  });
  assert.deepEqual(await ask({ id: 3, method: "download", args: [{}] }), {
    id: 3,
    error: "下载任务无效。",
    code: "DIRECT_INVALID",
  });
  const before = replies.length;
  await ask({ id: 4, method: "constructor", args: [] });
  await ask({ id: "5", method: "status", args: [] });
  await ask({ id: 6, method: "status" });
  assert.equal(replies.length, before);
  assert.ok(!METHODS.has("dispose"));
  engine.dispose();
});

test("worker errors carry their diagnostic so wrapped messages stay translatable", async () => {
  const port = new EventEmitter();
  const replies = [];
  port.postMessage = (message) => replies.push(message);
  const engine = attachDirectWorker(port, {
    httpRequest: async () => {
      throw new HttpError("无法连接服务器 {0}。", {
        values: ["api.steampowered.com"],
        code: "HTTP_CONNECT",
      });
    },
  });
  port.emit("message", { data: { id: 1, method: "details", args: [["1"]] } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(replies.at(-1), {
    id: 1,
    error: "无法连接服务器 api.steampowered.com。",
    code: "HTTP_CONNECT",
    diagnostic: {
      kind: "message",
      key: "无法连接服务器 {0}。",
      values: ["api.steampowered.com"],
    },
  });
  engine.dispose();
});
