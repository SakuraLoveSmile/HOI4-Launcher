"use strict";

// Utility process for "launcher download" (docs/mod-repository.md 3). Started on
// first use; holds the Steam session and does the CPU-heavy chunk decoding away
// from the launcher main process. stdout/stderr are never collected: they could
// carry account data from the Steam libraries.
const { createDirectEngine } = require("./workshop-direct-engine.cjs");

const METHODS = new Set([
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

function attachDirectWorker(port, options = {}) {
  const engine = createDirectEngine({
    ...options,
    emit: (event) => port.postMessage(event),
  });
  port.on("message", async ({ data }) => {
    if (
      !data ||
      !Number.isSafeInteger(data.id) ||
      !METHODS.has(data.method) ||
      !Array.isArray(data.args)
    )
      return;
    try {
      const result = await engine[data.method](...data.args);
      port.postMessage({ id: data.id, result: result ?? null });
    } catch (error) {
      port.postMessage({
        id: data.id,
        error:
          typeof error?.message === "string" && error.message
            ? error.message.slice(0, 1000)
            : "启动器下载失败。",
        code:
          typeof error?.code === "string" &&
          /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
            ? error.code
            : undefined,
        ...(error?.diagnostic && typeof error.diagnostic === "object"
          ? { diagnostic: error.diagnostic }
          : {}),
      });
    }
  });
  return engine;
}

module.exports = { attachDirectWorker, METHODS };
if (require.main === module) attachDirectWorker(process.parentPort);
