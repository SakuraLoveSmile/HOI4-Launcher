import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  ExternalLink,
  FlaskConical,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { api } from "../../app/env.js";
import { openPage } from "../../app/navigation.js";
import { deriveTriage, roundModIds } from "../../features/triage/triage.mjs";
import { pushUndo, recordWrite } from "../../app/undo.js";
import "./triage.css";

const minutes = (value) => Math.max(1, Math.round((value || 0) / 60000));

export default function TriagePage({ app }) {
  const { t, message } = useI18n();
  const { busy, perform, mods = [] } = app;
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [undoIds, setUndoIds] = useState(null);

  const byId = useMemo(
    () => new Map((mods || []).map((mod) => [mod.id, mod])),
    [mods],
  );
  const derived = useMemo(
    () => (session ? deriveTriage(session) : null),
    [session],
  );

  async function refresh() {
    try {
      const [next, status] = await Promise.all([
        api.getCrashTriage(),
        api.getLaunchStatus?.().catch(() => null),
      ]);
      setSession(next);
      setRunning(Boolean(status?.running));
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, []);

  const name = (id) => byId.get(id)?.name || "已移除的模组";
  const groupName = (group) => {
    const names = (group?.modIds || []).map(name);
    if (names.length <= 1) return names[0] || "";
    if (names.length === 2) return names[0] + " + " + names[1];
    return t("{0} + {1} 个模组", { 0: names[0], 1: names.length - 1 });
  };

  async function action(kind, task, { triageWrite = true } = {}) {
    return perform("triage-" + kind, async () => {
      const result = await task();
      // Every triage write invalidates the previous restart/end undo record. A
      // playset write made from this page (disable/enable) must not.
      if (triageWrite) recordWrite("triage");
      await refresh();
      return result;
    });
  }

  async function restart() {
    const result = await action("restart", () => api.restartCrashTriage());
    if (!result?.previous) return result;
    pushUndo({
      label: t("已从头开始排查"),
      scope: "triage",
      apply: async () => {
        await api.restoreCrashTriage(result.previous);
        recordWrite("triage");
        await refresh();
      },
    });
    return result;
  }

  async function endTriage() {
    const result = await action("end", () => api.endCrashTriage());
    if (!result) return null;
    if (result.previous)
      pushUndo({
        label: t("已结束崩溃排查"),
        scope: "triage",
        apply: async () => {
          await api.restoreCrashTriage(result.previous);
          recordWrite("triage");
          await refresh();
        },
      });
    openPage("mods");
    return result;
  }

  const answers = session?.history?.length || 0;
  const test = (session?.tests || []).find(
    (item) => item.round === derived?.round,
  );
  const answered = Boolean(test?.exit) && test.exit.status !== "running";
  const canAnswer =
    Boolean(session) && session.status === "running" && answered && !running;

  if (loading) return <p className="triage-note">{t("正在读取排查…")}</p>;

  if (!session)
    return (
      <div className="triage-page">
        <section className="deps-card triage-empty">
          <FlaskConical aria-hidden="true" size={28} />
          <h1>{t("找出导致崩溃的模组")}</h1>
          <p className="triage-note">
            {t(
              "从当前播放集的一半模组开始，每轮只启用一半，用几次启动就能把问题缩小到一组，再缩小到单个模组。不会改动原播放集。",
            )}
          </p>
          <button
            type="button"
            className="ui-btn ui-btn--gold"
            disabled={busy || Boolean(error)}
            onClick={() => action("start", () => api.startCrashTriage({}))}
          >
            {t("开始排查")}
          </button>
          {error ? <p className="triage-note">{message(error)}</p> : null}
        </section>
      </div>
    );

  const done = session.status !== "running";
  const result = session.result;
  const foundNames = result?.groupId
    ? groupName(
        (session.groups || []).find((item) => item.id === result.groupId),
      )
    : (session.pinnedModIds || []).map(name).join(" + ");
  const roundTest = derived?.round
    ? (session.tests || []).find((item) => item.round === derived.round)
    : null;
  const testExited =
    Boolean(roundTest?.exit) && roundTest.exit.status !== "running";
  const crashed =
    testExited && roundTest.exit.code !== 0 && roundTest.exit.code !== null;

  // Contract 10.6: disabling happens on the original playset through the normal
  // playset path, not through a triage endpoint. Members keep their position.
  async function disableFound() {
    const ids = result?.groupId
      ? session.groups.find((item) => item.id === result.groupId)?.modIds || []
      : session.pinnedModIds || [];
    const current = (app.state?.settings?.playsets || []).find(
      (item) => item.id === session.source.playsetId,
    );
    if (!current) return;
    const next = (current.modIds || []).filter((id) => !ids.includes(id));
    setUndoIds(current.modIds || []);
    await action(
      "disable",
      async () => {
        const state = await api.getState();
        await api.saveSettings({
          playsets: state.settings.playsets.map((item) =>
            item.id === current.id ? { ...item, modIds: next } : item,
          ),
        });
        recordWrite("playset:" + current.id);
        return true;
      },
      { triageWrite: false },
    );
    setDisabled(true);
  }

  const total = (derived?.round || 1) + (derived?.maxRemaining || 0);
  return (
    <div className="triage-page">
      <button
        type="button"
        className="triage-back"
        onClick={() => openPage("mods")}
      >
        <ArrowLeft aria-hidden="true" size={14} />
        {t("模组管理")}
      </button>
      <div className="triage-head">
        <div>
          <h1>{t("找出导致崩溃的模组")}</h1>
          <p className="triage-note">
            {session.source?.crash
              ? t("上次启动 {0} · {1} · 进入游戏 {2} 分钟后退出 · 退出码 {3}", {
                  0: new Date(session.createdAt).toLocaleString(),
                  1: session.source.playsetName,
                  2: minutes(session.source.crash.durationMs),
                  3: String(session.source.crash.code ?? "?"),
                })
              : t("排查「{0}」中启用的 {1} 个模组", {
                  0: session.source?.playsetName || "",
                  1: (session.groups || []).reduce(
                    (sum, group) => sum + group.modIds.length,
                    0,
                  ),
                })}
          </p>
        </div>
        {!done ? (
          <div className="triage-head__actions">
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={busy}
              onClick={restart}
            >
              {t("从头开始")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={busy}
              onClick={endTriage}
            >
              {t("结束排查")}
            </button>
          </div>
        ) : null}
      </div>

      <section className="triage-board" aria-label={t("嫌疑看板")}>
        <div className="triage-board__head">
          <h2>
            {done
              ? t("排查完成")
              : t("还有 {0} 组嫌疑", { 0: derived?.suspects?.length || 0 })}
          </h2>
          <p className="triage-note">
            {done
              ? t("共 {0} 轮", { 0: answers })
              : t("第 {0} 轮 · 最多还要 {1} 轮", {
                  0: derived?.round || 1,
                  1: derived?.maxRemaining || 0,
                })}
          </p>
          <ol className="triage-progress" aria-label={t("排查进度")}>
            {Array.from(
              { length: Math.max(1, Math.min(total, 12)) },
              (_, index) => {
                const round = index + 1;
                const state =
                  round < (derived?.round || 1)
                    ? "is-done"
                    : round === (derived?.round || 1) && !done
                      ? "is-current"
                      : "is-todo";
                return (
                  <li
                    key={round}
                    className={"triage-seg " + state}
                    title={
                      state === "is-current"
                        ? t("第 {0} 轮（进行中）", { 0: round })
                        : t("第 {0} 轮", { 0: round })
                    }
                  />
                );
              },
            )}
          </ol>
        </div>
        <ul className="triage-groups">
          {(session.groups || []).map((group) => {
            const isSuspect = (derived?.suspects || []).includes(group.id);
            const isTest = (derived?.test || []).includes(group.id);
            const eliminatedAt = derived?.eliminatedAt?.[group.id];
            const isFound = done && result?.groupId === group.id;
            const mode = isFound
              ? "found"
              : isTest
                ? "on"
                : eliminatedAt
                  ? "out"
                  : isSuspect
                    ? "off"
                    : "out";
            const label =
              mode === "found"
                ? t("问题模组")
                : mode === "on"
                  ? t("本轮启用")
                  : mode === "off"
                    ? t("本轮停用 · 仍有嫌疑")
                    : t("第 {0} 轮排除", { 0: eliminatedAt || answers });
            return (
              <li key={group.id} className={"triage-group is-" + mode}>
                <span
                  className="triage-group__name"
                  title={(group.modIds || []).map(name).join(" + ")}
                >
                  {groupName(group)}
                </span>
                <span className="triage-group__state">{label}</span>
              </li>
            );
          })}
        </ul>
        <p className="triage-note">
          {(session.groups || []).some((group) => group.modIds.length > 1)
            ? t(
                "声明了加载顺序参考的模组和它参考的模组绑在一起测试。每轮只启用一半嫌疑模组，{0} 个模组最多 {1} 轮就能找到单个问题模组。",
                {
                  0: (session.groups || []).reduce(
                    (sum, group) => sum + group.modIds.length,
                    0,
                  ),
                  1: Math.max(derived?.maxRemaining || 0, answers),
                },
              )
            : t(
                "每轮只启用一半嫌疑模组，{0} 个模组最多 {1} 轮就能找到单个问题模组。",
                {
                  0: (session.groups || []).reduce(
                    (sum, group) => sum + group.modIds.length,
                    0,
                  ),
                  1: Math.max(derived?.maxRemaining || 0, answers),
                },
              )}
        </p>
      </section>

      <div className="triage-columns">
        {done ? (
          <section
            className={
              "triage-card triage-result " +
              (result?.kind === "found" ? "is-found" : "is-missing")
            }
          >
            <div className="triage-result__title">
              <TriangleAlert aria-hidden="true" size={18} />
              <h2>
                {result?.kind === "found"
                  ? t("找到了：{0}", { 0: foundNames })
                  : t("没有找到单个问题模组")}
              </h2>
            </div>
            <p className="triage-note">
              {result?.kind === "found"
                ? (session.groups.find((item) => item.id === result.groupId)
                    ?.modIds.length || 0) > 1
                  ? t(
                      "只启用这一组时游戏也会崩溃。可以在这一组里继续排查，看问题出在 {0} 本身还是参考它的模组。",
                      {
                        0: foundNames,
                      },
                    )
                  : t(
                      "只启用它时游戏也会崩溃。先停用它，再到作者页面看看有没有已知问题。",
                    )
                : t(
                    "只启用 {0} 时游戏没有崩溃。问题可能要几个模组同时启用才会出现，也可能和模组无关。",
                    {
                      0: foundNames,
                    },
                  )}
            </p>
            <p className="triage-note">
              {t(
                "用了 {0} 轮。临时播放集「排查 · {1}」已删除，原播放集没有改动。",
                {
                  0: answers,
                  1: session.source?.playsetName || "",
                },
              )}
            </p>
            {disabled ? (
              <p className="triage-ok">
                <Check aria-hidden="true" size={14} />
                {t("已在「{0}」中停用 {1}，可以正常启动游戏了。", {
                  0: session.source?.playsetName || "",
                  1: foundNames,
                })}
                <button
                  type="button"
                  className="ui-btn ui-btn--link"
                  disabled={busy || !undoIds}
                  onClick={() =>
                    action(
                      "enable",
                      async () => {
                        const state = await api.getState();
                        await api.saveSettings({
                          playsets: state.settings.playsets.map((item) =>
                            item.id === session.source.playsetId
                              ? { ...item, modIds: undoIds }
                              : item,
                          ),
                        });
                        recordWrite("playset:" + session.source.playsetId);
                        setDisabled(false);
                        return true;
                      },
                      { triageWrite: false },
                    )
                  }
                >
                  <Undo2 aria-hidden="true" size={13} />
                  {t("撤销")}
                </button>
              </p>
            ) : (
              <div className="triage-actions">
                {result?.kind === "found" ? (
                  <button
                    type="button"
                    className="ui-btn ui-btn--gold"
                    disabled={busy}
                    onClick={disableFound}
                  >
                    {t("在「{0}」中停用它", {
                      0: session.source?.playsetName || "",
                    })}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    action("restart", () => api.restartCrashTriage())
                  }
                >
                  {t("重新排查")}
                </button>
                {result?.kind === "found" &&
                (session.groups.find((item) => item.id === result.groupId)
                  ?.modIds.length || 0) > 1 ? (
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    disabled={busy}
                    onClick={() =>
                      action("within", () =>
                        api.startCrashTriage({
                          withinGroup: {
                            triageId: session.id,
                            groupId: result.groupId,
                          },
                        }),
                      )
                    }
                  >
                    {t("在这一组里继续排查")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  onClick={() => openPage("mods")}
                >
                  {t("回到模组管理")}
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="triage-card">
            <h2 className="triage-round-title">
              {derived?.isConfirm
                ? t("第 {0} 轮 · 确认", { 0: derived.round })
                : derived?.isBaseRound
                  ? t("第 {0} 轮 · 只启用固定模组", { 0: derived.round })
                  : t("第 {0} 轮", { 0: derived.round })}
            </h2>
            <p className="triage-note">
              {derived?.isConfirm
                ? t(
                    "嫌疑只剩 {0}。这一轮只启用它，其余模组都停用，确认问题是不是出在它身上。",
                    {
                      0: groupName(
                        session.groups.find((item) =>
                          (derived.test || []).includes(item.id),
                        ),
                      ),
                    },
                  )
                : t(
                    "只启用下面 {0} 组（{1} 个模组），其余模组都停用。点左下角「启动测试」，进游戏后重复一遍会崩溃的操作。",
                    {
                      0: (derived?.test || []).length,
                      1: roundModIds(session, derived || {}).length,
                    },
                  )}
            </p>
            <h3>{t("这一轮启用")}</h3>
            <ul className="triage-pills">
              {(derived?.test || []).map((id) => {
                const group = session.groups.find((item) => item.id === id);
                return (
                  <li key={id} className="triage-pill is-on">
                    {groupName(group)}
                  </li>
                );
              })}
              {derived?.isBaseRound
                ? (session.pinnedModIds || []).map((id) => (
                    <li key={id} className="triage-pill is-on">
                      {name(id)}
                    </li>
                  ))
                : null}
            </ul>
            {(derived?.wait || []).length ? (
              <>
                <h3>{t("这一轮停用，仍有嫌疑")}</h3>
                <ul className="triage-pills">
                  {(derived.wait || []).map((id) => (
                    <li key={id} className="triage-pill">
                      {groupName(session.groups.find((item) => item.id === id))}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <div className="triage-question">
              <p className="triage-question__title">
                {t("测试完了，游戏还会崩溃吗？")}
              </p>
              <div className="triage-actions">
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy || !canAnswer}
                  onClick={() =>
                    action("answer", () =>
                      api.answerCrashTriage({
                        round: derived.round,
                        crashed: true,
                      }),
                    )
                  }
                >
                  <X aria-hidden="true" size={14} />
                  {t("还会崩")}
                </button>
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy || !canAnswer}
                  onClick={() =>
                    action("answer", () =>
                      api.answerCrashTriage({
                        round: derived.round,
                        crashed: false,
                      }),
                    )
                  }
                >
                  <Check aria-hidden="true" size={14} />
                  {t("没崩了")}
                </button>
              </div>
              <p className="triage-note">
                {running
                  ? t("游戏还在运行，退出游戏后再回答。")
                  : !testExited
                    ? t("先点左下角「启动测试」，测试完再回答。")
                    : t(
                        "这一轮的测试：{0}，运行了 {1} 分钟。答错了可以在右侧记录里退回上一轮。",
                        {
                          0: crashed
                            ? t("异常退出（{0}）", {
                                0: String(roundTest.exit.code ?? "?"),
                              })
                            : t("正常退出"),
                          1: minutes(
                            Date.parse(roundTest.exit.at || "") -
                              Date.parse(session.updatedAt || ""),
                          ),
                        },
                      )}
              </p>
            </div>
          </section>
        )}

        <aside
          className="triage-card triage-records"
          aria-label={t("排查记录")}
        >
          <div className="triage-records__head">
            <h2>{t("排查记录")}</h2>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={busy || !answers}
              onClick={() => action("back", () => api.stepBackCrashTriage())}
            >
              <Undo2 aria-hidden="true" size={13} />
              {t("退回上一轮")}
            </button>
          </div>
          {answers ? (
            <ol className="triage-records__list">
              {(derived?.records || []).map((item) => {
                const group = item.groupId
                  ? session.groups.find((entry) => entry.id === item.groupId)
                  : null;
                return (
                  <li key={item.round}>
                    <p className="triage-records__title">
                      {item.kind === "confirm"
                        ? t("第 {0} 轮 · 只启用 {1}", {
                            0: item.round,
                            1: groupName(group),
                          })
                        : item.kind === "base"
                          ? t("第 {0} 轮 · 只启用固定模组", { 0: item.round })
                          : t("第 {0} 轮 · 启用 {1} 组", {
                              0: item.round,
                              1: item.test.length,
                            })}
                      <span
                        className={
                          "pill " + (item.crashed ? "pill-bad" : "pill-ok")
                        }
                      >
                        {item.crashed ? t("还会崩") : t("没崩了")}
                      </span>
                    </p>
                    <p className="triage-note">
                      {item.kind === "confirm"
                        ? item.crashed
                          ? t("只启用它也会崩溃，确认是它")
                          : t("只启用它不会崩溃")
                        : item.crashed
                          ? t(
                              "问题在启用的这几组里，嫌疑从 {0} 组缩小到 {1} 组",
                              {
                                0: item.from,
                                1: item.to,
                              },
                            )
                          : t(
                              "问题在停用的那几组里，嫌疑从 {0} 组缩小到 {1} 组",
                              {
                                0: item.from,
                                1: item.to,
                              },
                            )}
                    </p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="triage-note">
              {t("还没有记录，答完第 1 轮后会显示在这里。")}
            </p>
          )}
          <p className="triage-note triage-records__foot">
            {t(
              "排查用的是临时播放集「排查 · {0}」，原播放集不会被改动，排查结束后自动删除。",
              {
                0: session.source?.playsetName || "",
              },
            )}
          </p>
        </aside>
      </div>
      {error ? <p className="triage-note">{message(error)}</p> : null}
    </div>
  );
}
