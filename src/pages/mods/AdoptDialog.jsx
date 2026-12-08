import React, { useEffect, useMemo, useState } from "react";
import { FolderOpen } from "lucide-react";
import Button from "../../ui/Button.jsx";
import Dialog from "../../ui/Dialog.jsx";
import { useI18n } from "../../i18n.jsx";
import {
  adoptable,
  adoptIntoRepository,
  adoptionSummary,
} from "../../repository-actions.mjs";

// 模组管理 · 收入仓库 (docs/mod-repository.md 6.2): pick several mods and copy each
// into the mod repository as a project. Mods of the current playset come first,
// because those are the ones the playset switch applies to.
export default function AdoptDialog({ api, mods, modOrder, busy, perform, onState, onClose }) {
  const { t, message, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(() => new Set());
  const [repository, setRepository] = useState(null);
  useEffect(() => {
    let alive = true;
    api
      .getModRepository?.()
      .then((value) => alive && setRepository(value))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api]);

  const order = useMemo(() => new Map((modOrder || []).map((id, index) => [id, index])), [modOrder]);
  const candidates = useMemo(
    () =>
      (mods || [])
        .filter((mod) => adoptable(mod) && mod.source !== "pdx")
        .sort(
          (a, b) =>
            (order.has(a.id) ? order.get(a.id) : Infinity) -
              (order.has(b.id) ? order.get(b.id) : Infinity) ||
            a.name.localeCompare(b.name, locale),
        ),
    [mods, order, locale],
  );
  const text = query.trim().toLocaleLowerCase(locale);
  const visible = text
    ? candidates.filter((mod) =>
        `${mod.name} ${mod.remoteId || ""}`.toLocaleLowerCase(locale).includes(text),
      )
    : candidates;
  const toggle = (id) =>
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allVisible = visible.length > 0 && visible.every((mod) => chosen.has(mod.id));
  const toggleVisible = () =>
    setChosen((previous) => {
      const next = new Set(previous);
      for (const mod of visible) {
        if (allVisible) next.delete(mod.id);
        else next.add(mod.id);
      }
      return next;
    });
  const source = (mod) =>
    mod.origin === "library"
      ? t("下载库")
      : mod.source === "workshop"
        ? "Steam"
        : t("本地");

  async function chooseFolder() {
    const value = await perform("project-repository", () => api.chooseModRepository());
    if (value) setRepository(value);
  }
  async function submit(event) {
    event.preventDefault();
    const ids = candidates.filter((mod) => chosen.has(mod.id)).map((mod) => mod.id);
    const result = await perform(
      "project-adopt",
      () => adoptIntoRepository(api, ids),
      (value) => adoptionSummary(t, message, value),
    );
    if (!result) return;
    if (result.state) onState(result.state);
    onClose();
  }

  return (
    <Dialog title={t("收入模组仓库")} onClose={() => !busy && onClose()} busy={busy}>
      <form className="adopt-dialog" onSubmit={submit}>
        <p className="modal-description">
          {t(
            "选中的模组会各复制一份到模组仓库，之后可以随意修改，Steam 或下载库更新时不会覆盖。当前播放集会在原来的位置改用仓库版本。",
          )}
        </p>
        <div className="adopt-dialog__repository">
          <span>
            {repository?.root
              ? t("仓库位置：{0}", { 0: repository.root })
              : t("还没有选择仓库位置，收入时会先让你选择。")}
          </span>
          <Button variant="sm" icon={FolderOpen} disabled={busy} onClick={chooseFolder}>
            {repository?.root ? t("更改位置") : t("选择位置")}
          </Button>
        </div>
        <div className="adopt-dialog__tools">
          <input
            className="adopt-dialog__search"
            type="search"
            aria-label={t("搜索模组")}
            placeholder={t("搜索名称或 ID")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button
            variant="link"
            disabled={busy || visible.length === 0}
            onClick={toggleVisible}
          >
            {allVisible ? t("取消全选") : t("全选")}
          </Button>
        </div>
        <ul className="adopt-dialog__list" role="list">
          {visible.length === 0 ? (
            <li className="section-description">{t("没有可以收入仓库的模组。")}</li>
          ) : (
            visible.map((mod) => (
              <li key={mod.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.has(mod.id)}
                    onChange={() => toggle(mod.id)}
                  />
                  <span className="adopt-dialog__name">{mod.name}</span>
                  <span className="adopt-dialog__meta">
                    {source(mod)}
                    {order.has(mod.id) ? " · " + t("在当前播放集") : ""}
                  </span>
                </label>
              </li>
            ))
          )}
        </ul>
        <div className="modal-actions">
          <button type="button" className="button subtle" disabled={busy} onClick={onClose}>
            {t("取消")}
          </button>
          <button type="submit" className="button primary" disabled={busy || chosen.size === 0}>
            {t("收入 {0} 个模组", { 0: chosen.size })}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
