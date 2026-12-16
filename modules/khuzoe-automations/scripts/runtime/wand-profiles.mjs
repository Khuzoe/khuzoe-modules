import {oldModules} from "./compat-cast.mjs";
import {preserveItem} from "./compatibility.mjs";
import {keyForItem, reviewed} from "./migration-signatures.mjs";
import {keptDecisions, planItem, references} from "./migration-world.mjs";
import {migrate} from "./migration-store.mjs";
import {primary, scope} from "./provider.mjs";

const action = "khuzoeLinkSheetProfiles";
let socket;

// Run the expensive checks only on click. Candidates have a matching catalog
// key, but only a verified input/model pair can appear in the confirmation.
export async function planWandProfiles(candidates, resolve) {
  const ready = [], skipped = [];
  if (!candidates.length) return {ready, skipped};
  const active = oldModules();
  const blocked = active.length ? "Moduli ancora attivi · " + active.join(", ")
    : !primary() && (!socket || !game.users?.activeGM) ? "Serve un GM collegato"
    : !globalThis.crypto?.subtle ? "La verifica richiede HTTPS o localhost" : "";
  if (blocked) return {ready, skipped: candidates.map(e => ({...e, reason: blocked}))};

  const cache = new Map(), linked = references(), kept = keptDecisions();
  for (const entry of candidates) {
    try {
      const row = await planItem(entry.item, resolve, cache, linked);
      if (row.state !== "ready") skipped.push({...entry, reason: row.reason});
      else if (kept.get(row.uuid) === row.beforeHash) skipped.push({...entry, reason: "Esclusa con Conserva"});
      else ready.push({...entry, beforeHash: row.beforeHash, afterHash: row.afterHash});
    } catch (error) {
      console.warn("Khuzoe | Verifica della scheda non riuscita", entry.item.name, error);
      skipped.push({...entry, reason: "Impossibile verificare la configurazione originale"});
    }
  }
  return {ready, skipped};
}

// The primary GM owns the private recovery journal. Accept only the caller's
// embedded Item IDs and the hashes they confirmed, never patches or flags.
// migrate() reconstructs each plan locally and compares both hashes again.
async function linkProfiles(actorId, selection, sender, resolve) {
  const actor = game.actors?.get(actorId);
  const allowed = () => primary() && actor && !actor.pack && !actor.isToken && game.actors.get(actorId) === actor
    && sender && (sender === game.user || (sender.active && (sender.isGM || actor.testUserPermission(sender, "OWNER"))))
    && !oldModules().length;
  if (!allowed() || !Array.isArray(selection) || !selection.length || selection.length > actor.items.size) {
    throw Error("Richiesta di collegamento non valida.");
  }
  const hashes = new Map();
  const rows = selection.map(({id, beforeHash, afterHash}) => {
    const item = actor.items.get(id);
    if (!item || item.parent !== actor || hashes.has(id)
      || ![beforeHash, afterHash].every(h => typeof h === "string" && /^[a-f0-9]{64}$/.test(h))) {
      throw Error("Selezione cambiata. Riapri la bacchetta.");
    }
    hashes.set(id, beforeHash);
    return {uuid: item.uuid, state: "ready", beforeHash, afterHash};
  });
  const authorize = item => allowed() && item.parent === actor && actor.items.get(item.id) === item
    && hashes.has(item.id) && reviewed[keyForItem(item)] && preserveItem(item)
    && !item.flags?.[scope]?.manualOnly && !item.flags?.[scope]?.compatibility
    && keptDecisions().get(item.uuid) !== hashes.get(item.id);
  const result = await migrate(rows, resolve, undefined, authorize);
  return result.filter(entry => entry.status === "done").map(entry => entry.uuid);
}

export function registerWandProfiles(resolve) {
  if (socket || !globalThis.socketlib) return;
  socket = socketlib.registerModule(scope);
  socket.register(action, function(actorId, selection) {
    const sender = game.users.get(this.socketdata?.userId);
    return linkProfiles(actorId, selection, sender, resolve);
  });
}

export async function applyWandProfiles(actor, ready, resolve) {
  const selection = ready.map(({item, beforeHash, afterHash}) => ({id: item.id, beforeHash, afterHash}));
  if (primary()) return linkProfiles(actor.id, selection, game.user, resolve);
  const gm = game.users?.activeGM;
  if (!gm || !socket) throw Error("Serve un GM collegato.");
  return socket.executeAsUser(action, gm.id, actor.id, selection);
}
