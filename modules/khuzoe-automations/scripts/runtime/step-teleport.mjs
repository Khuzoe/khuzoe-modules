import {personalRecipients} from "../engine/selection.mjs";
import {distanceInScene} from "../movement-compat.mjs";
import {actorToken, doc, scope} from "./provider.mjs";
import {crosshairUtils} from "./scene.mjs";

const ranges = new Map([["misty-step", 30], ["far-step", 60]]);
let choosing = false;

function current(token) {
  const scene = globalThis.canvas?.scene;
  return !!scene && !!canvas.stage && token?.parent === scene && scene.tokens.get(token.id) === token;
}

async function choose(token, feet) {
  const scene = token.parent, grid = scene.grid;
  const range = distanceInScene(feet, token);
  const label = Number(range.toFixed(2)) + " " + (grid.units || "ft");
  ui.notifications.info("Teletrasporto · scegli sulla mappa la destinazione entro " + label + ". Esc per annullare.");
  while (current(token)) {
    const point = await crosshairUtils.aimCrosshair({token, crosshairsConfig: {label: "Teletrasporto"}});
    if (!point || point.cancelled || !current(token)) return;
    const origin = token.getCenterPoint();
    const position = token.getSnappedPosition({x: token.x + point.x - origin.x, y: token.y + point.y - origin.y});
    const center = token.getCenterPoint({x: position.x, y: position.y});
    if (![center.x, center.y].every(Number.isFinite)) return;
    // Keep the table's manual range override, including on metric scenes.
    if (!point.shiftKey && grid.measurePath([origin, center]).distance > range + 1e-6) {
      ui.notifications.warn("Oltre " + label + ". Scegli un altro punto o usa Maiusc + clic per confermare la distanza.");
      continue;
    }
    return {x: center.x, y: center.y};
  }
}

// Native preItemRoll runs before D&D5e creates a card or consumes the slot.
// Only commit the move after the player also accepts the system's cast dialog.
export async function prepareStepTeleport(workflow) {
  const item = workflow.item;
  const feet = ranges.get(item?.system?.identifier);
  if (!feet || item.type !== "spell" || item.flags?.cat?.automation?.source !== scope
    || workflow.aborted || workflow.workflowOptions?.khuzoeInternalActivity) return;
  if (choosing) return false;
  choosing = true;
  try {
    const destinations = new Map();
    for (const recipient of personalRecipients(workflow)) {
      const token = doc(recipient.parent ? recipient : actorToken(recipient.actor));
      if (!current(token)) {
        ui.notifications.warn("Teletrasporto · serve un token nella scena aperta.");
        return false;
      }
      const destination = await choose(token, feet);
      if (!destination) return false;
      destinations.set(token, destination);
    }
    if (!destinations.size) return false;
    workflow.khuzoeStepDestinations = destinations;
  } catch (error) {
    console.error("Khuzoe | Scelta del teletrasporto", error);
    ui.notifications.warn("Impossibile scegliere la destinazione. Lancio annullato.");
    return false;
  } finally {
    choosing = false;
  }
}
