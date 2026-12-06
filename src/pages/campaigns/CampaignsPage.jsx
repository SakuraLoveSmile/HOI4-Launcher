import Campaigns from "../../Campaigns.jsx";
import Dialog from "../../ui/Dialog.jsx";
import { api } from "../../app/env.js";
import "./campaigns.css";

export default function CampaignsPage({ app }) {
  const {
    busy,
    isBusy,
    launchPending,
    perform,
    setCampaignReview,
    setState,
    state,
    onPrepared,
  } = app;
  <Campaigns
    api={api}
    state={state}
    perform={perform}
    busy={isBusy || launchPending}
    Dialog={Dialog}
    onState={setState}
    onReview={setCampaignReview}
    onPrepared={onPrepared}
  />;
  return (
    <>
      <Campaigns
        key={app.pageParams?.campaignId || "campaigns"}
        api={api}
        state={state}
        perform={perform}
        busy={isBusy || launchPending}
        Dialog={Dialog}
        onState={setState}
        onReview={setCampaignReview}
        selectCampaignId={app.pageParams?.campaignId}
      />
    </>
  );
}
