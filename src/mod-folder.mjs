// The folder-name rule the backend enforces when creating a local mod. The dialog
// only checked "not empty", so typing `my/mod`, `CON`, `mod.` or `my mod ` let the
// user press 创建模组 and then only saw "模组文件夹名称无效：请使用单个普通名称…" in
// a corner toast, with no indication of which rule they broke or which field.
// Checking the same rule while typing keeps the reason next to the field.
const RESERVED =
  /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$|CLOCK\$)(?:\.|$)/i;
const ILLEGAL = /[<>:"/\\|?*\0-\x1f\x7f]/;

// Returns a catalog key describing the first broken rule, or "" when valid.
export function folderProblem(value) {
  const text = String(value ?? "");
  if (!text) return "请填写文件夹名称。";
  if (text.length > 80) return "文件夹名称不能超过 80 个字符。";
  if (text !== text.trim()) return "文件夹名称不能以空格开头或结尾。";
  if (ILLEGAL.test(text))
    return '文件夹名称不能包含 \\ / : * ? " < > | 或控制字符。';
  // "." and ".." also end in a dot, so this covers them as well.
  if (/[. ]$/.test(text)) return "文件夹名称不能以点或空格结尾。";
  if (RESERVED.test(text))
    return "文件夹名称不能使用 Windows 保留名称（如 CON、NUL、COM1）。";
  return "";
}
