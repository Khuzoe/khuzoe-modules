import {scope} from "./provider.mjs";

// A result belongs to this usage card. Never infer it from the presence
// of an effect with the same name on an actor or from the current selection.
export async function publishResolution(w,ids=[]) {
  if (!w.itemCardId || w.aborted || w.workflowOptions?.khuzoeInternalActivity || !w.savesResolved && !ids?.length) return;
  const card=game.messages.get(w.itemCardId);
  if (!card?.isAuthor && !game.user?.isGM) return;
  if (!card?.update) return;
  const patch={};
  if (w.savesResolved && !card.flags?.[scope]?.savesResolved) patch["flags."+scope+".savesResolved"]=true;
  if (ids?.length) patch["flags."+scope+".resolvedEffects"]=ids;
  if (!Object.keys(patch).length) return;
  try { await card.update(patch); }
  catch(error) { console.warn("Khuzoe | Stato di applicazione della carta",error); }
}

export function markResolvedEffects(message,root) {
  const resolved=message.flags?.[scope]?.resolvedEffects;
  if (!message.isContentVisible || !Array.isArray(resolved) || !resolved.length) return;
  // D&D5e builds the interactive list on connection from <option> elements.
  // Remove only confirmed entries, before or after that conversion. A hidden
  // tray would keep listening to changes in the GM's selected tokens.
  for (const tray of root.querySelectorAll("effect-application")) {
    const rows=Array.from(tray.querySelectorAll("option, .effects > .effect[data-id]"));
    const done=rows.filter(row=>resolved.includes(row.dataset.id??row.value));
    if (!done.length) continue;
    if (done.length===rows.length) tray.remove();
    else for(const row of done) row.remove();
  }
}
