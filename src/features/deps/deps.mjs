// Load-order references (roadmap-3 contract 6.4).
//
// 0.25.2 decided that a descriptor's `dependencies` only expresses load order and
// optional compatibility: it is not proof of a required prerequisite. So nothing here
// reports a missing prerequisite — the worst it produces is an order problem ("this mod
// must load after that one") and neutral notes about references that are outside the
// playset or switched off.

const CATEGORY_ORDER = [
  "total-conversion",
  "mechanics",
  "translation",
  "graphics",
  "music",
  "interface",
];

export const CATEGORY_RANK = Object.fromEntries(
  CATEGORY_ORDER.map((id, index) => [id, index]),
);

const normalise = (value) => String(value || "").trim().toLowerCase();

// A reference resolves when exactly one library mod matches it: by the descriptor's
// original name (display aliases do not participate) or, for an all-digit reference,
// by Steam ID. Multiple or zero matches count as unresolved.
export function resolveReferences(library) {
  const byName = new Map();
  const byRemote = new Map();
  for (const mod of library) {
    const name = normalise(mod.originalName || mod.name);
    if (name) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(mod);
    }
    const remoteId =
      mod.remoteId || (mod.id?.startsWith("workshop:") ? mod.id.slice(9) : "");
    if (remoteId) {
      if (!byRemote.has(remoteId)) byRemote.set(remoteId, []);
      byRemote.get(remoteId).push(mod);
    }
  }
  return {
    resolve(reference) {
      const text = String(reference || "").trim();
      if (!text) return null;
      const matches = /^[0-9]+$/.test(text)
        ? byRemote.get(text) || []
        : byName.get(normalise(text)) || [];
      return matches.length === 1 ? matches[0] : null;
    },
  };
}

// members are in load order (enabled and disabled, as the playset stores them).
export function analyzeDeps({ members, library, addedIds = [] }) {
  const inPlayset = new Map(members.map((mod) => [mod.id, mod]));
  const position = new Map(members.map((mod, index) => [mod.id, index]));
  const enabledIndex = new Map();
  members.forEach((mod, index) => {
    if (mod.enabled) enabledIndex.set(mod.id, enabledIndex.size);
  });
  const resolver = resolveReferences(library.length ? library : members);
  const orderProblems = [];
  const notes = [];
  const tags = new Map();

  const addTag = (id, tag) => {
    const list = tags.get(id) || [];
    list.push(tag);
    tags.set(id, list);
  };

  for (const mod of members) {
    if (!mod.enabled) continue;
    const resolved = [];
    const outside = [];
    const disabled = [];
    for (const reference of mod.dependencies || []) {
      const target = resolver.resolve(reference);
      if (!target) continue;
      const member = inPlayset.get(target.id);
      if (!member) {
        outside.push(target);
        continue;
      }
      if (!member.enabled) {
        disabled.push(member);
        continue;
      }
      resolved.push(member);
    }
    // The member has to load *after* every reference, so a reference that sits later
    // in the load order than the member is the problem.
    const late = resolved.filter(
      (target) => position.get(target.id) > position.get(mod.id),
    );
    if (late.length) {
      // One problem per (member, reference) pair; the fix moves the member behind the
      // last of its enabled references.
      const names = late.map((target) => target.name);
      addTag(mod.id, {
        kind: "order",
        label: names[0],
        tone: "warn",
      });
      for (const target of late) {
        orderProblems.push({
          memberId: mod.id,
          memberName: mod.name,
          referenceId: target.id,
          referenceName: target.name,
          fixTargetId: resolved[resolved.length - 1].id,
          fixTargetName: resolved[resolved.length - 1].name,
        });
      }
    } else if (resolved.length) {
      addTag(mod.id, {
        kind: "reference",
        label: resolved[0].name,
        count: resolved.length,
        tone: "neutral",
      });
    }
    for (const target of outside) {
      notes.push({
        kind: "outside",
        memberId: mod.id,
        memberName: mod.name,
        referenceId: target.id,
        referenceName: target.name,
        action: "add",
      });
    }
    for (const target of disabled) {
      notes.push({
        kind: "disabled",
        memberId: mod.id,
        memberName: mod.name,
        referenceId: target.id,
        referenceName: target.name,
        action: "enable",
      });
    }
  }

  const conversions = members.filter(
    (mod) => mod.enabled && mod.category === "total-conversion",
  );
  if (conversions.length > 1) {
    for (const mod of conversions) {
      addTag(mod.id, { kind: "conversion", tone: "warn" });
    }
  }

  // Merge references that resolve to several mods into one neutral note (spec 4.2).
  const mergedNotes = [];
  const grouped = new Map();
  for (const note of notes) {
    const list = grouped.get(note.memberId) || [];
    list.push(note);
    grouped.set(note.memberId, list);
  }
  for (const [memberId, list] of grouped) {
    if (list.length > 5) {
      const anywhere = list.filter((note) => note.kind === "disabled").length;
      mergedNotes.push({
        kind: "many",
        memberId,
        memberName: list[0].memberName,
        count: list.length,
        insideCount: anywhere,
      });
      continue;
    }
    mergedNotes.push(...list);
  }

  // Row tags: at most two, in the spec's priority order, and the reference tag only
  // when the caller asked for it (the dependency view is open).
  const rowTags = new Map();
  for (const mod of members) {
    const list = [];
    if (!mod.available) list.push({ kind: "missing", tone: "bad" });
    const own = tags.get(mod.id) || [];
    if (own.some((tag) => tag.kind === "order"))
      list.push(own.find((tag) => tag.kind === "order"));
    if (own.some((tag) => tag.kind === "conversion"))
      list.push({ kind: "conversion", tone: "warn" });
    if (mod.compatibility === "different")
      list.push({ kind: "compatibility", tone: "warn" });
    if (addedIds.includes(mod.id)) list.push({ kind: "added", tone: "neutral" });
    const reference = own.find((tag) => tag.kind === "reference");
    if (reference) list.push({ ...reference, detailOnly: true });
    rowTags.set(mod.id, list.slice(0, 2));
  }

  return {
    problems: {
      order: orderProblems,
      conversion: conversions.length > 1 ? conversions : null,
      count: orderProblems.length + (conversions.length > 1 ? 1 : 0),
    },
    notes: mergedNotes,
    tags: rowTags,
  };
}

export function categoryRank(category) {
  return Object.hasOwn(CATEGORY_RANK, category)
    ? CATEGORY_RANK[category]
    : CATEGORY_RANK.mechanics;
}
