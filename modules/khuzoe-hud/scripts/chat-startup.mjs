import { isHiddenChatCopy } from "./reduced-cards.mjs";

// The native batch cursor counts documents, including whispers the viewer cannot see.
// Budget the first screen in visible rows but pass a document count to Foundry.
function openingPage(scroll, size) {
  const messages = game.messages.contents;
  const total = Math.min(size, messages.length);
  const height = scroll.clientHeight || scroll.ownerDocument.defaultView.innerHeight;
  const rows = Math.max(8, Math.ceil(height / 56));
  let first = 0, visible = 0;
  while (first < total && visible < rows) {
    const message = messages[messages.length - 1 - first];
    if (message.visible && !isHiddenChatCopy(message)) visible++;
    first++;
  }
  return { first, remaining: total - first };
}

export function registerChatStartup() {
  const openings = new WeakMap();
  const views = new WeakMap();
  const prefetch = Symbol("khhud-history-prefetch");
  Hooks.on("preRenderChatLog", (app, _context, options) => {
    if (options.isFirstRender) openings.set(app, {});
  });
  Hooks.on("closeChatLog", app => { openings.delete(app); views.delete(app); });

  function historyPage(app, next, size, args) {
    const view = views.get(app);
    if (!view || args.length) return next(size, ...args);
    if (view.page) return view.page;
    if (!Number.isSafeInteger(size) || size <= 8) return next(size);
    const log = view.log, scroll = log.parentElement;
    // Only pace a page of older messages requested at the top of an open log.
    if (!log.isConnected || !log.childElementCount || scroll.scrollTop > .01 * (scroll.scrollHeight - scroll.clientHeight))
      return next(size);
    const oldest = game.messages.contents[0]?.id;
    if (oldest && oldest === log.firstElementChild?.dataset.messageId) return next(size);
    const win = scroll.ownerDocument.defaultView;
    // Foundry restores the previous first message's offsetTop when the page
    // resolves. That row can become a hidden follower of a newly loaded group.
    const anchor = log.querySelector("li.message");
    anchor?.setAttribute("data-khhud-page-anchor", "");
    const load = async () => {
      let remaining = size, batchSize = 6;
      while (remaining && log.isConnected && views.get(app) === view) {
        const before = log.firstElementChild;
        const chunk = Math.min(batchSize, remaining), start = performance.now();
        await next(chunk);
        remaining -= chunk;
        const elapsed = performance.now() - start;
        if (elapsed > 12) batchSize = Math.max(2, Math.floor(batchSize / 2));
        else if (elapsed < 6) batchSize = Math.min(8, batchSize + 1);
        // Empty slices (e.g. whispers) require no paint. Native Foundry still
        // owns the document cursor, including when it reaches the oldest entry.
        if (remaining && before !== log.firstElementChild && !scroll.ownerDocument.hidden)
          await new Promise(done => win.setTimeout(done, 16));
      }
    };
    view.page = load().finally(() => {
      view.page = null;
      if (anchor) win.setTimeout(() => anchor.removeAttribute("data-khhud-page-anchor"), 0);
    });
    return view.page;
  }

  async function renderBatch(next, size, ...args) {
    const state = openings.get(this);
    // A deferred request for a closed or reopened view must not consume its cursor.
    if (args[0] === prefetch) {
      if (state !== args[1]) return;
      state.inFlight = next(size);
      try { return await state.inFlight; }
      finally { state.inFlight = null; }
    }
    if (!state) return historyPage(this, next, size, args);
    if (state.log) {
      // Scrolling to the top hands paging back to Foundry. Its renderBatch
      // otherwise drops requests received while another native batch is running.
      if (state.manual) return state.manual;
      if (state.inFlight) {
        return state.manual = state.inFlight.then(() => {
          if (openings.get(this) !== state || !state.log.isConnected) return;
          openings.delete(this);
          return historyPage(this, next, size, args);
        }, error => {
          if (openings.get(this) === state) openings.delete(this);
          throw error;
        });
      }
      openings.delete(this);
      return historyPage(this, next, size, args);
    }
    const log = this.element?.querySelector(".chat-scroll > .chat-log");
    if (!log || log.childElementCount || !Number.isSafeInteger(size) || size <= 0) {
      openings.delete(this);
      return next(size, ...args);
    }
    const { first, remaining } = openingPage(log.parentElement, size);
    if (!remaining) {
      openings.delete(this);
      return next(size, ...args);
    }
    Object.assign(state, { log, remaining });
    state.inFlight = next(first, ...args);
    try { return await state.inFlight; }
    finally { state.inFlight = null; }
  }
  const prototype = CONFIG.ui.chat.prototype;
  if (globalThis.libWrapper?.register) {
    libWrapper.register("khuzoe-hud", "CONFIG.ui.chat.prototype.renderBatch", renderBatch, "MIXED");
  } else {
    const native = prototype.renderBatch;
    prototype.renderBatch = function(...args) { return renderBatch.call(this, native.bind(this), ...args); };
  }

  Hooks.on("renderChatLog", (app, _root, _context, options) => {
    const log = app.element?.querySelector(".chat-scroll > .chat-log");
    if (log && log !== views.get(app)?.log) views.set(app, { log });
    const state = openings.get(app);
    if (!options.isFirstRender || !state?.log) return;
    const scroll = state.log.parentElement;
    const view = scroll.ownerDocument.defaultView;
    scroll.scrollTop = scroll.scrollHeight;

    function schedule() {
      // Give the newest cards a paint before rendering any older documents.
      view.requestAnimationFrame(() => {
        if (openings.get(app) !== state) return;
        const underfilled = scroll.clientHeight > 0 && scroll.scrollHeight <= scroll.clientHeight;
        if (!underfilled && view.requestIdleCallback) view.requestIdleCallback(load, { timeout: 250 });
        else view.setTimeout(load, 0);
      });
    }
    async function load() {
      if (openings.get(app) !== state) return;
      if (!state.log.isConnected || !scroll.hasAttribute("data-khhud-follow-bottom")) {
        openings.delete(app);
        return;
      }
      const size = Math.min(8, state.remaining);
      try { await app.renderBatch(size, prefetch, state); }
      catch (error) {
        if (openings.get(app) === state) openings.delete(app);
        Hooks.onError("khuzoe-hud.chatStartup", error, { log: "error" });
        return;
      }
      if (openings.get(app) !== state || state.manual) return;
      state.remaining -= size;
      if (state.remaining) schedule();
      else openings.delete(app);
    }
    schedule();
  });
}
