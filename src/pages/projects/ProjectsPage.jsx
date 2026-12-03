import React, { useEffect } from "react";
import { Plus } from "lucide-react";
import Dialog from "../../ui/Dialog.jsx";
import ModProjects from "../../ModProjects.jsx";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";

// 本地项目 (pages/other-pages.md 4). The structure is unchanged; creating a local mod
// lives here now instead of the mod library.
export default function ProjectsPage({ app }) {
  const { t } = useI18n();
  const {
    isBusy,
    perform,
    projectCreation,
    setAuthoring,
    setPageActions,
    setProjectCreation,
    setState,
    state,
  } = app;

  useEffect(() => {
    setPageActions(
      <button
        type="button"
        className="ui-btn ui-btn--sm ui-btn--gold-outline"
        disabled={isBusy}
        onClick={() => setAuthoring({ kind: "create" })}
      >
        <Plus aria-hidden="true" size={14} />
        {t("创建本地模组")}
      </button>,
    );
    return () => setPageActions(null);
  }, [isBusy, setPageActions, setAuthoring, t]);

  return (
    <ModProjects
      api={api}
      state={state}
      onState={setState}
      perform={perform}
      busy={isBusy}
      Dialog={Dialog}
      creationRequest={projectCreation}
      onCreationRequestHandled={() => setProjectCreation(null)}
    />
  );
}
