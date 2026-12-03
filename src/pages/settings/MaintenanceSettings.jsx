import React from "react";
import Dialog from "../../ui/Dialog.jsx";
import LauncherUpdates from "../../LauncherUpdates.jsx";
import { MaintenancePanel } from "../../NewsMaintenancePanels.jsx";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";

// 设置 › 维护 (pages/settings.md 3.5): launcher updates plus maintenance and diagnostics.
export default function MaintenanceSettings({ app }) {
  const { t } = useI18n();
  const { isBusy, launchPending, perform, setState, state, storageState } = app;
  const busy =
    isBusy ||
    launchPending ||
    storageState?.busy ||
    storageState?.recoveryRequired;
  return (
    <>
      <section className="settings-card" aria-labelledby="settings-updates">
        <div className="settings-card__head">
          <h2 id="settings-updates">{t("启动器更新")}</h2>
        </div>
        <div className="settings-stack">
          <LauncherUpdates
            api={api}
            busy={busy}
            running={state.launchStatus?.running}
            Dialog={Dialog}
          />
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-diagnostics">
        <div className="settings-card__head">
          <h2 id="settings-diagnostics">{t("维护与诊断")}</h2>
        </div>
        <div className="settings-stack">
          <MaintenancePanel
            api={api}
            state={state}
            busy={isBusy}
            perform={perform}
            onState={setState}
            Dialog={Dialog}
          />
        </div>
      </section>
    </>
  );
}
