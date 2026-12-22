import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {CANNON_SIZE, MODULE, artwork, associations, cannonFreeMax, cannonsPerAction, cannonPool, isProp, modes, moods, propImage, remaining, settings, spellPools, thunderPool, values, woodlandMaximum} from "./summon-profiles.mjs";
import {withDocumentLock} from "./operation-locks.mjs";

const esc = s => String(s ?? "").replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const preview = src => /\.(?:webm|mp4|m4v|ogv)(?:$|[?#])/i.test(src)
  ? `<video src="${esc(src)}" width="36" height="36" muted autoplay loop playsinline></video>`
  : `<img src="${esc(src)}" width="36" height="36" alt="">`;
const options = rows => rows.map(([v, s]) => `<option value="${esc(v)}">${esc(s)}</option>`).join("");
export const select = (name, label, rows) => `<label class="form-group"><span>${esc(label)}</span><select name="${name}">${options(rows)}</select></label>`;
export async function summonDialog(title, content, accept, render) {
  return foundry.applications.api.DialogV2.wait({window: {title}, position: {width: 490}, content,
    buttons: [{action: "ok", label: accept, default: true, callback: (_event, _button, dialog) => new FormData(dialog.element.querySelector("form") ?? dialog.element)},
      {action: "cancel", label: "Annulla", callback: () => false}],
    render: (_event, dialog) => render?.(dialog.element),
    rejectClose: false
  });
}

export async function configureSummon(item, def) {
  if (!item.isOwner && !game.user.isGM) throw Error("Serve il proprietario della capacità per configurarla.");
  if (isProp(def.key)) {
    const variants = def.key === "hand" ? [["hand", "Mano Tonante"]] : Object.entries(modes);
    const content = "<p>Puoi sfogliare i file, usare il token selezionato sulla scena o trascinare un Actor sulla riga per copiarne l’immagine.</p>" + variants.map(([key, title]) =>
      `<div class="form-group" data-slot="${key}"><span data-preview="${key}">${preview(propImage(item, key))}</span><label>${esc(title)}</label><div class="form-fields"><input name="${key}" aria-label="${esc(title)}" placeholder="Immagine predefinita" value="${esc(settings(item).images?.[key])}"><button type="button" data-image="${key}" title="Sfoglia immagini" aria-label="Sfoglia immagini"><i class="fa-solid fa-folder-open"></i></button><button type="button" data-token title="Usa il token selezionato" aria-label="Usa il token selezionato"><i class="fa-solid fa-crosshairs"></i></button></div></div>`).join("");
    const form = await summonDialog(`Aspetto · ${item.name}`, content, "Salva immagini", el => {
      for (const button of el.querySelectorAll("[data-image]")) {
        const field = el.querySelector(`[name="${button.dataset.image}"]`);
        const row = button.closest("[data-slot]"), artworkPreview = row.querySelector("[data-preview]");
        field.onchange = () => { artworkPreview.innerHTML = preview(field.value || artwork[button.dataset.image]); };
        const setImage = path => { field.value = path; field.onchange(); };
        button.onclick = () => new foundry.applications.apps.FilePicker.implementation({type: "imagevideo", current: field.value,
          callback: setImage}).browse();
        row.querySelector("[data-token]").onclick = () => {
          const tokens = globalThis.canvas?.tokens?.controlled ?? [];
          if (tokens.length !== 1) return khuzoeLog.info("Seleziona un token sulla scena per copiarne l’immagine.");
          setImage(tokens[0].document.texture.src);
        };
        row.ondragover = event => event.preventDefault();
        row.ondrop = async event => {
          event.preventDefault(); event.stopPropagation();
          const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
          if (!["Actor","Token"].includes(data.type) || !data.uuid) return;
          const source = await fromUuid(data.uuid);
          const src = source?.documentName === "Actor" ? source.prototypeToken?.texture?.src ?? source.img : source?.texture?.src;
          if (src) setImage(src);
        };
      }
    });
    if (!form) return false;
    await item.setFlag(MODULE, "summonConfig", {images: Object.fromEntries(variants.map(([k]) => [k, String(form.get(k) ?? "").trim()]))});
    return true;
  }
  const actors = values(game.actors).filter(a => a.visible && !a.flags?.[MODULE]?.campaignSummon).sort((a,b) => a.name.localeCompare(b.name));
  const linked = (settings(item).actors ?? []).map(row => ({...row}));
  const content = `<p>Trascina un Actor dalla directory o da un compendio, oppure sceglilo dall’elenco.</p><div class="form-group">${select("source", "Actor del mondo", [["", "Scegli un Actor"], ...actors.map(a => [a.uuid, a.name])])}<button type="button" data-add>Aggiungi</button></div><div data-links style="min-height:3em;border:1px dashed var(--color-border-light-2);padding:.5em"></div>`;
  const form = await summonDialog(`Actor evocati · ${item.name}`, content, "Salva associazioni", el => {
    const list = el.querySelector("[data-links]");
    function paint() {
      list.replaceChildren();
      linked.forEach((a, i) => {
        const row = document.createElement("div");
        row.className = "form-group";
        const label = document.createElement("span"); label.textContent = a.name; row.append(label);
        if (def.key === "spirit") {
          const field = document.createElement("select");
          field.setAttribute("aria-label", "Temperamento");
          field.innerHTML = options([["", "Tutti i temperamenti"], ...Object.entries(moods)]);
          field.value = a.mode || ""; field.onchange = () => { a.mode = field.value; }; row.append(field);
        }
        const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Rimuovi";
        remove.onclick = () => { linked.splice(i, 1); paint(); }; row.append(remove); list.append(row);
      });
      if (!linked.length) list.textContent = "Trascina qui l’Actor.";
    }
    async function add(actor) {
      if (actor?.flags?.cat?.summon?.sourceActor) actor = await fromUuid(actor.flags.cat.summon.sourceActor);
      if (actor?.documentName !== "Actor" || actor.isToken || actor.flags?.cat?.summon) return khuzoeLog.warn("Scegli un Actor dalla directory o dal compendio.");
      if (def.key === "nythera") linked.length = 0;
      if (!linked.some(x => x.uuid === actor.uuid)) linked.push({uuid: actor.uuid, name: actor.name, mode: "",
        image: actor.prototypeToken?.texture?.src ?? actor.img, width: actor.prototypeToken?.width ?? 1, height: actor.prototypeToken?.height ?? 1});
      paint();
    }
    el.querySelector("[data-add]").onclick = async () => { const uuid = el.querySelector('[name="source"]').value; if (uuid) await add(await fromUuid(uuid)); };
    list.ondragover = event => event.preventDefault();
    list.ondrop = async event => {
      event.preventDefault(); event.stopPropagation();
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (data.type === "Actor" && data.uuid) await add(await fromUuid(data.uuid));
    };
    paint();
  });
  if (!form) return false;
  await item.setFlag(MODULE, "summonConfig", {actors: linked});
  if (game.user.isGM) await withDocumentLock(game.world, "summon-assignments", async () => {
    const list = game.settings.get(MODULE, "summonActorAssignments").filter(row => row.item !== item.uuid);
    if (linked.length) list.push({item: item.uuid, actors: linked.map(row => row.uuid)});
    await game.settings.set(MODULE, "summonActorAssignments", list);
  });
  return true;
}

export async function pickPoint(actor, image, label, size = 1) {
  if (!canvas?.scene) throw Error("Apri una scena per posizionare il token.");
  const token = actor.getActiveTokens?.()?.[0]?.document ?? {width: 1, rotation: 0};
  const centerpoint = token.object?.center ?? canvas.stage.pivot;
  const aim = await toolkit().utils.crosshairUtils.aimCrosshair({token, centerpoint, maxRange: 0, drawBoundries: false,
    checkOverlap: false, trackDistance: false, crosshairsConfig: {icon: image, label, anchorTopLeft: false,
      resolution: size < 1 ? 4 : size % 2 ? 1 : -1, shape: size < 1 ? "rect" : "circle", size: size * canvas.dimensions.distance / 2}});
  return aim && !aim.cancelled ? {x: aim.x, y: aim.y, elevation: Number(token.elevation ?? 0)} : null;
}

import {companion} from "./blocks/companions.mjs";
import {batchProfile} from "./summon-profiles.mjs";
export async function planSummon(item, def, activeCount, preview) {
  const actor = item.actor, key = def.key;
  if (!isProp(key) && !associations(item).length && !(await configureSummon(item, def))) return;
  const sources = associations(item);
  if (!isProp(key) && !sources.length) throw Error("Associa almeno un Actor alla capacità.");
  const cost=companion("payment",{kind:key,level:def.level??0});
  const slots = spellPools(actor,cost.minimum);
  const payments = slots.map(s => [s.key, `Slot ${s.level}°${s.key === "pact" ? " del Patto" : ""} (${s.available})`]);
  const fields = [];
  if (key === "cannon") {
    const free = cannonFreeMax(actor) - Number(cannonPool(actor, item).system?.uses?.spent ?? 0);
    if (free > 0) payments.unshift(["free", `Uso gratuito (${free})`]);
    fields.push(select("mode", "Cannone", Object.entries(modes)));
  }
  if (cost.slot) {
    if (!payments.length) throw Error("Usi e slot disponibili esauriti.");
    fields.push(select("payment", "Risorsa", payments));
  }
  if (key === "cannon" && cannonsPerAction(actor) > 1) {
    fields.push(select("second", "Seconda torretta", [["", "Nessuna"], ...Object.entries(modes)]),
      select("secondPayment", "Risorsa della seconda torretta", payments));
  }
  if (cost.charges && remaining(thunderPool(actor)) < cost.charges) throw Error("Servono "+cost.charges+" Cariche Tonanti.");
  if (cost.uses && remaining(item)<cost.uses) throw Error("Nythera ha esaurito l’uso per questo riposo lungo.");
  if (key === "nythera" && activeCount) fields.push("<p>La nuova evocazione sostituirà la Nythera già in scena.</p>");
  if (key === "spirit") fields.push(select("mode", "Temperamento", Object.entries(moods)));
  if (key === "fey" || key === "spirit") fields.push(select("source", "Actor", sources.map(a => [a.uuid, a.name])));
  if (key === "woodland") {
    fields.push(select("base", "Gruppo al livello base", [[1,"1 fata · GS 2"],[2,"2 fate · GS 1"],[4,"4 fate · GS ½"],[8,"8 fate · GS ¼"]]));
    sources.forEach((a,i) => fields.push(`<label class="form-group"><span>${esc(a.name)}</span><input type="number" name="count${i}" value="${i ? 0 : 1}" min="0" max="24" step="1"></label>`));
  }
  if (def.level && values(actor.concentration?.effects).length) fields.push("<p>Il lancio riuscito sostituisce la concentrazione precedente se hai raggiunto il tuo limite.</p>");
  const form = await summonDialog(item.name, fields.join("") || "<p>Scegli dove piazzare il token sulla scena.</p>", "Scegli posizione", el => {
    if (key !== "spirit") return;
    const mode = el.querySelector('[name="mode"]'), source = el.querySelector('[name="source"]');
    const refresh = () => { source.innerHTML = options(associations(item, mode.value).map(a => [a.uuid, a.name])); };
    mode.onchange = refresh; refresh();
  });
  if (!form || preview?.closed || (preview && preview.scene !== canvas.scene)) return;
  const mode = form.get("mode") || key, payment = form.get("payment"), base = Number(form.get("base"));
  if (key === "spirit" && !associations(item, mode).some(a => a.uuid === form.get("source"))) throw Error("Associa un Actor per il temperamento scelto.");
  const selected = key === "woodland" ? sources.flatMap((s,i) => {
    const n = Number(form.get(`count${i}`)); if (!Number.isInteger(n) || n < 0 || n > 24) throw Error("Quantità non valida.");
    return Array(n).fill(s.uuid);
  }) : [form.get("source") || sources[0]?.uuid || null];
  if (key === "cannon" && form.get("second")) selected.push(null);
  const level = slots.find(s => s.key === payment)?.level ?? def.level;
  const batch=batchProfile(actor,key,woodlandMaximum(level,base));
  if (!selected.length || selected.length > batch.maximum) throw Error("La quantità scelta supera il gruppo disponibile per questo slot o è zero.");
  const sceneId = canvas.scene?.id;
  const placements = [];
  for (const [i, uuid] of selected.entries()) {
    const model = sources.find(a => a.uuid === uuid);
    if (uuid && !model) throw Error("L’Actor associato non è disponibile. Aggiorna l’associazione.");
    const variant = key === "cannon" && i ? form.get("second") : mode;
    const linked = model ? fromUuidSync(model.uuid, {strict: false}) : null;
    const prototype = linked?.prototypeToken;
    const img = isProp(key) ? propImage(item, variant) : prototype?.texture?.src ?? model.image ?? linked?.img ?? item.img;
    const width = key === "cannon" ? CANNON_SIZE : key === "hand" ? 2 : (prototype?.width ?? model?.width ?? 1);
    const height = isProp(key) ? width : (prototype?.height ?? model.height ?? width);
    const point = await pickPoint(actor, img, `${model?.name ?? modes[variant] ?? item.name} (${i + 1}/${selected.length})`, width);
    if (!point || preview?.closed || sceneId !== canvas.scene?.id) return;
    preview?.add(i, point, img, {width, height});
    placements.push({uuid, mode: variant, payment: key === "cannon" && i ? form.get("secondPayment") : payment, ...point});
  }
  return {sceneId, mode, payment, base, placements};
}
