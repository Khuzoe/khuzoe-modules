import {compile,calc,ref} from "./core.mjs";
import {itemLinks as gear} from "./gear.mjs";
import {itemLinks as party} from "./party.mjs";

export const itemLinks=Object.freeze(Object.fromEntries(
 [...new Set([...Object.keys(party),...Object.keys(gear)])].map(key=>
   [key,Object.freeze([...new Set([...(party[key]??[]),...(gear[key]??[])])])])));
const actions=["perlaregina","muoverelepedine","duplicita","lilasfeylink","lilasprovokingallure",
 "lilasdutyofloyalty","lilastidyingword","boondelcambiodiscena","taglioattraversolospazio","bladesongsuprema",
 "boondellasintoniarapida","fratturaarcana","bolladeltempo","manipolazionegravitazionale","trascendenzadelmythallar",
 "switchrapido","lamadelvento","astralaegis","bendthespoon","psychiccrush","telekineticcrush","primula","anellodellacostituzione"];
const more=["lamadelvento","astralaegis","primula","anellodellacostituzione"];
const npc=["naniss-p-come-azione-bonus-na","naniss-p-naniss-effettua-tre","spirito-elementale-fatato-p-lo-spirito-effettua-d"];
const i=k=>ref("input."+k),or=(...x)=>calc("or",...x),and=(...x)=>calc("and",...x);
const multi=k=>calc("eq",k,"multiattack");
export const rules=[{id:"campaign.command",on:"action.inspect",steps:[
 {op:"set",as:"npc",args:{value:and(i("npc"),or(calc("includes",npc,i("identifier")),
   and(or(multi(i("identifier")),multi(i("name"))),i("psychic"))))}},
 {op:"return",args:{value:{available:or(ref("npc"),calc("includes",actions,i("name")),calc("startsWith",i("name"),"chronolometer")),
   additional:calc("includes",more,i("name"))}}}
]}];
export const plans=compile(rules);
