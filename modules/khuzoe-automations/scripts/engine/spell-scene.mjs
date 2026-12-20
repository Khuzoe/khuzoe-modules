import {prompt,choose,doc,caster,tell,throwDice,list,hp,affect,askText} from "./spell-tools.mjs";
import {beginZone} from "./zones.mjs";
import {plans} from "../blocks/spells.mjs";
import {linkSpell} from "./effect-adapter.mjs";
import {sceneUnitsPerFoot} from "../geometry.mjs";
import {slideTokenFeet} from "../movement-compat.mjs";
import {nativeActive} from "../runtime/provider.mjs";
import {canMoveDirectly,forceMovement,isForcedPlacement,pushDistance} from "../runtime/forced-motion.mjs";
import {dialogUtils} from "../runtime/choices.mjs";
export async function makeArea(i,s){
 if(!s.area||i.cancelled())return;
 const area={...s.area,seconds:s.seconds,level:s.level,focus:s.concentration};
 const result=await beginZone({...i,area});
 if(!result?.region)return;
 const region=result.region;
 if(area.count&&area.count>1&&game.user.isGM){
   const light=list(region.parent.lights).findLast(l=>l.x===Math.round(region.shapes?.[0]?.x)&&l.y===Math.round(region.shapes?.[0]?.y));
   if(light){
    const owner=await fromUuid(region.flags["khuzoe-automations"].spellArea.controller);
    const more=await region.parent.createEmbeddedDocuments("AmbientLight",Array.from({length:area.count-1},(_,n)=>({
     x:light.x+(n+1)*region.parent.grid.size,y:light.y,config:{bright:0,dim:10*sceneUnitsPerFoot(region.parent)}
    })));
    if(owner&&more.length)await linkSpell(owner,more);
   }
 }
 return result;
}
export async function relocate(i,s){
 const source=caster(i);
 const push=pushDistance(i.item);
 const route=plans.runSync("spell.relocate",{native:!!nativeActive(),feet:Number(push)||0,self:!!s.selfMove,count:i.targets.length});
 if(route.slide){
   for(const t of i.targets){
     if(i.cancelled())break;
     await slideTokenFeet(t,{sourceToken:source,item:i.item,distance:push});
   }
   return;
 }
 const tokens=route.caster?[source]:i.targets;
 const first=tokens[0],scene=first.parent;
 if(!scene||scene!==globalThis.canvas?.scene)return;
 const grid=scene.grid.size;
 const others=list(scene.tokens).filter(t=>t.object?.visible&&!tokens.includes(t));
 const f=await prompt(i,(others.length?'<label class="form-group">Sposta rispetto a un token sulla mappa<input type="checkbox" name="anchor"></label>':'')+
 ['X · destra','Y · basso','Quota · variazione nelle unità della scena'].map((l,n)=>'<label class="form-group">'+l+'<input type="number" step="any" name="p'+n+'" value="0"></label>').join(""),"Sposta");
 if(!f||i.cancelled()||canvas.scene!==scene)return;
 const anchor=!!f.get("anchor");
 const dest=anchor?(await dialogUtils.selectTargetDialog(i.item.name,"Scegli il token di destinazione.",others))?.result:null;
 if(anchor&&(!dest||i.cancelled()||canvas.scene!==scene))return;
 const dx=(dest?dest.x-first.x:0)+Number(f.get("p0"))*grid;
 const dy=(dest?dest.y-first.y:0)+Number(f.get("p1"))*grid;
 const dz=(dest?dest.elevation-first.elevation:0)+Number(f.get("p2"));
 if(![dx,dy,dz].every(Number.isFinite)||(!dx&&!dy&&!dz))return;
 const errors=[];
 for(const t of tokens){
   if(i.cancelled()||scene.tokens.get(t.id)!==t)continue;
   if(nativeActive()&&t!==source&&isForcedPlacement(i.item)){
     await forceMovement(t,{sourceToken:source,item:i.item,offset:[dx,dy,dz]});
     continue;
   }
   if(!canMoveDirectly(t)){errors.push(Error("Per questo spostamento serve il GM."));continue;}
   try{await t.update({x:Math.round(t.x+dx),y:Math.round(t.y+dy),elevation:t.elevation+dz},{animate:false});}
   catch(e){errors.push(e);}
 }
 return {errors};
}
export async function unlock(i){
 const scene=globalThis.canvas?.scene;
 if(!scene||!game.user.isGM)return tell(i,"Per agire sulla porta serve il GM.",true);
 const walls=list(scene.walls).filter(w=>w.door&&w.ds===CONST.WALL_DOOR_STATES.LOCKED);
 const choice=await choose(i,"Sblocca una porta",walls.map(w=>({label:w.name+" · "+w.c.join(", "),w})));
 if(choice&&canvas.scene===scene&&scene.walls.get(choice.w.id)===choice.w&&choice.w.ds===CONST.WALL_DOOR_STATES.LOCKED)
   await choice.w.update({ds:CONST.WALL_DOOR_STATES.CLOSED});
}
export async function identify(i){
 const targets=i.targets.length?i.targets:[caster(i)];
 for(const t of targets){
   const a=t.actor;
   if(!a.isOwner)continue;
   const opts=list(a.items).filter(item=>item.system.identified===false);
   const item=await choose(i,"Identifica · "+a.name,opts);
   if(item&&a.items.get(item.id)===item&&!i.cancelled())await item.update({"system.identified":true});
   if(!opts.length)await tell(i,a.name+" · "+(list(a.effects).filter(e=>e.origin&&!e.disabled).map(e=>e.name).join(", ")||"Nessun effetto visibile"),true);
 }
}
export async function bookmark(i,s){
 const a=i.item.actor;
 const entries=list(a.items).filter(x=>x.uuid!==i.item.uuid&&(!s.spellOnly||x.type==="spell"));
 const linked=await choose(i,"Associa un oggetto o un incantesimo",entries);
 if(!linked||i.cancelled())return;
 return {linked:linked.uuid,name:linked.name};
}
export async function inspectLocations(i){
 const seen=i.targets.filter(t=>t.object?.visible||game.user.isGM);
 if(seen.length)await tell(i,seen.map(t=>t.name+" ("+t.x+", "+t.y+")").join(" · "),true);
}
