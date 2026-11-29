import { isCheckRollType } from "./check-speaker.mjs";

const recentCards = 6;
const concealed = '[hidden], [aria-hidden="true"], [data-concealed], .hidden, .secret:not(.revealed), .secret-roll, .dsn-hide, .khhud-reduced-duplicate, .deleting, [style*="display: none"], [style*="display:none"]';
const tr = key => game.i18n.localize(`KHUZOE_HUD.History.${key}`);

// Receipt and concentration linking sometimes needs to inspect the native row.
// Temporarily lift only our presentation; Foundry's own visibility rules still apply.
export function readHistoryRow(row, read) {
  if (!row?.matches("[data-khhud-folded], [data-khhud-fold-member]")) return read(row);
  row.setAttribute("data-khhud-fold-inspect", "");
  try { return read(row); }
  finally { row.removeAttribute("data-khhud-fold-inspect"); }
}

export function historyKind(doc) {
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
  return { button, name, summary, rows: [] };
}

function foldHead(head, folded) {
  const reopening = !folded && head.isConnected && head.hasAttribute("data-khhud-folded");
  head.toggleAttribute("data-khhud-folded", folded);
  const header = head.querySelector(":scope > .message-header");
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
  const heads = new Set(), dirty = new Set(), controls = new Map();
  const opened = new Set(), kinds = new WeakMap();
  let hiddenRows = new Set();
  let scheduled = false;

  function kind(row) {
    if (!kinds.has(row)) {
      const doc = game.messages.get(row.dataset.messageId);
      const value = doc && (historyKind(doc) || (row.querySelector(".message-content .chat-card, .message-content .rest-card") && "Action"));
      kinds.set(row, value);
    }
    return kinds.get(row);
  }

  function refresh() {
    scheduled = false;
    for (const row of dirty) {
      if (row.parentElement === log && readable(row) && row.classList.contains("khhud-message")
        && !row.matches("[data-khhud-roll-follow], .khhud-grouped-receipt, .khhud-concentration-attached")
        && (cardMembers.has(row) || kind(row))) heads.add(row);
      else heads.delete(row);
      if (!row.parentElement && !game.messages.has(row.dataset.messageId)) opened.delete(row.dataset.messageId);
    }
    const oldHeads = [...heads].sort((a, b) => {
      const slot = rollSlots.get(a) ?? a, other = rollSlots.get(b) ?? b;
      if (slot === other) return 0;
      return slot.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    }).slice(0, -recentCards);
    const old = new Set(oldHeads);
    for (const [head, card] of controls) {
      if (old.has(head)) continue;
      foldHead(head, false);
      card.button.remove();
      controls.delete(head);
    }
    const nextHidden = new Set();
    for (const head of oldHeads) {
      let card = controls.get(head);
      const members = cardMembers.get(head);
      const receipts = receiptsFor(head);
      if (!card) {
        card = makeToggle(head);
        controls.set(head, card);
      }
      if (!card.rows.length || dirty.has(head) || members !== card.members || members?.length !== card.memberCount
        || receipts !== card.receipts || receipts?.length !== card.receiptCount || card.rows.some(row => dirty.has(row))) {
        const rows = (members ?? [head]).filter(row => readable(row) && !row.hasAttribute("data-khhud-obsolete-attack"));
        for (const receipt of receipts ?? []) if (readable(receipt)) rows.push(receipt);
        Object.assign(card, { members, memberCount: members?.length, receipts, receiptCount: receipts?.length, rows });
        const counts = new Map();
        for (const row of rows) {
          const category = kind(row) || "Message";
          counts.set(category, (counts.get(category) ?? 0) + 1);
        }
        card.name.textContent = cardTitle(head);
        card.summary.textContent = [...counts].map(([type, n]) => `${n} ${tr(type + (n === 1 ? "One" : "Many"))}`).join(" · ");
        const doc = game.messages.get(head.dataset.messageId);
        card.button.toggleAttribute("data-private", !!doc?.blind || !!doc?.whisper?.length);
      }
      let open = card.rows.some(row => opened.has(row.dataset.messageId));
      // If a new card arrives while a control is in use, keep that group open.
      const focus = log.ownerDocument.activeElement;
      if (!open && focus && focus !== card.button && card.rows.some(row => row.contains(focus))) {
        opened.add(head.dataset.messageId);
        open = true;
      }
      if (head.hasAttribute("data-khhud-folded") === open) foldHead(head, !open);
      const privacy = card.button.hasAttribute("data-private") ? `${tr("Private")} · ` : "";
      const label = `${tr(open ? "Collapse" : "Expand")} · ${privacy}${card.name.textContent} · ${card.summary.textContent}`;
      if (card.button.ariaLabel !== label) card.button.ariaLabel = label;
      if (card.button.ariaExpanded !== String(open)) card.button.ariaExpanded = String(open);
      if (!open) for (const row of card.rows) if (row !== head) nextHidden.add(row);
    }
    for (const row of hiddenRows) if (!nextHidden.has(row)) row.removeAttribute("data-khhud-fold-member");
    for (const row of nextHidden) if (!hiddenRows.has(row)) row.setAttribute("data-khhud-fold-member", "");
    hiddenRows = nextHidden;
    dirty.clear();
  }

  log.addEventListener("click", event => {
    const button = event.target.closest(".khhud-history-toggle");
    const card = button && controls.get(button.parentElement);
    if (!card || card.button !== button) return;
    const open = button.ariaExpanded !== "true";
    for (const row of card.rows) {
      if (open) opened.add(row.dataset.messageId);
      else opened.delete(row.dataset.messageId);
    }
    refresh();
  });
  return row => {
    if (!row?.dataset.messageId) return;
    dirty.add(row);
    if (!scheduled) { scheduled = true; queueMicrotask(refresh); }
  };
}
