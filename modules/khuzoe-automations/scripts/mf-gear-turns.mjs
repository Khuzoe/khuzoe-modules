import {scope} from "./runtime/provider.mjs";

// The cleanup in campaign-summons restores the moved ties and removes all
// extraRound entries on the next round. Keep tied order stable across inserts.
export async function grantExtraTurns(owner,tokens,{source,reason="pedine"}={}) {
  const c=game.combat, current=c?.combatant, scene=globalThis.canvas?.scene;
  if(!game.user?.isGM||!c?.started||!scene||c.scene?.id!==scene.id||current?.actor?.uuid!==owner?.uuid||
     !Number.isFinite(current?.initiative)||!tokens?.length||new Set(tokens.map(t=>t.id)).size!==tokens.length||
     tokens.some(t=>!t.actor||t.parent!==scene||scene.tokens.get(t.id)!==t))throw Error("Servono il GM, la scena e il turno corretti.");
  const round=c.round,score=current.initiative,remaining=c.turns.slice(c.turn+1);
  const tie=remaining.filter(t=>t.initiative===score), next=remaining.find(t=>t.initiative!=null&&t.initiative<score);
  const lower=next?(score+next.initiative)/2:score-1;
  const gap=(score-lower)/(tokens.length+1);
  if(score-gap===score||score-tokens.length*gap<=lower)throw Error("Impossibile inserire il turno a questa iniziativa.");
  const ids=[];
  const revert=async()=>{
    const keep=ids.filter(id=>!c.combatants?.get||c.combatants.get(id)?.flags?.[scope]?.extraRound===round);
    if(keep.length)await c.deleteEmbeddedDocuments("Combatant",keep);
    const restore=tie.filter(t=>t.initiative===lower);
    if(restore.length)await c.updateEmbeddedDocuments("Combatant",restore.map(t=>({_id:t.id,initiative:score,["flags."+scope+".-=extraTie"]:null})));
  };
  try{
    if(tie.length)await c.updateEmbeddedDocuments("Combatant",tie.map(t=>({_id:t.id,initiative:lower,
      ["flags."+scope+".extraTie"]:{round,original:score,temporary:lower}})));
    if(c.combatant?.id!==current.id||c.round!==round)throw Error("Il turno è cambiato.");
    const entries=tokens.map((t,i)=>({tokenId:t.id,sceneId:scene.id,actorId:t.actorId??t.actor.id,initiative:score-(i+1)*gap,
      flags:{[scope]:{extraRound:round,extraCaster:owner.uuid,extraReason:reason,extraSource:source?.uuid}}}));
    const added=await c.createEmbeddedDocuments("Combatant",entries);
    ids.push(...added.map(t=>t.id));
    if(added.length!==entries.length||c.combatant?.id!==current.id||c.round!==round)throw Error("Il turno aggiuntivo non è stato confermato.");
    return revert;
  }catch(e){await revert();throw e;}
}
