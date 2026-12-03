#!/usr/bin/env node
// Turns the prototype boards in ./source/*.dc.html into static references:
//   html/<Board>[--<state>].html   standalone pages, no scripts, open in any browser
//   png/<Board>[--<state>].png     screenshots at the board's design size (with --png)
//
// The .dc.html files were written for a design-canvas runtime that is not part of this
// repository. This file implements only the subset the boards use:
//   {{path}} holes in text and attribute values, <sc-if value>, <sc-for list as>,
//   boolean attributes (disabled/checked/...), and calling handlers to reach a state.
// Event attributes (onClick, onInput, ...) are dropped, so the output is not interactive.
//
// Usage (from the repository root):
//   node docs/ui-refactor/reference/render.mjs           # HTML only
//   TEST_BROWSER_CHANNEL=chrome node docs/ui-refactor/reference/render.mjs --png
// The PNG step uses the Playwright dev dependency and a locally installed browser
// channel (msedge by default, same convention as scripts/test-*.mjs). It downloads nothing.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(here, "source");
const OUT_HTML = path.join(here, "html");
const OUT_PNG = path.join(here, "png");

// Every state that the specs refer to. `actions` are handler paths evaluated against the
// latest renderVals() result, called in order; "path=value" passes an input-like event.
export const STATES = [
  { board: "Main", state: "", caption: "总览，默认" },
  { board: "Main", state: "mode-menu", actions: ["toggleMode"], caption: "总览，启动模式菜单展开" },
  { board: "Mods", state: "", caption: "模组管理，紧凑行（默认）" },
  { board: "Mods", state: "cards", actions: ["setCard"], caption: "模组管理，卡片视图" },
  { board: "Mods", state: "io-menu", actions: ["toggleIo"], caption: "导入/导出合并菜单" },
  { board: "Mods", state: "set-menu", actions: ["toggleSetMenu"], caption: "播放集管理菜单" },
  { board: "Mods", state: "coverage", actions: ["openCoverage"], caption: "覆盖检查抽屉" },
  { board: "Mods", state: "snapshot", actions: ["openSnapshot"], caption: "组合快照抽屉" },
  { board: "Mods", state: "filtered-empty", actions: ["onQuery=zzzz"], caption: "筛选无结果" },
  { board: "Mods", state: "disable-all", actions: ["disableAll"], caption: "全部停用后（第一轮画板直接执行；第二轮规定为执行后给撤销提示，见 ModsSafety）" },
  { board: "Settings", state: "", caption: "设置 · 常规" },
  { board: "Settings", state: "game", actions: ["groups.1.pick"], caption: "设置 · 游戏" },
  { board: "Settings", state: "steam", actions: ["groups.2.pick"], caption: "设置 · Steam" },
  { board: "Settings", state: "storage", actions: ["groups.3.pick"], caption: "设置 · 存储" },
  { board: "Settings", state: "maintenance", actions: ["groups.4.pick"], caption: "设置 · 维护" },
  { board: "Discover", state: "", caption: "发现模组（只剩 Steam 创意工坊）" },
  { board: "Discover", state: "subscribed", actions: ["cards.1.act"], caption: "点击“订阅”后的卡片状态" },
  { board: "Unchanged", state: "", caption: "本轮只换外观的页面" },
  { board: "LaunchStates", state: "", caption: "启动区四种状态" },
  { board: "BottomBar", state: "", caption: "未采用：启动区放窗口底部（只作对照，不要实现）" },
  { board: "Campaigns", state: "", caption: "战役档案：有更新的战役" },
  { board: "Campaigns", state: "same", actions: ["camps.1.pick"], caption: "配置一致的战役" },
  { board: "Campaigns", state: "missing", actions: ["camps.2.pick"], caption: "缺模组，不能继续" },
  { board: "Campaigns", state: "frozen", actions: ["toggleFreeze"], caption: "已冻结" },
  { board: "Campaigns", state: "bound", actions: ["found.0.bind"], caption: "绑定一个自动发现的存档" },
  { board: "Campaigns", state: "dismissed", actions: ["dismissFound"], caption: "全部忽略后" },
  { board: "ModsSafety", state: "", caption: "默认：依赖与顺序面板、启动前变化浮层（左下）、撤销提示（右下）" },
  { board: "ModsSafety", state: "pop-closed", actions: ["togglePop"], caption: "关闭变化浮层后，启动区状态行显示变化数" },
  { board: "ModsSafety", state: "drawer-deps", actions: ["openDrawer"], caption: "建议顺序抽屉：只修正顺序（原型写作“只修正依赖”）" },
  { board: "ModsSafety", state: "drawer-category", actions: ["openDrawer", "modes.1.pick"], caption: "建议顺序抽屉：按类别整理" },
  { board: "ModsSafety", state: "applied", actions: ["openDrawer", "applyProposal"], caption: "应用建议顺序后的撤销提示" },
  { board: "ModsSafety", state: "toggle-toast", actions: ["rows.3.toggle"], caption: "停用一个模组后（单个开关不给撤销提示；右下角原有的提示按规则应当消失，原型没画出，见 features/mods-safety.md 第 2 节）" },
  { board: "ModsSafety", state: "disable-all", actions: ["disableAll"], caption: "全部停用后的撤销提示" },
  { board: "CommandPalette", state: "", caption: "命令面板，查询 hh（原型打开时就带着这个查询；空查询的“最近使用”没有参考图，按 features/command-palette.md 3.5 节做）" },
  { board: "CommandPalette", state: "hh", actions: ["chips.0.pick"], caption: "点提示胶囊 hh（拼音首字母，和默认状态相同）" },
  { board: "CommandPalette", state: "hanhua", actions: ["chips.1.pick"], caption: "查询 hanhua（全拼）" },
  { board: "CommandPalette", state: "tno", actions: ["chips.2.pick"], caption: "查询 tno（英文缩写）" },
  { board: "CommandPalette", state: "qh", actions: ["chips.3.pick"], caption: "查询 qh" },
  { board: "CommandPalette", state: "ts", actions: ["chips.4.pick"], caption: "查询 ts" },
  { board: "CommandPalette", state: "closed", actions: ["close"], caption: "关闭后的页面（标题栏入口）" },
  { board: "CrashTriage", state: "", caption: "排查第 2 轮（第 1 轮答了“还会崩”）" },
  { board: "CrashTriage", state: "round-2", actions: ["answerCrash"], caption: "第 2 轮又答“还会崩”后的第 3 轮" },
  { board: "CrashTriage", state: "found", actions: ["answerCrash", "answerOk", "answerCrash"], caption: "找出问题模组" },
  { board: "CrashTriage", state: "disabled", actions: ["answerCrash", "answerOk", "answerCrash", "disableCulprit"], caption: "停用问题模组后的撤销提示" },
  { board: "Onboarding", state: "", caption: "引导第 1 步：语言与游戏" },
  { board: "Onboarding", state: "step-2", actions: ["next"], caption: "引导第 2 步" },
  { board: "Onboarding", state: "step-3", actions: ["next", "next"], caption: "引导第 3 步" },
  { board: "DropImport", state: "", caption: "拖入时的覆盖层（模组 ZIP）" },
  { board: "DropImport", state: "confirm", actions: ["drop"], caption: "松开后的确认对话框" },
  { board: "DropImport", state: "done", actions: ["drop", "confirm"], caption: "导入完成提示" },
  { board: "DropImport", state: "playset", actions: ["kinds.1.pick", "drop"], caption: "拖入播放集 JSON" },
  { board: "DropImport", state: "save", actions: ["kinds.2.pick", "drop"], caption: "拖入存档" },
  { board: "DesktopNotify", state: "", caption: "托盘、系统通知、任务栏跳转列表" },
  { board: "I18nScale", state: "", caption: "多语言余量与界面缩放 100%" },
  { board: "I18nScale", state: "scale-125", actions: ["scales.3.pick"], caption: "界面缩放 125%" },
];

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const BOOLEAN = new Set(["disabled", "checked", "selected", "hidden", "readonly", "required", "open", "multiple", "autofocus"]);
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g;
const ATTR = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;

const escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => escText(s).replace(/"/g, "&quot;");
const asText = (v) => (v === null || v === undefined || v === false ? "" : String(v));

export function readBoard(name) {
  const html = fs.readFileSync(path.join(SOURCE, name + ".dc.html"), "utf8");
  const title = (html.match(/<title>([^<]*)<\/title>/) || [, name])[1];
  const template = html.slice(html.indexOf("<x-dc>") + 6, html.indexOf("</x-dc>"));
  const tail = html.split("data-dc-script")[1];
  const props = JSON.parse(tail.match(/data-props='([^']*)'/)[1]).$preview;
  const script = tail.split(">").slice(1).join(">").split("</script>")[0];
  return { name, title, template, script, width: props.width, height: props.height };
}

function parseAttrs(source) {
  const attrs = [];
  for (const m of source.matchAll(ATTR)) attrs.push([m[1], m[2] ?? m[3] ?? m[4] ?? null]);
  return attrs;
}

function parse(source) {
  const root = { tag: "#root", attrs: [], children: [] };
  const stack = [root];
  let last = 0;
  TAG.lastIndex = 0;
  for (let m; (m = TAG.exec(source)); ) {
    if (m.index > last) stack.at(-1).children.push({ text: source.slice(last, m.index) });
    last = TAG.lastIndex;
    if (m[0].startsWith("<!--")) continue;
    const [, closing, tag, rawAttrs, selfClosing] = m;
    const lower = tag.toLowerCase();
    if (closing) {
      const at = stack.findLastIndex((node) => node.tag.toLowerCase() === lower);
      if (at > 0) stack.length = at;
      continue;
    }
    const node = { tag, attrs: parseAttrs(rawAttrs), children: [], selfClosing: Boolean(selfClosing) };
    stack.at(-1).children.push(node);
    if (node.selfClosing || VOID.has(lower)) continue;
    if (lower === "style" || lower === "script" || lower === "textarea") {
      const close = source.toLowerCase().indexOf("</" + lower, last);
      node.children.push({ text: source.slice(last, close), raw: lower !== "textarea" });
      last = source.indexOf(">", close) + 1;
      TAG.lastIndex = last;
      continue;
    }
    stack.push(node);
  }
  if (last < source.length) stack.at(-1).children.push({ text: source.slice(last) });
  return root;
}

function lookup(expression, scope) {
  if (expression === "true") return true;
  if (expression === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(expression)) return Number(expression);
  const [head, ...rest] = expression.split(".");
  let value = head in scope ? scope[head] : undefined;
  for (const key of rest) value = value === null || value === undefined ? undefined : value[key];
  return value;
}

const holeOf = (node, name) => {
  const raw = node.attrs.find(([key]) => key === name)?.[1] ?? "";
  const m = raw.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
  return m ? m[1] : raw;
};

function renderAttrs(attrs, scope) {
  let out = "";
  for (const [name, value] of attrs) {
    if (/^on[A-Z]/.test(name) || name.startsWith("hint-placeholder")) continue;
    if (value === null) {
      out += " " + name;
      continue;
    }
    const whole = value.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
    let text;
    if (whole) {
      const v = lookup(whole[1], scope);
      if (BOOLEAN.has(name.toLowerCase())) {
        if (v) out += " " + name;
        continue;
      }
      if (v === null || v === undefined || typeof v === "function") continue;
      if (v === false && !name.startsWith("aria-")) continue;
      text = escAttr(String(v));
    } else {
      text = value.replace(HOLE, (_, e) => escAttr(asText(lookup(e, scope))));
    }
    if (name === "href") text = text.replace(/^([\w-]+)\.dc\.html/, "$1.html");
    out += text.includes('"') ? ` ${name}='${text}'` : ` ${name}="${text}"`;
  }
  return out;
}

function render(node, scope, ctx) {
  if ("text" in node)
    return node.raw ? node.text : node.text.replace(HOLE, (_, e) => escText(asText(lookup(e, scope))));
  const children = (s = scope) => node.children.map((child) => render(child, s, ctx)).join("");
  const lower = node.tag.toLowerCase();
  if (lower === "#root") return children();
  if (lower === "helmet") {
    ctx.head += children();
    return "";
  }
  if (lower === "sc-if") return lookup(holeOf(node, "value"), scope) ? children() : "";
  if (lower === "sc-for") {
    const list = lookup(holeOf(node, "list"), scope) || [];
    const as = holeOf(node, "as");
    return list
      .map((item, index) => children(Object.assign(Object.create(scope), { [as]: item, $index: index })))
      .join("");
  }
  const open = `<${node.tag}${renderAttrs(node.attrs, scope)}${node.selfClosing ? " /" : ""}>`;
  if (node.selfClosing || VOID.has(lower)) return open;
  return open + children() + `</${node.tag}>`;
}

export function renderState(board, actions = []) {
  class DCLogic {
    constructor() {
      this.state = {};
    }
    setState(patch) {
      this.state = Object.assign({}, this.state, patch);
    }
  }
  const Component = new Function("DCLogic", board.script + "; return Component;")(DCLogic);
  const instance = new Component();
  let vals = instance.renderVals();
  for (const action of actions) {
    const [handlerPath, arg] = action.split("=");
    const handler = lookup(handlerPath, Object.assign(Object.create(null), vals));
    if (typeof handler !== "function") throw new Error(`${board.name}: ${handlerPath} is not a handler`);
    handler(arg === undefined ? undefined : { target: { value: arg, checked: arg === "true" }, key: arg, preventDefault() {} });
    vals = instance.renderVals();
  }
  const ctx = { head: "" };
  const body = render(parse(board.template), Object.assign(Object.create(null), vals), ctx);
  return { head: ctx.head, body };
}

export function fileName({ board, state }) {
  return state ? `${board}--${state}` : board;
}

function page(board, entry, rendered) {
  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    `<meta name="viewport" content="width=${board.width}">`,
    `<title>${escText(board.title)}${entry.state ? " · " + escText(entry.caption) : ""}</title>`,
    "<!-- Generated by docs/ui-refactor/reference/render.mjs from source/" + board.name + ".dc.html. Do not edit by hand. -->",
    rendered.head.trim(),
    "</head>",
    "<body>",
    rendered.body.trim(),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

async function main() {
  fs.mkdirSync(OUT_HTML, { recursive: true });
  const boards = new Map();
  const written = [];
  for (const entry of STATES) {
    if (!boards.has(entry.board)) boards.set(entry.board, readBoard(entry.board));
    const board = boards.get(entry.board);
    const html = page(board, entry, renderState(board, entry.actions));
    const file = path.join(OUT_HTML, fileName(entry) + ".html");
    fs.writeFileSync(file, html);
    written.push({ entry, board, file });
  }
  console.log(`html: ${written.length} files in ${path.relative(process.cwd(), OUT_HTML)}`);
  if (!process.argv.includes("--png")) return;

  const { chromium } = await import("playwright");
  fs.mkdirSync(OUT_PNG, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || "msedge", headless: true });
  try {
    for (const { entry, board, file } of written) {
      const context = await browser.newContext({ viewport: { width: board.width, height: board.height }, deviceScaleFactor: 1 });
      const tab = await context.newPage();
      await tab.goto(pathToFileURL(file).href);
      await tab.screenshot({ path: path.join(OUT_PNG, fileName(entry) + ".png") });
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`png: ${written.length} files in ${path.relative(process.cwd(), OUT_PNG)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
