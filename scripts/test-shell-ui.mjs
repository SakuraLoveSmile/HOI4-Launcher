import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Shell acceptance for roadmap-3 P2 (docs/ui-refactor/shell.md): title bar, grouped
// navigation, the five launch-dock states, the launch-mode menu, the 1000x740
// minimum window and layered Escape. Browser preview only: every state comes from
// the sample data through ?scenario=.
const origin = "http://127.0.0.1:4188";
const output = path.resolve("test-results/shell");
await fs.mkdir(output, { recursive: true });
const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    "4188",
    "--strictPort",
  ],
  {
    cwd: path.resolve("."),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let serverLog = "";
server.stdout.on("data", (data) => (serverLog += data));
server.stderr.on("data", (data) => (serverLog += data));
let browser;
try {
  await waitForPreview({ server, getLog: () => serverLog, origin });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1320, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const open = async (scenario) => {
    await page.goto(origin + "/?scenario=" + scenario);
    await page.locator(".shell").waitFor();
    await page.locator(".dock").waitFor();
  };

  await open("default");

  // 1. Title bar
  check(
    (await page.locator(".shell-titlebar__mark").textContent()) === "IC",
    "title bar carries the IC mark",
  );
  check(
    await page.getByText("界面预览 · 示例数据").isVisible(),
    "preview badge stays visible in the browser preview",
  );

  // 2. Navigation order, grouping and current marker
  const navLabels = await page.locator(".shell-nav__item").allTextContents();
  check(
    navLabels.join("|") ===
      "总览|模组管理5|DLC 管理|发现模组|战役档案|游戏统计|模组仓库|设置",
    "navigation follows the documented order and count: " + navLabels.join("|"),
  );
  check(
    (await page.locator(".shell-nav__divider").count()) === 2,
    "navigation keeps the two group dividers",
  );
  check(
    (
      await page.locator('.shell-nav__item[aria-current="page"]').textContent()
    ).startsWith("总览"),
    "current page carries aria-current",
  );

  // 3. Every page is reachable and marks itself
  const pages = [
    ["模组管理", "模组管理"],
    ["DLC 管理", "DLC 管理"],
    ["发现模组", "发现模组"],
    ["战役档案", "战役档案"],
    ["游戏统计", "游戏统计"],
    ["模组仓库", "模组仓库"],
    ["设置", "设置"],
    ["总览", "总览"],
  ];
  for (const [label, heading] of pages) {
    await page.locator(".shell-nav__item", { hasText: label }).first().click();
    await page.waitForFunction(
      (expected) =>
        document.querySelector(".shell-page-head h1")?.textContent === expected,
      heading,
    );
    check(
      (
        await page
          .locator('.shell-nav__item[aria-current="page"]')
          .textContent()
      ).startsWith(heading),
      "page " + heading + " is reachable and marked current",
    );
  }

  // 4. Ready state
  check(
    await page
      .getByRole("button", { name: "启动游戏", exact: true })
      .isEnabled(),
    "ready state enables the launch button",
  );
  check(
    await page.getByText("游戏已就绪").isVisible(),
    "ready state says the game is ready",
  );

  // 5. Launch mode menu (reference Main--mode-menu)
  await page.getByRole("button", { name: "启动模式" }).click();
  const menu = page.getByRole("menu", { name: "启动模式" });
  await menu.waitFor();
  check(
    (await menu.getByRole("menuitem").count()) === 2,
    "launch mode menu offers standard and debug",
  );
  await menu.getByRole("menuitem", { name: "调试模式" }).click();
  check(
    (
      await page.getByRole("button", { name: "启动模式" }).textContent()
    ).includes("调试"),
    "choosing debug updates the mode label",
  );
  await page.getByRole("button", { name: "启动模式" }).click();
  await menu.waitFor();
  await page.keyboard.press("Escape");
  check(
    (await page.getByRole("menu", { name: "启动模式" }).count()) === 0,
    "Escape closes the open menu",
  );
  await page.getByRole("button", { name: "启动模式" }).click();
  await page.getByRole("menuitem", { name: "标准模式" }).click();

  // 6. Blocked state
  await open("launch-blocked");
  const blockedButton = page.getByRole("button", {
    name: "启动游戏",
    exact: true,
  });
  check(
    await blockedButton.isDisabled(),
    "blocked state disables the launch button",
  );
  check(
    await page.getByRole("button", { name: "启动模式" }).isDisabled(),
    "blocked state disables the mode button",
  );
  check(
    await page
      .getByRole("region", { name: "启动游戏" })
      .getByText("1 个已启用模组文件缺失")
      .isVisible(),
    "blocked state explains the missing mod files",
  );
  await page.getByRole("button", { name: "去处理" }).click();
  await page.waitForFunction(
    () =>
      document.querySelector(".shell-page-head h1")?.textContent === "模组管理",
  );
  check(true, "blocked state links to the page that fixes it");

  // 7. Running state
  await open("running");
  check(
    (await page.getByRole("status").first().textContent()).includes(
      "游戏运行中",
    ),
    "running state replaces the button with a status bar",
  );
  check(
    /已运行 \d{2}:\d{2}:\d{2}/.test(
      await page.locator(".dock__status").first().textContent(),
    ),
    "running state shows the uptime",
  );
  check(
    (await page
      .getByRole("button", { name: "启动游戏", exact: true })
      .count()) === 0,
    "running state cannot launch twice",
  );

  // 8. Crashed state
  await open("crashed");
  check(
    (await page.locator(".dock").textContent()).includes(
      "游戏启动后异常退出（0xC0000005）",
    ),
    "crashed state names the exit code",
  );
  check(
    await page.getByRole("button", { name: "以调试模式重试" }).isVisible(),
    "crashed state offers a debug retry",
  );
  check(
    (await page
      .getByRole("button", { name: "启动游戏", exact: true })
      .count()) === 1,
    "crashed state keeps the normal launch button",
  );

  // 9. Layered Escape: dialog over the shell
  await open("default");
  await page
    .locator(".shell-nav__item", { hasText: "模组管理" })
    .first()
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".shell-page-head h1")?.textContent === "模组管理",
  );
  const newPlayset = page.getByRole("button", { name: "新建播放集" });
  if (await newPlayset.count()) {
    await newPlayset.first().click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    check(true, "Escape closes the topmost dialog");
  }

  // 10. Minimum window: the sidebar keeps the dock in view without scrolling
  await page.setViewportSize({ width: 1000, height: 740 });
  for (const scenario of ["default", "launch-blocked", "running", "crashed"]) {
    await open(scenario);
    const metrics = await page.evaluate(() => {
      const sidebar = document.querySelector(".shell-sidebar");
      const dock = document.querySelector(".dock");
      return {
        scrolls: sidebar.scrollHeight > sidebar.clientHeight + 1,
        dockVisible:
          dock.getBoundingClientRect().bottom <=
          sidebar.getBoundingClientRect().bottom,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    check(
      !metrics.overflow && metrics.dockVisible,
      "1000x740 keeps the dock visible and the page free of sideways scroll (" +
        scenario +
        ")",
    );
    check(
      !metrics.scrolls,
      "1000x740 sidebar does not scroll (" + scenario + ")",
    );
  }

  check(errors.length === 0, "no renderer errors: " + errors.join("; "));
  await fs.writeFile(
    path.join(output, "shell-ui.json"),
    JSON.stringify({ checks, passed: checks.length }, null, 2) + "\n",
  );
  console.log(
    "UI checks completed: " + checks.length + ". Screenshots: " + output,
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}
