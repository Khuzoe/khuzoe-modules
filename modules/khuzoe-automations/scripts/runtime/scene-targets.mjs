import {doc, escape, values} from "./provider.mjs";

// Use Foundry's own targets, never the controlled tokens or a list of actors.
// Capture the selection without ever changing the user's targeting tool.
export function markedTargets(scene, allowed) {
  if (!scene || scene !== globalThis.canvas?.scene) return [];
  const ids = new Set();
  for (const target of values(game.user.targets)) {
    const token = doc(target);
    if (!token?.actor || scene.tokens.get(token.id) !== token || (allowed && !allowed.has(token.id))) continue;
    if (!game.user.isGM && (token.hidden || token.object?.isVisible === false || token.object?.visible === false)) continue;
    ids.add(token.id);
  }
  return [...ids];
}

// Secondary targets require an explicit choice even when the primary is
// already marked. Only direct attacks can accept the current set immediately.
export async function pickSceneTargets({sceneId, title, text, ids, max, allowEmpty}, useCurrent = false) {
  const scene = globalThis.canvas?.scene;
  if (!scene || sceneId !== scene.id || !Number.isInteger(max) || max < 1) return null;
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === "string"))) return null;
  const allowed = ids ? new Set(ids) : null;
  const read = () => markedTargets(scene, allowed);
  const valid = list => (list.length > 0 || allowEmpty === true) && list.length <= max;
  const initial = read();
  if (useCurrent && initial.length && valid(initial)) return initial;

  const hint = max === 1 ? "Bersaglia un token sulla mappa" : "Bersaglia i token sulla mappa";
  const content = (text ? "<p>" + escape(text) + "</p>" : "") +
    "<p>" + hint + " <kbd>T</kbd></p><strong data-khz-marked></strong>";
  let app;
  const refresh = () => {
    if (!app?.element) return;
    const list = read();
    const label = app.element.querySelector("[data-khz-marked]");
    const button = app.element.querySelector('button[data-action="use"]');
    if (label) label.textContent = list.length > max ? "Seleziona al massimo " + max :
      list.length === 1 ? "1 bersaglio valido" : list.length + " bersagli validi";
    if (button) button.disabled = !valid(list);
  };
  let closed = false;
  const targeting = Hooks.on("targetToken", user => { if (user.id === game.user.id) refresh(); });
  const teardown = Hooks.on("canvasTearDown", () => { closed = true; void app?.close(); });
  try {
    const answer = await foundry.applications.api.DialogV2.wait({
      window: {title: escape(title)}, position: {width: 330, top: 72},
      classes: ["khuzoe-choice"], modal: false, rejectClose: false, content,
      render: (_event, dialog) => {
        app = dialog;
        if (closed || scene !== globalThis.canvas?.scene) void dialog.close();
        else refresh();
      },
      buttons: [
        {action: "use", label: "Conferma", callback: read},
        {action: "skip", label: "Annulla", callback: () => false}
      ]
    });
    if (closed || scene !== globalThis.canvas?.scene || !Array.isArray(answer) || !valid(answer)) return null;
    return answer;
  } finally {
    Hooks.off("targetToken", targeting);
    Hooks.off("canvasTearDown", teardown);
  }
}
