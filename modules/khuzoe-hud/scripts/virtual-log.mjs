import {archiveSlots, archived} from "./archive-slots.mjs";
// Foundry owns the document collection, chronological order and batch cursor.
// Keep one empty li per unloaded message for native insert/update/delete and
// paging. Never cache HTML, roll documents, listeners or a second message log.
const views = new WeakMap();
export function chatRow(app,id) {
  const view = views.get(app);
  const row = view?.rows.get(id);
  if (row?.isConnected && (row.parentElement === view.log || archived(row,view.log))) return row;
}

const batches = new WeakMap(), expanded = new WeakMap();
// These thresholds are soft: focus, selected text, recent controls, the
// visible window and linked messages always take precedence.
const high = 52, low = 34, overscan = "720px 0px";
const parked = "khhud-virtual-row";
const idOf = row => row.dataset.messageId;
const isSlot = row => row.classList.contains(parked);
const lock = ".deleting, .dsn-hide, [data-khhud-page-anchor], :focus-within, .context, [aria-busy=true]";

function sourceId(id) {
  const f = game.messages.get(id)?.flags;
  const k = f?.["khuzoe-automations"], h = f?.["khuzoe-hud"];
  return k?.actionOrigin || k?.combatReport?.source || h?.concentrationSource ||
    h?.reducedFrom || h?.sourceMessageId || f?.dnd5e?.originatingMessage;
}

export function windowChat(app, log, signal, series) {
  const render = app?.constructor?.renderMessage;
  if (typeof render !== "function" || !globalThis.IntersectionObserver) return;
  const scroll = log.parentElement, doc = log.ownerDocument, win = doc.defaultView;
  const rows = new Map(), mounted = new Set(), outside = new Set();
  const view = {log,rows};
  views.set(app,view);
  const links = new Map(), origin = new Map(), pending = new Set(), forced = new WeakSet();
  let frame = 0, restoring = false, hidden, reading;
  const live = () => !signal.aborted && log.isConnected && log.parentElement === scroll;
  // A grouped card can change height several times while its dice, header
  // and receipt rejoin. On short sidebars the browser otherwise anchors to
  // a different sibling at every batch. Keep the requested row in the same
  // screen position only while rehydrating, and yield to any user input.
  let anchor, correction = 0;
  function unpin() {
    if (!anchor) return;
    win.cancelAnimationFrame(correction);
    scroll.style.overflowAnchor = anchor.previous;
    anchor = null;
  }
  for (const event of ["wheel","pointerdown","touchstart","keydown"]) {
    scroll.addEventListener(event,unpin,{signal,passive:true,capture:true});
  }
  function stabilize() {
    if (!anchor || !live() || performance.now() > anchor.until) return unpin();
    const row = rows.get(anchor.id);
    if (!row || row.parentElement !== log || row.classList.contains("deleting")) return unpin();
    const box = row.getBoundingClientRect();
    const root = scroll.getBoundingClientRect();
    if (!box.height || !root.height || Math.abs(scroll.scrollTop - anchor.position) > 2) return unpin();
    const movement = box.top - root.top - anchor.offset;
    if (Math.abs(movement) > 1) {
      scroll.scrollTo({top:scroll.scrollTop + movement * scroll.offsetHeight / root.height,behavior:"instant"});
      anchor.position = scroll.scrollTop;
    }
    correction = win.requestAnimationFrame(stabilize);
  }
  function pinReadingPosition() {
    if (anchor) { anchor.until = performance.now() + 700; return; }
    if (!pending.size || scroll.hasAttribute("data-khhud-follow-bottom") ||
      scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 2) return;
    const root = scroll.getBoundingClientRect();
    const center = (root.top + root.bottom) / 2;
    let selected, distance = Infinity;
    for (const slot of pending) {
      if (slot.style.display === "none" || slot.parentElement !== log) continue;
      const box = slot.getBoundingClientRect();
      if (!box.height || box.bottom <= root.top || box.top >= root.bottom) continue;
      const gap = Math.max(box.top-center,center-box.bottom,0);
      if (gap < distance) {
        distance = gap;
        selected = {id:idOf(slot),offset:box.top-root.top,position:scroll.scrollTop,
          previous:scroll.style.overflowAnchor,until:performance.now()+900};
      }
      if (!gap) break;
    }
    if (!selected) return;
    anchor = selected;
    scroll.style.overflowAnchor = "none";
    correction = win.requestAnimationFrame(stabilize);
  }
  function schedule() {
    if (!frame && live() && (pending.size || mounted.size > high)) frame = win.requestAnimationFrame(flush);
  }

  // Group dependent rows, including zero-height rolls embedded in a card and
  // receipts. A new result for a parked action must wake the original as well.
  function family(row) {
    const group = new Set([row]);
    for (const member of group) {
      pages.unpack(member);
      const id = idOf(member);
      const parent = rows.get(origin.get(id));
      if (parent) group.add(parent);
      for (const child of links.get(id) ?? []) if (rows.has(child)) group.add(rows.get(child));
      const batch = batches.get(member);
      if (batch) for (const key of batch) if (rows.has(key)) group.add(rows.get(key));
    }
    return group;
  }
  function forget(row) {
    if (!row?.dataset?.messageId) return;
    viewport.unobserve(row);
    mounted.delete(row);
    outside.delete(row);
    pending.delete(row);
    const id = idOf(row);
    if (rows.get(id) !== row) return;
    rows.delete(id);
    const parent = origin.get(id), children = links.get(parent);
    children?.delete(id);
    if (children && !children.size) links.delete(parent);
    origin.delete(id);
  }
  function track(row) {
    if (row.parentElement !== log || !row.matches("li.message[data-message-id]")) return;
    const id = idOf(row), parent = sourceId(id);
    rows.set(id, row);
    if (parent && parent !== id) {
      origin.set(id, parent);
      if (!links.has(parent)) links.set(parent, new Set());
      links.get(parent).add(id);
    }
    if (!isSlot(row)) {
      mounted.add(row);
      const wake = key => {
        const slot = rows.get(key);
        if (slot && isSlot(slot)) { pages.unpack(slot); forced.add(slot); pending.add(slot); }
      };
      wake(parent);
      for (const key of links.get(id) ?? []) wake(key);
    }
    // A hidden slot has no layout box. Its visible sibling wakes the group.
    if (!isSlot(row) || row.style.display !== "none") viewport.observe(row);
  }

  const viewport = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (target.parentElement !== log || pages.intersect(target,isIntersecting)) continue;
      if (isIntersecting) {
        outside.delete(target);
        if (isSlot(target)) pending.add(target);
      } else {
        if (isSlot(target)) {
          if (!forced.has(target)) pending.delete(target);
        } else outside.add(target);
      }
    }
    schedule();
  }, {root:scroll, rootMargin:overscan});

  const pages = archiveSlots(log,viewport,signal,forget);
  const changes = new MutationObserver(records => {
    for (const record of records) for (const row of record.removedNodes) if (row.nodeType === 1 && !pages.removed(row)) forget(row);
    for (const record of records) for (const row of record.addedNodes) if (row.nodeType === 1) track(row);
    schedule();
  });
  changes.observe(log, {childList:true});
  for (const row of log.children) track(row);

  // A collapsed sidebar has no layout boxes. Only estimate unseen cards.
  // Keep the reader's existing window intact until the tab reopens. The
  // same grouped slot and scroll anchor are used for exact remeasurement.
  function measure(row, keys) {
    const style = hidden ? null : win.getComputedStyle(row);
    const slot = doc.createElement("li");
    slot.className = "message " + parked;
    slot.dataset.messageId = idOf(row);
    slot.setAttribute("aria-hidden", "true");
    if (style ? style.display === "none" : row.matches(
      "[hidden], .khhud-native-attached, .khhud-concentration-attached, .khhud-reduced-duplicate, [data-khhud-fold-member]:not([data-khhud-fold-inspect]), [data-khhud-obsolete-attack]")) {
      // Do not set .hidden. ChatLog copies it to live rows on native updates.
      slot.style.display = "none";
    } else {
      const px = key => Number.parseFloat(style[key]) || 0;
      const height = style ? px("height") + (style.boxSizing === "border-box" ? 0 :
        px("paddingTop") + px("paddingBottom") + px("borderTopWidth") + px("borderBottomWidth"))
        : Number(row.dataset.khhudResting) || (row.hasAttribute("data-khhud-folded") ? 58 :
          row.querySelector(".activation-card") ? 240 : 112);
      if (!height) return;
      slot.style.cssText = "box-sizing:border-box;pointer-events:none;padding:0;border:0;min-height:0;background:none;box-shadow:none;";
      slot.style.height = height + "px";
      slot.style.flex = "0 0 auto";
      if (style) slot.style.marginBlock = style.marginTop + " " + style.marginBottom;
      else slot.style.marginBlock = "3px";
    }
    const opened = Array.from(row.querySelectorAll('[data-action="expandRoll"],.dice-roll[role="button"],details'),
      el => el.matches(".expanded, [open]"));
    if (opened.some(Boolean)) expanded.set(slot, opened);
    batches.set(slot, keys);
    return slot;
  }
  function trim() {
    const candidates = hidden ? mounted : outside;
    if (mounted.size <= high || !candidates.size) return;
    const pinned = new Set(), seen = new Set(), scheduled = new Set(), swaps = [];
    // The latest controls, including hidden companion documents, remain live
    // even while reading history. Avoid a walk over the unloaded middle.
    for (let row = log.lastElementChild; row && pinned.size < 16; row = row.previousElementSibling) pinned.add(row);
    const selection = doc.getSelection?.();
    const busy = row => anchor?.id === idOf(row) || !candidates.has(row) || reading?.has(row) || pinned.has(row) || row.matches(lock)
      || game.messages.get(idOf(row))?._dice3danimating
      || (selection && !selection.isCollapsed && selection.containsNode(row, true));
    for (const row of candidates) {
      if (mounted.size - swaps.length <= low || swaps.length >= 32) break;
      if (seen.has(row) || !mounted.has(row)) continue;
      const group = family(row);
      // Folded followers have no intersection of their own. Retain a common
      // wake-up point. Long running series can split at an action boundary.
      const members = series(row) ?? series(rows.get(origin.get(idOf(row))));
      if (members?.length && (members.length <= 24 || row.matches("[data-khhud-folded], [data-khhud-fold-member]"))) {
        for (const member of members) if (!group.has(member) && mounted.has(member)) {
          for (const linked of family(member)) group.add(linked);
        }
      }
      const list = [...group];
      for (const el of list) seen.add(el);
      if (list.some(busy)) continue;
      // A receipt can be visited before its source's visual series.
      // Do not create two slots for the same live row in this frame.
      if (list.some(el => scheduled.has(el))) continue;
      const keys = list.map(idOf);
      // Empty rows remain linked to the visible card that will restore them.
      const slots = list.map(el => measure(el, keys));
      if (slots.some(slot => !slot) || slots.every(slot => slot.style.display === "none")) continue;
      list.forEach((el, i) => { scheduled.add(el); swaps.push([el, slots[i]]); });
    }
    // Complete every layout read before the first live DOM write.
    for (const [el, slot] of swaps) el.replaceWith(slot);
  }
  async function restore(slots) {
    restoring = true;
    try {
      const ready = [];
      for (const slot of slots) {
        const id = idOf(slot), message = game.messages.get(id);
        if (!live() || slot.parentElement !== log || !message?.visible || slot.classList.contains("deleting")) continue;
        if (slot.hasAttribute("data-khhud-page-anchor")) { pending.add(slot); continue; }
        const stamp = message._stats?.modifiedTime, readable = message.isContentVisible;
        try {
          const el = await render.call(app.constructor, message);
          if (!el || el.dataset.messageId !== id) continue;
          ready.push({slot, id, message, stamp, readable, el});
        } catch (error) {
          console.warn("Khuzoe HUD | Ripristino chat", id, error);
          slot.style.pointerEvents = "auto";
          slot.removeAttribute("aria-hidden");
          slot.textContent = game.i18n.lang === "it" ? "Riprova" : "Retry";
          slot.onclick = () => {
            slot.style.pointerEvents = "none";
            pending.add(slot);
            schedule();
          };
        }
      }
      if (!live()) return;
      for (const {slot, id, message, stamp, readable, el} of ready) {
        if (slot.parentElement !== log || slot.classList.contains("deleting") || !message.visible) continue;
        if (slot.matches(lock) || game.messages.get(id) !== message ||
            readable !== message.isContentVisible || stamp !== message._stats?.modifiedTime) {
          if (game.messages.get(id)?.visible) pending.add(slot);
          continue;
        }
        const opened = expanded.get(slot);
        if (opened) el.querySelectorAll('[data-action="expandRoll"],.dice-roll[role="button"],details').forEach((item, index) => {
          if (!opened[index]) return;
          if (item.tagName === "DETAILS") item.open = true;
          else {
            item.classList.add("expanded");
            if (item.hasAttribute("aria-expanded")) item.setAttribute("aria-expanded","true");
          }
        });
        slot.replaceWith(el);
      }
    } finally {
      restoring = false;
      schedule();
    }
  }
  function flush() {
    frame = 0;
    if (!live() || restoring) return;
    if (hidden === undefined) resize(scroll.clientHeight);
    if (hidden) { trim(); return; }
    if (!pending.size) { trim(); return; }
    const slots = new Set();
    if (pending.size) pinReadingPosition();
    const focus = anchor && rows.get(anchor.id);
    if (focus && pending.has(focus)) {
      pending.delete(focus);
      for (const el of family(focus)) if (isSlot(el)) {
        if (slots.size < 8) { slots.add(el); pending.delete(el); forced.delete(el); }
        else { forced.add(el); pending.add(el); }
      }
    }
    for (const slot of pending) {
      pending.delete(slot);
      if (slot.parentElement !== log || !isSlot(slot)) continue;
      if (slot.hasAttribute("data-khhud-page-anchor")) {
        pending.add(slot);
        break;
      }
      // Bound the amount of work even for a long series of the same actor.
      for (const el of family(slot)) if (isSlot(el)) {
        if (slots.size < 8) {
          pending.delete(el);
          forced.delete(el);
          slots.add(el);
        } else if (!slots.has(el)) {
          forced.add(el);
          pending.add(el);
        }
      }
      if (slots.size >= 6) break;
    }
    if (slots.size) void restore(slots);
    else if (pending.size) schedule();
    else trim();
  }
  function resize(height) {
    if (hidden === !height) return;
    reading = !height && hidden === false && !scroll.hasAttribute("data-khhud-follow-bottom")
      ? new WeakSet(mounted) : null;
    hidden = !height;
    if (hidden) unpin();
    schedule();
  }
  signal.addEventListener("abort", () => {
    unpin();
    if (views.get(app) === view) views.delete(app);
    viewport.disconnect();
    changes.disconnect();
    win.cancelAnimationFrame(frame);
    pending.clear();
  }, {once:true});
  // Reuse ChatHistory's ResizeObserver, including when a previously hidden
  // view opens without any new documents or intersection changes.
  return resize;
}
