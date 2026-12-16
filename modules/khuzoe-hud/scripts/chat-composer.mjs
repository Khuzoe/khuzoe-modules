import { wrapMethod } from "./wrap-method.mjs";

let openPanel;
let nextPanelId = 0;
const positionedPopouts = new WeakSet();

// Older browsers have the top layer but no CSS anchors. Only a detached
// chat needs to follow window moves. Its application owns the listener.
function placePopoutDie(app) {
  const root = app.element;
  const die = root?.querySelector(".khhud-composer-toggle");
  if (!die?.isConnected) return;
  const box = root.getBoundingClientRect();
  const w = die.offsetWidth, h = die.offsetHeight;
  const x = box.left >= w + 8 ? box.left - w - 4 : box.right + 4;
  die.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + "px";
  die.style.top = Math.max(4, Math.min(box.bottom, innerHeight) - h - 4) + "px";
}

function positionPanel(form, dock, chat, button) {
  const anchor = dock.getBoundingClientRect();
  const die = button.getBoundingClientRect();
  const floating = chat.classList.contains("khhud-floating-composer");
  const bounds = floating ? die : chat.getBoundingClientRect();
  const scale = dock.offsetWidth ? anchor.width / dock.offsetWidth : 1;
  if (!scale) return;
  const gap = 6;
  const viewport = document.documentElement;
  const leftSpace = bounds.left - 2 * gap;
  const rightSpace = viewport.clientWidth - bounds.right - 2 * gap;
  const minimum = Math.min(210 * scale, anchor.width);
  const left = leftSpace >= minimum;
  const right = !left && rightSpace >= minimum;
  // A popout can be dragged against the left edge. On very narrow screens
  // place the panel above the die so the editor and the toggle stay reachable.
  const available = left ? leftSpace : right ? rightSpace : viewport.clientWidth - 2 * gap;
  const width = Math.min(anchor.width, available);
  const x = left ? bounds.left - gap - width : right ? bounds.right + gap
    : Math.max(gap, Math.min(anchor.left, viewport.clientWidth - gap - width));
  let base = Math.min(viewport.clientHeight - gap, floating ? die.bottom : anchor.bottom);
  let top = gap;
  // CSS can put the die on the other side of a clipped or wrapped sidebar.
  // Use its actual on-screen rectangle to reserve the larger free space.
  if (die.left < x + width && die.right > x && die.top < base) {
    if (die.top - top >= base - die.bottom) base = die.top - gap;
    else top = die.bottom + gap;
  }
  form.style.setProperty("--khhud-panel-left", `${x}px`);
  form.style.setProperty("--khhud-panel-bottom", `${viewport.clientHeight - base}px`);
  form.style.setProperty("--khhud-panel-width", `${width / scale}px`);
  form.style.setProperty("--khhud-panel-max-height", `${Math.max(1, base - top) / scale}px`);
  form.style.setProperty("--khhud-panel-scale", String(scale));
}

function mountComposer(app, root) {
  const form = root.querySelector("form.chat-form");
  if (!form || form.classList.contains("khhud-composer-panel")) return;
  if (openPanel?.app === app) openPanel.close();
  if (form.previousElementSibling?.classList.contains("khhud-composer-dock")) form.previousElementSibling.remove();
  const dock = document.createElement("div");
  dock.className = "khhud-composer-dock";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "khhud-composer-toggle";
  button.popover = "manual";
  button.setAttribute("data-tooltip", "");
  button.setAttribute("aria-label", game.i18n.localize("KHUZOE_HUD.ChatComposer"));
  button.setAttribute("aria-expanded", "false");
  form.id ||= `khhud-composer-${++nextPanelId}`;
  button.setAttribute("aria-controls", form.id);
  dock.append(button);
  form.before(dock);
  const jump = form.querySelector(".jump-to-bottom");
  if (jump) dock.append(jump);

  // A top-layer form escapes the sidebar's overflow without moving the editor
  // or tray. Foundry keeps its delegated actions and Dice Tray its native input.
  form.classList.add("khhud-composer-panel");
  form.popover = "manual";
  // Keep the shortcut beside the chat even when the sidebar clips its contents.
  button.showPopover();
  if (app.isPopout && !CSS.supports("(anchor-scope: --chat) and (left: anchor(left))")) {
    if (!positionedPopouts.has(app)) {
      positionedPopouts.add(app);
      app.addEventListener("position", () => placePopoutDie(app));
    }
    placePopoutDie(app);
  }
  const position = () => positionPanel(form, dock, root, button);
  function close(restoreFocus = false) {
    if (openPanel?.form !== form) return;
    openPanel = undefined;
    window.removeEventListener("resize", position);
    app.removeEventListener("position", position);
    sizes.disconnect();
    if (form.matches(":popover-open")) form.hidePopover();
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus({ preventScroll: true });
  }
  const sizes = new ResizeObserver(position);
  button.addEventListener("click", () => {
    game.tooltip.deactivate();
    if (openPanel?.form === form) return close(true);
    const editor = form.querySelector(".chat-input");
    if (!editor) return;
    openPanel?.close();
    position();
    form.showPopover();
    openPanel = { app, form, close };
    button.setAttribute("aria-expanded", "true");
    window.addEventListener("resize", position);
    app.addEventListener("position", position);
    sizes.observe(dock);
    sizes.observe(root);
    editor.focus({ preventScroll: true });
  });
  form.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
}

// Foundry v14 moves the same editor and controls into the notification area
// when chat is closed. With pips or a narrow viewport it leaves them in the
// hidden tab instead. Keep both cases in the same die popover, still under
// the native notification click handler. Never take the editor from a popout.
function dockFloatingInput(parts) {
  const host = parts["#chat-notifications"];
  const editor = parts["#chat-message"];
  const controls = parts["#chat-controls"];
  if (!host || !editor?.isConnected || !controls || ui.chat.options.stream) return;
  const hiddenTab = editor.closest("#sidebar-content") && !(ui.sidebar.expanded && ui.chat.active);
  if (!host.contains(editor) && !hiddenTab) return;
  // Moving an initializing ProseMirror starts a second editor before the
  // first can save and disconnect. Recheck the destination when it is ready.
  if (editor.matches("prose-mirror.inactive")) {
    editor.addEventListener("open", () => dockFloatingInput(parts), { once: true });
    return;
  }
  let root = host.querySelector(":scope > .khhud-floating-composer");
  if (!root) {
    root = document.createElement("div");
    root.className = "chat-sidebar khhud-floating-composer";
    const form = document.createElement("form");
    form.className = "chat-form";
    root.append(form);
    host.append(root);
    mountComposer(ui.chat, root);
  }
  // The notification area is a sibling of the sidebar. Its die needs the
  // unscaled width even while the native collapse animation is in progress.
  const width = ui.sidebar.expanded ? document.getElementById("sidebar-content")?.offsetWidth : 0;
  root.style.setProperty("--khhud-die-edge", (width || 0) + "px");
  const form = root.querySelector("form.chat-form");
  parts["#message-modes"]?.classList.remove("vertical");
  if (editor.parentElement !== form || controls.parentElement !== form) form.append(controls, editor);
}

export function registerChatComposer() {
  // The native flush prompt supplies sidebar coordinates. A centered modal
  // shares the browser's top layer with the tray and keeps its native actions.
  wrapMethod("foundry.applications.api.DialogV2", foundry.applications.api.DialogV2, "confirm", (wrapped, ...args) => {
    const [config] = args;
    if (config?.window?.title === "CHAT.FlushTitle") {
      args[0] = { ...config, modal: true, position: { ...config.position, left: null, top: null } };
    }
    return wrapped(...args);
  });
  Hooks.on("renderChatLog", mountComposer);
  Hooks.on("renderChatInput", (_app, parts) => {
    dockFloatingInput(parts);
    if (openPanel && !openPanel.form.contains(parts["#chat-message"])) openPanel.close();
  });
  for (const hook of ["deactivateChatLog", "closeChatLog"]) Hooks.on(hook, app => {
    if (openPanel?.app === app) openPanel.close();
  });
  Hooks.on("collapseSidebar", () => {
    if (openPanel && !openPanel.app.isPopout) openPanel.close();
  });
}
