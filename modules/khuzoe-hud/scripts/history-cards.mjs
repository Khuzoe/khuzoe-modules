import { isCheckRollType } from "./check-speaker.mjs";

const recentCards = 6;
const concealed = '[hidden], [aria-hidden="true"], [data-concealed], .hidden, .secret:not(.revealed), .secret-roll, .dsn-hide, .khhud-native-attached, .khhud-reduced-duplicate, .deleting, [style*="display: none"], [style*="display:none"]';
const tr = key => game.i18n.localize(`KHUZOE_HUD.History.${key}`);

// Receipt and concentration linking sometimes needs to inspect the native row.
// Temporarily lift only our presentation; Foundry's own visibility rules still apply.
export function readHistoryRows(rows, read) {
  const marked = [];
  try {
    for (const row of rows) {
      if (!row?.matches("[data-khhud-folded], [data-khhud-fold-member]") || row.hasAttribute("data-khhud-fold-inspect")) continue;
      row.setAttribute("data-khhud-fold-inspect", "");
      marked.push(row);
    }
    return read();
  } finally {
    for (const row of marked) row.removeAttribute("data-khhud-fold-inspect");
  }
}

function historyKind(doc) {
  const flags = doc.flags ?? {};
  const published = doc.author?.isGM && flags["khuzoe-hud"]?.reduced;
  if (published) return published.attack ? "Attack" : published.saves ? "Save" : "Action";
  if (Array.isArray(flags["midi-qol"]?.undoDamage)) return "Record";
  const type = flags.dnd5e?.roll?.type ?? doc.rolls?.[0]?.options?.rollType;
  if (isCheckRollType(type)) return "Check";
  if (type === "save" || type === "concentration" || type === "death") return "Save";
  if (type === "attack" || ["attack", "midiAttack"].includes(flags.dnd5e?.activity?.type)) return "Attack";
  if (type === "damage") return "Damage";
  if (type === "healing") return "Healing";
  if (type || doc.rolls?.length) return "Roll";
  if (flags.dnd5e?.activity || flags.dnd5e?.item) return "Action";
}

function readable(row) {
  const doc = game.messages.get(row.dataset.messageId);
  return doc?.isContentVisible && doc.visible !== false && !row.matches(concealed)
    && (game.user.isGM || !row.matches(".gm-only"));
}

function cardTitle(row) {
  const sender = row.querySelector(":scope > .message-header .message-sender");
  const title = sender?.querySelector(".name-stacked > .title") ?? sender;
  const hidden = game.user.isGM ? concealed : `${concealed}, .gm-only`;
  if (title && !title.closest(hidden) && !title.querySelector(hidden)) {
    const name = title.textContent.trim();
    if (name) return name;
  }
  return tr("Card");
}

function makeToggle(head) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "khhud-history-toggle";
  const name = document.createElement("strong"), summary = document.createElement("span");
  const close = document.createElement("small");
  close.textContent = tr("Collapse");
  const chevron = document.createElement("khhud-history-chevron");
  chevron.setAttribute("aria-hidden", "true");
  button.append(name, summary, close, chevron);
  head.prepend(button);
  return { button, name, summary, rows: [], members: [] };
}

function foldHead(head, folded) {
  const reopening = !folded && head.isConnected && head.hasAttribute("data-khhud-folded");
  head.toggleAttribute("data-khhud-folded", folded);
  const header = head.querySelector(":scope > .message-header");
  const portrait = head.querySelector(":scope > :is(.message-header,.khhud-history-toggle) > .khhud-speaker-video");
  if (portrait) (folded ? head.querySelector(":scope > .khhud-history-toggle") : header)?.append(portrait);
  if (folded && header && !header.inert) {
    header.inert = true;
    header.setAttribute("data-khhud-fold-inert", "");
  } else if (!folded && header?.hasAttribute("data-khhud-fold-inert")) {
    header.inert = false;
    header.removeAttribute("data-khhud-fold-inert");
  }
  if (reopening) {
    const marker = head.querySelector("khhud-wiki-banner");
    if (marker?.applyImage) marker.applyImage();
    else if (marker?.nearChat) marker.refresh();
  }
}

// Card membership and visual slots belong to the roll/receipt grouper. Keep
// the disclosure local to this chat view, without moving any native controls.
export function historyCards(log, cardMembers, rollSlots, receiptsFor) {
  const headSlots = new Map(), atSlot = new WeakMap(), dirty = new Set();
  const controls = new WeakMap(), owner = new WeakMap(), kinds = new WeakMap();
  const opened = new Set();
  let recent = new Set();
  let scheduled = false;

  function kind(row) {
    if (!kinds.has(row)) {
      const doc = game.messages.get(row.dataset.messageId);
      const value = doc && (historyKind(doc) || (row.querySelector(".message-content .chat-card, .message-content .rest-card") && "Action"));
      kinds.set(row, value);
    }
    return kinds.get(row);
  }

  function setOpen(head, card, open) {
    if (head.hasAttribute("data-khhud-folded") === open) foldHead(head, !open);
    const privacy = card.button.hasAttribute("data-private") ? `${tr("Private")} · ` : "";
    const label = `${tr(open ? "Collapse" : "Expand")} · ${privacy}${card.name.textContent} · ${card.summary.textContent}`;
    if (card.button.ariaLabel !== label) card.button.ariaLabel = label;
    if (card.button.ariaExpanded !== String(open)) card.button.ariaExpanded = String(open);
  }

  function refresh() {
    scheduled = false;
    const affected = new Set();
    for (const row of dirty) {
      const previous = headSlots.get(row);
      if (previous && atSlot.get(previous) === row) atSlot.delete(previous);
      const parent = owner.get(row);
      if (parent) affected.add(parent);
      if (row.parentElement === log && readable(row) && row.classList.contains("khhud-message")
        && !row.matches("[data-khhud-roll-follow], .khhud-grouped-receipt, .khhud-concentration-attached")
        && (cardMembers.has(row) || kind(row))) {
        const slot = rollSlots.get(row) ?? row;
        headSlots.set(row, slot);
        atSlot.set(slot, row);
        affected.add(row);
      } else if (headSlots.delete(row)) affected.add(row);
      if (!row.parentElement && !game.messages.has(row.dataset.messageId)) opened.delete(row.dataset.messageId);
    }
    dirty.clear();
    if (!affected.size) return;

    // Only the newest six heads stay open automatically. A visually reordered
    // check owns another row's chronological slot, including across actors.
    const next = new Set();
    if (headSlots.size <= recentCards) {
      for (const row of headSlots.keys()) next.add(row);
    } else {
      for (let slot = log.lastElementChild; slot && next.size < recentCards; slot = slot.previousElementSibling) {
        const head = atSlot.get(slot);
        if (head) next.add(head);
      }
    }
    for (const row of recent) if (!next.has(row)) affected.add(row);
    for (const row of next) if (!recent.has(row)) affected.add(row);
    recent = next;

    const wasHidden = new Set(), hide = new Set();
    for (const head of affected) {
      let card = controls.get(head);
      if (card) {
        for (const row of card.members) if (owner.get(row) === head) owner.delete(row);
        if (card.button.ariaExpanded === "false") for (const row of card.rows) if (row !== head) wasHidden.add(row);
      }
      if (!headSlots.has(head) || recent.has(head)) {
        if (card) { foldHead(head, false); card.button.remove(); controls.delete(head); }
        continue;
      }
      if (!card) {
        card = makeToggle(head);
        controls.set(head, card);
      }
      const members = cardMembers.get(head) ?? [head], receipts = receiptsFor(head) ?? [];
      card.members = [...members, ...receipts];
      for (const row of card.members) owner.set(row, head);
      card.rows = members.filter(row => readable(row) && !row.hasAttribute("data-khhud-obsolete-attack"));
      for (const row of receipts) if (readable(row)) card.rows.push(row);
      const counts = new Map();
      for (const row of card.rows) {
        const category = kind(row) || "Message";
        counts.set(category, (counts.get(category) ?? 0) + 1);
      }
      const name = cardTitle(head);
      const summary = [...counts].map(([type, n]) => `${n} ${tr(type + (n === 1 ? "One" : "Many"))}`).join(" · ");
      if (card.name.textContent !== name) card.name.textContent = name;
      if (card.summary.textContent !== summary) card.summary.textContent = summary;
      const doc = game.messages.get(head.dataset.messageId);
      card.button.toggleAttribute("data-private", !!doc?.blind || !!doc?.whisper?.length);
      let open = card.rows.some(row => opened.has(row.dataset.messageId));
      const focus = log.ownerDocument.activeElement;
      if (!open && focus && focus !== log.ownerDocument.body && focus !== card.button && card.rows.some(row => row.contains(focus))) {
        opened.add(head.dataset.messageId);
        open = true;
      }
      setOpen(head, card, open);
      if (!open) for (const row of card.rows) if (row !== head) hide.add(row);
    }
    for (const row of wasHidden) if (!hide.has(row)) row.removeAttribute("data-khhud-fold-member");
    for (const row of hide) if (!wasHidden.has(row)) row.setAttribute("data-khhud-fold-member", "");
  }

  log.addEventListener("click", event => {
    const button = event.target.closest(".khhud-history-toggle");
    const card = button && controls.get(button.parentElement);
    if (!card || card.button !== button) return;
    const open = button.ariaExpanded !== "true";
    const head = button.parentElement;
    for (const row of card.rows) {
      if (open) opened.add(row.dataset.messageId);
      else opened.delete(row.dataset.messageId);
      if (row !== head) row.toggleAttribute("data-khhud-fold-member", !open);
    }
    setOpen(head, card, open);
  });
  return row => {
    if (!row?.dataset.messageId) return;
    dirty.add(row);
    if (!scheduled) { scheduled = true; queueMicrotask(refresh); }
  };
}
