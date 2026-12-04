import { api } from "../../app/env.js";
import { Map, Radio, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import ModThumbnail from "../../ModThumbnail.jsx";
import React from "react";

const ModEmblem = React.memo(function ModEmblem({ mod, index = 0 }) {
  const { t, message, locale } = useI18n();
  const Icon = /music|radio|音乐/i.test(mod.name + mod.tags.join(" "))
    ? Radio
    : /tool|button|界面|工具/i.test(mod.name + mod.tags.join(" "))
      ? SlidersHorizontal
      : Map;
  return (
    <ModThumbnail
      api={api}
      mod={mod}
      className={`mod-emblem emblem-${index % 4}`}
      // The emblem renders at 46 px (92 px at 2x DPI). Asking for a 512 px copy
      // and keeping it for every row cost roughly 1 MB of decoded bitmap per
      // mod; 128 px is still crisp at this size and an order of magnitude
      // smaller.
      maxEdge={128}
      fallback={<Icon size={23} strokeWidth={1.3} aria-hidden="true" />}
    />
  );
});

export default ModEmblem;
