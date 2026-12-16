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

// A reveal and a native post often request the same scroll. A separate
// queue per ChatLog lets a reader keep their place in either sidebar/popout.
function registerScroll(prototype) {
  if (typeof prototype.scrollBottom !== "function") return;
  const jobs = new WeakMap();
  let revealing = false;
  Hooks.on("diceSoNiceRollComplete", () => {
    revealing = true;
    queueMicrotask(() => { revealing = false; });
  });
  async function bottom(next, options = {}) {
    const scroll = this.rendered && this.element?.querySelector(".chat-scroll");
    if (!scroll || !scroll.querySelector(":scope > khhud-chat-history")) return next(options);
    const auto = revealing || options.waitImages === true;
    if (options.popout && auto) {
      // The popout follows its own bottom even when this reader scrolls up.
      if (this.popout?.rendered) void this.popout.scrollBottom({...options,popout:false});
      options = {...options,popout:false};
    }
    if (auto && !scroll.hasAttribute("data-khhud-follow-bottom")) return;
    // The managed log already follows late image loads via ResizeObserver.
    // Avoid visiting every image and overwriting unrelated onload callbacks.
    if (options.waitImages && scroll.hasAttribute("data-khhud-follow-bottom")) {
      options = {...options, waitImages:false};
    }
    let job = jobs.get(scroll);
    if (job) {
      job.explicit ||= !auto;
      job.options.popout ||= options.popout;
      job.options.waitImages ||= options.waitImages;
      if (options.scrollOptions) job.options.scrollOptions = options.scrollOptions;
      return job.promise;
    }
    const doc = scroll.ownerDocument, win = doc.defaultView;
    job = {explicit:!auto, options:{...options}};
    jobs.set(scroll, job);
    job.promise = (async () => {
      // A minimized window can stop receiving animation frames.
      await new Promise(resolve => {
        let frame, timer;
        const run = () => { win.cancelAnimationFrame(frame); win.clearTimeout(timer); resolve(); };
        frame = win.requestAnimationFrame(run);
        timer = win.setTimeout(run, doc.hidden ? 0 : 80);
      });
      jobs.delete(scroll);
      if (!scroll.isConnected || !this.rendered) return;
      if (job.options.waitImages && typeof this.constructor.waitForImages === "function") {
        await this.constructor.waitForImages(scroll);
        job.options.waitImages = false;
      }
      if (!scroll.isConnected || !this.rendered || this.element.querySelector(".chat-scroll") !== scroll) return;
      if (!job.explicit && !scroll.hasAttribute("data-khhud-follow-bottom")) return;
      // The history ResizeObserver may already have followed an image resize.
      if (!job.explicit && !job.options.popout && scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1) return;
      return next(job.options);
    })();
    return job.promise;
  }
  if (globalThis.libWrapper?.register) {
    libWrapper.register("khuzoe-hud", "CONFIG.ui.chat.prototype.scrollBottom", bottom, "MIXED");
  } else {
    const native = prototype.scrollBottom;
    prototype.scrollBottom = function(...args) { return bottom.call(this, native.bind(this), ...args); };
  }
}

// In v14 the native scroll handler requests a page anywhere in the first
// percent of the log, then unconditionally sets scrollTop to the old first
// row's offset. A small downward wheel step can therefore loop back to zero.
// Let the browser scroll normally and skip that handler only on the way out.
function guardHistoryStart(scroll) {
  let previous = scroll.scrollTop;
  const onScroll = event => {
    const top = scroll.scrollTop, down = top > previous;
    previous = top;
    if (down && top > 0 && top < .01 * (scroll.scrollHeight - scroll.clientHeight)) {
      event.stopImmediatePropagation();
    }
  };
  scroll.addEventListener("scroll", onScroll, {capture:true, passive:true});
  return () => scroll.removeEventListener("scroll", onScroll, true);
}

export function registerChatStartup() {
  const openings = new WeakMap();
  const views = new WeakMap();
  const prefetch = Symbol("khhud-history-prefetch");
  Hooks.on("preRenderChatLog", (app, _context, options) => {
    if (options.isFirstRender) openings.set(app, {});
  });
  Hooks.on("closeChatLog", app => {
    views.get(app)?.unguard?.();
    openings.delete(app); views.delete(app);
  });

  function historyPage(app, next, size, args) {
    const view = views.get(app);
    if (!view || args.length) return next(size, ...args);
    if (view.page) return view.page;
    if (!Number.isSafeInteger(size) || size <= 8) return next(size);
    const log = view.log, scroll = log.parentElement;
    // Only pace a page of older messages requested at the top of an open log.
    if (!log.isConnected || !log.childElementCount || scroll.scrollTop > .01 * (scroll.scrollHeight - scroll.clientHeight))
      return next(size);
    // Foundry's contents getter materializes the entire collection. The rows
    // added by renderBatch include every visible document, even hidden HUD copies.
    let oldest, firstVisible;
    for (const message of game.messages.values()) {
      oldest ??= message;
      if (message.visible) { firstVisible = message; break; }
    }
    if (!firstVisible || firstVisible.id === log.firstElementChild?.dataset.messageId) return next(size);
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
        if (firstVisible.id === log.firstElementChild?.dataset.messageId) {
          // There can still be invisible whispers before the first rendered row.
          // Give the native cursor the unused budget in a single call.
          if (remaining && firstVisible !== oldest) await next(remaining);
          break;
        }
        const elapsed = performance.now() - start;
        if (elapsed > 12) batchSize = Math.max(1, Math.floor(batchSize / 2));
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
    Object.assign(state, { log, remaining, chunk: 8 });
    state.inFlight = next(first, ...args);
    try { return await state.inFlight; }
    finally { state.inFlight = null; }
  }
  const prototype = CONFIG.ui.chat.prototype;
  registerScroll(prototype);
  if (globalThis.libWrapper?.register) {
    libWrapper.register("khuzoe-hud", "CONFIG.ui.chat.prototype.renderBatch", renderBatch, "MIXED");
  } else {
    const native = prototype.renderBatch;
    prototype.renderBatch = function(...args) { return renderBatch.call(this, native.bind(this), ...args); };
  }

  Hooks.on("renderChatLog", (app, _root, _context, options) => {
    const log = app.element?.querySelector(".chat-scroll > .chat-log");
    if (log && log !== views.get(app)?.log) {
      views.get(app)?.unguard?.();
      const scroller = log.parentElement;
      views.set(app, { log, unguard: scroller?.addEventListener ? guardHistoryStart(scroller) : null });
    }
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
    async function load(deadline) {
      if (openings.get(app) !== state) return;
      if (!state.log.isConnected || !scroll.hasAttribute("data-khhud-follow-bottom")) {
        openings.delete(app);
        return;
      }
      // An idle callback can arrive with practically no budget. Render at
      // least one document and adapt subsequent slices to actual render cost.
      const idleBudget = deadline?.timeRemaining();
      const size = Math.min(state.chunk, state.remaining, idleBudget == null ? 8 : Math.max(1, Math.floor(idleBudget / (state.cost || 1))));
      const start = performance.now();
      try { await app.renderBatch(size, prefetch, state); }
      catch (error) {
        if (openings.get(app) === state) openings.delete(app);
        Hooks.onError("khuzoe-hud.chatStartup", error, { log: "error" });
        return;
      }
      if (openings.get(app) !== state || state.manual) return;
      state.remaining -= size;
      state.cost = Math.max(.1, (performance.now() - start) / size);
      state.chunk = Math.min(8, Math.max(1, Math.floor(8 / state.cost)));
      if (state.remaining) schedule();
      else openings.delete(app);
    }
    schedule();
  });
}
