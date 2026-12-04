import React from "react";
import { ArrowRight, ListFilter, TriangleAlert, X } from "lucide-react";
import { useI18n } from "../../i18n.jsx";

// Dependency and load-order panel (mods-safety 4.2). Everything here follows 0.25.2:
// a declared reference is a load-order hint, never a required prerequisite, so the
// neutral cards describe the situation without adding to the problem count.
export default function DepsPanel({
  deps,
  members,
  versionMismatch,
  onClose,
  onMoveAfter,
  onAdd,
  onEnable,
  onDisable,
  onSuggest,
}) {
  const { t } = useI18n();
  const { problems, notes } = deps;
  const nameOf = (id) => members.find((mod) => mod.id === id)?.name || id;

  return (
    <aside className="deps-panel" aria-label={t("依赖与顺序")}>
      <div className="deps-panel__head">
        <h2>{t("依赖与顺序")}</h2>
        {problems.count ? (
          <span className="pill pill-warn">
            {t("{0} 个问题", { 0: problems.count })}
          </span>
        ) : (
          <span className="pill pill-ok">{t("没有问题")}</span>
        )}
        <button
          type="button"
          className="ui-btn ui-btn--link deps-panel__close"
          onClick={onClose}
        >
          {t("返回模组库")}
          <X aria-hidden="true" size={14} />
        </button>
      </div>
      {problems.count ? null : (
        <p className="deps-panel__note">{t("加载顺序没有问题。")}</p>
      )}

      <div className="deps-panel__cards">
        {problems.order.map((problem, index) => (
          <article className="deps-card deps-card--warn" key={`order-${index}`}>
            <div className="deps-card__head">
              <TriangleAlert aria-hidden="true" size={14} />
              <div>
                <p className="deps-card__title">
                  {t("{0} 排在了 {1} 前面", {
                    0: problem.memberName,
                    1: problem.referenceName,
                  })}
                </p>
                <p className="deps-card__detail">
                  {t("要排在 {0} 之后才会按作者声明的顺序加载。", {
                    0: problem.referenceName,
                  })}
                </p>
              </div>
            </div>
            <div className="deps-card__actions">
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                onClick={() =>
                  onMoveAfter(problem.memberId, problem.fixTargetId)
                }
              >
                {t("移到 {0} 之后", { 0: problem.fixTargetName })}
              </button>
            </div>
          </article>
        ))}

        {problems.conversion ? (
          <article className="deps-card deps-card--warn">
            <div className="deps-card__head">
              <TriangleAlert aria-hidden="true" size={14} />
              <div>
                <p className="deps-card__title">
                  {t("{0} 和 {1} 同时启用", {
                    0: problems.conversion[0].name,
                    1: problems.conversion[1].name,
                  })}
                </p>
                <p className="deps-card__detail">
                  {t("两个都标为全面转化，通常不能同时使用。")}
                </p>
              </div>
            </div>
            <div className="deps-card__actions">
              {problems.conversion.slice(0, 2).map((mod) => (
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  key={mod.id}
                  onClick={() => onDisable(mod.id)}
                >
                  {t("停用 {0}", { 0: mod.name })}
                </button>
              ))}
            </div>
          </article>
        ) : null}

        {notes.map((note, index) => (
          <article className="deps-card" key={`note-${index}`}>
            <div className="deps-card__head">
              <ArrowRight aria-hidden="true" size={14} />
              <div>
                <p className="deps-card__title">
                  {note.kind === "many"
                    ? t("{0} 声明了 {1} 个加载顺序参考，其中 {2} 个不在播放集里", {
                        0: note.memberName,
                        1: note.count,
                        2: note.insideCount,
                      })
                    : note.kind === "disabled"
                      ? t("{0} 声明的加载顺序参考 {1} 已停用", {
                          0: note.memberName,
                          1: note.referenceName,
                        })
                      : t("{0} 声明的加载顺序参考 {1} 不在播放集里", {
                          0: note.memberName,
                          1: note.referenceName,
                        })}
                </p>
                <p className="deps-card__detail">
                  {t(
                    "作者声明的参考不一定是必需前置，可能只是兼容说明；游戏里缺内容时再加入它。",
                  )}
                </p>
              </div>
            </div>
            {note.kind === "many" ? null : (
              <div className="deps-card__actions">
                {note.kind === "disabled" ? (
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    onClick={() => onEnable(note.referenceId)}
                  >
                    {t("启用 {0}", { 0: note.referenceName })}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    onClick={() => onAdd(note.referenceId, note.memberId)}
                  >
                    {t("加入 {0}", { 0: note.referenceName })}
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>

      <hr className="deps-panel__rule" />
      <section className="deps-panel__section">
        <h3>{t("建议顺序")}</h3>
        <p className="deps-panel__note">
          {t("按加载顺序参考和模组类别算出加载顺序。先看前后对比，确认后才会改动。")}
        </p>
        <button type="button" className="ui-btn ui-btn--sm" onClick={onSuggest}>
          <ListFilter aria-hidden="true" size={14} />
          {t("查看建议顺序")}
        </button>
      </section>

      {versionMismatch.length ? (
        <>
          <hr className="deps-panel__rule" />
          <section className="deps-panel__section">
            <h3>{t("游戏版本")}</h3>
            {versionMismatch.map((mod) => (
              <p className="deps-panel__note" key={mod.id}>
                {t("{0} 声明支持 {1}，游戏是 {2}。通常还能用，出问题时先停用它。", {
                  0: mod.name,
                  1: mod.supportedVersion || "?",
                  2: nameOf(mod.id) === mod.name ? "" : "",
                })}
              </p>
            ))}
          </section>
        </>
      ) : null}
    </aside>
  );
}
