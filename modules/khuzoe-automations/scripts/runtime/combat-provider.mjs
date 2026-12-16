import {khuzoeLog} from "../diagnostics.mjs";
// Private boundary. Existing Midi hooks are registered only for the legacy path.
// Native events have their own namespace and can be awaited before changing HP.
let local;
export const combat=()=>local??globalThis.MidiQOL;
export function activateCombat(api){if(local)throw Error("Combattimento già avviato");local=api;}
export const nativeCombat=()=>!!local;
export const eventName=name=>name.replace(/^midi-qol\./,"khuzoe-automations.roll.");
export function listen(name,fn){
 if(!name.startsWith("midi-qol."))return globalThis.Hooks?.on?.(name,fn);
 const events=globalThis.Hooks;
 if(!events?.on)return;
 events.on(eventName(name),fn);
 if(!local)return events.on(name,fn);
}
export async function signal(phase,...args){
 const name=eventName("midi-qol."+phase);
 for(const entry of Array.from(Hooks.events[name]??[])){
   if(entry.once)Hooks.off(name,entry.id);
   try{
     if(await entry.fn(...args)===false)return false;
   }catch(error){
     const w=args[0]?.workflow??args[1]?.workflow??args[0];
     if(Array.isArray(w?.errors))w.errors.push(phase+" · "+error.message);
     console.error("Khuzoe | "+phase,error);
     khuzoeLog.warn("Khuzoe · Verifica manuale richiesta per "+phase);
   }
 }
 return true;
}
