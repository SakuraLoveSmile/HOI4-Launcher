import { createPreviewApi } from "../preview.js";

// A browser preview has no preload bridge. Deciding here keeps the rest of the
// renderer unaware of which of the two is in front of it.
export const isPreview = !window.launcher;
export const api = window.launcher || createPreviewApi();
