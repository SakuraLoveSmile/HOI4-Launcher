// The Paradox catalogue's search box is submit-based: typing only changes the box, and
// Enter / 搜索 sends the request. Measured in round 39, that creates a silent
// disagreement: after searching "kaiser", typing "rome" and then changing the SORT (or
// paging) issued a request for "kaiser" while the box showed "rome" — with no hint that
// the box was not applied. The user reads the box as "what I am looking at".
//
// Two rules fix it without turning typing into a request per key:
//   1. any action that re-queries (sort, page) also applies the box's text, so a request
//      never uses a query the user can no longer see;
//   2. while the box holds text that is not applied yet, the panel says so.
export function pendingQuery(query, submitted) {
  return typeof query === "string" && query.trim() !== submitted.trim();
}

// The request to issue for an action. `patch` carries the change the user made
// (sort or page); a changed query always resets to the first page.
export function nextRequest({ query, submitted, sort, page }, patch = {}) {
  const applied = pendingQuery(query, submitted) ? query.trim() : submitted;
  const nextPage = Object.hasOwn(patch, "page") ? patch.page : page;
  return {
    request: {
      query: applied,
      sort: Object.hasOwn(patch, "sort") ? patch.sort : sort,
      // A new query makes any remembered page meaningless.
      page: applied === submitted ? nextPage : 0,
    },
    // What the caller has to store so the box and the request agree again.
    submitted: applied,
  };
}
