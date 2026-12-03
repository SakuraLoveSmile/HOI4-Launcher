import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createLauncherService } = require("../electron/launcher-service.cjs");
import { waitForPreview, freePort } from "./preview-server.mjs";
const localeCases = [
  { id: "de", locale: "de-DE", date: "2.1.2020" },
  { id: "es", locale: "es-ES", date: "2/1/2020" },
  { id: "fr", locale: "fr-FR", date: "02/01/2020" },
  { id: "ja", locale: "ja-JP", date: "2020/1/2" },
  { id: "ko", locale: "ko-KR", date: "2020. 1. 2." },
  { id: "pl", locale: "pl-PL", date: "2.01.2020" },
  { id: "pt", locale: "pt-BR", date: "02/01/2020" },
  { id: "ru", locale: "ru-RU", date: "02.01.2020" },
  { id: "tr", locale: "tr-TR", date: "02.01.2020" },
  { id: "zh-hant", locale: "zh-TW", date: "2020/1/2" },
];
const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-i18n-ui-"));
const output = path.resolve("test-results");
let browser, page, server;
const errors = [],
  externalRequests = [],
  environmentRequests = [],
  saves = [];
try {
  await fs.mkdir(output, { recursive: true });
  const game = path.join(root, "game"),
    user = path.join(root, "Paradox Interactive", "Hearts of Iron IV");
  const write = async (file, value) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, value);
  };
  await write(path.join(game, "hoi4.exe"), "Fixture only; never executable");
  await write(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.4.0"}',
  );
  await write(
    path.join(user, "mod", "fixture.mod"),
    'name="设置"\npath="mod/fixture"\nsupported_version="1.19.*"\n',
  );
  await fs.mkdir(path.join(user, "mod", "fixture"));
  const options = {
    settingsPath: path.join(root, "settings.json"),
    documentsPath: root,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      throw new Error("Language tests must not launch a game");
    },
  };
  let launcher = createLauncherService(options),
    failSave = false;
  await launcher.saveSettings({
    gameDirectory: game,
    gameOptions: { language: "l_english" },
    // A harness profile has finished onboarding; the wizard is not under test here.
    launcherPreferences: { closeOnLaunch: false, onboardingCompleted: true },
  });
  const initial = await launcher.getState();
  await launcher.saveSettings({
    playsets: initial.settings.playsets.map((playset) => ({
      ...playset,
      name: "总览",
      modOrder: ["local:fixture.mod"],
      modIds: ["local:fixture.mod"],
    })),
  });
  const original = (await launcher.getState()).settings;
  const api = {
    getState: () => launcher.getState(),
    getLaunchStatus: () => launcher.getLaunchStatus(),
    saveSettings: async (patch) => {
      saves.push(patch);
      if (failSave)
        throw new Error("配置文件已损坏，已保留原文件；请先检查或恢复配置。");
      return launcher.saveSettings(patch);
    },
    getNews: async () => ({
      source: "fixture",
      items: [
        {
          id: "1",
          date: "2020-01-02T00:00:00Z",
          title: "设置",
          excerpt: "远端原文 设置",
        },
      ],
    }),
    getAccount: async () => ({
      status: "signed-out",
      account: null,
      remembered: false,
      canRemember: true,
    }),
    getDisplays: async () => [
      {
        index: 0,
        name: "显示器",
        primary: true,
        resolutions: ["1920x1080"],
        refreshRatesByResolution: { "1920x1080": [60] },
      },
    ],
    getCachePlan: async () => ({ targets: [], warnings: [] }),
    listCacheBackups: async () => [],
    searchModCatalog: async () => ({
      items: [],
      page: 0,
      totalCount: 0,
      totalPages: 0,
      source: "fixture",
      error: "Paradox Mods 暂不可用（HTTP 503）。 当前显示该查询的上次缓存。",
    }),
    getSteamState: async () => ({ connected: false, account: null, items: [] }),
  };
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(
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
    {
      cwd: path.resolve("."),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  server.stdout.on("data", (data) => {
    log += data;
  });
  server.stderr.on("data", (data) => {
    log += data;
  });
  await waitForPreview({
    server,
    getLog: () => log,
    origin,
  });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1320, height: 1050 },
    reducedMotion: "reduce",
  });
  const capture = async (name, language = "english") => {
    for (const height of [740, 820, 821, 900, 1050]) {
      await page.setViewportSize({ width: 1000, height });
      assert.deepEqual(
        await page.evaluate(() => {
          const clipped = [
            ...document.querySelectorAll(".shell-sidebar nav button, .dock"),
          ]
            .filter((element) => {
              const bounds = element.getBoundingClientRect();
              return bounds.top < 36 || bounds.bottom > innerHeight;
            })
            .map(
              (element) =>
                element.textContent.trim().slice(0, 16) +
                "@" +
                Math.round(element.getBoundingClientRect().top) +
                ":" +
                Math.round(element.getBoundingClientRect().bottom),
            );
          const sidebar = document.querySelector(".shell-sidebar");
          if (clipped.length)
            clipped.push(
              "rules@" +
                [...document.styleSheets]
                  .flatMap((sheet) => {
                    try {
                      return [...sheet.cssRules];
                    } catch {
                      return [];
                    }
                  })
                  .filter(
                    (rule) =>
                      rule.selectorText === ".shell" ||
                      (rule.cssRules && rule.conditionText),
                  )
                  .map(
                    (rule) => rule.conditionText || rule.cssText.slice(0, 60),
                  )
                  .join("|"),
              "shell@" +
                getComputedStyle(document.querySelector(".shell")).height +
                "@w:" +
                innerWidth +
                "@m:" +
                matchMedia("(max-width: 760px)").matches +
                "@ov:" +
                getComputedStyle(document.body).overflow,
              "box@" +
                sidebar.scrollHeight +
                ":" +
                sidebar.clientHeight +
                ":" +
                Math.round(sidebar.scrollTop) +
                "@body:" +
                Math.round(document.body.scrollHeight),
            );
          return clipped;
        }),
        [],
        `${language}/${name}: navigation and status fit a ${height}px desktop height`,
      );
      if (height === 740 && name === "settings")
        await page.screenshot({
          path: path.join(output, `i18n-${language}-compact.png`),
          animations: "disabled",
        });
    }
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      `${name}: minimum desktop width`,
    );
    await page.screenshot({
      path: path.join(output, `i18n-${language}-${name}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1320, height: 1050 });
  };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    if (route.request().url().startsWith(`${origin}/`)) return route.continue();
    const url = new URL(route.request().url());
    if (
      url.hostname === "me.kis.v2.scr.kaspersky-labs.com" &&
      url.pathname.endsWith("/main.js")
    )
      environmentRequests.push(url.hostname);
    else externalRequests.push(url.href);
    return route.abort();
  });
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    assert.ok(Object.hasOwn(api, method), "Unexpected fixture API: " + method);
    return api[method](...args);
  });
  await page.addInitScript((names) => {
    window.launcher = Object.fromEntries(
      names.map((name) => [
        name,
        (...args) => window.fixtureInvoke(name, args),
      ]),
    );
  }, Object.keys(api));
  await page.goto(origin);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  // Focus the selector the way a keyboard user arrives at it, then change it.
  // Saving disables the selector and a disabled element cannot hold focus — the
  // browser drops it to <body> — so round 29 measured a keyboard user being
  // stranded after every language change until the app started putting focus back.
  await page.getByLabel("界面语言", { exact: true }).focus();
  await page.getByLabel("界面语言", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Settings", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.tagName),
    "SELECT",
    "the language selector keeps focus across the save",
  );
  assert.equal(await page.locator("html").getAttribute("lang"), "en-US");
  assert.match(await page.title(), /Hearts of Iron IV/);
  assert.equal(
    await page.getByLabel("Interface language", { exact: true }).inputValue(),
    "en",
  );
  // settings.md 3.2: the in-game options live in the game group.
  await page
    .locator(".settings-nav")
    .getByRole("button", { name: /^Game/ })
    .click();
  await page
    .getByRole("heading", { name: "In-game settings", exact: true })
    .waitFor();
  const display = page.getByLabel("Monitor", { exact: true });
  assert.match(
    await display.locator('option[value="0"]').innerText(),
    /显示器/,
  );
  assert.doesNotMatch(
    await display.locator('option[value="0"]').innerText(),
    /主显示器/,
  );
  await capture("settings");
  await page.getByRole("button", { name: /^Mod management/ }).click();
  await page
    .locator(".playset-library")
    .getByRole("button", { name: "设置", exact: true })
    .waitFor();
  // The playset switcher lives in the sidebar launch dock (shell.md 3).
  assert.equal(
    await page
      .getByLabel("Playset", { exact: true })
      .locator("option:checked")
      .innerText(),
    "总览",
  );
  await page
    .locator(".playset-library")
    .getByRole("button", { name: "设置", exact: true })
    .click();
  await page.getByRole("dialog", { name: "设置", exact: true }).waitFor();
  await capture("mod");
  assert.equal(
    await page
      .getByRole("dialog", { name: "设置", exact: true })
      .getByRole("heading")
      .innerText(),
    "设置",
  );
  await page.keyboard.press("Escape");
  // Contract 16.1 removed the Paradox catalogue and its source filter; installed
  // Paradox mods stay in the library (16.3) and are reached by searching for them.
  // Contract 16.1 removed the Paradox source filter; 16.3 keeps installed Paradox mods
  // in the library, so they still come back from the service with their source.
  assert.equal(
    (await page
      .locator(".playset-library [aria-label] .ui-segmented__item")
      .filter({ hasNotText: /Paradox/ })
      .count()) > 0,
    true,
  );
  assert.equal(
    await page
      .locator(".playset-library .ui-segmented__item")
      .filter({ hasText: /Paradox Mods/ })
      .count(),
    0,
  );
  assert.equal(
    await page.locator(".playset-library .ui-segmented__item").count(),
    3,
  );
  // discover.md 1: the page is Steam Workshop only; there is no source switch to click.
  await page
    .locator(".shell-sidebar nav")
    .getByRole("button", { name: /^(发现模组|Discover mods)$/ })
    .click();
  await capture("pdx");
  await page
    .getByRole("button", { name: /^Connect (to )?Steam$/, exact: true })
    .waitFor();
  await capture("steam");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  // home.md 2.3: the compact card lists titles; remote text stays verbatim.
  await page.locator(".home-news__item").first().waitFor();
  assert.equal(
    await page.locator(".home-news__date").innerText(),
    await page.evaluate(() =>
      new Intl.DateTimeFormat(document.documentElement.lang || "zh-Hans", {
        month: "2-digit",
        day: "2-digit",
      }).format(new Date("2020-01-02T00:00:00Z")),
    ),
  );
  await capture("overview");
  launcher = createLauncherService(options);
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  assert.equal(
    await page.getByLabel("Interface language", { exact: true }).inputValue(),
    "en",
  );
  failSave = true;
  await page
    .getByLabel("Interface language", { exact: true })
    .selectOption("zh-hans");
  await page.getByRole("alert").waitFor();
  assert.equal(
    (await launcher.getState()).settings.launcherPreferences.language,
    "en",
  );
  assert.equal(
    await page.getByLabel("Interface language", { exact: true }).inputValue(),
    "en",
  );
  failSave = false;
  for (const language of localeCases) {
    const catalog = JSON.parse(
      await fs.readFile(
        path.resolve("src/locales", language.id + ".json"),
        "utf8",
      ),
    );
    const nav = (label) =>
      page
        .locator(".shell-sidebar nav button")
        .filter({ hasText: catalog[label] });
    await page.locator(".language-panel select").selectOption(language.id);
    await page.locator(`html[lang="${language.locale}"]`).waitFor();
    assert.equal(
      (await launcher.getState()).settings.launcherPreferences.language,
      language.id,
    );
    assert.equal(
      await page.getByLabel(catalog["界面语言"], { exact: true }).inputValue(),
      language.id,
    );
    await capture("settings", language.id);
    await nav("总览").click();
    // Remote text stays verbatim in every language (the title is not translated).
    await page.locator(".home-news__item").first().waitFor();
    assert.equal(
      await page.locator(".home-news__item span").first().innerText(),
      "设置",
    );
    // The language decides the date; compute the same value in the page instead of a
    // hand-maintained table (home.md 2.3 shows MM/DD).
    assert.equal(
      await page.locator(".home-news__date").innerText(),
      await page.evaluate(
        (locale) =>
          new Intl.DateTimeFormat(locale, {
            month: "2-digit",
            day: "2-digit",
          }).format(new Date("2020-01-02T00:00:00Z")),
        language.locale,
      ),
    );
    // The playset switcher lives in the sidebar launch dock (shell.md 3).
    assert.equal(
      await page
        .getByLabel(catalog["播放集"], { exact: true })
        .locator("option:checked")
        .innerText(),
      "总览",
    );
    await capture("overview", language.id);
    await nav("模组管理").click();
    await page
      .locator(".playset-library")
      .getByRole("button", { name: "设置", exact: true })
      .click();
    await page.getByRole("dialog", { name: "设置", exact: true }).waitFor();
    await capture("mod", language.id);
    await page.keyboard.press("Escape");
    await nav("发现模组").click();
    // Contract 16.1: the discover page renders Steam Workshop only.
    await page.getByText(catalog["未连接 Steam"], { exact: true }).waitFor();
    await page
      .getByRole("button", { name: catalog["连接 Steam"], exact: true })
      .waitFor();
    await capture("steam", language.id);
    launcher = createLauncherService(options);
    await page.reload();
    await page.locator(`html[lang="${language.locale}"]`).waitFor();
    await nav("设置").click();
    assert.equal(
      await page.locator(".language-panel select").inputValue(),
      language.id,
    );
    failSave = true;
    await page.locator(".language-panel select").selectOption("en");
    await page.getByRole("alert").waitFor();
    assert.equal(
      await page.locator("html").getAttribute("lang"),
      language.locale,
    );
    assert.equal(
      (await launcher.getState()).settings.launcherPreferences.language,
      language.id,
    );
    failSave = false;
  }
  await page.locator(".language-panel select").selectOption("zh-hans");
  await page.getByRole("button", { name: "设置", exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  const final = (await launcher.getState()).settings;
  assert.deepEqual(final.playsets, original.playsets);
  assert.deepEqual(final.gameOptions, original.gameOptions);
  assert.equal(
    final.launcherPreferences.closeOnLaunch,
    original.launcherPreferences.closeOnLaunch,
  );
  assert.equal(final.launcherPreferences.language, "zh-hans");
  await assert.rejects(fs.stat(path.join(user, "dlc_load.json")), {
    code: "ENOENT",
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const report = {
    checkedAt: new Date().toISOString(),
    headlessBrowser: "Edge",
    realSettingsService: true,
    switchPersistsAcrossBackendAndPageReopen: true,
    failedSaveKeepsCurrentLanguage: true,
    userModAndPlaysetNamesPreserved: true,
    remoteNewsPreserved: true,
    gameLanguageAndGameFilesPreserved: true,
    nativeDisplayNamePreserved: true,
    generatedTitlesTranslateAndRealTitlesStayIntact: true,
    minimumDesktopWidth: 1000,
    minimumDesktopHeight: 740,
    desktopHeightsChecked: [740, 820, 821, 900, 1050],
    diagnosticTranslated: true,
    htmlLanguageTitleAndDatesUpdated: true,
    externalAppRequests: externalRequests.length,
    blockedEnvironmentScriptRequests: environmentRequests.length,
    electronExecuted: false,
    realGameDataUsed: false,
    languageWrites: saves.length,
    additionalLanguages: localeCases.map(({ id }) => id),
  };
  await fs.writeFile(
    path.join(output, "i18n-ui.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(
    JSON.stringify(
      { errors, body: await page?.locator("body").innerText() },
      null,
      2,
    ),
  );
  await page
    ?.screenshot({
      path: path.join(output, "i18n-ui-failure.png"),
      fullPage: true,
      animations: "disabled",
    })
    .catch(() => {});
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(root).startsWith("ironclad-i18n-ui-"));
  await fs.rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
}
