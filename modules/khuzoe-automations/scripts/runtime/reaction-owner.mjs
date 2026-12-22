import {response} from "../blocks/response-events.mjs";
import {gm,values} from "./provider.mjs";

// Keep Foundry permissions and synthetic token identity at the boundary.
export function reactionOwner(actor){
 if(!actor)return null;
 const ids=new Set([actor.id,actor.uuid,actor.token?.actorId,actor.flags?.dnd5e?.originalActor].filter(Boolean));
 const facts={assigned:false,explicit:false,playerOwned:false,assignedOnline:[],explicitOnline:[],ownersOnline:[],
   gm:gm()?.id??(game.user?.isGM?game.user.id:null)};
 for(const user of values(game.users)){
   if(user.isGM||!actor.testUserPermission?.(user,"OWNER"))continue;
   const pc=user.character;
   const assigned=pc&&(pc===actor||ids.has(pc)||ids.has(pc.id)||ids.has(pc.uuid));
   const explicit=Number(actor.ownership?.[user.id])>=Number(globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER??3);
   facts.playerOwned=true;
   if(assigned)facts.assigned=true;
   if(explicit)facts.explicit=true;
   if(!user.active)continue;
   facts.ownersOnline.push(user.id);
   if(assigned)facts.assignedOnline.push(user.id);
   if(explicit)facts.explicitOnline.push(user.id);
 }
 return response("recipient",facts);
}
