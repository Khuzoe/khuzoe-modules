import {khuzoeLog} from "../diagnostics.mjs";

const open = new Set();

// Leave the first dialog at Foundry's native center. When more arrive, arrange
// them together. Never move a target under the pointer as a sibling closes.
function arrange(dialog) {
  open.add(dialog);
  if (open.size === 1) return;
  const {clientWidth: width, clientHeight: height} = document.documentElement;
  const dialogs = [...open].filter(app => app.element?.isConnected && !app.minimized);
  if (dialogs.length < 2) return;
  const gap = 12;
  const boxes = dialogs.map(app => app.element.getBoundingClientRect());
  const w = Math.ceil(Math.max(...boxes.map(b => b.width)));
  const h = Math.ceil(Math.max(...boxes.map(b => b.height)));
  const capacity = Math.max(1, Math.floor((width - gap) / (w + gap)));
  const columns = Math.min(capacity, Math.ceil(Math.sqrt(dialogs.length * width * h / (height * w))), dialogs.length);
  const rows = Math.ceil(dialogs.length / columns);
  // On short screens leave draggable headers accessible even in a cascade.
  const step = Math.min(h + gap, Math.max(0, (height - h - gap) / Math.max(1, rows - 1)));
  const top = (height - h - (rows - 1) * step) / 2;
  dialogs.forEach((app, index) => {
    const row = Math.floor(index / columns);
    const count = Math.min(columns, dialogs.length - row * columns);
    const left = (width - w - (count - 1) * (w + gap)) / 2;
    app.setPosition({left: Math.round(left + (index % columns) * (w + gap)), top: Math.round(top + row * step)});
  });
}

function contentFor(heading, text, entries) {
  // DialogV2 serializes this attribute-free div. Keep document names as text.
  const div = document.createElement("div");
  const strong = document.createElement("strong");
  strong.textContent = heading;
  div.append(strong);
  if (text) {
    const body = document.createElement("p");
    body.textContent = text;
    div.append(body);
  }
  if (entries) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Reazione e slot");
    entries.forEach((entry, index) => select.add(new Option(entry.title ?? entry.name, String(index))));
    div.append(select);
  }
  return div;
}

function clockFor(element) {
  const title = element.querySelector(".window-title");
  const timer = document.createElement("span");
  timer.className = "khuzoe-timer";
  timer.setAttribute("role", "timer");
  timer.setAttribute("aria-live", "off");
  timer.style.cssText = "white-space:nowrap;font-variant-numeric:tabular-nums;margin-inline:8px;pointer-events:none";
  const icon = document.createElement("i");
  icon.className = "fa-regular fa-clock";
  icon.setAttribute("aria-hidden", "true");
  const value = document.createElement("span");
  timer.append(icon, " ", value);
  title.after(timer);
  return value;
}

// No backdrop and no implicit approval. Select the live option from Foundry's
// rendered form, never the temporary select that provided the original markup.
export function decide({heading, text, entries, accept, signal}) {
  if(signal?.aborted)return Promise.resolve(null);
  const Dialog = globalThis.foundry?.applications?.api?.DialogV2;
  if (!Dialog || !globalThis.document?.body || entries?.length === 0) return Promise.resolve(null);
  const reaction = Boolean(entries);
  const seconds = reaction ? 30 : 25;
  return new Promise(resolve => {
    let app, tick, deadline, done = false;
    function finish(value = null) {
      if (done) return;
      done = true;
      signal?.removeEventListener("abort",dismiss);
      open.delete(app);
      clearTimeout(tick);
      resolve(value);
    }
    function submit() {
      if (done || !deadline || performance.now() >= deadline) return finish();
      if (!reaction) return finish(true);
      const index = app.element.querySelector("select")?.selectedIndex;
      finish(entries[index] ?? null);
    }
    function dismiss() {
      finish();
      app?.close({animate:false}).catch(error => khuzoeLog.error(error));
    }
    function start() {
      if (done) { if(app?.rendered)void app.close({animate:false}); return; }
      const element = app.element;
      // The game page can be scrolled by other windows or the sidebar.
      // Keep native drag coordinates relative to the visible viewport.
      element.style.position = "fixed";
      const body = element.querySelector(".dialog-content");
      body.style.cssText = "overflow-wrap:anywhere;max-height:40vh;overflow-y:auto";
      const clock = clockFor(element);
      deadline = performance.now() + seconds * 1000;
      function update() {
        if (done) return;
        const remaining = deadline - performance.now();
        const left = Math.max(0, Math.ceil(remaining / 1000));
        clock.textContent = left + " s";
        if (!left) {
          finish();
          for (const button of element.querySelectorAll("footer button")) button.disabled = true;
          // Keep zero visible during the native close animation.
          app.close().catch(error => khuzoeLog.error(error));
          return;
        }
        tick = setTimeout(update, Math.max(1, Math.ceil(remaining - (left - 1) * 1000)));
      }
      update();
      if (body.scrollHeight > body.clientHeight) {
        const height = element.getBoundingClientRect().height;
        app.setPosition({top: Math.max(0, (document.documentElement.clientHeight - height) / 2)});
      }
      arrange(app);
    }
    try {
      app = new Dialog({
        modal:false,
        classes:["khuzoe-decision", reaction ? "khuzoe-reaction" : "khuzoe-confirm"],
        window:{title:reaction ? "Reazione" : "Conferma", icon:reaction ? "fa-solid fa-shield-halved" : "fa-solid fa-circle-question"},
        position:{width:Math.min(390, document.documentElement.clientWidth - 24)},
        content:contentFor(heading, text, entries),
        buttons:[
          {action:"decline", label:reaction ? "Non Usare" : "Rifiuta", icon:"fa-solid fa-xmark", default:true, callback:() => finish()},
          {action:"use", label:accept ?? (reaction ? "Reagisci" : "Conferma"), icon:"fa-solid fa-check", callback:submit}
        ]
      });
      app.addEventListener("close", () => finish(), {once:true});
      signal?.addEventListener("abort",dismiss,{once:true});
      app.render({force:true}).then(start).catch(error => {
        khuzoeLog.error(error);
        dismiss();
      });
    } catch (error) {
      khuzoeLog.error(error);
      finish();
    }
  });
}
