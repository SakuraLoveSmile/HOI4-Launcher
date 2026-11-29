import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Independent, headless browser profile. Never attaches to a user's open browser.
const output = resolve("test-results");
await mkdir(output, { recursive: true });
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1"],
  {
    cwd: resolve("."),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let serverLog = "";
server.stdout.on("data", (data) => {
  serverLog += data;
});
server.stderr.on("data", (data) => {
  serverLog += data;
});
let browser;
let checks = 0;
const check = (condition, message) => {
  assert.ok(condition, message);
  checks++;
  console.log(`PASS ${message}`);
};
try {
  await waitForPreview({
    server,
    getLog: () => serverLog,
    origin: "http://127.0.0.1:4173",
  });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1320, height: 940 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173");
  await page.getByRole("heading", { name: "钢铁雄心 IV" }).waitFor();
  check(
    await page.getByText("界面预览 · 示例数据").isVisible(),
    "browser preview clearly marks sample data",
  );
  await page.screenshot({
    path: resolve(output, "overview.png"),
    fullPage: true,
  });
  check(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "desktop layout has no horizontal overflow",
  );

  await page.getByRole("button", { name: "模组管理" }).click();
  const switchRoad = page.getByRole("switch", {
    name: "停用 The Road to 56",
    exact: true,
  });
  await switchRoad.click();
  await page
    .getByRole("switch", { name: "启用 The Road to 56", exact: true })
    .waitFor();
  await page.reload();
  await page.getByRole("button", { name: "模组管理" }).click();
  check(
    (await page
      .getByRole("switch", { name: "启用 The Road to 56", exact: true })
      .getAttribute("aria-checked")) === "false",
    "mod selection persists across reloads",
  );
  await page.getByRole("button", { name: "本地", exact: true }).click();
  check(
    (await page.locator(".playset-library .mod-row").count()) === 1,
    "source filter shows only local mods",
  );
  await page
    .getByRole("button", { name: "My Radio Collection", exact: true })
    .click();
  await page
    .getByRole("button", { name: "发布到 Paradox Mods", exact: true })
    .click();
  await page.getByRole("dialog", { name: "发布到 Paradox Mods" }).waitFor();
  check(
    await page
      .getByRole("button", { name: "准备并检查内容", exact: true })
      .isDisabled(),
    "signed-out Paradox publication cannot prepare or upload",
  );
  check(
    (await page.getByLabel("Paradox 发布简介", { exact: true }).isVisible()) &&
      (await page
        .getByLabel("Paradox 推荐游戏版本", { exact: true })
        .isVisible()),
    "Paradox publication exposes official summary and version fields",
  );
  check(
    await page
      .getByText("按 Paradox 服务端默认可见性提交，发布后请核对来源页。", {
        exact: true,
      })
      .isVisible(),
    "publication explains actual provider visibility behavior",
  );
  await page.screenshot({
    path: resolve(output, "pdx-publish-signed-out.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "前往账号设置", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    await page
      .getByRole("button", { name: "登录 Paradox 账户", exact: true })
      .isVisible(),
    "publication leads directly to account settings",
  );
  await page.getByText("界面预览 · 默认模组目录", { exact: true }).waitFor();
  check(
    await page
      .getByRole("button", { name: "恢复默认位置", exact: true })
      .isDisabled(),
    "default PDX storage cannot request a redundant reset",
  );
  await page.getByRole("button", { name: "选择模组位置", exact: true }).click();
  await page
    .getByText("请在桌面版中选择和迁移模组目录。", { exact: true })
    .waitFor();
  check(
    await page
      .getByRole("button", { name: "选择模组位置", exact: true })
      .isEnabled(),
    "preview storage entry explains desktop requirement without mutating data",
  );
  await page.getByRole("button", { name: "模组管理" }).click();
  await page.getByRole("button", { name: "全部模组" }).click();
  await page.getByRole("textbox", { name: "搜索模组" }).fill("state");
  check(
    (await page.locator(".playset-library .mod-row").count()) === 1,
    "mod search filters results",
  );
  await page.getByRole("textbox", { name: "搜索模组" }).fill("no-such-mod");
  check(
    await page.getByText("没有找到匹配的模组").isVisible(),
    "search empty state is useful",
  );
  await page.getByRole("button", { name: "清空搜索" }).click();

  await page.getByRole("button", { name: "新建播放集" }).click();
  const name = page.getByRole("textbox", { name: "播放集名称" });
  await name.pressSequentially("回归检查");
  check(
    (await name.inputValue()) === "回归检查",
    "dialog keeps input focus while typing",
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "创建播放集", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    (await page
      .getByLabel("编辑模组播放集")
      .locator("option:checked")
      .textContent()) === "回归检查",
    "new playset is selected",
  );
  check(
    (await page.locator("[role=switch][aria-checked=true]").count()) === 2,
    "copy playset preserves enabled mods",
  );
  await page.getByRole("button", { name: "全部停用", exact: true }).click();
  await page
    .locator(".playset-confirm")
    .getByRole("button", { name: "停用全部", exact: true })
    .click();
  await page.waitForFunction(
    () => !document.querySelector("[role=switch][aria-checked=true]"),
  );
  await page.getByLabel("编辑模组播放集").selectOption("default");
  await page.waitForFunction(
    () =>
      document.querySelectorAll("[role=switch][aria-checked=true]").length ===
      2,
  );
  check(true, "playsets maintain independent mod selections");
  await page.getByLabel("编辑模组播放集").selectOption({ label: "回归检查" });
  await page.getByRole("button", { name: "重命名当前播放集" }).click();
  await page.getByRole("textbox", { name: "播放集名称" }).fill("已重命名");
  await page.getByRole("button", { name: "保存名称" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    (await page
      .getByLabel("编辑模组播放集")
      .locator("option:checked")
      .textContent()) === "已重命名",
    "rename playset works",
  );
  await page.getByRole("button", { name: "删除当前播放集" }).click();
  await page.getByRole("button", { name: "删除播放集", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    (await page.getByLabel("编辑模组播放集").locator("option").count()) === 2,
    "delete playset selects a remaining preset",
  );
  if (await page.getByRole("button", { name: "关闭提示" }).count()) {
    await page.getByRole("button", { name: "关闭提示" }).click();
  }
  await page.screenshot({ path: resolve(output, "mods.png"), fullPage: true });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByLabel("默认启动模式").selectOption("debug");
  await page.reload();
  check(
    (await page.getByLabel("启动模式", { exact: true }).inputValue()) ===
      "debug",
    "launch preference persists",
  );
  await page.getByRole("button", { name: "启动游戏", exact: true }).click();
  check(
    await page
      .getByRole("alert")
      .textContent()
      .then((text) => text.includes("当前为界面预览")),
    "browser preview cannot launch a game",
  );
  await page.getByRole("button", { name: "关闭提示" }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.screenshot({
    path: resolve(output, "settings.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1000, height: 740 });
  await page.getByRole("button", { name: "总览", exact: true }).click();
  check(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "minimum desktop size has no horizontal overflow",
  );
  await page.screenshot({
    path: resolve(output, "compact.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  check(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "narrow preview has no horizontal overflow",
  );

  const empty = await context.newPage();
  await empty.addInitScript(() => {
    const state = {
      settings: {
        gameDirectory: "",
        launchMode: "normal",
        playsets: [{ id: "default", name: "默认预设", modIds: ["missing"] }],
        activePlaysetId: "default",
      },
      game: { found: false, directory: "", executable: "", version: null },
      mods: [],
      paths: {
        userData: "isolated-fixture",
        settings: "isolated-fixture/settings.json",
      },
      warnings: [],
      // A game that died with an access violation: the launcher recorded the code
      // and used to show nothing at all.
      launchStatus: { running: false, pid: 4242, lastExitCode: 3221225477 },
    };
    window.launcher = {
      getState: async () => {
        window.__stateReads = (window.__stateReads || 0) + 1;
        state.warnings = state.settings.playsets[0].modIds.includes("missing")
          ? ["当前播放集有 1 个模组不可用，请移除或重新安装后启动。"]
          : [];
        return structuredClone(state);
      },
      saveSettings: async (patch) => {
        Object.assign(state.settings, patch);
        return structuredClone(state.settings);
      },
      detectGame: async () => structuredClone(state),
    };
  });
  await empty.goto("http://127.0.0.1:4173");
  await empty.getByText("等待配置游戏目录").waitFor();
  check(
    await empty
      .getByRole("button", { name: "启动游戏", exact: true })
      .isDisabled(),
    "missing game blocks launch",
  );
  // A disabled button gives no tooltip and cannot be focused, so the reason has
  // to be readable somewhere. Here the missing-mod banner already says it, so
  // the hero must not repeat the same sentence.
  check(
    (await empty.locator("#launch-blocker").count()) === 0,
    "the hero does not repeat a blocker the banner already explains",
  );
  check(
    await empty
      .getByText("当前播放集有 1 个模组文件缺失，请清理后再启动。")
      .isVisible(),
    "missing selected mod is surfaced",
  );
  // A crash right after launch used to leave the window indistinguishable from the
  // pre-launch state. The code is now named next to the launch button.
  check(
    (await empty.locator("#launch-exited").innerText()).includes("0xC0000005"),
    "a crash after launch is reported with its exit code",
  );
  check(
    (await empty.locator("#launch-exited").getAttribute("role")) === "alert",
    "the crash notice is announced as an alert",
  );
  // Steam writes into the same user-data directory the launcher reads. Coming back
  // from Steam has to re-read the library; otherwise the count stays stale until
  // the user thinks to press 刷新资料.
  await empty.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new FocusEvent("focus"));
  });
  await empty.waitForFunction(
    () => (window.__stateReads || 0) >= 2,
    undefined,
    {
      timeout: 5000,
    },
  );
  check(true, "returning to the window re-reads the library");
  // A focus event that was never preceded by a blur (startup, or a click inside the
  // window) must not trigger another full scan.
  const readsAfterReturn = await empty.evaluate(() => window.__stateReads);
  await empty.evaluate(() => {
    window.dispatchEvent(new FocusEvent("focus"));
    window.dispatchEvent(new FocusEvent("focus"));
  });
  await empty.waitForTimeout(600);
  check(
    (await empty.evaluate(() => window.__stateReads)) === readsAfterReturn,
    "focus without having left the window does not rescan",
  );
  await empty.getByRole("button", { name: "移除缺失项" }).click();
  await empty
    .getByRole("button", { name: "移除缺失项" })
    .waitFor({ state: "hidden" });
  check(true, "missing mod can be removed without losing the playset");
  check(
    (await empty.locator(".warning-banner").count()) === 0,
    "repairing the playset also clears stale scan diagnostics",
  );
  await empty.screenshot({
    path: resolve(output, "first-run.png"),
    fullPage: true,
  });
  await empty.getByRole("button", { name: "模组管理" }).click();
  check(
    await empty.getByText("模组库", { exact: true }).isVisible(),
    "fresh install shows instructions instead of sample mods",
  );
  check(
    await empty.getByRole("button", { name: "删除当前播放集" }).isDisabled(),
    "last playset cannot be deleted",
  );
  await page.setViewportSize({ width: 1320, height: 940 });
  await page.getByRole("button", { name: "模组管理" }).click();
  await page
    .getByRole("region", { name: "当前播放集模组", exact: true })
    .waitFor();
  check(
    (await page.getByRole("switch").count()) === 3,
    "disabled mods remain members of the playset",
  );
  await page
    .getByRole("button", { name: "上移 Coloured Buttons", exact: true })
    .click();
  check(
    (await page
      .locator(".playset-members .mod-row")
      .nth(1)
      .locator("h3")
      .textContent()) === "Coloured Buttons",
    "load order arrows move the selected member",
  );
  await page
    .getByRole("switch", { name: "停用 State Transfer Tool", exact: true })
    .click();
  await page
    .getByRole("switch", { name: "启用 State Transfer Tool", exact: true })
    .click();
  check(
    (await page
      .locator(".playset-members .mod-row")
      .nth(2)
      .locator("h3")
      .textContent()) === "State Transfer Tool",
    "re-enabling a member preserves its position",
  );
  await page
    .getByRole("button", { name: "导入官方播放集", exact: true })
    .click();
  await page
    .getByRole("button", { name: "导入 1 个播放集", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    (await page
      .getByLabel("编辑模组播放集")
      .locator("option:checked")
      .textContent()) === "官方预设（示例）",
    "official import selects the imported active preset",
  );
  check(
    (await page.getByRole("switch").count()) === 2 &&
      (await page.locator("[role=switch][aria-checked=true]").count()) === 1,
    "official import preserves disabled membership",
  );
  await page.screenshot({
    path: resolve(output, "playset-order.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "DLC 管理", exact: true }).click();
  check(
    (await page
      .getByRole("switch", { name: "启用 DLC Sabaton Soundtrack", exact: true })
      .getAttribute("aria-checked")) === "false",
    "official preset DLC choice is shown",
  );
  // The panel has to say whether it is showing the game's own switches or this
  // playset's saved choice, because the first toggle silently pins the latter.
  const dlcIntro = page.locator(".feature-intro");
  check(
    (await dlcIntro.innerText()).includes("正在使用自己的 DLC 选择"),
    "a playset with its own DLC list says it no longer follows the game file",
  );
  await page
    .getByRole("switch", { name: "停用 DLC No Step Back", exact: true })
    .click();
  // The confirmation toast sits over the list for five seconds after every
  // action. It is information, not a control, so it must not swallow the next
  // click: a user toggling two DLCs in a row loses the second one otherwise.
  await page.locator(".toast").waitFor();
  check(
    await page.evaluate(() => {
      const toast = document.querySelector(".toast");
      const button = toast?.querySelector("button");
      if (!toast || !button) return false;
      // The body passes clicks through; the close button opts back in. This is
      // what keeps the control underneath the toast usable.
      return (
        getComputedStyle(toast).pointerEvents === "none" &&
        getComputedStyle(button).pointerEvents === "auto"
      );
    }),
    "the confirmation toast lets clicks reach the control underneath it",
  );
  check(
    await page.evaluate(() => {
      const button = document.querySelector(".toast button");
      if (!button) return false;
      const r = button.getBoundingClientRect();
      return (
        document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        ) === button ||
        button.contains(
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
        )
      );
    }),
    "the toast close button still receives its own clicks",
  );
  await page.locator(".toast button").click();
  await page.reload();
  await page.getByRole("button", { name: "DLC 管理", exact: true }).click();
  check(
    (await page
      .getByRole("switch", { name: "启用 DLC No Step Back", exact: true })
      .getAttribute("aria-checked")) === "false",
    "DLC selection survives reload",
  );
  await page.screenshot({ path: resolve(output, "dlc.png"), fullPage: true });
  await page.getByRole("button", { name: "总览", exact: true }).click();
  await page.getByLabel("当前模组播放集").selectOption("default");
  await page.getByRole("button", { name: "DLC 管理", exact: true }).click();
  check(
    (await page
      .getByRole("switch", { name: "停用 DLC No Step Back", exact: true })
      .getAttribute("aria-checked")) === "true",
    "DLC choices are independent across playsets",
  );
  // A filter/search chosen on a page is the user's setup; a page switch must not
  // silently throw it away. This applies to every page with a filter row.
  await page.getByRole("button", { name: "已停用", exact: true }).click();
  await page.getByLabel("搜索 DLC", { exact: true }).fill("No Step");
  await page.getByRole("button", { name: "总览", exact: true }).click();
  await page.getByRole("button", { name: "DLC 管理", exact: true }).click();
  check(
    (await page
      .getByRole("button", { name: "已停用", exact: true })
      .getAttribute("aria-pressed")) === "true" &&
      (await page.getByLabel("搜索 DLC", { exact: true }).inputValue()) ===
        "No Step",
    "the DLC filter and search survive a page switch",
  );
  // 停用筛选结果 used to disable every matching DLC in one unconfirmed click.
  await page.getByRole("button", { name: "全部 DLC", exact: true }).click();
  await page.getByLabel("搜索 DLC", { exact: true }).fill("");
  // The playset switch above saves in the background; the bulk buttons stay
  // disabled until that settles.
  await page
    .getByRole("button", { name: "停用筛选结果", exact: true })
    .waitFor();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll("button")].some(
        (button) =>
          button.textContent.trim() === "停用筛选结果" && button.disabled,
      ),
  );
  const enabledDlc = await page
    .locator('.dlc-card [role="switch"][aria-checked="true"]')
    .count();
  await page.getByRole("button", { name: "停用筛选结果", exact: true }).click();
  check(
    (await page.locator(".dlc-confirm").count()) === 1 &&
      (await page
        .locator('.dlc-card [role="switch"][aria-checked="true"]')
        .count()) === enabledDlc,
    "bulk DLC disabling asks for confirmation before changing anything",
  );
  await page
    .locator(".dlc-confirm")
    .getByRole("button", { name: "取消" })
    .click();
  check(
    (await page
      .locator('.dlc-card [role="switch"][aria-checked="true"]')
      .count()) === enabledDlc,
    "cancelling the bulk DLC confirmation leaves every DLC enabled",
  );
  // The mirror direction: after disabling everything, the enable button states the
  // count and asks first. Round 32 found it acting immediately with no count.
  await page.getByRole("button", { name: "停用筛选结果", exact: true }).click();
  await page
    .locator(".dlc-confirm")
    .getByRole("button", { name: "停用这些 DLC" })
    .click();
  await page
    .locator('.dlc-card [role="switch"][aria-checked="true"]')
    .first()
    .waitFor({ state: "hidden" })
    .catch(() => {});
  await page.waitForTimeout(1200);
  const dlcEnableCounted = page.getByRole("button", {
    name: /^启用 \d+ 个 DLC$/,
  });
  check(
    (await dlcEnableCounted.count()) === 1,
    "the DLC bulk enable states how many DLC it will enable",
  );
  await dlcEnableCounted.click();
  await page.waitForTimeout(500);
  // The preview fixture has three DLC, below the confirmation threshold, so the
  // press must apply directly — the threshold itself is covered by
  // tests/dlc-bulk-mirror.test.cjs and by the real-library probe in round 32.
  check(
    (await page.locator(".dlc-confirm").count()) === 0,
    "a small DLC bulk enable applies without a dialog",
  );
  await page.waitForTimeout(1500);
  check(
    (await page
      .locator('.dlc-card [role="switch"][aria-checked="true"]')
      .count()) === enabledDlc,
    "the bulk DLC enable restores every DLC",
  );
  // 42 DLC switches used to be 42 tab stops; a roving tab index puts one card in
  // the tab order and arrow keys walk the grid.
  check(
    (await page.locator('.dlc-card [role="switch"][tabindex="0"]').count()) ===
      1,
    "the DLC grid exposes a single tab stop instead of one per card",
  );
  await page.evaluate(() => {
    document.querySelector('input[aria-label="搜索 DLC"]')?.focus();
  });
  for (let index = 0; index < 8; index++) {
    await page.keyboard.press("Tab");
    if (
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest?.(".dlc-grid")),
      )
    )
      break;
  }
  const firstDlcLabel = await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label"),
  );
  await page.keyboard.press("End");
  check(
    await page.evaluate(() => {
      const switches = [
        ...document.querySelectorAll('.dlc-card [role="switch"]'),
      ];
      return (
        document.activeElement === switches.at(-1) &&
        switches.at(-1).getAttribute("aria-label") !== null
      );
    }),
    "End reaches the last DLC without tabbing through the grid",
  );
  check(
    (await page.locator('.dlc-card [role="switch"][tabindex="0"]').count()) ===
      1 && firstDlcLabel !== null,
    "arrow movement keeps exactly one card in the tab order",
  );
  await page.getByRole("button", { name: "全部 DLC", exact: true }).click();
  await page.getByLabel("搜索 DLC", { exact: true }).fill("");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByLabel("渲染器", { exact: true }).selectOption("opengl");
  await page.getByLabel("游戏语言", { exact: true }).selectOption("l_english");
  await page.getByRole("switch", { name: "垂直同步", exact: true }).click();
  await page.getByLabel("显示模式", { exact: true }).selectOption("windowed");
  await page.getByLabel("刷新率", { exact: true }).selectOption("144");
  await page
    .getByRole("switch", { name: "启动游戏后关闭启动器", exact: true })
    .click();
  await page.reload();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  check(
    (await page.getByLabel("渲染器", { exact: true }).inputValue()) ===
      "opengl" &&
      (await page.getByLabel("游戏语言", { exact: true }).inputValue()) ===
        "l_english" &&
      (await page.getByLabel("刷新率", { exact: true }).inputValue()) === "144",
    "official game setting preferences persist",
  );
  check(
    (await page
      .getByRole("switch", { name: "垂直同步", exact: true })
      .getAttribute("aria-checked")) === "false" &&
      (await page
        .getByRole("switch", { name: "启动游戏后关闭启动器", exact: true })
        .getAttribute("aria-checked")) === "true",
    "game and launcher toggle preferences persist",
  );
  await page
    .getByRole("button", { name: "备份并清理缓存", exact: true })
    .click();
  check(
    (await page.getByLabel(/着色器缓存/).isChecked()) &&
      !(await page.getByLabel(/模组描述文件/).isChecked()),
    "cache cleanup selects safe cache and requires explicit user-content opt-in",
  );
  await page.getByRole("button", { name: "关闭对话框", exact: true }).click();
  await page.getByRole("button", { name: "模组管理" }).click();
  await page
    .getByRole("button", { name: "导出当前播放集", exact: true })
    .click();
  const exported = JSON.parse(
    await page.getByLabel("播放集 JSON", { exact: true }).inputValue(),
  );
  check(
    exported.game === "hoi4" &&
      exported.mods.length === 3 &&
      exported.mods[0].enabled === false,
    "export uses official JSON with disabled remote members",
  );
  await page.getByRole("button", { name: "关闭对话框", exact: true }).click();
  await page.getByRole("button", { name: "导入 JSON", exact: true }).click();
  // A rejected document must explain itself inside the dialog, next to the field
  // that has to be fixed. It used to appear only in the corner toast, ~215 px
  // below the dialog, with no marker on the textarea and focus back on <body>.
  await page.getByLabel("播放集 JSON", { exact: true }).fill("{not json");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "导入 JSON", exact: true })
    .click();
  await page.locator("#playset-json-error").waitFor();
  // Focus returns on the next tick, so wait for it instead of sampling once and
  // racing the task that moves it.
  await page
    .waitForFunction(
      () => document.activeElement?.tagName === "TEXTAREA",
      undefined,
      { timeout: 5000 },
    )
    .catch(() => {});
  // The wording comes from whichever backend is behind the bridge (the desktop
  // service or the browser preview), so assert the contract: the reason is inside
  // the dialog, the field is marked invalid, and focus is back on the field.
  check(
    (await page.locator("#playset-json-error").textContent()).trim().length >
      0 &&
      (await page
        .getByLabel("播放集 JSON", { exact: true })
        .getAttribute("aria-invalid")) === "true" &&
      (await page
        .getByLabel("播放集 JSON", { exact: true })
        .getAttribute("aria-describedby")) === "playset-json-error" &&
      (await page.evaluate(() => document.activeElement?.tagName)) ===
        "TEXTAREA",
    "a rejected playset JSON explains itself in the dialog and returns focus to the textarea",
  );
  check(
    (await page.locator(".toast.error").count()) === 0,
    "the dialog error is not duplicated in the corner toast",
  );
  await page.getByLabel("播放集 JSON", { exact: true }).fill(
    JSON.stringify({
      game: "hoi4",
      name: "导入检查",
      mods: [
        {
          displayName: "尚未安装的模组",
          steamId: "900123456",
          position: 0,
          enabled: true,
        },
      ],
    }),
  );
  check(
    (await page.locator("#playset-json-error").count()) === 0,
    "editing the JSON clears the stale error",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "导入 JSON", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page
    .getByRole("region", { name: "当前播放集模组", exact: true })
    .waitFor();
  check(
    await page
      .getByRole("button", { name: "尚未安装的模组", exact: true })
      .isVisible(),
    "import keeps missing mod identity and display name",
  );
  await page.getByRole("button", { name: "总览", exact: true }).click();
  check(
    await page
      .getByRole("button", { name: "启动游戏", exact: true })
      .isDisabled(),
    "enabled missing imported mod blocks launch",
  );
  check(errors.length === 0, `no browser runtime errors: ${errors.join("; ")}`);
  await page.getByRole("button", { name: "模组管理" }).click();
  await page.getByRole("button", { name: "创建本地模组", exact: true }).click();
  await page.getByLabel("模组名称", { exact: true }).fill("My first mod");
  // The backend rejects path separators, reserved names and trailing dots/spaces.
  // Explaining that next to the field beats a toast after the user pressed 创建模组.
  await page.getByLabel("模组文件夹名称", { exact: true }).fill("my/mod");
  check(
    (await page.locator("#mod-folder-error").textContent()).includes(
      "或控制字符",
    ) &&
      (await page
        .getByLabel("模组文件夹名称", { exact: true })
        .getAttribute("aria-invalid")) === "true" &&
      (await page
        .getByRole("button", { name: "创建模组", exact: true })
        .isDisabled()),
    "an invalid folder name explains the rule next to the field and blocks submit",
  );
  await page.getByLabel("模组文件夹名称", { exact: true }).fill("my_first_mod");
  check(
    (await page.locator("#mod-folder-error").count()) === 0 &&
      !(await page
        .getByRole("button", { name: "创建模组", exact: true })
        .isDisabled()),
    "fixing the folder name clears the field error and re-enables submit",
  );
  await page.screenshot({
    path: resolve(output, "local-mod-editor.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "创建模组", exact: true }).click();
  await page
    .getByText("当前为界面预览，请在桌面版中创建本地模组。", { exact: true })
    .waitFor();
  check(
    await page.getByRole("dialog", { name: "创建本地模组" }).isVisible(),
    "preview authoring explains desktop requirement and preserves the form",
  );
  check(
    errors.length === 0,
    `no authoring runtime errors: ${errors.join("; ")}`,
  );
  await page.getByRole("button", { name: "关闭对话框", exact: true }).click();
  await page.getByRole("button", { name: "发现模组", exact: true }).click();
  await page
    .getByText("当前为界面预览；桌面版可浏览真实 Paradox 模组。", {
      exact: true,
    })
    .waitFor();
  check(
    await page.getByLabel("搜索在线模组", { exact: true }).isVisible(),
    "catalog handles unavailable online data without false search results",
  );
  check(
    await page.getByLabel("Paradox 下载限速").isVisible(),
    "PDX local downloads expose a separate speed limit",
  );
  check(
    (await page.getByLabel("Paradox 下载身份").inputValue()) === "anonymous",
    "PDX downloads default to anonymous access",
  );
  await page.getByLabel("Paradox 下载身份").selectOption("account");
  check(
    await page.getByText(/退出或重新登录会停止尚未完成的下载/).isVisible(),
    "account download choice explains login and session changes",
  );
  await page.getByLabel("Paradox 下载限速").selectOption(String(1024 ** 2));
  await page.getByText("请在桌面版中设置下载限速。", { exact: true }).waitFor();
  check(
    (await page.getByLabel("Paradox 下载限速").inputValue()) === "0",
    "preview cannot persist or execute actual download controls",
  );
  await page
    .locator(".member-tabs")
    .getByRole("button", { name: "Steam 创意工坊", exact: true })
    .click();
  await page.getByRole("button", { name: "连接 Steam", exact: true }).click();
  await page
    .getByText("当前为界面预览，请在桌面版中连接 Steam。", { exact: true })
    .waitFor();
  check(
    await page
      .getByRole("button", { name: "连接 Steam", exact: true })
      .isVisible(),
    "Steam UI requires explicit connection and preview cannot initialize SDK",
  );
  await page.screenshot({
    path: resolve(output, "steam-workshop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page
    .getByRole("button", { name: "登录 Paradox 账户", exact: true })
    .click();
  await page
    .getByLabel("Paradox 电子邮箱", { exact: true })
    .fill("fixture@example.test");
  await page
    .getByLabel("Paradox 密码", { exact: true })
    .fill("fixture-only-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page
    .getByText("请在桌面版中登录 Paradox 账户。", { exact: true })
    .waitFor();
  check(
    (await page.getByLabel("Paradox 密码", { exact: true }).inputValue()) ===
      "",
    "failed login clears the password field",
  );
  check(
    await page.getByRole("checkbox", { name: /在此设备保持登录/ }).isDisabled(),
    "remember-login option requires operating system encryption",
  );
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check(
    errors.length === 0,
    `no online or account runtime errors: ${errors.join("; ")}`,
  );
  console.log(`UI checks completed: ${checks}. Screenshots: ${output}`);
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
}
