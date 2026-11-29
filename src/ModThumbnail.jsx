import { useI18n, T } from "./i18n.jsx";
import React, { useEffect, useRef, useState } from "react";

// A state scan produces new mod objects. Share reads between the library and
// details for that scan, while allowing Refresh to pick up changed covers.
//
// The key cannot be the mod object alone: every playset switch re-scans and
// builds fresh objects, so an object-keyed cache missed all 372 covers and
// re-decoded the whole visible library each time (~10 MB of renderer heap per
// switch, measured over six rounds). Key by identity plus the cover the mod
// declares; a cover replaced on disk changes `picture`, which correctly misses.
const reads = new WeakMap();
const readsCache = new Map();
const waiting = [];
let active = 0;
function schedule(read) {
  return new Promise((resolve, reject) => {
    waiting.push({
      read,
      resolve,
      reject,
    });
    drain();
  });
}
function drain() {
  while (active < 2 && waiting.length) {
    const next = waiting.shift();
    active++;
    Promise.resolve()
      .then(next.read)
      .then(next.resolve, next.reject)
      .finally(() => {
        active--;
        drain();
      });
  }
}
async function displayImage(result, maxEdge) {
  if (
    !/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,/.test(
      result?.dataUrl || "",
    )
  )
    return null;
  const image = new Image();
  image.src = result.dataUrl;
  await image.decode();
  const scale = Math.min(
    1,
    maxEdge / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  // Keep a small display copy rather than retaining full cover files in the list.
  return canvas.toDataURL("image/webp", 0.84);
}
function thumbnail(api, mod, maxEdge) {
  let mods = reads.get(api);
  if (!mods) {
    mods = new Map();
    reads.set(api, mods);
    readsCache.set(api, mods);
  }
  // `picture` is the declared cover path; a mod whose cover changed on disk
  // reports a new one, and the entry is re-read. The edge is part of the key so
  // the 46 px list emblem and the full-width detail artwork keep separate copies.
  const key = `${mod.id}\u0000${mod.picture || ""}\u0000${maxEdge}`;
  if (!mods.has(key)) {
    // Bounded so a long session cannot grow the cache without limit.
    if (mods.size >= 1500) mods.delete(mods.keys().next().value);
    mods.set(
      key,
      schedule(async () =>
        displayImage(await api.getModThumbnail(mod.id), maxEdge),
      ).catch(() => null),
    );
  }
  return mods.get(key);
}

// An explicit 刷新资料 is the one action that must re-read covers: the file on
// disk can be replaced without the descriptor's `picture` path changing. A
// playset switch also produces fresh mod objects but changes nothing on disk, so
// it keeps the cache — re-decoding 372 covers per switch was the growth this
// cache exists to avoid.
export function invalidateThumbnails() {
  for (const mods of readsCache.values()) mods.clear();
  readsCache.clear();
}
export default function ModThumbnail({
  api,
  mod,
  className = "",
  fallback = null,
  eager = false,
  hideWhenEmpty = false,
  // Longest edge of the cached display copy. The list emblem renders at 46 px
  // (92 px at 2x); the detail artwork is 404 px wide. Keeping 512 px copies for
  // every row wasted ~2.9 MB of decode per 377 covers for images shown at 46 px.
  maxEdge = 512,
}) {
  const { t, message, locale } = useI18n();
  const ref = useRef(null);
  const [visible, setVisible] = useState(eager);
  const [image, setImage] = useState(null);
  useEffect(() => {
    if (visible || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer.disconnect();
      },
      {
        rootMargin: "160px",
      },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (
      !visible ||
      !mod.available ||
      !mod.picture ||
      typeof api.getModThumbnail !== "function"
    )
      return;
    let alive = true;
    thumbnail(api, mod, maxEdge).then((dataUrl) => {
      if (alive)
        setImage({
          mod,
          dataUrl,
        });
    });
    return () => {
      alive = false;
    };
  }, [api, mod, visible, maxEdge]);
  const source = image?.mod === mod ? image.dataUrl : null;
  if (hideWhenEmpty && !source) return null;
  return (
    <div
      ref={ref}
      className={`mod-thumbnail ${className}${source ? " has-thumbnail" : ""}`}
    >
      {source ? (
        <img
          src={source}
          alt={t("{0} 封面", {
            0: mod.name,
          })}
          decoding="async"
          loading={eager ? "eager" : "lazy"}
          draggable={false}
          onError={() =>
            setImage({
              mod,
              dataUrl: null,
            })
          }
        />
      ) : (
        fallback
      )}
    </div>
  );
}
