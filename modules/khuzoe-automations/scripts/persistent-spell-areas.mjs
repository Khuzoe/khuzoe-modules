import {plans as legacy} from "./blocks/legacy-spells.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {runSyntheticActivityData} from "./activity-compat.mjs";
import {sceneUnitsPerFoot} from "./geometry.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {combatTurnKey} from "./combat-events.mjs";

const MODULE = "khuzoe-automations";
const HANDLER = "khuzoe-persistent-area";
const TYPE = `${MODULE}.terrain`;
const ref = {source: MODULE, rules: "2014", identifier: HANDLER};
const values = collection => Array.from(collection?.values?.() ?? collection ?? []);
const state = region => region?.flags?.[MODULE]?.spellArea;
const doc = token => token?.document ?? token;
const feetPixels = scene => Number(scene.grid.size) * sceneUnitsPerFoot(scene) / Number(scene.grid.distance);

let wrappedTerrain=false;
const nativeType="modifyMovementCost";
function nativeTerrain(wrapped,token,segment,...args){
  const region=this.behavior?.parent,area=state(region);
  if(!area)return wrapped(token,segment,...args);
  const target=doc(token);
  if(area.mobile){
    const source=region.parent.tokens.get(area.sourceTokenId);
    if(!source||source.uuid===target?.uuid||area.exempt?.includes(target?.id))return [];
    if(area.enemiesOnly&&!toolkit()?.utils?.tokenUtils?.isEnemy?.(source,target))return [];
  }
  if(["fly","burrow","teleport","catForce"].includes(segment?.action))return [];
  return [{name:"difficulty",difficulty:2}];
}

/** A terrain cost applies to the segment inside the area, not to the actor's speed. */
export function registerSpellTerrainType() {
  const Base = globalThis.foundry?.data?.regionBehaviors?.RegionBehaviorType;
  const models = globalThis.CONFIG?.RegionBehavior?.dataModels;
  // A custom RegionBehavior type has to exist in the running server's
  // document type registry. Use the built-in type on v14 for new regions.
  if(models?.[nativeType]){
    if(!wrappedTerrain&&globalThis.libWrapper?.register){
      try{
        libWrapper.register(MODULE,"CONFIG.RegionBehavior.dataModels.modifyMovementCost.prototype._getTerrainEffects",nativeTerrain,"MIXED");
        wrappedTerrain=true;
      }catch(error){console.warn("Khuzoe | Terreno condizionale non disponibile",error);}
    }
    return true;
  }
  if (!Base || !models) return false;
  if (models[TYPE]?.prototype instanceof Base) return true;
  class SpellTerrain extends Base {
    /** Foundry initializes this schema at startup; spell state lives on the Region flags. */
    static defineSchema() {
      return {};
    }

    _getTerrainEffects(token, segment) {
      const region = this.behavior.parent;
      const area = state(region);
      if (!area || ["fly", "burrow", "teleport", "catForce"].includes(segment.action)) return [];
      const target = doc(token);
      const source = region.parent.tokens.get(area.sourceTokenId);
      if (area.mobile && (target?.uuid === source?.uuid || area.exempt?.includes(target?.id))) return [];
      if (area.enemiesOnly && (!source || !toolkit().utils.tokenUtils.isEnemy(source, target))) return [];
      return [{name: "difficulty", difficulty: 2}];
    }
  }
  models[TYPE] = SpellTerrain;
  CONFIG.RegionBehavior.typeLabels ??= {};
  CONFIG.RegionBehavior.typeLabels[TYPE] = "Terreno difficile (Khuzoe)";
  return true;
}

function circle(token, radius) {
  const ppf = feetPixels(token.parent), grid = Number(token.parent.grid.size);
  return {type: "ellipse", x: token.x + token.width * grid / 2, y: token.y + token.height * grid / 2,
    radiusX: radius * ppf, radiusY: radius * ppf, rotation: 0, hole: false};
}

export async function createSpellArea(workflow, item, {rule, controller, radius, mobile = false, enemiesOnly = false, seconds = 60, zone, anchor} = {}) {
  if ((!zone || zone.terrain) && !registerSpellTerrainType()) {
    khuzoeLog.error(`${item.name}: il comportamento di terreno Khuzoe non è stato registrato in questo client. Ricarica Foundry.`);
    return;
  }
  const source = doc(workflow.token);
  if (!source?.parent) return;
  const scene = source.parent;
  let shape, placedRegion;
  if (mobile || rule === "earth-tremor") shape = circle(source, radius);
  else {
    const template = (workflow.templateUuid ? await fromUuid(workflow.templateUuid) : null)
      ?? workflow.template?.document ?? workflow.template;
    if(!template&&zone&&anchor?.parent===scene)shape=circle(anchor,radius);
    else if (!template) { khuzoeLog.warn(`${item.name}: area non disponibile; disegna il terreno con lo strumento Regioni.`); return; }
    else if (template.documentName === "Region" || template.constructor?.documentName === "Region") {
      placedRegion = template;
    } else {
    const ppf = feetPixels(scene);
    if (rule === "grease") {
      const angle = Number(template.direction ?? 0) * Math.PI / 180;
      const distance = template.distance == null ? 10 * Math.SQRT2 * ppf
        : Number(template.distance) * Number(scene.grid.size) / Number(scene.grid.distance);
      const side = distance / Math.SQRT2;
      shape = {type: "rectangle", x: template.x + Math.cos(angle) * distance / 2 - side / 2,
        y: template.y + Math.sin(angle) * distance / 2 - side / 2,
        width: side, height: side, rotation: Number(template.direction ?? 0) - 45, hole: false};
    } else shape = {type: "ellipse", x: template.x, y: template.y, radiusX: radius * ppf, radiusY: radius * ppf, rotation: 0, hole: false};
    }
  }
  if(zone?.length&&shape){
    const scale=feetPixels(scene),width=zone.length*scale,height=zone.width*scale;
    shape={type:"rectangle",x:shape.x-width/2,y:shape.y-height/2,width,height,rotation:0,hole:false};
  }else if(zone?.square&&shape)shape={type:"rectangle",x:shape.x-shape.radiusX,y:shape.y-shape.radiusY,width:2*shape.radiusX,height:2*shape.radiusY,rotation:0,hole:false};
  if (!controller) {
    [controller] = await toolkit().utils.effectUtils.createEffects(item.actor, [{name: `${item.name}: terreno`, img: item.img,
      origin: item.uuid, type: "base", system: {changes: []},
      duration: {value: seconds || null, units: "seconds", expiry: "sourceStart", expired: false},
      flags: {dae: {stackable: "multi", expiryMode: "delete", specialDuration: []}}
    }], {rules: "2014"});
  }
  if (!controller) return;
  const area = {...zone, ...(zone?{controller:controller.uuid}:{}), rule, radius, mobile, enemiesOnly, sourceTokenId: source.id,
    itemUuid: item.uuid, activityId: workflow.activity?.id,
    saveDC: Number(workflow.castData?.saveDC ?? toolkit().utils.activityUtils?.getSaveDC?.(workflow.activity)
      ?? workflow.activity?.save?.dc?.value ?? item.actor?.system?.attributes?.spell?.dc ?? 10)};
  const native=!!globalThis.CONFIG?.RegionBehavior?.dataModels?.[nativeType];
  const terrain=(!zone||zone.terrain)&&(!native||wrappedTerrain||!mobile);
  const behavior=native?{name:"Terreno difficile",type:nativeType,system:{difficulties:{walk:zone?.cost??2}}}:
    {name:"Terreno difficile",type:TYPE,system:{}};
  let region = placedRegion;
  if (region) {
    // D&D5e v5 can supply a Region instead of a MeasuredTemplate. Reuse its
    // actual shape; a second Region would duplicate Grease saves and terrain.
    const legacyIds = new Set(values(workflow.activity?.flags?.cat?.placed?.region?.activities).map(entry => entry.id));
    const activities = values(region.flags?.cat?.activities).filter(entry =>
      rule !== "grease" || !legacyIds.has(entry.uuid?.split(".").at(-1)));
    const regionRefs = values(region.flags?.cat?.macros?.region).filter(entry => entry.source !== MODULE || entry.identifier !== HANDLER);
    const combatRefs = values(region.flags?.cat?.macros?.combat).filter(entry => entry.source !== MODULE || entry.identifier !== HANDLER);
    await updateDocumentSafely(region, {
      [`flags.${MODULE}.spellArea`]: area,
      "flags.cat.activities": activities,
      "flags.cat.macros.region": [...regionRefs, ref], "flags.cat.macros.combat": [...combatRefs, ref]
    });
    if (terrain&&!values(region.behaviors).some(entry => [TYPE,nativeType].includes(entry.type))) {
      await toolkit().utils.documentUtils.createEmbeddedDocuments(region, "RegionBehavior", [behavior]);
    }
  } else [region] = await toolkit().utils.documentUtils.createEmbeddedDocuments(scene, "Region", [{
    name: zone?.label?item.name+" · "+zone.label:zone?item.name:`${item.name}: terreno difficile`, shapes: [shape], color: "#8b9e69", visibility: 2,
    elevation: {bottom: Number(anchor?.elevation??source.elevation??0), top: Number(anchor?.elevation??source.elevation??0)+(zone?.height??0.1)},
    behaviors: terrain?[behavior]:[],
    flags: {
      cat: {identifier: HANDLER, macros: {region: [ref], combat: [ref]}},
      [MODULE]: {spellArea: area}
    }
  }]);
  if (region) await toolkit().utils.documentUtils.makeDependent(controller, [region]);
  if(region&&zone?.lamp){
    const loc=region.shapes?.[0]??shape;
    if(loc&&Number.isFinite(loc.x)&&Number.isFinite(loc.y)){
      const lamps=await toolkit().utils.documentUtils.createEmbeddedDocuments(scene,"AmbientLight",[{
       x:Math.round(loc.x),y:Math.round(loc.y),config:{bright:zone.lamp[0],dim:zone.lamp[1],walls:true}
      }]);
      if(lamps?.length)await toolkit().utils.documentUtils.makeDependent(controller,lamps);
    }
  }
  return region;
}

export async function moveSpellAreas(token) {
  if (!token?.parent || !game.user.isGM) return;
  for (const region of values(token.parent.regions)) {
    const area = state(region);
    if (!area?.mobile || area.sourceTokenId !== token.id) continue;
    await updateDocumentSafely(region, {shapes: [circle(token, area.radius)],
      elevation: {bottom: Number(token.elevation ?? 0), top: Number(token.elevation ?? 0) + (area.height??0.1)}});
  }
}

async function greaseSave(region, token, pass, context = {}) {
  token = doc(token);
  const area = state(region);
  if (area?.rule !== "grease" || !token?.actor) return;
  return withDocumentLock(region, `grease:${token.uuid}`, async () => {
    const turn = combatTurnKey(context);
    const key = `${token.id}:${pass}`;
    const stamps = region.flags?.[MODULE]?.areaStamps ?? {};
    // Grease requires a save on every entry, not merely the first one per turn.
    return legacy.run("legacy.grease.move",{phase:pass,turn:turn??null,seen:stamps[key]===turn,dc:area.saveDC??null},{
      "save.roll":async({ability,dc})=>{
        const item=await fromUuid(area.itemUuid);
        if(!item)return null;
        const result=await runSyntheticActivityData({
          _id:"KhzGreaseRepeat1",type:"save",name:item.name+": equilibrio",
          activation:{type:"special",override:true},consumption:{targets:[],spellSlot:false},
          duration:{units:"inst",override:true},range:{units:"any",override:true},
          target:{override:true,prompt:false,affects:{type:"creature",count:"1"},template:{}},
          save:{ability:[ability],dc:{calculation:"",formula:String(dc)}},
          damage:{parts:[],onSave:"none"},effects:[],midiProperties:{automationOnly:true}
        },item,[token]);
        if(!result||result.aborted)return null;
        return !values(result.failedSaves).some(target=>doc(target)?.uuid===token.uuid);
      },
      "condition.apply":({status})=>toolkit().utils.actorUtils.applyConditions(token.actor,[status]),
      "turn.record":()=>updateDocumentSafely(region,{[`flags.${MODULE}.areaStamps`]:{
        ...Object.fromEntries(Object.entries(region.flags?.[MODULE]?.areaStamps??{}).filter(([,stamp])=>stamp===turn)),[key]:turn
      }})
    });
  });
}

export function registerPersistentSpellAreas(api, trigger) {
  const invoke=async(region,token,phase,context)=>{
    if(state(region)?.engine34)return trigger?.(region,token,phase,context);
    return greaseSave(region,token,phase,context);
  };
  return api.registerFnMacro({source: MODULE, rules: "2014", identifier: HANDLER,
    region: [{pass: "enter", macro: async ({document, tokens}) => {
      for (const token of values(tokens)) await invoke(document, token, "enter");
    }, priority: 50}, {pass: "passedThrough", macro: async ({document, tokens}) => {
      for (const token of values(tokens)) await invoke(document, token, "enter");
    }, priority: 50},{pass:"left",macro:async({document,tokens})=>{
      if(!state(document)?.engine34)return;
      for(const token of values(tokens))await trigger?.(document,token,"left");
    },priority:50}],
    combat: [{pass: "regionTurnEnd", macro: context => invoke(context.document, context.token, "end", context), priority: 50},
      {pass:"regionTurnStart",macro:context=>trigger?.(context.document,context.token,"start",context),priority:50}]
  });
}
