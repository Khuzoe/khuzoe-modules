// Deliberately explicit. A similar name or a spell description is never
// sufficient to change someone else's actor.
import {registerProfiles,profileAlias} from "../blocks/profiles.mjs";
import {talent,talentRule} from "./talent-model.mjs";
import {subclass,subRule} from "./subclass-model.mjs";
import {definition} from "./class-model.mjs";
import {engineEdition, indexEdition} from "../editions.mjs";
const byKey = new Map();
export const normalize = s => String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const keyFor = (rules,type,id) => rules+":"+type+":"+normalize(id);
function add(ids, properties, editions=[2014,2024], type="spell") {
  for (const id of ids.split(" ")) for (const edition of editions) {
    const key=keyFor(edition,type,id);
    if (byKey.has(key)) throw Error("Duplicate mechanic "+key);
    indexEdition(type,id,edition);
    byKey.set(key, Object.freeze({id,edition,type,group:"targets",...properties}));
  }
}
registerProfiles(add);
for(const [edition,types] of Object.entries(profileAlias))for(const [type,aliases] of Object.entries(types))
 for(const [from,to] of Object.entries(aliases))byKey.set(keyFor(edition,type,from),byKey.get(keyFor(edition,type,to)));
export function standardRule(item) {
  const system=item?.system;
  if (!system?.identifier) return;
  const edition=engineEdition(item);
  const ft=talent(item);
  if(ft)return talentRule(ft);
  const sub=subclass(item);
  if(sub){
    // Existing activity bindings retain their original cost and toggle. A
    // newly generated subclass button owns its own post-choice payment.
    const prior=byKey.get(keyFor(edition,item.type,system.identifier));
    if(prior?.operation&&!item.flags?.["khuzoe-automations"]?.subOrigin&&
       !Array.from(system.activities?.values?.()??[]).some(a=>a.flags?.["khuzoe-automations"]?.subAction===sub.n))return prior;
    return subRule(sub);
  }
  const def=item.type==="feat"?definition(item):null;
  return byKey.get(keyFor(edition,item.type,def?.id??system.identifier));
}
export function standards() {return [...new Set(byKey.values())].map(v=>structuredClone(v));}
