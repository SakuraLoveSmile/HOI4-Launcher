"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { request, HttpError } = require("../electron/workshop-http.cjs");
const { plainDiagnostic } = require("../electron/diagnostic-message.cjs");

async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

// docs/mod-repository.md 8: a failure says which server and which step, and stays a
// catalog message so the download panel can translate it even when it is wrapped.
test("HTTP failures name the server and carry a catalog diagnostic", async (t) => {
  const origin = await serve(t, (req, res) => {
    if (req.url === "/ok") res.end("hello");
    else if (req.url === "/busy") {
      res.statusCode = 503;
      res.end();
    }
    // "/slow" never answers.
  });
  assert.equal((await request(origin + "/ok")).toString(), "hello");
  await assert.rejects(request(origin + "/busy"), (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.code, "HTTP_STATUS");
    assert.equal(error.status, 503);
    assert.equal(error.message, "服务器 127.0.0.1 返回 HTTP 503。");
    assert.deepEqual(plainDiagnostic(error.diagnostic), {
      kind: "message",
      key: "服务器 {0} 返回 HTTP {1}。",
      values: ["127.0.0.1", 503],
    });
    return true;
  });
  await assert.rejects(request(origin + "/slow", { timeoutMs: 100 }), (error) => {
    assert.equal(error.code, "HTTP_TIMEOUT");
    assert.equal(error.message, "等待 127.0.0.1 响应超时。");
    assert.ok(plainDiagnostic(error.diagnostic));
    return true;
  });
});

test("a server that is not listening is a connect failure", async () => {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(request(`http://127.0.0.1:${port}/`), (error) => {
    assert.equal(error.code, "HTTP_CONNECT");
    assert.equal(error.message, "无法连接服务器 127.0.0.1。");
    assert.ok(plainDiagnostic(error.diagnostic));
    return true;
  });
});
