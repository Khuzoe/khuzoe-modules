export const id="khuzoe-dice";
export const sizes=[4,6,8,10,12,20,100];
export const choices={public:"Pubblico",gm:"Tu e GM",blind:"Solo GM",self:"Solo tu"};
export const defaults={body:"#942342",rim:"#efbc71",ink:"#fff0cf",material:"marble",path:"",audience:"all",quality:"auto",speed:1,scale:1,share:true,showTray:true,position:"middle"};
export function settings(){
  return {...defaults,...game.settings.get(id,"config")};
}
// Count only new dice. A Compact attack is an update to a usage card, then
// another update for damage. Rendering an old card must never play it again.
export function stream(emit){
  const cursors=new Map();
  function receive(doc,change){
    if(!doc?.id || change && !Object.hasOwn(change,"rolls"))return;
    if(!doc.visible || !doc.isContentVisible || doc.blind && doc.isAuthor && !game.user.isGM)return;
    const ka=doc.flags?.["khuzoe-automations"],hud=doc.flags?.["khuzoe-hud"];
    if(ka?.combatReport || hud?.reduced || hud?.reducedFrom || doc.flags?.[id]?.skip)return;
    const compact=ka?.compact;
    if(change && (!compact?.attack || doc.type!=="usage"))return;
    const rolls=doc.rolls;
    if(!rolls?.length)return;
    const from=cursors.get(doc.id) ?? (change && compact?.damage ? 1:0);
    if(from>=rolls.length)return;
    cursors.set(doc.id,rolls.length);
    if(cursors.size>384)cursors.delete(cursors.keys().next().value);
    const dice=[];
    for(let i=from;i<rolls.length&&dice.length<48;i++){
      const roll=rolls[i];
      if(roll?.options?.hidden || roll?.options?.secret || roll?.options?.ghost)continue;
      for(const die of roll?.dice??[]){
        const sides=die.faces;
        if(!sizes.includes(sides)||die.options?.hidden||die.options?.secret)continue;
        for(const r of die.results??[]){
          if(!Number.isInteger(r.result)||r.result<1||r.result>sides||r.hidden)continue;
          const dropped=!!(r.discarded||r.rerolled||r.active===false);
          if(sides===100){
            dice.push({sides:10,value:Math.floor(r.result/10)%10||10,percent:true,dropped},
              {sides:10,value:r.result%10||10,unit:true,dropped});
          }else dice.push({sides,value:r.result,dropped});
          if(dice.length>=48)break;
        }
        if(dice.length>=48)break;
      }
    }
    if(dice.length)emit(doc,dice);
  }
  return {receive,remove:doc=>cursors.delete(doc.id)};
}
// Only edit plain positive dice pools. Keep handwritten modifiers and
// arbitrary Foundry expressions intact when adding another die.
function pool(formula){
  const base=formula.replace(/\s/g,"");
  if(!base)return {dice:new Map(),bonus:0,adv:""};
  if(!/^(?:\d*d(?:100|20|12|10|8|6|4)(?:k[hl]1?)?)(?:\+\d*d(?:100|20|12|10|8|6|4)(?:k[hl]1?)?)*(?:[+-]\d+)?$/i.test(base))return null;
  let index=0,adv="";
  const dice=new Map();
  for(const match of base.matchAll(/(?:^|\+)(\d*)d(100|20|12|10|8|6|4)(k[hl]1?)?/ig)){
    if(match.index!==index)return null;
    index+=match[0].length;
    const n=Number(match[1]||1),s=Number(match[2]);
    if(n<1||n>999||dice.has(s))return null;
    if(match[3]){
      if(s!==20||n!==2)return null;
      adv=match[3].slice(0,2).toLowerCase();
    }
    dice.set(s,n);
  }
  const rest=base.slice(index);
  if(!dice.size || rest&&!/^[+-]\d+$/.test(rest))return null;
  return {dice,bonus:Number(rest||0),adv};
}
export function info(text){return pool(text)}
export function edit(text,op,value){
  const clean=text.trim(),p=pool(clean);
  if(!p){
    if(/^[+-]?\s*\d+$/.test(clean)){
      const n=Number(clean.replace(/\s/g,""));
      if(op==="bonus")return String(n+value);
      if(op==="more"||op==="adv")return edit("",op,value)+(n?(n>0?" + ":" - ")+Math.abs(n):"");
    }
    if(op==="bonus")return clean+(value>0?" + 1":" - 1");
    if(op==="more")return clean+" + 1d"+value;
    throw Error("Per questa formula modifica direttamente il testo.");
  }
  if(op==="bonus")p.bonus+=value;
  if(op==="adv"){
    if((p.dice.get(20)??0)>1&&!p.adv)throw Error("Usa un singolo d20 per il vantaggio.");
    p.adv=value===p.adv?"":value;
    p.dice.set(20,p.adv?2:1);
  }
  if(op==="more"||op==="less"){
    const n=(p.dice.get(value)||0)+(op==="more"?1:-1);
    if(value===20 && p.adv){p.adv="";p.dice.set(20,op==="more"?2:1)}
    else if(n>0)p.dice.set(value,n);
    else p.dice.delete(value);
  }
  const raw=[...p.dice].map(([s,n])=>n+"d"+s+(s===20?p.adv:"")).join(" + ");
  if(!raw)return p.bonus?String(p.bonus):"";
  return raw+(p.bonus?(p.bonus<0?" - ":raw?" + ":"")+Math.abs(p.bonus):"");
}
export async function rollFormula(text,mode){
  const formula=text.trim();
  if(!formula || formula.startsWith("/"))throw Error("Inserisci la formula, ad esempio 1d20 + 4.");
  const Message=CONFIG.ChatMessage.documentClass;
  const speaker=Message.getSpeaker();
  // A plain rack roll does not need to prepare the actor's roll data.
  const data=formula.includes("@") ? Message.getSpeakerActor(speaker)?.getRollData?.()??{} : {};
  for(const [,key] of formula.matchAll(/@([a-z0-9._]+)/ig)){
    if(foundry.utils.getProperty(data,key)==null)throw Error("Dato assente sulla scheda selezionata: @"+key);
  }
  const messageMode=mode||game.settings.get("core","messageMode");
  if(!Object.hasOwn(CONFIG.ChatMessage.modes,messageMode))throw Error("Seleziona la visibilità del tiro.");
  const roll=Roll.create(formula,data);
  // Foundry owns interactive rolls, blind mode, dice evaluation and delivery.
  return roll.toMessage({speaker},{messageMode});
}
