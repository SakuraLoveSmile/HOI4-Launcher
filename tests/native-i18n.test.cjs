"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createNativeI18n } = require("../electron/native-i18n.cjs");

test("native labels default to Chinese and language instances remain independent", () => {
  const first = createNativeI18n();
  const second = createNativeI18n();
  assert.equal(first.t("关闭启动器"), "关闭启动器");
  first.setLanguage("en");
  assert.equal(first.t("关闭启动器"), "Close launcher");
  assert.equal(second.t("关闭启动器"), "关闭启动器");
  first.setLanguage("zh-hans");
  assert.equal(first.t("关闭启动器"), "关闭启动器");
});

test("native labels use exact keys and preserve unknown strings without template matching", () => {
  const i18n = createNativeI18n();
  i18n.setLanguage("en");
  for (const value of [
    "constructor",
    "__proto__",
    "toString",
    "未登记的标签",
    "已自定义名称",
    "甲，但乙",
    "C:\\设置\\关闭启动器.json",
  ])
    assert.equal(i18n.t(value), value);
  assert.equal(i18n.t("模组操作进行中"), "Mod operation in progress");
});

test("unknown languages fall back to English and missing legacy preferences use Chinese", () => {
  const i18n = createNativeI18n();
  i18n.setLanguage("unknown-locale");
  assert.equal(i18n.t("继续等待"), "Keep waiting");
  i18n.setLanguage(undefined);
  assert.equal(i18n.t("继续等待"), "继续等待");
});

test("native labels interpolate the placeholders the tray menu passes", () => {
  const i18n = createNativeI18n();
  assert.equal(
    i18n.t("● 游戏运行中 · {0}", { 0: "00:01:02" }),
    "● 游戏运行中 · 00:01:02",
  );
  assert.equal(
    i18n.t("{0} · {1}", { 0: "默认预设", 1: "标准模式" }),
    "默认预设 · 标准模式",
  );
  i18n.setLanguage("en");
  assert.match(i18n.t("● 游戏运行中 · {0}", { 0: "00:01:02" }), /00:01:02/);
  assert.doesNotMatch(i18n.t("● 游戏运行中 · {0}", { 0: "00:01:02" }), /\{0\}/);
  // A placeholder without a supplied value and text without any placeholder are
  // left exactly as they came in.
  assert.equal(i18n.t("{0} · {1}", { 0: "only" }), "only · {1}");
});
