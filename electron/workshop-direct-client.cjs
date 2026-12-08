"use strict";

// Main-process side of the direct-download utility process. Requests carry an id;
// events (login progress, download progress, session drops, renewed tokens) go to
// `onEvent`. If the process exits, every pending request fails at once and the
// next call starts a fresh process.
const ALLOWED = new Set([
  "configure",
  "details",
  "collection",
  "probe",
  "connect",
  "disconnect",
  "status",
  "startQr",
  "startCredentials",
  "submitCode",
  "cancelLogin",
  "verifyAccess",
  "download",
  "cancel",
]);
// Downloads report progress instead of finishing within a fixed time.
const UNTIMED = new Set(["download"]);

function createWorkshopDirectClient({
  fork,
  scriptPath,
  timeoutMs = 90000,
  onEvent = () => {},
  onExit = () => {},
}) {
  let child = null;
  let ready = null;
  let nextId = 0;
  const pending = new Map();

  function failAll(message) {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      const error = new Error(message);
      error.code = "DIRECT_WORKER_EXITED";
      request.reject(error);
    }
    pending.clear();
  }

  function start() {
    if (child) return ready;
    const instance = fork(scriptPath, [], {
      stdio: "pipe",
      serviceName: "IRONCLAD Workshop Download",
    });
    child = instance;
    ready = new Promise((resolve, reject) => {
      const abandon = (message) => {
        clearTimeout(timer);
        if (child === instance) {
          child = null;
          ready = null;
        }
        reject(new Error(message));
        instance.kill();
      };
      const timer = setTimeout(
        () => abandon("启动下载服务超时，请重试。"),
        timeoutMs,
      );
      instance.once("spawn", () => {
        clearTimeout(timer);
        resolve();
      });
      instance.once("error", () =>
        abandon("无法启动下载服务，请检查安装文件。"),
      );
      instance.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("下载服务已退出，请重试。"));
      });
    });
    instance.on("message", (message) => {
      if (child !== instance || !message || typeof message !== "object") return;
      if (typeof message.event === "string") {
        onEvent(message);
        return;
      }
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (typeof message.error === "string") {
        const error = new Error(message.error.slice(0, 1000));
        if (typeof message.code === "string") error.code = message.code;
        // Checked against the message catalogs where the main process uses it.
        if (message.diagnostic && typeof message.diagnostic === "object")
          error.diagnostic = message.diagnostic;
        request.reject(error);
      } else request.resolve(message.result);
    });
    instance.on("exit", () => {
      if (child !== instance) return;
      child = null;
      ready = null;
      failAll("下载服务已退出，请重试。");
      onExit();
    });
    instance.stdout?.resume();
    instance.stderr?.resume();
    return ready;
  }

  async function call(method, ...args) {
    if (!ALLOWED.has(method)) throw new Error("不支持的下载操作。");
    await start();
    const instance = child;
    if (!instance) throw new Error("下载服务已退出，请重试。");
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = UNTIMED.has(method)
        ? null
        : setTimeout(() => {
            pending.delete(id);
            const error = new Error("下载服务没有响应，请重试。");
            error.code = "DIRECT_TIMEOUT";
            reject(error);
          }, timeoutMs);
      pending.set(id, { resolve, reject, timer, method });
      try {
        instance.postMessage({ id, method, args });
      } catch {
        clearTimeout(timer);
        pending.delete(id);
        reject(new Error("无法连接下载服务，请重试。"));
      }
    });
  }

  function dispose() {
    const instance = child;
    child = null;
    ready = null;
    failAll("下载服务已关闭。");
    instance?.kill();
  }

  return { call, dispose, running: () => !!child };
}

module.exports = { createWorkshopDirectClient };
