// Arrow-key movement for a card grid whose items each hold one control.
//
// The DLC page renders 42 cards, and every switch was its own Tab stop: reaching
// the last DLC took 43 presses. The mod lists already use a roving tab index, so
// the same rule applies here — one card is in the tab order, arrows walk the rest.
//
// The grid is 2 columns at 1320 px and 1 column at 1100 px, so vertical movement
// has to use the measured column count rather than a constant.
export function nextIndex(key, current, total, columns) {
  if (total <= 0) return -1;
  const width = Math.max(1, columns | 0 || 1);
  const index = Math.min(Math.max(0, current | 0), total - 1);
  switch (key) {
    case "ArrowRight":
      return Math.min(total - 1, index + 1);
    case "ArrowLeft":
      return Math.max(0, index - 1);
    case "ArrowDown":
      return Math.min(total - 1, index + width);
    case "ArrowUp":
      return Math.max(0, index - width);
    case "PageDown":
      return Math.min(total - 1, index + width * 3);
    case "PageUp":
      return Math.max(0, index - width * 3);
    case "Home":
      return 0;
    case "End":
      return total - 1;
    default:
      return -1;
  }
}

// Cards are laid out in DOM order, so the column count is how many of them share
// the first row's top edge.
export function columnsOf(elements) {
  if (!elements.length) return 1;
  const top = elements[0].getBoundingClientRect().top;
  let columns = 1;
  for (const element of elements.slice(1)) {
    if (Math.abs(element.getBoundingClientRect().top - top) > 2) break;
    columns += 1;
  }
  return columns;
}
