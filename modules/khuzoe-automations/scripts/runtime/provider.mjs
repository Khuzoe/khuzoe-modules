// The only boundary allowed to read the optional legacy module. Never publish a global.
let local;
// Only the user's cancellation of a pending choice may interrupt a native use.
// A legacy validation warning (range, number of targets, etc.) is advisory.
const cancelled=new WeakSet();
export function cancelChoice(w){
 if(local&&w&&typeof w==="object")cancelled.add(w);
 return true;
}
export const choiceCancelled=w=>cancelled.has(w);
export const toolkit=()=>local??globalThis.cat;
export const useRuntime=value=>{if(local&&local!==value)throw Error("Motore già avviato");local=value;};
export const nativeActive=()=>!!local;
export const scope="khuzoe-automations";
export const values=x=>Array.from(x?.values?.()??Object.values(x??{}));
export const doc=t=>t?.document??t;
export const effects=a=>[...new Set([...values(a?.effects),...Array.from(a?.allApplicableEffects?.()??[])])];
export const sourceFlags=d=>d?.flags?.cat;
export const primary=()=>game.user?.isGM&&(!game.users?.activeGM||game.user.id===game.users.activeGM.id);
export const escape=s=>foundry.utils.escapeHTML(String(s??""));
export const copy=x=>foundry.utils.deepClone(x);
export const gm=()=>game.users?.activeGM??values(game.users).find(u=>u.active&&u.isGM);
export function owner(a,fallback=true){
 // Sharing a sheet with another player should not move the character's
 // reactions and saving throws to whoever happens to be first in the list.
 let other;
 for(const u of values(game.users)){
   if(!u.active||u.isGM||!a?.testUserPermission?.(u,"OWNER"))continue;
   if(u.character&&(u.character===a||a.id&&u.character.id===a.id||a.uuid&&u.character.uuid===a.uuid))return u.id;
   other??=u.id;
 }
 return other??(fallback?gm()?.id:undefined);
}
export const actorToken=a=>doc(a?.token??a?.getActiveTokens?.(false,true)?.[0]);
