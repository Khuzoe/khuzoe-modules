// Keep the original Midi roll in its message. The top layer keeps its details
// visible across card seams while preserving the chat column's width.
let active;
let nextPanelId = 0;

function toggleSaveDetails(event) {
  event.stopPropagation();
  const button = event.currentTarget;
  const badge = button.parentElement;
  const panel = badge?.querySelector(":scope > .midi-qol-save-tooltip");
  if (panel && active?.panel === panel) return active.close();
  if (!panel || !panel.textContent.trim()
    || panel.closest("[hidden], [aria-hidden=true], .hidden, [data-concealed], .secret:not(.revealed)")
    || !badge.checkVisibility({ visibilityProperty: true })) return;

  const card = badge.closest(".chat-message");
  const pane = card?.closest(".chat-scroll, .chat-popout, #chat-notifications");
  const doc = badge.ownerDocument;
  const win = doc.defaultView;
  const events = new AbortController();
  const options = { signal: events.signal };
  let frame = 0;
  const sizes = new ResizeObserver(schedulePosition);

  function close(restoreFocus = false) {
    events.abort();
    sizes.disconnect();
    if (frame) win.cancelAnimationFrame(frame);
    if (panel.matches(":popover-open")) panel.hidePopover();
    button.setAttribute("aria-expanded", "false");
    if (active?.panel === panel) active = undefined;
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
  }

  function schedulePosition() {
    if (!frame && !events.signal.aborted) frame = win.requestAnimationFrame(position);
  }

  function position() {
    frame = 0;
    const anchor = badge.getBoundingClientRect();
    const bounds = card.getBoundingClientRect();
    const clip = pane?.getBoundingClientRect();
    const viewport = doc.documentElement;
    const left = Math.max(0, bounds.left, clip?.left ?? 0) + 4;
    const right = Math.min(viewport.clientWidth, bounds.right, clip?.right ?? Infinity) - 4;
    const top = Math.max(0, clip?.top ?? 0) + 4;
    const bottom = Math.min(viewport.clientHeight, clip?.bottom ?? Infinity) - 4;
    if (!panel.isConnected || !anchor.width || anchor.bottom <= top || anchor.top >= bottom || right <= left) return close();
    const width = Math.min(240, right - left);
    const x = Math.max(left, Math.min(anchor.left + (anchor.width - width) / 2, right - width));
    const above = anchor.top - top, below = bottom - anchor.bottom;
    const openAbove = above >= 200 || above >= below;
    Object.assign(panel.style, {
      width: width + "px", left: x + "px", maxHeight: Math.max(1, openAbove ? above : below) + "px",
      top: openAbove ? "auto" : anchor.bottom + "px",
      bottom: openAbove ? viewport.clientHeight - anchor.top + "px" : "auto"
    });
  }

  active?.close();
  active = { panel, close };
  position();
  if (events.signal.aborted) return;
  panel.showPopover();
  button.setAttribute("aria-expanded", "true");
  sizes.observe(card);
  sizes.observe(badge);
  if (pane) sizes.observe(pane);
  win.addEventListener("resize", schedulePosition, options);
  win.addEventListener("scroll", e => {
    if (e.target === win || e.target.contains?.(badge)) schedulePosition();
  }, { ...options, capture: true, passive: true });
  doc.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    close(panel.contains(doc.activeElement));
  }, options);
  doc.addEventListener("pointerdown", e => { if (!badge.contains(e.target)) close(); }, { ...options, capture: true });
}

function clickDetails(event) {
  // Midi consumes clicks on the token before Foundry's delegated expandRoll
  // action reaches the chat log. Keep this click local to the displayed roll.
  event.stopPropagation();
  if (event.target.closest(".khhud-save-close") && active?.panel === event.currentTarget) return active.close(true);
  const roll = event.target.closest('[data-action="expandRoll"]');
  if (roll && event.currentTarget.contains(roll) && !event.defaultPrevented) roll.classList.toggle("expanded");
}

export function bindSaveDetails(root) {
  const selector = "li.target .midi-qol-save-total";
  const parent = root.closest(selector);
  for (const badge of parent ? [parent] : root.querySelectorAll(selector)) {
    let panel = badge.querySelector(":scope > .midi-qol-save-tooltip");
    const summary = badge.dataset.tooltip;
    if (summary) {
      if (!panel) {
        panel = badge.ownerDocument.createElement("span");
        panel.className = "midi-qol-tooltiptext midi-qol-save-tooltip";
        badge.append(panel);
      }
      const comparison = badge.ownerDocument.createElement("span");
      comparison.className = "khhud-save-comparison";
      comparison.textContent = summary;
      panel.prepend(comparison);
      badge.removeAttribute("data-tooltip");
    }
    if (!panel?.textContent.trim()) continue;
    panel.popover = "manual";
    panel.id ||= `khhud-save-details-${++nextPanelId}`;
    if (!panel.querySelector(":scope > .khhud-save-close")) {
      const close = badge.ownerDocument.createElement("button");
      close.type = "button";
      close.className = "khhud-save-close";
      close.textContent = "×";
      close.setAttribute("aria-label", game.i18n.localize("APPLICATION.ACTIONS.Close"));
      panel.prepend(close);
    }
    panel.addEventListener("click", clickDetails);
    let button = badge.querySelector(":scope > .khhud-save-toggle");
    if (!button) {
      button = badge.ownerDocument.createElement("button");
      button.type = "button";
      button.className = "khhud-save-toggle";
      const number = [...badge.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
      button.append(...number);
      button.setAttribute("aria-label", `${game.i18n.localize("KHUZOE_HUD.ShortSave")} ${button.textContent.trim()}`);
      button.setAttribute("aria-expanded", "false");
      badge.prepend(button);
    }
    button.addEventListener("click", toggleSaveDetails);
    button.setAttribute("aria-controls", panel.id);
  }
}
