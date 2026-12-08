"use strict";

// Small HTTP(S) client for Steam CDN and Web API requests made by the direct
// download worker (docs/mod-repository.md 3). steam-user's own CDN download
// ignores proxies, so chunks go through these keep-alive agents instead. A proxy
// is an `http://[user:pass@]host:port` URL and is used through CONNECT tunnels.
const http = require("node:http");
const https = require("node:https");
const tls = require("node:tls");
const zlib = require("node:zlib");

// `key` is a message catalog key whose {n} slots `values` fill. The diagnostic
// keeps the message translatable when a caller wraps it in its own sentence.
class HttpError extends Error {
  constructor(
    key,
    { values = [], status = 0, code = "HTTP_FAILED", host = "" } = {},
  ) {
    super(
      key.replace(/\{(\d+)\}/g, (slot, index) =>
        Number(index) < values.length ? String(values[index]) : slot,
      ),
    );
    this.status = status;
    this.code = code;
    this.host = host;
    this.diagnostic = { kind: "message", key, values: [...values] };
  }
}

function parseProxy(proxyUrl) {
  if (!proxyUrl) return null;
  let url;
  try {
    url = new URL(proxyUrl);
  } catch {
    throw new HttpError("代理地址无效。", { code: "PROXY_INVALID" });
  }
  if (url.protocol !== "http:" || !url.hostname)
    throw new HttpError("只支持 http:// 形式的代理地址。", {
      code: "PROXY_INVALID",
    });
  return url;
}

function tunnel(proxy, options, secure, timeoutMs, callback) {
  let settled = false;
  const done = (error, socket) => {
    if (settled) {
      socket?.destroy();
      return;
    }
    settled = true;
    callback(error, socket);
  };
  const headers = { Host: `${options.host}:${options.port}` };
  if (proxy.username)
    headers["Proxy-Authorization"] =
      "Basic " +
      Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password || "")}`,
      ).toString("base64");
  const request = http.request({
    host: proxy.hostname,
    port: proxy.port || 80,
    method: "CONNECT",
    path: `${options.host}:${options.port}`,
    headers,
    agent: false,
  });
  request.setTimeout(timeoutMs, () => {
    request.destroy();
    done(new HttpError("代理连接超时。", { code: "PROXY_TIMEOUT" }));
  });
  request.once("error", () =>
    done(new HttpError("无法连接代理。", { code: "PROXY_FAILED" })),
  );
  request.once("connect", (response, socket) => {
    request.setTimeout(0);
    if (response.statusCode !== 200) {
      socket.destroy();
      done(
        new HttpError("代理拒绝连接（HTTP {0}）。", {
          values: [response.statusCode],
          code: "PROXY_REFUSED",
          status: response.statusCode,
        }),
      );
      return;
    }
    if (!secure) {
      done(null, socket);
      return;
    }
    const secureSocket = tls.connect({
      socket,
      servername: options.servername || options.host,
      rejectUnauthorized: true,
    });
    secureSocket.once("secureConnect", () => done(null, secureSocket));
    secureSocket.once("error", (error) =>
      done(
        new HttpError("与 {0} 的加密连接失败。", {
          values: [options.host],
          code: "TLS_FAILED",
          host: options.host,
        }),
      ),
    );
  });
  request.end();
}

// One pair of keep-alive agents per configuration; recreate when the proxy or
// concurrency changes.
function createAgents({
  proxyUrl = "",
  maxSockets = 16,
  connectTimeoutMs = 15000,
} = {}) {
  const proxy = parseProxy(proxyUrl);
  const make = (secure) => {
    const Agent = secure ? https.Agent : http.Agent;
    const agent = new Agent({
      keepAlive: true,
      maxSockets,
      maxFreeSockets: maxSockets,
      timeout: 60000,
    });
    if (proxy)
      agent.createConnection = (options, callback) => {
        tunnel(proxy, options, secure, connectTimeoutMs, callback);
      };
    return agent;
  };
  const agents = { http: make(false), https: make(true), proxy: !!proxy };
  agents.destroy = () => {
    agents.http.destroy();
    agents.https.destroy();
  };
  return agents;
}

// GET (or POST with a urlencoded body) returning the whole body as a Buffer.
function request(url, options = {}) {
  const {
    agents,
    method = "GET",
    form,
    headers = {},
    timeoutMs = 30000,
    maxBytes = 128 * 1024 * 1024,
    signal,
  } = options;
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch {
      reject(new HttpError("请求地址无效。"));
      return;
    }
    const secure = target.protocol === "https:";
    if (!secure && target.protocol !== "http:") {
      reject(new HttpError("请求地址无效。"));
      return;
    }
    if (signal?.aborted) {
      reject(new HttpError("已取消。", { code: "ABORTED" }));
      return;
    }
    const body = form
      ? Buffer.from(new URLSearchParams(form).toString())
      : null;
    const req = (secure ? https : http).request(
      target,
      {
        method,
        agent: agents ? (secure ? agents.https : agents.http) : undefined,
        headers: {
          "User-Agent": "Valve/Steam HTTP Client 1.0",
          "Accept-Encoding": "gzip, identity",
          ...(body
            ? {
                "Content-Type": "application/x-www-form-urlencoded",
                "Content-Length": body.length,
              }
            : {}),
          ...headers,
        },
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(
            new HttpError(
              "服务器 {0} 返回 HTTP {1}。",
              {
                values: [target.hostname, response.statusCode],
                status: response.statusCode,
                code: "HTTP_STATUS",
                host: target.hostname,
              },
            ),
          );
          return;
        }
        const declared = Number(response.headers["content-length"]);
        if (Number.isFinite(declared) && declared > maxBytes) {
          response.destroy();
          reject(
            new HttpError("响应超过大小上限。", {
              code: "HTTP_TOO_LARGE",
              host: target.hostname,
            }),
          );
          return;
        }
        let stream = response;
        if (response.headers["content-encoding"] === "gzip") {
          stream = zlib.createGunzip();
          response.pipe(stream);
        }
        const parts = [];
        let size = 0;
        stream.on("data", (part) => {
          size += part.length;
          if (size > maxBytes) {
            response.destroy();
            stream.destroy();
            reject(
              new HttpError("响应超过大小上限。", {
                code: "HTTP_TOO_LARGE",
                host: target.hostname,
              }),
            );
            return;
          }
          parts.push(part);
        });
        stream.once("end", () => resolve(Buffer.concat(parts, size)));
        stream.once("error", () =>
          reject(
            new HttpError("读取 {0} 的响应失败。", {
              values: [target.hostname],
              host: target.hostname,
            }),
          ),
        );
      },
    );
    const abort = () => {
      req.destroy();
      reject(new HttpError("已取消。", { code: "ABORTED" }));
    };
    signal?.addEventListener("abort", abort, { once: true });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(
        new HttpError("等待 {0} 响应超时。", {
          values: [target.hostname],
          code: "HTTP_TIMEOUT",
          host: target.hostname,
        }),
      );
    });
    req.once("error", (error) => {
      if (error instanceof HttpError) reject(error);
      else
        reject(
          new HttpError("无法连接服务器 {0}。", {
            values: [target.hostname],
            code: error?.code === "ABORT_ERR" ? "ABORTED" : "HTTP_CONNECT",
            host: target.hostname,
          }),
        );
    });
    req.once("close", () => signal?.removeEventListener("abort", abort));
    if (body) req.end(body);
    else req.end();
  });
}

module.exports = { HttpError, createAgents, parseProxy, request };
