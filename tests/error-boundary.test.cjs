"use strict";
// A renderer exception used to blank the whole window: React unmounts the tree on
// an uncaught error, `#root` ends up empty, and the launcher looks frozen rather
// than broken. Measured in round 26 by opening 设置 with an incomplete bridge stub
// (`t.getAccount is not a function`): body text length went to 0 and no element
// remained. A user in that state cannot tell a crash from a hang.
//
// React's componentDidCatch only runs in a real renderer, so these tests exercise
// the state the boundary renders; the UI suite covers the live path.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");

// React and the boundary are ESM/JSX sources; bundle them with esbuild (already a
// Vite dependency) the same way the renderer's build does, so the boundary's own
// `./render-crash.mjs` import resolves too.
async function loadBoundary() {
  const require_ = createRequire(__filename);
  const React = require_("react");
  const { renderToStaticMarkup } = require_("react-dom/server");
  const esbuild = require_("esbuild");
  const path = require_("node:path");
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.resolve(__dirname, "../src/ErrorBoundary.jsx")],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    jsx: "transform",
    external: ["react", "react-dom"],
    logLevel: "silent",
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(
    module,
    module.exports,
    require_,
  );
  return {
    React,
    renderToStaticMarkup,
    ErrorBoundary: module.exports.ErrorBoundary,
  };
}

function crashBoundary(ErrorBoundary, error) {
  const boundary = new ErrorBoundary({ storage: null });
  // The message text now depends on the crash count, which componentDidCatch sets
  // in a real renderer; the state is what render() reads.
  boundary.state = { error, count: 1 };
  return boundary;
}

test("a crashed page renders a message instead of nothing", async () => {
  const { renderToStaticMarkup, ErrorBoundary } = await loadBoundary();
  const markup = renderToStaticMarkup(
    crashBoundary(
      ErrorBoundary,
      new TypeError("c.getAccount is not a function"),
    ).render(),
  );
  assert.match(markup, /role="alert"/);
  assert.match(markup, /界面出现错误/);
  assert.match(markup, /重新载入界面/);
  // The reason is shown, not hidden in a console the user cannot open.
  assert.match(markup, /getAccount is not a function/);
  assert.ok(
    markup.length > 100,
    "the fallback is real content, not an empty div",
  );
});

test("a healthy tree passes through untouched", async () => {
  const { React, renderToStaticMarkup, ErrorBoundary } = await loadBoundary();
  const boundary = new ErrorBoundary({ storage: null });
  boundary.props.children = React.createElement("p", null, "正常内容");
  assert.equal(renderToStaticMarkup(boundary.render()), "<p>正常内容</p>");
});

test("an error without a message still renders", async () => {
  const { renderToStaticMarkup, ErrorBoundary } = await loadBoundary();
  const markup = renderToStaticMarkup(
    crashBoundary(ErrorBoundary, "raw string failure").render(),
  );
  assert.match(markup, /raw string failure/);
  assert.match(markup, /role="alert"/);
});

test("a repeat crash changes the message instead of repeating it", async () => {
  const { renderToStaticMarkup, ErrorBoundary } = await loadBoundary();
  const render = (count) => {
    const boundary = new ErrorBoundary({ storage: null });
    boundary.state = { error: new TypeError("boom"), count };
    return renderToStaticMarkup(boundary.render());
  };
  // Round 27 measured the old behaviour: identical text on every reload, forever.
  const texts = [1, 2, 3, 4].map(render);
  assert.notEqual(
    texts[0],
    texts[1],
    "the second crash must say something new",
  );
  assert.equal(texts[2], texts[3], "it settles instead of changing forever");
  assert.match(texts[1], /重新载入后仍然出错/);
  assert.match(texts[2], /界面反复出错/);
  // The copy affordance exists so a user can hand the detail to someone else.
  assert.match(texts[0], /复制错误信息/);
});
