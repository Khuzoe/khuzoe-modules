import { windowChat } from "./virtual-log.mjs";
import {nativeCards,nativeReport,syncCompactTargets} from "./native-chat.mjs";
import { clearSeriesPresentation, rollGroups } from "./roll-groups.mjs";
import { concentrationRows } from "./concentration.mjs";
import { historyCards, readHistoryRows } from "./history-cards.mjs";
import { externalRowStyle } from "./roll-summary.mjs";

const observedLogs = new WeakSet();
const deleteMenus = new WeakMap();
const concealed = '[hidden], [aria-hidden="true"], [data-concealed], .secret:not(.revealed), .deleting';
const historySizeFromAttribute = CSS.supports("contain-intrinsic-block-size", "auto attr(data-khhud-resting px, 0px)");
const orderFromAttribute = CSS.supports("order", "attr(data-khhud-log-order type(<integer>), 0)");
let nextPanelId = 0;
let historyTrayRuleReady = false;

// D&D5e skips rendering old trays with :nth-last-child. Adding a message makes
// Chromium invalidate descendants throughout the log for that positional test.
// Keep the original declaration, specificity and cascade, using the same five
// siblings explicitly in managed logs. Popouts without a history keep the rule.
function prepareHistoryTrays(log) {
  if (!historyTrayRuleReady) {
    const source = ".message.dnd5e2:not(:nth-last-child(-n+5))";
    const trays = ":is(.card-tray, .effects-tray, .targets-tray)";
    const expected = (source + " " + trays).replace(/\s/g, "");
    function visit(sheet) {
      if (!sheet || (sheet.href && !new URL(sheet.href).pathname.endsWith("/systems/dnd5e/dnd5e.css"))) return false;
      let rules;
      try { rules = sheet.cssRules; } catch { return false; }
      for (const rule of rules) {
        if (!sheet.href && rule.styleSheet && visit(rule.styleSheet)) return true;
        if (rule.selectorText?.replace(/\s/g, "") !== expected) continue;
        rule.selectorText = rule.selectorText.replace(".message.dnd5e2", ".message.dnd5e2:where(:not(.khhud-history-log > *))")
          + ", :where(.khhud-history-log) > .message.dnd5e2:not([data-khhud-recent]) " + trays;
        return true;
      }
      return false;
    }
    historyTrayRuleReady = Array.from(document.styleSheets).some(visit);
  }
  if (!historyTrayRuleReady) return;
  log.classList.add("khhud-history-log");
  let recent = new Set();
  return added => {
    const next = new Set();
    for (let row = log.lastElementChild; row && next.size < 5; row = row.previousElementSibling) {
      next.add(row);
      if (!recent.has(row)) row.setAttribute("data-khhud-recent", "");
    }
    for (const row of recent) {
      if (!next.has(row) && (row.parentElement === log || !row.parentElement?.classList.contains("khhud-history-log"))) {
        row.removeAttribute("data-khhud-recent");
      }
    }
    for (const row of added) if (!next.has(row)) row.removeAttribute("data-khhud-recent");
    recent = next;
  };
}

// Foundry replaces an existing roll without scrolling. Keep the last pixel in
// view across replacements, dice reveals and image loads while the reader is there.
function followChatBottom(scroll, openAtBottom, signal) {
  const atEnd = (top, end) => top >= end - 1; // scrollTop can be fractional.
  let following = openAtBottom || atEnd(scroll.scrollTop, scroll.scrollHeight - scroll.clientHeight);
  let bottom, interactionUntil = -1;
  // Swapping the tail can clamp scrollTop without changing the final log
  // height. In that case there may be a scroll event but no resize at all.
  const win = scroll.ownerDocument?.defaultView;
  let followFrame = 0;
  function cancelFrame() {
    if (followFrame) win.cancelAnimationFrame(followFrame);
    followFrame = 0;
  }
  signal.addEventListener("abort", cancelFrame, {once:true});
  const noteInput = () => { cancelFrame(); interactionUntil = performance.now() + 600; };
  for (const event of ["pointerdown","pointerup","wheel","touchstart","touchmove","keydown"]) {
    scroll.addEventListener(event,noteInput,{signal,passive:true,capture:true});
  }
  scroll.toggleAttribute("data-khhud-follow-bottom", following);
  signal.addEventListener("abort", () => scroll.removeAttribute("data-khhud-follow-bottom"), { once: true });
  function sync(resized) {
    const height = scroll.clientHeight;
    if (!height) { bottom = undefined; return; }
    const end = Math.max(0, scroll.scrollHeight - height);
    const top = scroll.scrollTop;
    // The browser may deliver scroll and resize in either order. At the old
    // end (or clamped to a shorter log) the reader is still following.
    if (bottom !== undefined) {
      // Several replacements can shrink and regrow the log in the same
      // frame. A resize is not a request from the reader to leave the end.
      // After an input event respect a move up even if the resize callback
      // arrives first. The jump button can reach the old end before a resize.
      const wasClamped = following && (resized || end !== bottom || followFrame !== 0)
        && performance.now() > interactionUntil;
      const next = wasClamped || atEnd(top, Math.min(bottom, end));
      if (next !== following) {
        following = next;
        scroll.toggleAttribute("data-khhud-follow-bottom", following);
      }
    }
    if (resized) {
      bottom = end;
      if (following && !atEnd(top, end)) scroll.scrollTo({ top: end, behavior: "instant" });
    }
  }
  function checkBoundary() {
    if (bottom !== undefined && following !== atEnd(scroll.scrollTop, bottom)) sync(false);
  }
  function trackBoundary() {
    // Foundry already classifies the interior of the log on this event. Only
    // distinguish the final pixel when the reader leaves or approaches the end.
    if (!following && scroll.classList?.contains("scrolled")) return;
    checkBoundary();
  }
  scroll.addEventListener("scroll", trackBoundary, { signal, passive: true });
  // Also handle a host that updates its scroll classification after our listener.
  scroll.addEventListener("scrollend", trackBoundary, { signal, passive: true });
  const resize = () => sync(true);
  resize.tailChanged = () => {
    if (!win || followFrame || !following || performance.now() <= interactionUntil) return;
    followFrame = win.requestAnimationFrame(() => {
      followFrame = 0;
      if (!signal.aborted && following && performance.now() > interactionUntil) sync(true);
    });
  };
  return resize;
}

// Measure each departing card once in layout pixels. ResizeObserver preserves
// fractional heights and ignores Foundry's visual interface scale.
class ChatHistory extends HTMLElement {
  connectedCallback() {
    this.log = this.parentElement.querySelector(":scope > .chat-log");
    if (!this.log) return;
    this.events = new AbortController();
    const syncBottom = followChatBottom(this.parentElement, this.openAtBottom, this.events.signal);
    this.tailChanged = syncBottom.tailChanged;
    this.openAtBottom = false;
    // ResizeObserver is read-only. Committing content-visibility from the
    // observer itself can invalidate its parent in the same delivery cycle.
    const queued = this.measurements = new Map();
    const commit = () => {
      this.measureFrame = 0;
      for (const [target,height] of queued) {
        if (target.parentElement !== this.log || target.hasAttribute("data-khhud-resting")) continue;
        if (!historySizeFromAttribute) target.style.setProperty("--khhud-history-height", height + "px");
        target.setAttribute("data-khhud-resting", String(height));
      }
      queued.clear();
    };
    this.sizes = new ResizeObserver(entries => {
      let resized = false;
      for (const { target, borderBoxSize, contentBoxSize } of entries) {
        if (target === this.log) { resized = true; continue; }
        if (target === this.parentElement) {
          resized = true;
          this.resizeWindow?.(contentBoxSize[0]?.blockSize);
          const width = contentBoxSize[0]?.inlineSize;
          if (!width || width === this.width) continue;
          if (this.width !== undefined) {
            // Rewrap history once after a sidebar resize, rather than every drag frame.
            clearTimeout(this.resizeTimer);
            this.resizeTimer = setTimeout(() => {
              for (const card of this.log.querySelectorAll(":scope > [data-khhud-resting]")) {
                card.removeAttribute("data-khhud-resting");
                this.sizes.observe(card, { box: "border-box" });
              }
            }, 160);
          }
          this.width = width;
          continue;
        }
        const height = contentBoxSize[0]?.blockSize;
        if (target.parentElement !== this.log || !borderBoxSize[0]?.blockSize || height === undefined) continue;
        this.sizes.unobserve(target);
        queued.set(target,height);
        if (!this.measureFrame) this.measureFrame = requestAnimationFrame(commit);
      }
      if (resized) syncBottom();
    });
    this.viewport = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (target.parentElement !== this.log || !target.classList.contains("khhud-message")
          || target.classList.contains("khhud-native-attached")) continue;
        if (isIntersecting) {
          queued.delete(target);
          this.sizes.unobserve(target);
          target.removeAttribute("data-khhud-resting");
        } else if (!target.matches("[data-khhud-resting], [data-khhud-folded], [data-khhud-fold-member]")) {
          this.sizes.observe(target, { box: "border-box" });
        }
      }
    }, { root: this.parentElement, rootMargin: "1000px 0px" });
    this.sizes.observe(this.parentElement);
    this.sizes.observe(this.log);
    for (const card of this.log.children) this.track(card);
    if (this.virtualize) this.resizeWindow = windowChat(this.app, this.log, this.events.signal, this.series);
  }

  track(card) {
    if (card.matches(".chat-message:not(.khhud-native-attached, .khhud-reduced-duplicate)")) this.viewport?.observe(card);
  }

  untrack(card) {
    this.measurements?.delete(card);
    this.viewport?.unobserve(card);
    this.sizes?.unobserve(card);
    card.removeAttribute("data-khhud-resting");
    if (!historySizeFromAttribute) card.style.removeProperty("--khhud-history-height");
  }

  disconnectedCallback() {
    this.events?.abort();
    this.resizeWindow = null;
    clearTimeout(this.resizeTimer);
    if (this.measureFrame) cancelAnimationFrame(this.measureFrame);
    this.measureFrame = 0;
    this.measurements?.clear();
    this.viewport?.disconnect();
    this.sizes?.disconnect();
    this.viewport = null;
    this.sizes = null;
  }
}
export function registerChatHistory() {
  customElements.define("khhud-chat-history", ChatHistory);
}

function deleteMenu(row) {
  const menu = deleteMenus.get(row.parentElement);
  return menu?.row === row ? menu : undefined;
}

export function addCardDeleteOption(_app, entries) {
  const index = entries.findIndex(entry => entry.label === "SIDEBAR.Delete");
  if (index < 0) return;
  const native = entries[index];
  const canDeleteGroup = ids => ids.every(id => {
    const doc = game.messages.get(id);
    return doc?.isContentVisible && doc.visible !== false && doc.canUserModify(game.user, "delete");
  });
  const allowSingle = menu => !menu?.header || !canDeleteGroup(menu.ids);
  entries.splice(index, 1, {
    ...native,
    visible: row => {
      const menu = deleteMenu(row);
      return allowSingle(menu) && native.visible(menu?.child ?? row);
    },
    onClick: (event, row) => {
      const menu = deleteMenu(row);
      const target = menu?.child ?? row;
      if (allowSingle(menu) && target.isConnected && game.messages.has(target.dataset.messageId) && native.visible(target)) {
        return native.onClick(event, target);
      }
    }
  }, {
    label: "KHUZOE_HUD.DeleteGroup", icon: "fa-solid fa-layer-group", group: native.group,
    visible: row => {
      const ids = deleteMenu(row)?.ids;
      return !!ids && canDeleteGroup(ids);
    },
    onClick: (_event, row) => {
      const menu = deleteMenu(row);
      if (!row.isConnected || !menu?.ids || !canDeleteGroup(menu.ids)) return;
      // The log can regroup or rerender while the menu is open.
      const current = menu.collect();
      if (current.size === menu.ids.length && menu.ids.every(id => current.has(id))) {
        return CONFIG.ChatMessage.documentClass.deleteDocuments(menu.ids);
      }
    }
  });
}

function visibleEntry(element) {
  return element && !element.matches(concealed) && getComputedStyle(element).display !== "none";
}

function canGroupReceipt(doc, report = nativeReport(doc)) {
  if (report) return true;
  const midi = doc?.flags?.["midi-qol"];
  if (!doc?.isContentVisible || doc.visible === false || !Array.isArray(midi?.undoDamage)) return false;
  if (!game.user.isGM) return !!midi.playerDamageCard;
  return !midi.playerDamageCard && !!doc.whisper?.length && doc.whisper.every(id => game.users.get(id)?.isGM);
}

export function syncReceiptPalette(receipt, source) {
  const style = source?.style;
  const edge = style?.borderLeftColor || style?.getPropertyValue("--khhud-sender-color");
  const primary = style?.getPropertyValue("--khhud-element") || edge;
  const seriesFill = style?.getPropertyValue("--khhud-series-fill");
  const texture = seriesFill ? null : source?.querySelector(":scope > .khhud-banner-texture[data-khhud-foot], :scope > .message-content > .khhud-banner-texture[data-khhud-foot]");
  const lightInk = seriesFill ? source.hasAttribute("data-khhud-series-light") : texture?.hasAttribute("data-khhud-light-body");
  receipt.toggleAttribute("data-khhud-record-dark", !!lightInk);
  for (const [property, value] of [
    ["--khhud-record-tone", primary], ["--khhud-record-end", style?.getPropertyValue("--khhud-element-end")],
    ["--khhud-record-edge", edge], ["--khhud-record-fill", seriesFill || texture?.dataset.khhudFoot]
  ]) {
    const color = value || "";
    if (receipt.style.getPropertyValue(property) !== color) receipt.style.setProperty(property, color);
  }
}

function receiptToggle(header, expanded, gmOnly, onToggle) {
  const panel = header.parentElement.querySelector(":scope > .message-content");
  panel.id ||= `khhud-receipt-panel-${++nextPanelId}`;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "khhud-receipt-toggle";
  button.setAttribute("aria-controls", panel.id);
  button.setAttribute("aria-expanded", String(expanded));
  for (const [tag, cls, label] of [
    ["i", gmOnly ? "fa-solid fa-lock" : "fa-solid fa-heart-pulse"], ["span", "khhud-receipt-title", "HPRecord"],
    ["i", "fa-solid fa-chevron-down"]
  ]) {
    const part = document.createElement(tag);
    part.className = cls;
    if (label) part.textContent = game.i18n.localize(`KHUZOE_HUD.${label}`);
    else if (gmOnly && cls.includes("fa-lock")) {
      part.title = game.i18n.localize("KHUZOE_HUD.GMOnly");
      part.setAttribute("role", "img");
      part.setAttribute("aria-label", part.title);
    } else part.setAttribute("aria-hidden", "true");
    button.append(part);
  }
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    onToggle(open);
  });
  header.prepend(button);
}

// Keep individual ChatMessages in chronological DOM order for Foundry's paging,
// context menu and controls. Each viewer groups only their own type of receipt.
export function watchReceiptGroups(_app, root, _context, options) {
  const log = root.querySelector(".chat-scroll > .chat-log");
  if (!log || observedLogs.has(log)) return;
  observedLogs.add(log);
  const syncRecentTrays = prepareHistoryTrays(log);
  const history = document.createElement("khhud-chat-history");
  history.hidden = true;
  history.openAtBottom = !!options?.isFirstRender;
  const byId = new Map();
  const linkedRolls = new Map();
  const syncNative = nativeCards(byId, (row, joined) => {
    // A linked attack or damage roll already lives in the activation card.
    // Avoid measuring its hidden original until it becomes independent again.
    if (joined) history.untrack(row);
    else history.track(row);
    updateHistory(row);
  }, linkedRolls);
  const concentrationParents = new Map();
  const updateConcentration = concentrationRows(log, byId, concentrationParents);
  const groups = new Map();
  const origin = new WeakMap();
  const expanded = new Set();
  const attached = new Map();
  const cardMembers = new WeakMap();
  const seriesTails = new WeakMap();
  history.app = _app;
  history.virtualize = game.settings.get("khuzoe-hud", "virtualChat");
  history.series = row => row && cardMembers.get(seriesTails.get(row)?.head ?? row);
  // A reordered row borrows the chronological slot of another visible row.
  const rollSlots = new Map();
  const changedSlots = new Set();
  let shiftedRanks = false;
  const anchors = new Map();
  const ledgers = new Map();
  // A shared actor banner may cover several independent HP records.
  // Fold them together, but keep placement and undo scoped to the source.
  const updateHistory = historyCards(log, cardMembers, rollSlots, head => {
    const members = cardMembers.get(head);
    if (!members) return ledgers.get(head);
    const receipts = [];
    for (const row of members) {
      const owned = ledgers.get(row);
      if (owned) receipts.push(...owned);
    }
    return receipts;
  });
  const changedReceipts = new Set();
  const maskedRows = new WeakMap();
  const rollOrigins = new WeakMap();
  const hiddenRoll = `${concealed}, .secret-roll, .dsn-hide, [style*="display: none"], [style*="display:none"]`
    + (game.user.isGM ? "" : ", .gm-only");
  let repeatPanel;
  function syncRepeatPanel() {
    // Linked HP records and concentration saves belong to the action above.
    // Inspect only the end of this viewer's log, including after a replacement.
    let panel;
    for (let row = log.lastElementChild; row; row = row.previousElementSibling) {
      if (!row.matches(".chat-message") || attached.has(row) || concentrationParents.has(row)
        || row.matches(`${hiddenRoll}, .khhud-native-attached, .khhud-reduced-duplicate, [data-khhud-obsolete-attack]`)) continue;
      const doc = game.messages.get(row.dataset.messageId);
      if (doc?.visible === false) continue;
      if (doc?.isContentVisible) {
        const controls = row.querySelector(".chat-card .card-buttons[data-khhud-roll-controls]");
        const damage = controls?.querySelector(".midi-qol-damage-roll .dice-total");
        if (damage?.textContent.trim() && !damage.closest(hiddenRoll)) panel = controls;
      }
      break;
    }
    if (repeatPanel === panel) return;
    repeatPanel?.removeAttribute("data-khhud-repeat-controls");
    panel?.setAttribute("data-khhud-repeat-controls", "");
    repeatPanel = panel;
  }
  const hasReceipt = el => {
    const group = groups.get(el.dataset.messageId);
    if (group) for (const receipt of group.receipts) if (attached.get(receipt) === el) return true;
    return false;
  };
  const updateRolls = rollGroups(log, attached, (el, tail, slot, members, anchor) => {
    const previous = seriesTails.get(el);
    if (!anchor || members || previous !== anchor || cardMembers.has(el)) updateHistory(el);
    if (members) cardMembers.set(el, members);
    else cardMembers.delete(el);
    if ((rollSlots.get(el) ?? el) !== slot) {
      if (slot === el) rollSlots.delete(el);
      else rollSlots.set(el, slot);
      changedSlots.add(el);
    } else if (shiftedRanks) changedSlots.add(el);
    ledgers.get(el)?.at(-1)?.classList.toggle("khhud-joined-next", !!tail && tail !== el);
    if (previous === anchor) return;
    if (anchor) seriesTails.set(el, anchor);
    else seriesTails.delete(el);
  }, hasReceipt, undefined, moveCheckTail);

  function idsInCard(clicked) {
    const source = attached.get(clicked) ?? clicked;
    const head = seriesTails.get(source)?.head ?? source;
    if (head.parentElement !== log || head.hasAttribute("data-khhud-roll-follow")) return new Set();
    const rows = new Set(cardMembers.get(head) ?? [head]);
    for (const row of rows) {
      // Only include rolls that the HUD actually embedded in this card.
      for (const roll of linkedRolls.get(row.dataset.messageId) ?? []) {
        if (roll.classList.contains("khhud-native-attached")) rows.add(roll);
      }
      for (const receipt of groups.get(row.dataset.messageId)?.receipts ?? []) {
        if (attached.get(receipt) === row) rows.add(receipt);
      }
    }
    for (const [child, parent] of concentrationParents) if (rows.has(parent)) rows.add(child);
    return new Set([...rows].filter(el => el.parentElement === log).map(el => el.dataset.messageId));
  }

  // Foundry gives menu entries the message element, even when the click was
  // on its banner or on a concentration result embedded from another message.
  log.addEventListener("contextmenu", event => {
    deleteMenus.delete(log);
    const row = event.target.closest(".chat-message[data-message-id]");
    if (row?.parentElement !== log) return;
    const embedded = event.target.closest("[data-khhud-concentration-message]");
    if (embedded) {
      const child = byId.get(embedded.dataset.khhudConcentrationMessage);
      if (child && concentrationParents.get(child) === row) deleteMenus.set(log, { row, child });
      return;
    }
    if (row.matches(".khhud-concentration-attached, .khhud-native-attached, .khhud-virtual-row")) return;
    const ids = [...idsInCard(row)];
    if (ids.length < 2) return;
    // Keep individual Delete on the body, results and each HP record.
    // The shared header still acts on the whole group by default.
    const header = !row.matches("[data-khhud-roll-follow], .khhud-grouped-receipt") &&
      !!event.target.closest(".message-header, .khhud-roll-avatar, .khhud-history-toggle");
    deleteMenus.set(log, { row, ids, header, collect: () => idsInCard(row) });
  }, { capture: true });
  function refreshRolls(rows) {
    updateRolls(rows);
    if (changedReceipts.size || changedSlots.size) positionLedgers(new Set(), new Set());
    syncRepeatPanel();
  }
  // Attack, hit updates, damage and expiry can all touch a row in one frame.
  // Leave native buttons and visibility in place. Only regroup the final DOM.
  const targetChanges = new Set();
  let regroup = 0;
  function refreshTargets() {
    regroup = 0;
    const rows = [...targetChanges].filter(el => el.parentElement === log && el.isConnected);
    targetChanges.clear();
    if (rows.length) refreshRolls(rows);
  }
  log.addEventListener("khhud-roll-targets-changed", event => {
    const row = event.target.closest(".chat-message");
    if (row?.parentElement !== log) return;
    targetChanges.add(row);
    if (!regroup) regroup = log.ownerDocument.defaultView.requestAnimationFrame(refreshTargets);
  });
  log.addEventListener("khhud-roll-surface-changed", e => {
    const head = e.target.closest(".chat-message");
    if (head?.hasAttribute("data-khhud-roll-next") && !head.hasAttribute("data-khhud-roll-follow")) {
      // Loading artwork while scrolling changes the palette, never group membership.
      seriesTails.get(head)?.refreshSurface();
    }
    for (const receipt of groups.get(head?.dataset.messageId)?.receipts ?? []) {
      if (attached.get(receipt) === head) syncReceiptPalette(receipt, head);
    }
  });
  const ranks = new WeakMap();
  let first = 0;
  let last = 0;

  // In A B C A, keep B and C at their existing CSS order. Transfer their
  // ranks to the earlier slots, then assign fresh ranks only to A. The
  // grouper calls this only for an uninterrupted suffix of the physical log.
  function moveCheckTail(slots, index, count) {
    if (!log.classList.contains("khhud-reordered-log")) return;
    const cut = slots.length - count;
    for (let i = index; i < cut; i++) ranks.set(slots[i], ranks.get(slots[i + count]));
    for (let i = cut; i < slots.length; i++) ranks.set(slots[i], last += 2);
    shiftedRanks = true;
  }

  function writeOrder(el) {
    const source = anchors.get(el);
    const row = source ?? el;
    const rank = ranks.get(rollSlots.get(row) ?? row);
    if (rank === undefined) return;
    const value = String(source ? rank + 1 : rank);
    if (orderFromAttribute) {
      if (el.dataset.khhudLogOrder !== value) el.dataset.khhudLogOrder = value;
    } else if (el.style.getPropertyValue("--khhud-log-order") !== value) el.style.setProperty("--khhud-log-order", value);
  }

  function clearOrder(el) {
    if (orderFromAttribute) el.removeAttribute("data-khhud-log-order");
    else el.style.removeProperty("--khhud-log-order");
  }

  function setPositions(added, touched) {
    shiftedRanks = false;
    for (const el of changedSlots) touched.add(el);
    changedSlots.clear();
    const wasOrdered = log.classList.contains("khhud-reordered-log");
    if (!attached.size && !rollSlots.size) {
      if (wasOrdered) {
        log.classList.remove("khhud-reordered-log");
        for (const el of log.children) {
          clearOrder(el);
          ranks.delete(el);
        }
      }
      return;
    }
    if (!wasOrdered) {
      const separated = el => {
        const source = anchors.get(el);
        return source && el.previousElementSibling !== source && anchors.get(el.previousElementSibling) !== source;
      };
      const affectedPair = el => separated(el) || separated(el.nextElementSibling);
      if (!rollSlots.size && ![...touched].some(affectedPair) && ![...added].some(affectedPair)) return;
      log.classList.add("khhud-reordered-log");
    }
    if (wasOrdered) {
      // Appends and pages of older history touch only the new siblings.
      const tail = [];
      for (let el = log.lastElementChild; el && added.delete(el); el = el.previousElementSibling) tail.push(el);
      for (const el of tail.reverse()) { ranks.set(el, last += 2); touched.add(el); }
      const head = [];
      for (let el = log.firstElementChild; el && added.delete(el); el = el.nextElementSibling) head.push(el);
      for (const el of head.reverse()) { ranks.set(el, first -= 2); touched.add(el); }
    }
    // First pair, or a middle insertion without a previous position.
    if (!wasOrdered || added.size || last > 1_000_000_000 || first < -1_000_000_000) {
      first = last = 0;
      for (const el of log.children) { ranks.set(el, last); last += 2; }
      for (const el of log.children) writeOrder(el);
    } else {
      for (const el of touched) {
        writeOrder(el);
        for (const receipt of ledgers.get(el) ?? []) writeOrder(receipt);
      }
    }
  }

  function setOpen(receipts, open) {
    for (const receipt of receipts) {
      const id = receipt.dataset.messageId;
      if (open) expanded.add(id);
      else expanded.delete(id);
      receipt.querySelector(".khhud-receipt-toggle").setAttribute("aria-expanded", String(open));
      receipt.toggleAttribute("data-khhud-ledger-open", open);
    }
  }

  function clearLedger(receipt) {
    for (const attr of ["data-khhud-ledger-row", "data-khhud-ledger-follow", "data-khhud-ledger-open"]) receipt.removeAttribute(attr);
  }

  function positionLedgers(added, touched) {
    if (changedReceipts.size) {
      const affected = new Set();
      for (const receipt of changedReceipts) {
        // A receipt follows the action's visual slot, never the actor's last roll.
        const source = attached.get(receipt);
        const previous = anchors.get(receipt);
        if (previous === source) continue;
        touched.add(receipt);
        if (previous) {
          const members = ledgers.get(previous);
          members.splice(members.indexOf(receipt), 1);
          affected.add(previous);
          receipt.classList.remove("khhud-joined-next");
        }
        if (!source) { anchors.delete(receipt); clearLedger(receipt); continue; }
        anchors.set(receipt, source);
        if (!ledgers.has(source)) ledgers.set(source, []);
        ledgers.get(source).push(receipt);
        affected.add(source);
      }
      changedReceipts.clear();
      for (const source of affected) {
        updateHistory(source);
        const receipts = ledgers.get(source);
        source.classList.toggle("khhud-joined-next", !!receipts.length);
        if (!receipts.length) { ledgers.delete(source); continue; }
        receipts.sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        const panels = receipts.map(el => el.querySelector(":scope > .message-content"));
        const open = receipts.some(el => expanded.has(el.dataset.messageId));
        receipts.forEach((receipt, index) => {
          receipt.classList.toggle("khhud-joined-next", index < receipts.length - 1 || source.hasAttribute("data-khhud-roll-next"));
          const multi = receipts.length > 1;
          receipt.toggleAttribute("data-khhud-ledger-row", multi);
          receipt.toggleAttribute("data-khhud-ledger-follow", index > 0);
          const toggle = receipt.querySelector(".khhud-receipt-toggle");
          toggle.setAttribute("aria-controls", index ? panels[index].id : panels.map(p => p.id).join(" "));
          toggle.querySelector(".khhud-receipt-title").textContent = game.i18n.localize("KHUZOE_HUD.HPRecord") + (multi ? ` (${receipts.length})` : "");
        });
        setOpen(receipts, open);
      }
    }
    for (const row of touched) updateHistory(row);
    for (const row of changedSlots) if (!row.hasAttribute("data-khhud-roll-follow")) updateHistory(row);
    setPositions(added, touched);
  }

  function refresh(group, touched, visible) {
    const source = byId.get(group.id);
    const message = source && game.messages.get(group.id);
    const usable = message?.isContentVisible && message.visible !== false && !message.flags?.["midi-qol"]?.undoDamage && visible(source)
      && !source.querySelector(".chat-card > .card-header > .summary")?.closest(concealed);
    let report;
    for (const receipt of group.receipts) {
      const doc = game.messages.get(receipt.dataset.messageId);
      const header = receipt.querySelector(":scope > .message-header");
      const native = nativeReport(doc) ?? null;
      const link = usable && canGroupReceipt(doc, native) && visible(receipt) && header
        && receipt.querySelector(":scope > .message-content .khhud-results");
      const button = header?.querySelector(":scope > .khhud-receipt-toggle");
      receipt.classList.toggle("khhud-grouped-receipt", !!link);
      receipt.classList.toggle("khhud-gm-receipt", !!link && game.user.isGM);
      if (link) {
        if (native?.source === group.id) report = native;
        syncReceiptPalette(receipt, source);
        if (!button) receiptToggle(header, expanded.has(doc.id), game.user.isGM, open => {
          setOpen(ledgers.get(anchors.get(receipt)) ?? [receipt], open);
        });
        if (attached.get(receipt) !== source) { attached.set(receipt, source); touched.add(receipt); changedReceipts.add(receipt); }
      } else {
        button?.remove();
        const previous = attached.get(receipt);
        if (attached.delete(receipt)) {
          touched.add(previous);
          changedReceipts.add(receipt);
          syncReceiptPalette(receipt);
          if (!game.user.isGM) receipt.dispatchEvent(new Event("khhud-receipt-unlinked"));
          touched.add(receipt);
        }
      }
    }
    if (game.user.isGM && message?.flags?.["khuzoe-automations"]?.compact?.attack) {
      const results = source.querySelector(".khhud-compact-attack");
      if (results) syncCompactTargets(message,results,report);
    }
  }

  function readVisibility(affected) {
    const visibility = new Map();
    for (const group of affected) {
      const source = byId.get(group.id);
      if (!source) continue;
      visibility.set(source, false);
      for (const receipt of group.receipts) visibility.set(receipt, false);
    }
    readHistoryRows(visibility.keys(), () => {
      for (const row of visibility.keys()) visibility.set(row, visibleEntry(row));
    });
    return row => visibility.get(row);
  }

  const observedStyles = new WeakMap();
  const observeOptions = { attributeFilter: ["class", "style", "hidden", "aria-hidden", "data-concealed", "data-khhud-series-light"], attributeOldValue: true };
  function observeRow(group, row) {
    observedStyles.set(row, externalRowStyle(row));
    group.observer.observe(row, observeOptions);
  }

  // A single dice reveal / theme change may wake many groups. Read all
  // visibility states before writing any seams or changing the roll order.
  const pendingVisibility = new Set();
  function flushVisibility() {
    const affected = [...pendingVisibility].filter(group => groups.get(group.id) === group);
    pendingVisibility.clear();
    if (!affected.length) return;
    const visible = readVisibility(affected);
    const touched = new Set();
    for (const group of affected) refresh(group, touched, visible);
    if (touched.size) updateRolls(touched);
    positionLedgers(new Set(), touched);
    syncRepeatPanel();
  }

  function groupFor(id) {
    if (groups.has(id)) return groups.get(id);
    const group = { id, receipts: new Set() };
    // Root visibility changes matter only for the two ends of an actual link.
    group.observer = new MutationObserver(records => {
      const source = byId.get(id);
      const styles = new Set();
      let check = false, palette = false;
      for (const record of records) {
        if (record.attributeName === "style") styles.add(record.target);
        else if (record.attributeName === "data-khhud-series-light") palette ||= record.target === source;
        else if (record.attributeName !== "class" || withoutSeam(record.oldValue) !== withoutSeam(record.target.className)) check = true;
      }
      for (const row of styles) {
        const external = externalRowStyle(row);
        if (observedStyles.get(row) !== external) check = true;
        observedStyles.set(row, external);
        palette ||= row === source;
      }
      if (!check) {
        if (palette) for (const receipt of group.receipts) if (attached.get(receipt) === source) syncReceiptPalette(receipt, source);
        return;
      }
      if (!pendingVisibility.size) queueMicrotask(flushVisibility);
      pendingVisibility.add(group);
    });
    groups.set(id, group);
    return group;
  }

  function withoutSeam(classes) {
    return (classes ?? "").split(/\s+/).filter(name => name && name !== "khhud-joined-next").join(" ");
  }

  function update(added, removed, replacements, boundaries = new Set()) {
    // Page moves and empty slots affect layout order, never receipts or rolls.
    // Avoid re-running the card observers on every old row in a page.
    const unranked = [];
    for (const el of removed) {
      if (el.classList.contains("khhud-archive-block") || el.classList.contains("khhud-virtual-row")) {
        removed.delete(el);
      }
    }
    for (const el of added) {
      if (!el.classList.contains("khhud-virtual-row") && !el.classList.contains("khhud-archive-block")) continue;
      const rank = ranks.get(replacements.get(el));
      if (rank !== undefined) { ranks.set(el, rank); writeOrder(el); }
      else if (log.classList.contains("khhud-reordered-log")) unranked.push(el);
      added.delete(el);
    }
    if (!added.size && !removed.size) {
      if (unranked.length) setPositions(new Set(unranked),new Set());
      return;
    }
    syncRecentTrays?.(added);
    const newRows = [...added];
    const affected = new Set();
    const touched = new Set();
    const changedOrigins = new Set();
    for (const el of added) boundaries.add(el);
    for (const el of removed) {
      updateHistory(el);
      rollSlots.delete(el);
      clearOrder(el);
      if (rollOrigins.has(el)) changedOrigins.add(rollOrigins.get(el));
      maskedRows.get(el)?.disconnect();
      maskedRows.delete(el);
      clearSeriesPresentation(el);
      el.removeAttribute("data-khhud-roll-follow");
      el.removeAttribute("data-khhud-roll-next");
      history.untrack(el);
      const id = el.dataset.messageId;
      if (!id || byId.get(id) !== el) continue;
      byId.delete(id);
      if (groups.has(id)) affected.add(groups.get(id));
      const group = origin.get(el);
      if (!group) continue;
      group.receipts.delete(el);
      origin.delete(el);
      const previous = attached.get(el);
      if (attached.delete(el)) { touched.add(previous); syncReceiptPalette(el); changedReceipts.add(el); }
      el.classList.remove("khhud-grouped-receipt", "khhud-gm-receipt");
      el.querySelector(":scope > .message-header > .khhud-receipt-toggle")?.remove();
      affected.add(group);
    }
    for (const el of Array.from(added)) {
      const id = el.dataset.messageId;
      if (!id || !el.matches(".chat-message")) continue;
      byId.set(id, el);
      // The roll may be posted before DSN reveals it. The preceding attack
      // keeps its buttons and targets until this row actually becomes visible.
      if (el.classList.contains("dsn-hide")) {
        const reveal = new MutationObserver(() => {
          if (el.classList.contains("dsn-hide")) return;
          reveal.disconnect();
          maskedRows.delete(el);
          if (el.parentElement === log) {
            refreshRolls([el, ...updateConcentration([el], [])]);
          }
        });
        maskedRows.set(el, reveal);
        reveal.observe(el, { attributeFilter: ["class"] });
      }
      const previousRank = ranks.get(replacements.get(el));
      if (previousRank !== undefined) {
        ranks.set(el, previousRank);
        added.delete(el);
        touched.add(el);
      }
      if (groups.has(id)) affected.add(groups.get(id));
      const doc = game.messages.get(id);
      const rollOrigin = doc?.flags?.dnd5e?.originatingMessage;
      if (rollOrigin && doc.isContentVisible && doc.flags.dnd5e.roll?.type) {
        rollOrigins.set(el, rollOrigin);
        changedOrigins.add(rollOrigin);
      }
      const report = nativeReport(doc) ?? null;
      if (!canGroupReceipt(doc, report)) continue;
      const sourceId = report?.source ?? doc.flags?.["khuzoe-hud"]?.sourceMessageId ?? doc.flags?.dnd5e?.originatingMessage;
      if (!sourceId || sourceId === id) continue;
      const group = groupFor(sourceId);
      group.receipts.add(el);
      origin.set(el, group);
      affected.add(group);
    }
    for (const el of removed) if (!game.messages.has(el.dataset.messageId)) expanded.delete(el.dataset.messageId);
    for (const row of syncNative(newRows,removed)) boundaries.add(row);
    for (const row of newRows) history.track(row);
    // Read all visibility states before writing seams, avoiding one style flush
    // per pair when Foundry mounts a whole history page.
    const visible = readVisibility(affected);
    for (const group of affected) {
      pendingVisibility.delete(group);
      group.observer.disconnect();
      refresh(group, touched, visible);
      if (!group.receipts.size) { groups.delete(group.id); continue; }
      const source = byId.get(group.id);
      if (!source) continue;
      observeRow(group, source);
      for (const receipt of group.receipts) observeRow(group, receipt);
    }
    for (const el of updateConcentration(newRows, removed)) boundaries.add(el);
    for (const id of changedOrigins) {
      boundaries.add(byId.get(id));
      for (const attack of globalThis.dnd5e?.registry?.messages?.get(id, "attack") ?? []) boundaries.add(byId.get(attack.id));
    }
    for (const el of touched) boundaries.add(el);
    // A receipt arriving this frame can already satisfy a pending regroup.
    const appended = !removed.size && newRows.length === 1 && boundaries.size === 1 && !targetChanges.size ? newRows[0] : null;
    for (const row of targetChanges) if (row.parentElement === log) boundaries.add(row);
    targetChanges.clear();
    for (const el of unranked) added.add(el);
    updateRolls(boundaries, appended);
    if (appended) updateHistory(seriesTails.get(appended)?.head);
    positionLedgers(added, touched);
    syncRepeatPanel();
  }

  const observer = new MutationObserver(records => {
    const added = new Set();
    const removed = new Set();
    const replacements = new Map();
    const boundaries = new Set();
    for (const record of records) {
      if (record.removedNodes.length) {
        boundaries.add(record.previousSibling?.nodeType === 3 ? record.previousSibling.previousElementSibling : record.previousSibling);
        boundaries.add(record.nextSibling?.nodeType === 3 ? record.nextSibling.nextElementSibling : record.nextSibling);
      }
      for (const el of record.removedNodes) if (el.nodeType === 1) removed.add(el);
      for (const el of record.addedNodes) if (el.nodeType === 1 && el.parentElement === log) added.add(el);
      if (record.removedNodes.length === 1 && record.addedNodes.length === 1) {
        const [old] = record.removedNodes;
        const [el] = record.addedNodes;
        if (old.dataset?.messageId && old.dataset.messageId === el.dataset?.messageId) {
          replacements.set(el, replacements.get(old) ?? old);
        }
      }
    }
    // A compact attack can hot-swap its card two or three times within a
    // frame. Keep the final pixel only for a reader who was already there.
    if (added.size && removed.size && replacements.size) {
      let tail = log.lastElementChild;
      for (let n = 0; tail && n < 8; n++, tail = tail.previousElementSibling) {
        if (replacements.has(tail)) { history.tailChanged?.(); break; }
      }
    }
    update(added, removed, replacements, boundaries);
  });
  observer.observe(log, { childList: true });
  update(new Set(log.children), new Set(), new Map());
  log.after(history);
}
