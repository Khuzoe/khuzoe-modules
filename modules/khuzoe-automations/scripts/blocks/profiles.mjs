// One registry for item matching, rule dispatch and external clients. Imports
// below contain only the authored tables, never engine hooks or actor models.
import {registerStandard} from "./standard-data.mjs";
import {registerFormulas} from "./formula-data.mjs";
import {summonSpecs} from "./scenes.mjs";
import {zones} from "../engine/zone-rules.mjs";
import {library} from "../engine/spell-library.mjs";
import {classDefinitions} from "../engine/class-library.mjs";
export const features=Object.freeze(["sculpt-spells","improved-abjuration","empowered-evocation","potent-spellcasting",
 "disciple-of-life","supreme-healing","blessed-healer","circle-of-mortality","dark-ones-blessing"]);
export const profileAlias=Object.freeze({2024:Object.freeze({spell:Object.freeze({"syluns-viper":"sylunes-viper"})})});
export function registerProfiles(register){
 const family=source=>(ids,properties,editions,type)=>register(ids,properties,editions,type,source);
 const add=family("standard");
 registerStandard(family("standard-data"));
 add("polymorph true-polymorph",{scene:"form"},[2014]);
 for(const id of Object.keys(summonSpecs))family("summonSpecs")(id,{scene:"summon",group:"cast"},[2014]);
 for(const id of Object.keys(zones))family("zone-rules")(id,{scene:"zone",group:"cast"},[2014]);
 add("counterspell",{event:"reaction"},[2014]);
 for(const id of features)family("traits")(id,{event:"trait"},[2014],"feat");
 registerFormulas(family("formula-data"));
 for(const feature of classDefinitions)family("class-library")(feature.id,{feature,group:feature.targets?"targets":"self",event:"class"},[feature.edition],"feat");
 for(const [id,spell] of Object.entries(library))
   family("spell-library")(id,{spell,group:"cast",...(spell.scene?{scene:spell.scene}:{})},[spell.edition]);
}
export function profiles(){
 const rows=[];
 registerProfiles((ids,properties,editions=[2014,2024],type="spell",source)=>{
  for(const id of ids.split(" "))for(const edition of editions)rows.push({id,edition,type,group:"targets",source,...properties});
 });
 return rows;
}
