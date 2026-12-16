// Park contiguous runs of off-screen slots behind a single layout box.
// Keep every native message ID queryable. No text, rolls or actor data are
// cached here. Native replacement, insertion or deletion opens just that page.
const parked = "khhud-virtual-row", block = "khhud-archive-block";
const minRun = 20, maxRun = 64;
export const archived = (slot, log) => slot?.parentElement?.parentElement?.parentElement === log &&
  slot.parentElement.parentElement.classList.contains(block);

export function pageGeometry(slots, grid) {
  let first = 0, bottom = 0, height = 0;
  for (const slot of slots) {
    const s = slot.style;
    if (s.display === "none") continue;
    const h = parseFloat(s.height), top = parseFloat(s.marginBlockStart || s.marginTop) || 0;
    if (!(h > 0) || top < 0) return;
    if (!height) first = top;
    else height += grid ? top + bottom : Math.max(top, bottom);
    height += h;
    bottom = parseFloat(s.marginBlockEnd || s.marginBottom) || 0;
    if (bottom < 0) return;
  }
  if (height) return {height, first, bottom};
}

export function archiveSlots(log, viewport, signal, forget) {
  const doc = log.ownerDocument, win = doc.defaultView;
  const pages = new Map(), distant = new Set(), queue = new Set();
  let tick = 0;
  const valid = row => row?.parentElement === log && row.classList.contains(parked) &&
    (row.style.display === "none" || distant.has(row)) && !row.hasAttribute("data-khhud-page-anchor") &&
    !row.classList.contains("deleting") && row.style.pointerEvents !== "auto";

  function release(page, restore) {
    const entry = pages.get(page);
    if (!entry) return;
    pages.delete(page);
    entry.observer.disconnect();
    viewport.unobserve(page);
    // A native update may already have replaced one or more slots.
    for (const slot of entry.members) if (slot.parentElement !== entry.list || !restore) forget(slot);
    if (restore && page.parentElement === log) page.replaceWith(...entry.list.children);
  }
  function unpack(slot) {
    if (archived(slot,log)) release(slot.parentElement.parentElement,true);
  }
  function pack(slots) {
    const sizes = pageGeometry(slots, log.classList.contains("khhud-reordered-log"));
    if (!sizes) return;
    const page = doc.createElement("li"), list = doc.createElement("ol");
    page.className = block;
    page.setAttribute("aria-hidden","true");
    page.style.cssText = "display:block;box-sizing:border-box;pointer-events:none;padding:0;border:0;min-height:0;contain:strict;flex:0 0 auto";
    page.style.height = sizes.height + "px";
    page.style.marginBlock = sizes.first + "px " + sizes.bottom + "px";
    list.hidden = true;
    list.style.display = "none";
    const observer = new MutationObserver(() => release(page,page.parentElement === log));
    pages.set(page,{members:slots,list,observer});
    slots[0].before(page);
    list.append(...slots);
    page.append(list);
    observer.observe(list,{childList:true});
    viewport.observe(page);
  }
  function flush() {
    tick = 0;
    if (signal.aborted || !log.isConnected) return;
    // Keep the first native sibling and its neighbours for the paging cursor.
    const head = new Set();
    for (let r=log.firstElementChild; r && head.size<4; r=r.nextElementSibling) head.add(r);
    let remaining = 3;
    for (const row of queue) {
      queue.delete(row);
      if (!valid(row) || head.has(row)) continue;
      const run = [row];
      for (let r=row.previousElementSibling; run.length<maxRun && !head.has(r) && valid(r); r=r.previousElementSibling) run.unshift(r);
      for (let r=row.nextElementSibling; run.length<maxRun && valid(r); r=r.nextElementSibling) run.push(r);
      for (const slot of run) queue.delete(slot);
      if (run.length < minRun) continue;
      pack(run);
      if (!--remaining) break;
    }
    if (queue.size) tick = win.requestAnimationFrame(flush);
  }
  function intersect(row, inside) {
    if (pages.has(row)) {
      if (inside) release(row,true);
      return true;
    }
    if (!row.classList.contains(parked)) return false;
    if (inside) { distant.delete(row); queue.delete(row); }
    else {
      distant.add(row);
      if (log.childElementCount > 96) {
        queue.add(row);
        if (!tick) tick = win.requestAnimationFrame(flush);
      }
    }
    return false;
  }
  function removed(row) {
    if (pages.has(row)) release(row,false);
    distant.delete(row);
    queue.delete(row);
    if (!archived(row, log)) return false;
    viewport.unobserve(row);
    return true;
  }
  signal.addEventListener("abort", () => {
    if (tick) win.cancelAnimationFrame(tick);
    for (const page of pages.keys()) release(page,true);
    queue.clear(); distant.clear();
  },{once:true});
  return {intersect,unpack,removed};
}
