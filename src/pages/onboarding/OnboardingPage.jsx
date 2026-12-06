import { useEffect, useState } from "react";
import { ArrowRight, Check, Globe, Info, X } from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { languages } from "../../i18n-runtime.mjs";
import { api } from "../../app/env.js";
import { openPage } from "../../app/navigation.js";
import { importAndBindOnboarding } from "../../onboarding-finish.mjs";
import Switch from "../../ui/Switch.jsx";
import "./onboarding.css";

// First-run wizard (docs/ui-refactor/features/onboarding.md). Three steps, one
// snapshot, and every write goes through the same APIs the rest of the app uses.

const STEPS = [
  ["game", "游戏", "目录和版本"],
  ["steam", "Steam", "创意工坊"],
  ["import", "导入", "官方启动器的播放集"],
];

const Row = ({ ok, name, path, hint, action }) => (
  <li className={"onboarding-check" + (ok ? " is-ok" : " is-bad")}>
    <span className="onboarding-check__icon">
      {ok ? (
        <Check aria-hidden="true" size={14} />
      ) : (
        <X aria-hidden="true" size={14} />
      )}
    </span>
    <span className="onboarding-check__text">
      <span className="onboarding-check__name">{name}</span>
      {path ? (
        <code className="onboarding-check__path" translate="no">
          {path}
        </code>
      ) : null}
      {hint ? <span className="onboarding-check__hint">{hint}</span> : null}
    </span>
    {action}
  </li>
);

export default function OnboardingPage({ app }) {
  const { t, language, setLanguage } = useI18n();
  const [snapshot, setSnapshot] = useState(null);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState({});
  const [chosenInstalls, setChosenInstalls] = useState({});
  const [bindSaves, setBindSaves] = useState(true);
  const preferences = app.settings?.launcherPreferences || {};

  const loadSnapshot = async () => {
    try {
      const value = await api.getOnboardingSnapshot?.();
      if (value) setSnapshot(value);
      return value;
    } catch {
      return null;
    }
  };
  useEffect(() => {
    let alive = true;
    api
      .getOnboardingSnapshot?.()
      .then((value) => alive && setSnapshot(value))
      .catch(() => alive && setSnapshot(null));
    return () => {
      alive = false;
    };
  }, []);

  const changeGameDirectory = async () => {
    await app.selectGameDirectory?.();
    await loadSnapshot();
  };
  const connectSteam = async () => {
    await app.connectSteam?.();
    await loadSnapshot();
  };
  const detectAgain = async () => {
    await app.refresh?.(true);
    await loadSnapshot();
  };

  if (!snapshot) return <div className="onboarding" />;

  const savePreferences = (patch) =>
    app.persist({
      launcherPreferences: { ...preferences, ...patch },
    });

  // Contract 15.3 / features/onboarding.md 3.4: skip and the fallback after a
  // failed import only write the completion marker.
  const completeOnly = async () => {
    setBusy(true);
    setError("");
    try {
      const saved = await savePreferences({ onboardingCompleted: true });
      if (!saved) {
        setError(t("无法保存引导完成状态，请重试。"));
        return;
      }
      openPage("home");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      const playsetIds = selectedPlaysets.map((playset) => playset.id);
      const result = await importAndBindOnboarding({
        api,
        playsetIds,
        saves: snapshot.recentSaves || [],
        bindSaves,
      });
      // Binding above already ran against the imported active playset; the state
      // update is only what the dashboard needs to show it.
      if (result.imported?.state) app.setState?.(result.imported.state);
      const saved = await savePreferences({ onboardingCompleted: true });
      if (!saved) {
        setError(t("无法保存引导完成状态，请重试。"));
        return;
      }
      openPage("home");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const skip = () => completeOnly();

  // Contract 15.2: add the detected second installation before moving on. The
  // service switches to the new instance; switch back so the official playsets and
  // recent saves of the current profile stay the basis of step 3.
  const nextStep = async () => {
    if (step !== 0) {
      setStep(step + 1);
      return;
    }
    const installs = (snapshot.otherInstalls || []).filter(
      (install) => chosenInstalls[install.directory] !== false,
    );
    if (!installs.length) {
      setStep(1);
      return;
    }
    setBusy(true);
    setError("");
    const previousInstanceId = app.settings?.activeGameInstanceId || "default";
    const added = [];
    try {
      let latest = null;
      for (const install of installs) {
        const result = await api.createGameInstance({
          name: install.version
            ? t("独立版本 {0}", { 0: install.version })
            : t("独立版本"),
          gameDirectory: install.directory,
        });
        if (result) {
          latest = result;
          added.push(install.directory);
        }
      }
      if (latest) {
        const restored =
          latest.settings?.activeGameInstanceId !== previousInstanceId
            ? await api.switchGameInstance(previousInstanceId)
            : latest;
        app.setState?.(restored || latest);
      }
      setStep(1);
    } catch (failure) {
      // Completed additions stay; take the successful ones off the retry path.
      if (added.length)
        setChosenInstalls((current) => ({
          ...current,
          ...Object.fromEntries(added.map((directory) => [directory, false])),
        }));
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const game = snapshot.game || {};
  const userData = snapshot.userData || {};
  const steam = snapshot.steam || {};
  const official = snapshot.official || { playsets: [] };
  const importedOfficialIds = new Set(
    (app.settings?.playsets || [])
      .map((playset) => playset.origin)
      .filter((origin) => typeof origin === "string" && origin.startsWith("paradox:"))
      .map((origin) => origin.slice("paradox:".length)),
  );
  const selectedPlaysets = official.playsets.filter(
    (playset) =>
      chosen[playset.id] !== false && !importedOfficialIds.has(playset.id),
  );
  const totalMods = selectedPlaysets.reduce(
    (sum, playset) => sum + (playset.importableCount ?? playset.modCount),
    0,
  );

  const body = () => {
    if (step === 0)
      return (
        <>
          <h2>{game.found ? t("找到游戏了") : t("没有找到游戏")}</h2>
          {game.found ? (
            <>
              <ul className="onboarding-checks">
                <Row
                  ok
                  name={t("游戏目录")}
                  path={game.directory}
                  hint={t("已检测到 · 版本 {0} · 来自 {1}", {
                    0: game.version || "—",
                    1:
                      game.source === "steam" ? t("Steam 库") : t("系统注册表"),
                  })}
                  action={
                    <button
                      type="button"
                      className="ui-btn ui-btn--sm"
                      disabled={busy}
                      onClick={changeGameDirectory}
                    >
                      {t("更改")}
                    </button>
                  }
                />
                <Row
                  ok
                  name={t("用户目录")}
                  path={userData.path}
                  hint={t("{0} 个存档 · {1} 个模组描述文件", {
                    0: userData.saveCount || 0,
                    1: userData.descriptorCount || 0,
                  })}
                />
              </ul>
              {snapshot.otherInstalls?.length ? (
                <ul className="onboarding-options">
                  {snapshot.otherInstalls.map((install) => (
                    <li key={install.directory}>
                      <label className="onboarding-option">
                        <input
                          type="checkbox"
                          checked={chosenInstalls[install.directory] !== false}
                          onChange={(event) =>
                            setChosenInstalls((current) => ({
                              ...current,
                              [install.directory]: event.target.checked,
                            }))
                          }
                        />
                        <span>
                          <span className="onboarding-option__name">
                            {t("同时添加另一个游戏版本")}
                          </span>
                          <span className="onboarding-option__hint">
                            {t(
                              "在 {0} 找到 {1} 独立安装，添加后可以在启动区切换版本。",
                              {
                                0: install.directory,
                                1: install.version || "—",
                              },
                            )}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <>
              <p className="onboarding-note">
                {t("选择包含 hoi4.exe 的钢铁雄心 IV 安装目录。")}
              </p>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={changeGameDirectory}
                >
                  {t("选择目录")}
                </button>
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={detectAgain}
                >
                  {t("重新检测")}
                </button>
              </div>
            </>
          )}
        </>
      );
    if (step === 1)
      return (
        <>
          <h2>{steam.connected ? t("Steam 已连接") : t("还没连接 Steam")}</h2>
          {steam.connected ? (
            <ul className="onboarding-checks">
              <Row
                ok
                name={t("Steam 正在运行")}
                hint={t(
                  "已登录 {0}，IRONCLAD 通过 Steam 客户端读取订阅和更新状态。",
                  {
                    0: steam.account || "—",
                  },
                )}
              />
              <Row
                ok
                name={t("创意工坊订阅 {0} 个模组", {
                  0: steam.subscribedCount || 0,
                })}
                hint={
                  steam.olderVersionCount
                    ? t(
                        "其中 {0} 个声明的游戏版本较旧，进入后会在模组管理里标出来。",
                        {
                          0: steam.olderVersionCount,
                        },
                      )
                    : t("进入后可以在模组管理里使用。")
                }
              />
            </ul>
          ) : (
            <>
              <p className="onboarding-note">
                {t(
                  "打开 Steam 客户端后点“连接 Steam”。不连接也能使用本地模组。",
                )}
              </p>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="ui-btn ui-btn--gold-outline"
                  disabled={busy}
                  onClick={connectSteam}
                >
                  {t("连接 Steam")}
                </button>
              </div>
            </>
          )}
          <div className="onboarding-switches">
            <div className="onboarding-switch">
              <div>
                <span className="onboarding-switch__name">
                  {t("启动游戏前检查创意工坊更新")}
                </span>
                <span className="onboarding-switch__hint">
                  {t("有更新没下载完时，启动区会提示等待。")}
                </span>
              </div>
              <Switch
                label={t("启动游戏前检查创意工坊更新")}
                checked={preferences.checkWorkshopBeforeLaunch !== false}
                disabled={busy}
                onChange={(checked) =>
                  savePreferences({ checkWorkshopBeforeLaunch: checked })
                }
              />
            </div>
            <div className="onboarding-switch">
              <div>
                <span className="onboarding-switch__name">
                  {t("新订阅的模组自动加入当前播放集")}
                </span>
                <span className="onboarding-switch__hint">
                  {t("关闭时只放进模组库，由你决定加到哪个播放集。")}
                </span>
              </div>
              <Switch
                label={t("新订阅的模组自动加入当前播放集")}
                checked={preferences.autoAddSubscribed === true}
                disabled={busy}
                onChange={(checked) =>
                  savePreferences({ autoAddSubscribed: checked })
                }
              />
            </div>
          </div>
          <p className="onboarding-info">
            <Info aria-hidden="true" size={14} />
            {t(
              "只支持 Steam 创意工坊的模组。Paradox Mods 平台的模组不会出现在 IRONCLAD 里。",
            )}
          </p>
        </>
      );
    return (
      <>
        <h2>
          {official.found ? t("导入播放集") : t("没有找到官方启动器的播放集")}
        </h2>
        {official.found ? (
          <>
            <p className="onboarding-note">
              {t("在官方启动器里找到 {0} 个播放集，选择要导入的：", {
                0: official.playsets.length,
              })}
            </p>
            <ul className="onboarding-options">
              {official.playsets.map((playset) => (
                <li key={playset.id}>
                  <label className="onboarding-option">
                    <input
                      type="checkbox"
                      checked={
                        !importedOfficialIds.has(playset.id) &&
                        chosen[playset.id] !== false
                      }
                      disabled={importedOfficialIds.has(playset.id)}
                      onChange={(event) =>
                        setChosen((current) => ({
                          ...current,
                          [playset.id]: event.target.checked,
                        }))
                      }
                    />
                    <span>
                      <span className="onboarding-option__name">
                        {playset.name}
                      </span>
                      <span className="onboarding-option__hint">
                        {playset.modCount
                          ? t("{0} 个模组 · 上次使用 {1}", {
                              0: playset.modCount,
                              1: playset.lastUsedAt || "—",
                            })
                          : t("不加载模组")}
                      </span>
                    </span>
                    {importedOfficialIds.has(playset.id) ? (
                      <span className="pill pill-dim">{t("已导入")}</span>
                    ) : playset.pdxCount ? (
                      <span className="pill pill-warn">
                        {t("{0} 个来自 Paradox Mods，会跳过", {
                          0: playset.pdxCount,
                        })}
                      </span>
                    ) : null}
                  </label>
                </li>
              ))}
            </ul>
            <p className="onboarding-note">
              {t(
                "将导入 {0} 个播放集，共 {1} 个模组。官方启动器的数据不会被改动。",
                {
                  0: selectedPlaysets.length,
                  1: totalMods,
                },
              )}
            </p>
          </>
        ) : (
          <p className="onboarding-note">
            {t("可以之后在模组管理的“导入 / 导出”里导入。")}
          </p>
        )}
        {snapshot.recentSaves.length ? (
          <label className="onboarding-option">
            <input
              type="checkbox"
              checked={bindSaves}
              onChange={(event) => setBindSaves(event.target.checked)}
            />
            <span>
              <span className="onboarding-option__name">
                {t("把最近的 {0} 个存档绑定到战役档案", {
                  0: snapshot.recentSaves.length,
                })}
              </span>
              <span className="onboarding-option__hint">
                {t("绑定后，战役档案能按存档当时的配置继续游戏。")}
              </span>
            </span>
          </label>
        ) : null}
      </>
    );
  };

  return (
    <div className="onboarding">
      <div className="onboarding__inner">
        <div className="onboarding__top">
          <span className="onboarding__brand">
            <span className="onboarding__mark">///</span>
            IRONCLAD
          </span>
          <label className="onboarding__language">
            <Globe aria-hidden="true" size={14} />
            <span>{t("界面语言")}</span>
            <select
              className="ui-select"
              aria-label={t("界面语言")}
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            >
              {languages.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  lang={item.locale}
                  translate="no"
                >
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="onboarding__title">
          <h1>{t("欢迎使用 IRONCLAD")}</h1>
          <p>{t("三步完成设置，能自动检测的都已经填好。")}</p>
        </div>
        <ol className="onboarding__steps" aria-label={t("设置步骤")}>
          {STEPS.map(([id, name, hint], index) => (
            <li key={id}>
              <button
                type="button"
                className={
                  "onboarding-step" +
                  (index < step
                    ? " is-done"
                    : index === step
                      ? " is-current"
                      : "")
                }
                aria-current={index === step ? "step" : undefined}
                disabled={index > step}
                onClick={() => index < step && setStep(index)}
              >
                <span className="onboarding-step__index">
                  {index < step ? "✓" : index + 1}
                </span>
                <span className="onboarding-step__text">
                  <span className="onboarding-step__name">{t(name)}</span>
                  <span className="onboarding-step__hint">{t(hint)}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <section className="onboarding-card">{body()}</section>
        {error ? <p className="onboarding-error">{error}</p> : null}
        <div className="onboarding__foot">
          <button
            type="button"
            className="onboarding-link"
            onClick={skip}
            disabled={busy}
          >
            {t("跳过，之后在设置里补")}
          </button>
          <div className="onboarding-actions">
            {step > 0 ? (
              <button
                type="button"
                className="ui-btn"
                disabled={busy}
                onClick={() => setStep(step - 1)}
              >
                {t("上一步")}
              </button>
            ) : null}
            {step === 2 && error ? (
              <button
                type="button"
                className="ui-btn"
                disabled={busy}
                onClick={completeOnly}
              >
                {t("仍然开始使用")}
              </button>
            ) : null}
            {step < 2 ? (
              <button
                type="button"
                className="ui-btn ui-btn--gold"
                disabled={busy || (step === 0 && !game.found)}
                onClick={nextStep}
              >
                {t("下一步")}
                <ArrowRight aria-hidden="true" size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="ui-btn ui-btn--gold"
                disabled={busy}
                onClick={finish}
              >
                {busy ? t("正在导入…") : t("开始使用")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
