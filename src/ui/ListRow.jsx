import React from "react";
import "./ui.css";

// One 44px list row (components.md 4), shared by the mod library, playset members,
// DLC list and campaign list. Slots keep the markup identical everywhere.
export default function ListRow({
  index,
  grip,
  icon: Icon,
  name,
  nameOff = false,
  onNameClick,
  nameTitle,
  meta,
  tags,
  actions,
  onActivate,
  problem = false,
}) {
  const nameNode =
    onNameClick && name ? (
      <button
        type="button"
        className="mod-name-button"
        onClick={onNameClick}
        title={nameTitle || name}
      >
        {name}
      </button>
    ) : (
      <span
        className={"ui-row__name" + (nameOff ? " ui-row__name--off" : "")}
        title={nameTitle || name}
        translate="no"
      >
        {name}
      </span>
    );
  return (
    <div
      className={"ui-row" + (problem ? " ui-row--problem" : "")}
      onDoubleClick={onActivate}
    >
      {grip ? <span className="ui-row__grip">{grip}</span> : null}
      {index !== undefined ? (
        <span className="ui-row__index">{index}</span>
      ) : null}
      {Icon ? (
        <span className="ui-row__icon">
          <Icon aria-hidden="true" />
        </span>
      ) : null}
      <span className="ui-row__spacer" />
      {name ? nameNode : null}
      {meta ? <span className="ui-row__meta">{meta}</span> : null}
      {tags}
      <span className="ui-row__spacer" />
      {actions}
    </div>
  );
}
