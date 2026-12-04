import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { pushLayer } from "../../app/shortcuts.js";
import { CATEGORY_LABELS } from "../../features/deps/labels.mjs";
import { suggestOrder } from "../../features/deps/suggest-order.mjs";

// Suggested order (mods-safety 4.3): a review drawer, because reordering a 400-mod
// playset is worth looking at before it happens. Nothing is written until 应用.
export default function SuggestOrderDrawer({
  members,
  references,
  onClose,
  onApply,
  busy,
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState("fix");
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    return pushLayer(onClose);
  }, [onClose]);

  const result = useMemo(
    () => suggestOrder({ members, references, mode }),
    [members, references, mode],
  );
  const currentPosition = useMemo(
    () => new Map(members.map((mod, index) => [mod.id, index])),
    [members],
  );
  const byId = useMemo(
    () => new Map(members.map((mod) => [mod.id, mod])),
    [members],
  );

  return (
    <div className="deps-drawer-backdrop" onMouseDown={onClose}>
      <section
        className="deps-drawer"
        role="dialog"
        aria-labelledby="suggest-order-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="deps-drawer__head">
          <div>
            <h2 id="suggest-order-title">{t("建议顺序")}</h2>
            <p className="deps-drawer__sub">
              {members.length ? t("{0} 个模组", { 0: members.length }) : ""}
            </p>
          </div>
          <button
            type="button"
            className="ui-btn ui-btn--icon-sm"
            aria-label={t("关闭建议顺序")}
            onClick={onClose}
            ref={closeRef}
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="deps-drawer__controls">
          <div
            className="ui-segmented"
            role="radiogroup"
            aria-label={t("整理方式")}
          >
            {[
              ["fix", t("只修正顺序")],
              ["sort", t("按类别整理")],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                role="radio"
                aria-checked={mode === value}
                className="ui-segmented__item"
                onClick={() => setMode(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="deps-drawer__note">
            {mode === "fix"
              ? t("只移动排在参考模组前面的模组，其余保持你自己排的顺序。")
              : t(
                  "按 全面转化 → 机制与工具 → 汉化 → 美术与音乐 → 界面 排列；同类之间保持原来的先后，参考的模组始终排在前面。",
                )}
          </p>
          <p className="deps-drawer__result">
            {result.moved
              ? t("{0} 个模组的位置会变化。应用后右下角可以撤销。", {
                  0: result.moved,
                })
              : t("现在的顺序已经符合建议。")}
          </p>
        </div>

        <div className="deps-drawer__table">
          <span>{t("位次")}</span>
          <span>{t("建议顺序")}</span>
          <span>{t("类别")}</span>
          <span className="deps-drawer__delta-head">{t("和现在相比")}</span>
        </div>
        <ol className="deps-drawer__list" aria-label={t("建议的加载顺序")}>
          {result.order.map((id, index) => {
            const mod = byId.get(id);
            const was = currentPosition.get(id) ?? index;
            const delta = was - index;
            const moved = delta !== 0;
            return (
              <li
                className={
                  "deps-drawer__row" + (moved ? " deps-drawer__row--moved" : "")
                }
                key={id}
              >
                <span className="deps-drawer__index">{index + 1}</span>
                <span
                  className={
                    "deps-drawer__name" + (mod?.enabled ? "" : " is-disabled")
                  }
                >
                  {mod?.name || id}
                </span>
                <span className="deps-drawer__category">
                  {t(CATEGORY_LABELS[mod?.category] || "机制与工具")}
                </span>
                <span className="deps-drawer__delta">
                  {moved ? (
                    <>
                      <span>{delta > 0 ? `↑ ${delta}` : `↓ ${-delta}`}</span>
                      <span className="deps-drawer__was">
                        {t("原第 {0} 位", { 0: was + 1 })}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </li>
            );
          })}
        </ol>

        <footer className="deps-drawer__foot">
          <button type="button" className="ui-btn" onClick={onClose}>
            {t("取消")}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--gold"
            disabled={busy || !result.moved}
            onClick={() => onApply(result.order)}
          >
            {t("应用建议顺序")}
          </button>
        </footer>
      </section>
    </div>
  );
}
