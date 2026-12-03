import { DlcPanel } from "../../ParityPanels.jsx";
import "./dlc.css";

export default function DlcPage({ app }) {
  const { active, busy, isBusy, persist, state, setDlcDisabled } = app;
  <DlcPanel state={state} active={active} persist={persist} busy={isBusy} />;
  return (
    <>
      <DlcPanel
        state={state}
        active={active}
        persist={persist}
        busy={isBusy}
        onBulk={setDlcDisabled}
      />
    </>
  );
}
