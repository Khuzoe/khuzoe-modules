import { makeMatcher, normalize } from "./model.mjs";

// A single pair of observers serves every group of the active list.
// Small lists render directly in Handlebars and need neither observer nor cache.
const BATCH_SIZE = 4;
const MIN_HEIGHT = 57;
const INITIAL_ROWS = 2 * BATCH_SIZE;
const BUFFER = INITIAL_ROWS * MIN_HEIGHT;
const LOOKAHEAD = 5 * BATCH_SIZE * MIN_HEIGHT;
export const progressive = list => list.count > 18;

export class ItemList {
  #root;
  #pane;
  #groups;
  #render;
  #resize;
  #ahead;
  #urgent;
  #pending;
  #near;
  #idle = null;
  #cache;
  #visibleHeight = 0;

  constructor(root, pane, groups, render) {
    this.#root = root;
    this.#pane = pane;
    this.#render = render;
    this.#groups = Array.from(pane.querySelectorAll(".kcs-group"), (element, i) => {
      const {category, label, rows} = groups[i];
      const header = category != null ? element.querySelector(".kcs-category") : null;
      const entries = element.querySelector(".kcs-entries");
      return { element, header, entries, rows, category, label:header ? normalize(label) : "",
        counter:header?.querySelector("small"), batches:[], matches:null };
    });
    if (!render) return;
    this.#cache = new WeakMap();
    this.#pending = new Map();
    this.#near = new Set();
    this.#resize = new ResizeObserver(this.#measure);
    this.#resize.observe(root);
    this.#resize.observe(pane);
  }

  destroy() {
    if (!this.#render) return;
    this.#resize.disconnect();
    this.#reset();
    this.#pending.clear();
  }

  filter({query, filter, collapsed}, initial = false) {
    // Reset before changing row heights. Writing scrollTop after rebuilding
    // the placeholders forces a second synchronous layout on every keystroke.
    if (this.#render && !initial && this.#pane.scrollTop) this.#pane.scrollTop = 0;
    const matches = query || filter ? makeMatcher(query, filter) : null;
    let count = 0;
    for (const group of this.#groups) {
      const { rows, element, entries, header, category, label, counter } = group;
      const selected = matches ? rows.filter(r => matches(r.search, r.tags, label)) : rows;
      const size = selected.length;
      count += size;
      if (element.hidden !== !size) element.hidden = !size;
      if (header) {
        const open = !!matches || !collapsed?.has(category);
        if (entries.hidden === open) entries.hidden = !open;
        if (header.getAttribute("aria-expanded") !== String(open)) header.setAttribute("aria-expanded", String(open));
        if (counter.textContent !== String(size)) counter.textContent = size;
      }
      if (group.matches?.length === size && selected.every((row,i) => row === group.matches[i])) continue;
      group.matches = selected;
      if (this.#render) this.#prepare(group, selected);
      else if (!initial || matches) {
        let next = 0;
        for (let i=0; i<rows.length; i++) {
          const hide = rows[i] !== selected[next];
          if (!hide) next++;
          const child = entries.children[i];
          if (child.hidden !== hide) child.hidden = hide;
        }
      }
    }
    if (this.#render) this.#sync(initial);
    return count;
  }

  toggle(header, state) {
    const group = this.#groups.find(g => g.header === header);
    if (!group) return;
    const open = group.entries.hidden;
    group.entries.hidden = !open;
    header.setAttribute("aria-expanded", String(open));
    if (!state.query && !state.filter) {
      state.collapsed ??= new Set();
      if (open) state.collapsed.delete(group.category);
      else state.collapsed.add(group.category);
    }
    if (this.#render) this.#sync(false, true);
  }

  #prepare(group, rows) {
    const previous = group.batches;
    const batches = [];
    for (let start=0; start<rows.length; start+=BATCH_SIZE) {
      const element = previous[batches.length]?.element ?? this.#pane.ownerDocument.createElement("div");
      const batch = rows.slice(start, start + BATCH_SIZE);
      if (element.firstChild) element.replaceChildren();
      element.style.height = batch.length * MIN_HEIGHT + "px";
      batches.push({ element, rows:batch, start, size:rows.length });
    }
    group.batches = batches;
    if (!previous.length || !batches.length) group.entries.replaceChildren(...batches.map(b => b.element));
    else if (batches.length > previous.length) {
      group.entries.append(...batches.slice(previous.length).map(b => b.element));
    } else {
      for (let i=batches.length; i<previous.length; i++) previous[i].element.remove();
    }
  }

  #reset() {
    for (const observer of [this.#urgent, this.#ahead]) {
      observer?.disconnect();
      observer?.takeRecords();
    }
    this.#near.clear();
    if (this.#idle == null) return;
    const win = this.#pane.ownerDocument.defaultView;
    if (win.requestIdleCallback) win.cancelIdleCallback(this.#idle);
    else win.clearTimeout(this.#idle);
    this.#idle = null;
  }

  #sync(initial, toggled = false) {
    this.#reset();
    this.#pending.clear();
    // Open with one screen of rows. A restored scroll position or a large
    // scrollbar jump is handled directly by the visibility notification.
    let remaining = toggled ? 0 : Math.max(INITIAL_ROWS, Math.ceil(this.#visibleHeight / MIN_HEIGHT));
    for (const group of this.#groups) {
      if (group.entries.hidden) continue;
      for (const batch of group.batches) {
        if (!batch.loaded) {
          if (remaining > 0) this.#fill(batch, initial);
          else {
            this.#pending.set(batch.element, batch);
            this.#urgent?.observe(batch.element);
            this.#ahead?.observe(batch.element);
          }
        }
        remaining -= batch.rows.length;
      }
    }
  }

  #measure = () => {
    const pane = this.#pane;
    if (pane.hidden || !pane.isConnected) {
      this.#reset();
      this.#urgent = this.#ahead = null;
      return;
    }
    // A compact sheet scrolls as a whole. Wider layouts scroll just the pane.
    const win = pane.ownerDocument.defaultView;
    const root = win.getComputedStyle(pane).overflowY === "visible" ? this.#root : pane;
    this.#visibleHeight = root.clientHeight;
    if (this.#urgent?.root === root) return;
    this.#reset();
    // The outer margin schedules work in spare time. The inner margin takes
    // priority when the scrollbar jumps or the browser has no idle time.
    this.#urgent = new win.IntersectionObserver(this.#intersect, { root, rootMargin: BUFFER + "px 0px" });
    this.#ahead = new win.IntersectionObserver(this.#intersect, { root, rootMargin: LOOKAHEAD + "px 0px" });
    for (const element of this.#pending.keys()) {
      this.#urgent.observe(element);
      this.#ahead.observe(element);
    }
  };

  #intersect = (entries, observer) => {
    if (this.#pane.hidden || !this.#pane.isConnected) return;
    for (const {target, isIntersecting} of entries) {
      const batch = this.#pending.get(target);
      if (!batch) continue;
      if (observer === this.#urgent) {
        if (isIntersecting) this.#fill(batch, false);
      } else if (observer === this.#ahead) {
        if (isIntersecting) this.#near.add(batch);
        else this.#near.delete(batch);
      }
    }
    this.#schedule();
  };

  #schedule() {
    if (this.#idle != null || !this.#near.size) return;
    const win = this.#pane.ownerDocument.defaultView;
    this.#idle = win.requestIdleCallback ? win.requestIdleCallback(this.#warm) : win.setTimeout(this.#warm, 16);
  }

  #warm = deadline => {
    this.#idle = null;
    if (!this.#near.size || this.#pane.hidden || !this.#pane.isConnected) return;
    // At most one block per idle period. The inner observer always works,
    // including under load when the browser can't offer any time to spare.
    if (!deadline || deadline.timeRemaining() >= 2) this.#fill(this.#near.values().next().value, false);
    this.#schedule();
  };

  #fill(batch, initial) {
    const { rows, element, start, size } = batch;
    if (this.#pending.delete(element)) {
      this.#urgent.unobserve(element);
      this.#ahead.unobserve(element);
    }
    this.#near.delete(batch);
    const missing = rows.filter(row => !this.#cache.has(row));
    if (missing.length) {
      const nodes = this.#render(missing, initial);
      missing.forEach((row,i) => this.#cache.set(row,nodes[i]));
    }
    element.replaceChildren(...rows.map((row,i) => {
      const node = this.#cache.get(row);
      node.setAttribute("role","listitem");
      node.setAttribute("aria-posinset", start + i + 1);
      node.setAttribute("aria-setsize", size);
      return node;
    }));
    element.style.height = "";
    if (start) {
      element.style.contentVisibility = "auto";
      element.style.containIntrinsicBlockSize = "auto " + rows.length * MIN_HEIGHT + "px";
    }
    batch.loaded = true;
  }
}
