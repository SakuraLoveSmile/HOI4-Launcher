// Screenshot harness for the Roadmap 3 UI refactor (docs/roadmap-3.md, P0).
//
//   node scripts/capture-pages.mjs --out test-results/roadmap-3/p0/screens
//   node scripts/capture-pages.mjs --out <dir> --against <previous dir>
//
// It is a test tool, not product code. It builds the renderer, serves the built
// preview with `vite preview`, and screenshots every target in
// scripts/capture-targets.json at each requested size. With --against it compares
// the new files byte for byte, which is how P1 proves the file split changed no pixel.
//
// Target file format (scripts/capture-targets.json):
//   { name, scenario, steps: [action, ...], reference }
//   action is exactly one of:
//     { click: <accessible button name> }   click the first matching button
//     { clickText: <visible text> }         click the first element with that text
//     { fillLabel: <label>, text: <value> } replace the value of a labelled field
//     { press: <key> }                      press one key, e.g. Escape
//     { waitForText: <text> }               wait until that text is visible
//   reference is a name from docs/ui-refactor/reference/png/<reference>.png, or null.
//   The scenario is passed as ?scenario=<name>; pages that predate contract section 8
//   ignore it, so a target list can name the scene its stage will add later.

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { freePort, waitForPreview } from "./preview-server.mjs";

// Fixed wall clock: relative timestamps ("started 42 minutes ago") must not drift
// between two captures of the same state, or a byte comparison could never pass.
const FIXED_TIME = new Date("2026-11-30T09:00:00");
const REPO = path.resolve(".");
const REFERENCE_DIR = path.join(REPO, "docs/ui-refactor/reference/png");

const args = parseArgs(process.argv.slice(2));
const outDir = path.resolve(args.out || "test-results/captures");
const sizes = parseSizes(args.sizes || "1320x900,1000x740");
const targetsPath = path.resolve(
  args.targets || "scripts/capture-targets.json",
);
const againstDir = args.against ? path.resolve(args.against) : null;
const only = args.only
  ? args.only.split(",").map((value) => value.trim())
  : null;

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith("--")) throw new Error("unexpected argument: " + arg);
    const key = arg.slice(2);
    if (key === "no-build" || key === "freeze-clock" || key === "help") {
      parsed[key] = true;
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error("--" + key + " needs a value");
    parsed[key] = value;
    index++;
  }
  return parsed;
}

function parseSizes(value) {
  const list = value.split(",").map((item) => {
    const match = /^(\d+)x(\d+)$/.exec(item.trim());
    if (!match) throw new Error("size must look like 1320x900, got: " + item);
    return { width: Number(match[1]), height: Number(match[2]) };
  });
  if (!list.length) throw new Error("no sizes requested");
  return list;
}

if (args.help) {
  console.log(
    [
      "usage: node scripts/capture-pages.mjs [options]",
      "  --out <dir>        where to write screenshots (default test-results/captures)",
      "  --sizes <a,b>      viewport sizes (default 1320x900,1000x740)",
      "  --targets <file>   target list (default scripts/capture-targets.json)",
      "  --against <dir>    compare every new file byte for byte with that directory",
      "  --only <a,b>       capture only the named targets",
      "  --no-build         reuse the existing dist/ instead of rebuilding",
      "  --freeze-clock     pause the faked clock after each page settles",
    ].join("\n"),
  );
  process.exit(0);
}

// Renderer build only. `npm run build` first compiles the Windows performance
// monitor with csc.exe and fails on any other platform, so the capture tool asks
// vite for the same renderer bundle directly and stays usable on macOS.
async function build() {
  const child = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build"],
    {
      cwd: REPO,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  child.stdout.on("data", (data) => (log += data));
  child.stderr.on("data", (data) => (log += data));
  const [code] = await once(child, "exit");
  if (code !== 0) {
    process.stderr.write(log);
    throw new Error("vite build failed with exit code " + code);
  }
  console.log("build: ok (renderer only)");
}

async function runSteps(page, steps) {
  for (const step of steps || []) {
    if (step.click !== undefined) {
      await page.getByRole("button", { name: step.click }).first().click();
    } else if (step.clickText !== undefined) {
      await page.getByText(step.clickText).first().click();
    } else if (step.fillLabel !== undefined) {
      await page
        .getByLabel(step.fillLabel, { exact: true })
        .fill(step.text || "");
    } else if (step.press !== undefined) {
      await page.keyboard.press(step.press);
    } else if (step.waitForText !== undefined) {
      await page.getByText(step.waitForText).first().waitFor();
    } else {
      throw new Error("unknown step: " + JSON.stringify(step));
    }
  }
}

// The renderer is ready when the shell is mounted and the loading placeholder is
// gone; waiting on document.fonts keeps text metrics stable across machines.
async function waitForSettled(page) {
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector(".shell")) &&
      !document.querySelector(".shell-boot"),
    null,
    { timeout: 30000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await settleFrames(page);
}

// Layout, finite CSS animations and transitions must all be finished before the
// capture: a card still fading in, or a transition restarted by the viewport
// change, left one or two pixels of antialiasing noise between otherwise identical
// runs. Infinite animations (spinners) are skipped so this can never hang.
async function settleFrames(page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((animation) => {
      const timing = animation.effect && animation.effect.getComputedTiming?.();
      return Boolean(timing) && Number.isFinite(timing.endTime ?? Infinity);
    });
    await Promise.race([
      Promise.all(
        finite.map((animation) => animation.finished.catch(() => {})),
      ),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
}

async function main() {
  const targets = JSON.parse(await fs.readFile(targetsPath, "utf8"));
  const selected = targets.filter(
    (target) => !only || only.includes(target.name),
  );
  if (!selected.length)
    throw new Error("no target selected from " + targetsPath);
  if (only) {
    const unknown = only.filter(
      (name) => !targets.some((target) => target.name === name),
    );
    if (unknown.length)
      throw new Error("unknown target(s): " + unknown.join(", "));
  }
  if (!args["no-build"]) await build();
  await fs.mkdir(outDir, { recursive: true });

  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: REPO, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  let serverLog = "";
  server.stdout.on("data", (data) => (serverLog += data));
  server.stderr.on("data", (data) => (serverLog += data));

  const channel = process.env.TEST_BROWSER_CHANNEL || "msedge";
  const manifest = {
    createdAt: new Date().toISOString(),
    clock: FIXED_TIME.toISOString(),
    browserChannel: channel,
    targets: selected.map((target) => target.name),
    sizes: sizes.map((size) => size.width + "x" + size.height),
    against: againstDir,
    files: [],
  };
  const failures = [];
  let browser;
  try {
    await waitForPreview({ server, getLog: () => serverLog, origin });
    // A plain headless launch still produced ~3 pixels of 1-LSB antialiasing
    // noise between runs (same DOM, same clock), which would make the P1
    // byte-for-byte comparison unreproducible. These flags pin colour conversion,
    // text rasterization and compositor timing so repeated runs agree exactly.
    browser = await chromium.launch({
      channel,
      headless: true,
      args: [
        "--force-color-profile=srgb",
        "--force-device-scale-factor=1",
        "--font-render-hinting=none",
        "--disable-lcd-text",
        "--hide-scrollbars",
        "--deterministic-mode",
      ],
    });
    // Every size gets its own page. Resizing one page from 1320x900 down to
    // 1000x740 re-ran layout and compositing, which left one or two pixels of
    // antialiasing noise between identical runs — a fresh load of the same state
    // is byte-stable (verified over three consecutive runs).
    for (const target of selected) {
      const scenario = target.scenario || "default";
      for (const size of sizes) {
        const context = await browser.newContext({
          viewport: { width: size.width, height: size.height },
          reducedMotion: "reduce",
          locale: "zh-CN",
          timezoneId: "Asia/Taipei",
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        try {
          await page.clock.install({ time: FIXED_TIME });
          await page.goto(
            origin + "/?scenario=" + encodeURIComponent(scenario),
            {
              waitUntil: "load",
            },
          );
          await waitForSettled(page);
          await runSteps(page, target.steps);
          await waitForSettled(page);
          if (args["freeze-clock"])
            await page.clock.pauseAt(new Date(FIXED_TIME.getTime() + 1000));
          const file =
            target.name + "@" + size.width + "x" + size.height + ".png";
          const filePath = path.join(outDir, file);
          // A 1000 px window must never scroll sideways (roadmap-3, every phase).
          const layout = await page.evaluate(() => {
            const sidebar = document.querySelector(".shell-sidebar");
            const dock = document.querySelector(".dock");
            return {
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
              scrollWidth: document.documentElement.scrollWidth,
              scrollHeight: document.documentElement.scrollHeight,
              sidebar: sidebar
                ? {
                    scrollHeight: sidebar.scrollHeight,
                    clientHeight: sidebar.clientHeight,
                    bottom: Math.round(sidebar.getBoundingClientRect().bottom),
                  }
                : null,
              dockBottom: dock
                ? Math.round(dock.getBoundingClientRect().bottom)
                : null,
            };
          });
          await page.screenshot({
            path: filePath,
            animations: "disabled",
            caret: "hide",
          });
          const bytes = await fs.readFile(filePath);
          manifest.files.push({
            file,
            target: target.name,
            size: size.width + "x" + size.height,
            bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            layout,
            horizontalOverflow: layout.scrollWidth > layout.innerWidth,
            sidebarScrolls:
              Boolean(layout.sidebar) &&
              layout.sidebar.scrollHeight > layout.sidebar.clientHeight + 1,
          });
          console.log("captured " + file);
          if (errors.length)
            failures.push({
              target: target.name,
              size: size.width + "x" + size.height,
              error: errors.join("; "),
            });
        } catch (error) {
          failures.push({
            target: target.name,
            size: size.width + "x" + size.height,
            error: error.message,
          });
          console.error(
            "FAILED " +
              target.name +
              "@" +
              size.width +
              "x" +
              size.height +
              ": " +
              error.message,
          );
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser?.close();
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
  }

  let diff = null;
  if (againstDir) {
    diff = {
      against: againstDir,
      identical: [],
      different: [],
      missing: [],
      extra: [],
      sizes: {},
    };
    const previousFiles = await fs.readdir(againstDir).catch(() => []);
    for (const entry of manifest.files) {
      const previous = await fs
        .readFile(path.join(againstDir, entry.file))
        .catch(() => null);
      if (!previous) {
        diff.missing.push(entry.file);
        diff.sizes[entry.file] = { expected: null, actual: entry.bytes };
        continue;
      }
      const current = await fs.readFile(path.join(outDir, entry.file));
      if (previous.equals(current)) {
        diff.identical.push(entry.file);
      } else {
        diff.different.push(entry.file);
        diff.sizes[entry.file] = {
          expected: previous.length,
          actual: current.length,
        };
      }
    }
    for (const file of previousFiles) {
      if (!file.endsWith(".png")) continue;
      if (!manifest.files.some((entry) => entry.file === file))
        diff.extra.push(file);
    }
    await fs.writeFile(
      path.join(outDir, "diff.json"),
      JSON.stringify(diff, null, 2) + "\n",
    );
    console.log(
      "against " +
        againstDir +
        ": " +
        diff.identical.length +
        " identical, " +
        diff.different.length +
        " different, " +
        diff.missing.length +
        " missing, " +
        diff.extra.length +
        " extra",
    );
  }

  await fs.writeFile(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  await writeCompare({ targets: selected, diff, outDir });
  if (failures.length) {
    const failurePath = path.join(outDir, "failures.json");
    await fs.writeFile(failurePath, JSON.stringify(failures, null, 2) + "\n");
    throw new Error(failures.length + " target(s) failed; see " + failurePath);
  }
  console.log("screenshots: " + outDir);
  console.log("compare page: " + path.join(outDir, "compare.html"));
}

// One row per target and size: the design reference on the left, the capture on the
// right. With --against the previous capture of the same state replaces the design
// reference on the left, so a pixel regression is visible in a single page.
async function writeCompare({ targets, diff, outDir }) {
  const relative = (from, to) =>
    path.relative(from, to).split(path.sep).join("/");
  const rows = [];
  for (const target of targets) {
    for (const size of sizes) {
      const file = target.name + "@" + size.width + "x" + size.height + ".png";
      const actual = relative(outDir, path.join(outDir, file));
      let left = null;
      if (againstDir) left = relative(outDir, path.join(againstDir, file));
      else if (target.reference)
        left = relative(
          outDir,
          path.join(REFERENCE_DIR, target.reference + ".png"),
        );
      let status = "";
      if (diff) {
        if (diff.different.includes(file)) status = "different";
        else if (diff.missing.includes(file)) status = "missing";
        else status = "identical";
      }
      const meta = [
        size.width + "x" + size.height,
        target.reference ? "reference " + target.reference : "no reference",
        diff ? "vs previous: " + status : "",
      ]
        .filter(Boolean)
        .join(" \u00b7 ");
      const leftLabel = againstDir
        ? "previous capture"
        : target.reference
          ? "reference"
          : "no reference";
      const row = [
        '<section class="row ' + status + '">',
        "  <h2>" +
          escapeHtml(target.name) +
          ' <span class="meta">' +
          meta +
          "</span></h2>",
        '  <div class="pair">',
        "    <figure>",
        "      <figcaption>" + leftLabel + "</figcaption>",
        left
          ? '      <img src="' +
            left +
            '" alt="' +
            escapeHtml(target.name) +
            ' left">'
          : '      <p class="empty">no image</p>',
        "    </figure>",
        "    <figure>",
        "      <figcaption>capture</figcaption>",
        '      <img src="' +
          actual +
          '" alt="' +
          escapeHtml(target.name) +
          ' capture">',
        "    </figure>",
        "  </div>",
        "</section>",
      ];
      rows.push(row.join("\n"));
    }
  }
  const summary = [
    outDir.replace(REPO + path.sep, ""),
    new Date().toISOString(),
    diff
      ? "vs " +
        diff.against +
        " - identical " +
        diff.identical.length +
        ", different " +
        diff.different.length +
        ", missing " +
        diff.missing.length +
        ", extra " +
        diff.extra.length
      : "",
  ]
    .filter(Boolean)
    .join(" \u00b7 ");
  const html = [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>Roadmap 3 capture comparison</title>",
    "<style>",
    ":root { color-scheme: dark; }",
    "body { margin: 0; padding: 24px; background: #14171b; color: #e6e8ea; font: 14px/1.5 system-ui, sans-serif; }",
    "h1 { font-size: 18px; margin: 0 0 4px; }",
    "p.summary { margin: 0 0 24px; color: #9aa3ad; }",
    "section.row { margin: 0 0 32px; padding: 16px; background: #1a1e23; border: 1px solid #2a3037; border-radius: 8px; }",
    "section.row.different { border-color: #b4552b; }",
    "section.row.missing { border-color: #7a5a20; }",
    "h2 { font-size: 15px; font-weight: 600; margin: 0 0 12px; }",
    ".meta { color: #8b949e; font-size: 12px; font-weight: 400; }",
    ".pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }",
    "figure { margin: 0; }",
    "figcaption { color: #8b949e; font-size: 12px; margin-bottom: 6px; }",
    "img { display: block; width: 100%; height: auto; border: 1px solid #2a3037; border-radius: 4px; }",
    ".empty { color: #6e7681; font-style: italic; }",
    "</style>",
    "</head>",
    "<body>",
    "  <h1>Roadmap 3 \u00b7 截图对照</h1>",
    '  <p class="summary">' + escapeHtml(summary) + "</p>",
    rows.join("\n"),
    "</body>",
    "</html>",
  ];
  await fs.writeFile(path.join(outDir, "compare.html"), html.join("\n") + "\n");
}

function escapeHtml(value) {
  const map = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value).replace(/[&<>"']/g, (character) => map[character]);
}

try {
  await main();
} catch (error) {
  console.error(error.stack || error.message);
  process.exitCode = 1;
}
