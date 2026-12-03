import React, { useEffect, useRef } from "react";
import {
  Circle,
  CircleDot,
  Minus,
  Plus,
  RotateCw,
  Undo2,
  X,
} from "lucide-react";
import { useI18n } from "../i18n.jsx";
import { pushLayer } from "../app/shortcuts.js";
import "./changes.css";

// "Since the last launch" (mods-safety 3.2). Every row is a fact about what changed
// between the recorded launch and the playset in front of the user right now.
const GLYPH = {
  added: { Icon: Plus, tone: "ok" },
  removed: { Icon: Minus, tone: "bad" },
  moved: { Icon: RotateCw, tone: "warn" },
  disabled: { Icon: Circle, tone: "muted" },
  enabled: { Icon: CircleDot, tone: "ok" },
  updated: { Icon: RotateCw, tone: "secondary" },
  dlc: { Icon: CircleDot, tone: "secondary" },
  game: { Icon: CircleDot, tone: "secondary" },
  mode: { Icon: CircleDot, tone: "secondary" },
};

export default function ChangesOverlay({ changes, onClose, onRestore, busy }) {
  const { t } = useI18n();
  const closeRef = useRef(null);
  const rootRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    return pushLayer(onClose);
  }, [onClose]);

  useEffect(() => {
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) onClose();
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [onClose]);

  if (!changes?.baseline) return null;
  const baseline = changes.baseline;
  const started = baseline.startedAt
    ? new Date(baseline.startedAt).toLocaleString()
    : "";
  const exit =
    baseline.exit?.status === "running"
      ? t("仍在运行")
      : baseline.exit?.crashed
        ? t("异常退出（{0}）", { 0: baseline.exit.code ?? "?" })
        : t("正常退出");

  const line = (item) => {
    switch (item.kind) {
      case "added":
        return {
          title: t("新增 {0}", { 0: item.name }),
          detail: item.enabled ? "" : t("已加入，没有启用"),
        };
      case "removed":
        return {
          title: t("移除 {0}", { 0: item.name }),
          detail: item.previousPosition
            ? t("上次启动时排在第 {0} 位", { 0: item.previousPosition })
            : "",
        };
      case "moved":
        return {
          title: t("调整了 {0} 的顺序", { 0: item.name }),
          detail: item.before
            ? t("现在排在 {0} 之前", { 0: item.before })
            : t("现在排在最后"),
        };
      case "disabled":
        return {
          title: t("停用 {0}", { 0: item.name }),
          detail: t("上次启动时是启用的"),
        };
      case "enabled":
        return {
          title: t("启用 {0}", { 0: item.name }),
          detail: t("上次启动时是停用的"),
        };
      case "updated":
        return {
          title: t("{0} 有更新", { 0: item.name }),
          detail:
            item.source === "workshop"
              ? t("Steam 创意工坊推送，已经生效")
              : t("本地文件有改动"),
        };
      case "dlc":
        return {
          title: t("DLC 有变化"),
          detail: t("启用了 {0} 个、停用了 {1} 个", {
            0: item.enabledCount,
            1: item.disabledCount,
          }),
        };
      case "game":
        return {
          title: t("游戏版本 {0} → {1}", { 0: item.from, 1: item.to }),
          detail: t("游戏已更新"),
        };
      case "mode":
        return {
          title: t("启动模式改为{0}", {
            0: item.to === "debug" ? t("调试模式") : t("标准模式"),
          }),
          detail: "",
        };
      default:
        return { title: item.kind, detail: "" };
    }
  };

  return (
    <section
      id="launch-changes"
      className="changes"
      role="dialog"
      aria-labelledby="changes-title"
      ref={rootRef}
    >
      <header className="changes__head">
        <div>
          <h2 id="changes-title">{t("自上次启动以来")}</h2>
          <p className="changes__sub">
            {`${started} · ${baseline.playsetName} · ${exit}`}
          </p>
        </div>
        <button
          type="button"
          className="ui-btn ui-btn--icon-sm"
          aria-label={t("关闭")}
          onClick={onClose}
          ref={closeRef}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <ul className="changes__list">
        {changes.items.map((item, index) => {
          const { Icon, tone } = GLYPH[item.kind] || GLYPH.updated;
          const { title, detail } = line(item);
          return (
            <li className="changes__item" key={`${item.kind}-${index}`}>
              <Icon
                className={`changes__glyph changes__glyph--${tone}`}
                aria-hidden="true"
              />
              <div>
                <p className="changes__title">{title}</p>
                {detail ? <p className="changes__detail">{detail}</p> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <footer className="changes__foot">
        <p className="changes__note">
          {t("Steam 更新还原不了，想锁定版本请在战役档案冻结战役。")}
        </p>
        <button
          type="button"
          className="ui-btn ui-btn--sm"
          disabled={busy || !changes.restore}
          onClick={onRestore}
        >
          <Undo2 aria-hidden="true" />
          {t("还原播放集")}
        </button>
      </footer>
    </section>
  );
}
