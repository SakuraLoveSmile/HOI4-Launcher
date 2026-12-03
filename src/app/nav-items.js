import {
  Activity,
  FileText,
  Folder,
  Layers3,
  LayoutGrid,
  Package,
  Search,
  Settings2,
} from "lucide-react";

// Navigation order and grouping (docs/ui-refactor/shell.md 2.1). The page ids are the
// same ones the app has always used; only the order, the grouping and the icons change.
export const navGroups = [
  [
    { id: "home", label: "总览", icon: LayoutGrid },
    { id: "mods", label: "模组管理", icon: Layers3, count: "mods" },
    { id: "dlc", label: "DLC 管理", icon: Package },
    { id: "discover", label: "发现模组", icon: Search },
  ],
  [
    { id: "campaigns", label: "战役档案", icon: FileText },
    { id: "performance", label: "游戏统计", icon: Activity },
    { id: "projects", label: "本地项目", icon: Folder },
  ],
  [{ id: "settings", label: "设置", icon: Settings2 }],
];

const nav = navGroups.flat();

export default nav;
