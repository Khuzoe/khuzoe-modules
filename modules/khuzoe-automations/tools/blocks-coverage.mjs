// Static provenance report for the exported rules. No engine entry points or
// Foundry globals. In particular, never infer a link from an item's label.
import {readFileSync,readdirSync} from "node:fs";
import {VERSION,inventory,requirements,manifest} from "../scripts/blocks/index.mjs";
import {profiles as standards,profileAlias} from "../scripts/blocks/profiles.mjs";
import {itemLinks} from "../scripts/blocks/campaign.mjs";
import {motionId} from "../scripts/blocks/motion.mjs";
function contextual(type,edition,key){
 const ids=[motionId(key,type)].filter(Boolean);
 if(type==="feat"&&Number(edition)===2014){
   if(["reckless-attack","second-wind","patient-defense"].includes(key))ids.push("policy.fallback-sheet");
   if(key==="bardic-inspiration")ids.push("policy.inspiration-die");
 }
 return ids;
}
import {definitionOf} from "../scripts/blocks/activation.mjs";
import {links as nativeLinks} from "../scripts/blocks/native.mjs";
import * as npcs from "../scripts/blocks/npc.mjs";
import {standardId} from "../scripts/blocks/standard.mjs";
import {sceneRuleIds,areaLifecycleIds} from "../scripts/blocks/scenes.mjs";
import {classRuleIds} from "../scripts/blocks/classes.mjs";
import {spellId,spellEventLinks,spellLifecycleIds} from "../scripts/blocks/spells.mjs";
import {recipeCommand} from "../scripts/blocks/recipes.mjs";
import {branches} from "../scripts/blocks/recipes-language.mjs";
import {subclassData} from "../scripts/engine/subclass-data.mjs";
import {talentData} from "../scripts/engine/talent-data.mjs";
import {links as legacyClasses} from "../scripts/blocks/legacy-classes.mjs";
import {links as legacySpells} from "../scripts/blocks/legacy-spells.mjs";
import {links as legacyParty} from "../scripts/blocks/legacy-party.mjs";
import {links as encounters} from "../scripts/blocks/encounters.mjs";
import {links as sheet} from "../scripts/blocks/sheet.mjs";
import {scalingLinks} from "../scripts/blocks/scaling.mjs";
import {links as rolls} from "../scripts/blocks/rolls.mjs";
import {links as progression} from "../scripts/blocks/progression.mjs";
import {grants,passiveEvents} from "../scripts/blocks/grants.mjs";
import {pilotRules} from "../scripts/engine/catalog.mjs";
import {links as forms,campaignLinks as formItems} from "../scripts/blocks/form-events.mjs";
import {links as effects} from "../scripts/blocks/effect-events.mjs";
import {links as responses,legacyLinks as interrupts,itemLinks as responseItems} from "../scripts/blocks/response-events.mjs";
import {links as companions} from "../scripts/blocks/companions.mjs";
import {links as featureEvents} from "../scripts/blocks/feature-events.mjs";
import {links as equipment} from "../scripts/blocks/equipment.mjs";

const traitPrograms={
 "sculpt-spells":["trait.sculpt-spells","trait.sculpt-target"],
 "improved-abjuration":["trait.improved-abjuration"],
 "empowered-evocation":["trait.damage"],"potent-spellcasting":["trait.damage"],
 "disciple-of-life":["trait.healing"],"supreme-healing":["trait.healing"],
 "blessed-healer":["trait.healing","trait.blessed-healer"],
 "circle-of-mortality":["trait.healing"],"dark-ones-blessing":["trait.dark-ones-blessing"]
};

const activity=["policy.eligible","policy.finish","policy.preselected","policy.transfer"];
function standardLinks(r){
 if(r.feature)return ["class",[...classRuleIds(r),"policy.class-use"],[]];
 if(r.scene)return ["scene."+r.scene,sceneRuleIds(r),[]];
 if(r.event==="trait")return ["trait",[...traitPrograms[r.id],...(["blessed-healer","dark-ones-blessing"].includes(r.id)?["trait.confirm"]:[])],[]];
 if(r.event==="reaction")return ["reaction",["reaction.spell","reaction.candidate","reaction.claim","reaction.interrupt"],[]];
 if(r.spell){
   const links=[spellId(r.id),...spellLifecycleIds(r.spell),...areaLifecycleIds(r.id)],host=[];
   if(r.spell.mechanic==="mischief")links.push("spell.action.mischief");
   const variants=[r.spell,...(r.spell.options??[])];
   if(variants.some(s=>s.area||s.lamp)){
     links.push("scene.area.shape");
     if(r.spell.area)links.push("scene.area.membership");

   }

   return ["library",links,host];
 }
 const route=r.operation?"operation":r.formula?"formula":r.aid?"aid":"effect";
 const ids=[standardId(r)];
 if(r.operation==="dispel")ids.push("policy.dispel");
 if(["powerHeal","poison","lesser"].includes(r.operation))ids.push("policy.condition");
 if(r.id==="absorb-elements")ids.push("reaction.claim","reaction.element","damage.resist","damage.predict","damage.adjust","trait.element-hit","trait.element-end");
 return [route,ids,[]];
}

function recipeRows(definitions,index,link){
 return definitions.map(d=>{
   const source=d.row?"talent."+d.row:"subclass."+d.n;
   const paths=d.recipe?branches(d.recipe):[];
   const records=index.get(source)??[];
   if(paths.length!==records.length)throw Error("Indice ricette incoerente · "+source);
   const detail=records.map(({branch,label,id,entry,setup,requires,pending,options,identifier,edition})=>{
     if(!paths[branch-1]||d.id!==identifier||d.edition!==edition)throw Error("Ramo incoerente · "+source);
     // A mixed branch may use individual commands via resolvePrepared. It
     // does not acquire a complete plan merely because those commands exist.
     const commands=[];
     if(!id)for(const step of paths[branch-1].steps){
       const command=recipeCommand(step,!!d.row);
       if(command)commands.push("recipe.op."+command.key);
     }
     return {branch,label:label??"",entry,setup,program:id,commands,requires:[...requires],pending:[...pending],options:options?.length??0};
   });
   const roots=detail.flatMap(b=>b.program?[b.entry,b.setup,b.program]:b.commands);
   const passives=(d.pass?.split(",")??[]).concat(d.row?[]:[passiveEvents[d.n]]).map(t=>grants.get(t)).filter(Boolean);
   roots.push(...passives,...(progression[source]??[]),...(rolls[source]??[]),...(sheet[source]??[]),...(d.row?[]:scalingLinks(d)));
   roots.push(...(effects[source]??[]),...(responses[source]??[]));
   if(source==="subclass.914")roots.push(...traitPrograms["sculpt-spells"]);
   if(roots.length && requirements(roots).ports["effect.grant"])roots.push("effects.prepare","effects.decode","effects.replace");
   const status=!d.recipe?(roots.length?"partial":"no-recipe"):!roots.length?"host":detail.every(b=>b.program)?"program":"partial";
   const note=d.event==="superiority"||d.event==="spellfire"?"Progressione condivisa per livello. Nessun controllo separato sulla presenza del miglioramento.":!d.recipe&&d.stock?d.hint:null;
   const definition=definitionOf(d.row?{id:d.n,talent:d}:{id:"subclass-"+d.n,sub:d});
   return {identifier:d.id,type:"feat",edition:d.edition,definition,source,...(note?{note}:{}),...(d.row?{}:{class:d.cls,subclass:d.sub}),
     status,passives,recipe:!!d.recipe,otherFields:["event","pass","stock","spells","cost","pool","assisted","pick","gates"].filter(k=>!!d[k]),
     roots:[...new Set([...records.map(b=>b.entry),...roots.filter(id=>!records.length||!id.startsWith("recipe."))])],entry:records[0]?.entry??null,branches:detail,...link([...roots,...(records.length?activity:[])])};
 });
}

// Branches of engine/programs.mjs. Native activities and data-only effects are
// intentionally separate from scripts that have not yet been ported.
const native=new Set(["bless","shield","shield-of-faith","protection-from-evil-and-good","reliable-talent","evasion","cunning-action"]);
const summoned=new Set(["create-eldritch-cannon","mano-tonante","nythera-torna","summon-fey","conjure-fey","conjure-woodland-beings"]);
const passive=new Set(["masters-flourish","great-stature","master-of-runes","runic-juggernaut","salvaculo-ragionato","aura-of-protection","aura-of-courage","powered-steps","dampening-field"]);
// Direct calls outside the common resolver. Keys include the type and edition:
// an identically named new ruleset is never automatically credited.
const additional={
 "feat.2014.blade-flourish":["reaction.flourish","reaction.flourish-turn","class.inspiration","combat.flourish.window","combat.flourish.target","combat.flourish.effect","combat.flourish","combat.flourish.result"],
 "spell.2014.heat-metal":["ongoing.heat","ongoing.heat.contact"],
 "spell.2014.mirror-image":["ongoing.mirror"],
 "spell.2014.dragons-breath":["ongoing.breath"],
 "spell.2014.holy-weapon":["ongoing.holy","ongoing.holy.burst"],
 "spell.2014.chaos-bolt":["ongoing.chaos","ongoing.chaos.bounce"],
 "spell.2014.vampiric-touch":["ongoing.touch"],
 "spell.2014.shapechange":sceneRuleIds({scene:"form",id:"shapechange"}),
 "spell.2014.armor-of-agathys":["combat.temporary-armor","combat.retaliation"],
 "spell.2024.armor-of-agathys":["combat.temporary-armor","combat.retaliation"],
 "feat.2014.stones-endurance":["combat.stones-endurance","combat.stoneReduction"],
 "feat.2014.uncanny-dodge":["combat.uncanny-dodge"],
 "feat.2014.sneak-attack":["combat.sneak-attack"],
 "weapon.2014.colpo-purificante":["npc.purify","npc.purify.bonus","npc.purify.heal","npc.counter","trait.maximize"],
 "weapon.2014.psychic-strike-melee":["npc.strike","npc.counter","npc.crush"],
 "weapon.2014.psychic-strike-ranged":["npc.strike","npc.counter","npc.crush"],
 "feat.2014.brain-storm":["npc.poison.repeat"],
 "feat.2014.spirito-elementale-fatato-p-quando-una-creatura-n":["npc.protect","npc.transfer"],
 "feat.2014.spirito-elementale-fatato-p-quando-lo-spirito-muo":["npc.burst","npc.burst.target"],
 "feat.2014.naniss-p-come-azione-bonus-na":["summon.fey-spirit.preview","summon.fey-spirit.place","npc.follow"]
};
const pilotHelpers={
 "feat.2014.lay-on-hands":["resource.distribute","resource.resolve"],
 "spell.2014.aid":["resource.scale"],
 "spell.2014.destructive-wave":["resource.element"]
};
const alternate={
 "weapon.2014.colpo-energico":["npc.energy"],
 "spell.2014.aid":["standard.spell.2014.aid"]
};
function legacyRows(available,link){
 const rows=[];
 const folder=new URL("../packData/",import.meta.url);
 const packs=readdirSync(folder,{withFileTypes:true}).filter(d=>d.isDirectory()&&
   /^khuzoe-(?:class-features|npc-features|spells)-\d{4}$/.test(d.name)).map(d=>d.name).sort();
 for(const pack of packs){
   const path=new URL(pack+"/",folder);
   for(const file of readdirSync(path).filter(name=>name.endsWith(".json")).sort()){
     const d=JSON.parse(readFileSync(new URL(file,path),"utf8"));
     const identifier=d.system.identifier,type=d.type,edition=Number(d.system.source.rules);
     const key=[type,edition,identifier].join(".");
     if(!identifier||!type||!Number.isInteger(edition))throw Error("Dati pacchetto incompleti · "+file);
     const pilot=pilotRules.find(p=>p.identifier===identifier&&p.type===type&&Number(p.rules)===edition);
     const route=pilot?"catalog":native.has(identifier)?"native":passive.has(identifier)?"passive":summoned.has(identifier)?"summon":"events";
     const phases=pilot?Object.keys(pilot.events):[];
     const roots=phases.map(event=>"catalog."+key+"."+event);
     if(pilot)roots.push(...(pilotHelpers[key]??[]));
     if(route==="passive")roots.push("trait."+identifier);
     roots.push(...contextual(type,edition,identifier));
     for(const links of [additional,encounters,legacyClasses,legacyParty,legacySpells,spellEventLinks,npcs.links??{},nativeLinks,equipment,forms,interrupts,companions,featureEvents])roots.push(...(links[key]??[]));
     // Shared button visibility alone never proves that an automation exists.
     if(roots.length)roots.push("policy.activity","policy.action-grant");
     const alternatives=[...(alternate[key]??[])];
     // Expanded handlers share an identifier namespace only for 2014 spells.
     if(type==="spell"&&edition===2014){
       for(const family of ["expanded","trigger","recurring","overtime"]){
         const id=family+"."+identifier;
         if(available.has(id))(pilot&&family==="expanded"?alternatives:roots).push(id);
       }
     }
     const dataActivity=type==="spell"&&edition===2014&&["burning-hands","frost-fingers","guiding-bolt","mind-sliver","raulothims-psychic-lance","spray-of-cards"].includes(identifier);
     const delegated=route==="native"||dataActivity;
     const status=pilot||delegated&&nativeLinks[key]?"program":roots.length?"partial":delegated?"native":"host";
     rows.push({identifier,type,edition,source:"packData/"+pack+"/"+file,documentId:d._id,route,status,
       phases,delegated,entry:nativeLinks[key]?.[0]??null,roots:[...new Set(roots)],...link(roots),alternatePrograms:link(alternatives).programs});
   }
 }
 const keys=new Set(rows.map(r=>[r.type,r.edition,r.identifier].join(".")));
 if(keys.size!==rows.length)throw Error("Definizione legacy duplicata");
 if(!packs.length||pilotRules.some(p=>!keys.has([p.type,p.rules,p.identifier].join("."))))throw Error("Catalogo pilota incompleto");
 return rows;
}

function counts(rows){
 const status={},programs=new Set();
 for(const r of rows){
   status[r.status]=(status[r.status]??0)+1;
   r.programs.forEach(id=>programs.add(id));
 }
 return {rows:rows.length,status,linked:rows.filter(r=>r.programs.length).length,distinctPrograms:programs.size};
}
function recipeCounts(rows){
 const all=rows.flatMap(r=>r.branches);
 const withRecipe=rows.filter(r=>r.recipe).length;
 return {...counts(rows),withRecipe,withoutRecipe:rows.length-withRecipe,branches:all.length,
   withAdditionalEvents:rows.filter(r=>r.otherFields.includes("event")).length,
   withPassives:rows.filter(r=>r.otherFields.includes("pass")).length,
   compiledBranches:all.filter(b=>b.program).length,
   mixedBranches:all.filter(b=>!b.program&&b.commands.length).length,
   hostBranches:all.filter(b=>!b.program&&!b.commands.length).length,
   preparedBranches:all.filter(b=>b.requires.length).length};
}

export function coverage(){
 const {branches:recipeIndex,families}=inventory();
 const indexed=new Map();
 for(const b of recipeIndex){
   if(!indexed.has(b.source))indexed.set(b.source,[]);
   indexed.get(b.source).push(b);
 }
 const available=new Set(manifest.rules.map(r=>r.id)),linked=new Set();
 function link(roots){
   // Use exactly the same transitive closure as the external export.
   const {rules,ports}=requirements(roots);
   const programs=rules.map(r=>r.id);
   programs.forEach(id=>linked.add(id));
   return {programs,ports:Object.keys(ports)};
 }
 const standard=standards().map(r=>{
   const [route,ids,host]=standardLinks(r);
   const key=[r.type,r.edition,r.id].join(".");
   for(const table of [equipment,forms,interrupts])ids.push(...(table[key]??[]));
   ids.push(...contextual(r.type,r.edition,r.id));
   const source=r.source;
   const entry=r.event==="trait"||r.event==="reaction"?null:ids[0];
   const definition=definitionOf(r);
   return {identifier:r.id,edition:r.edition,type:r.type,source,route,definition,entry,roots:[...new Set(ids)],
     status:!ids.length?"host":host.length?"partial":"program",host,...link([...ids,...(entry?activity:[])])};
 });
 const keys=new Set(standard.map(r=>[r.edition,r.type,r.identifier.toLowerCase().replace(/[^a-z0-9]/g,"")].join(".")));
 if(keys.size!==standard.length)throw Error("Definizione standard duplicata");
 const subclasses=recipeRows(subclassData,indexed,link);
 const talents=recipeRows(talentData,indexed,link);
 const rows=[...subclasses,...talents];
 if(new Set(rows.map(r=>r.source)).size!==rows.length||rows.reduce((n,r)=>n+r.branches.length,0)!==recipeIndex.length)
   throw Error("Indice ricette non univoco o incompleto");
 const legacy=legacyRows(available,link);
 const campaign=Object.entries(itemLinks).map(([identifier,base])=>{
   const roots=[...new Set([...base,...contextual("campaign",null,identifier),...(formItems[identifier]??[]),
     ...(responseItems[identifier]??[]),...(identifier==="fratturaarcana"?interrupts["spell.2014.counterspell"]:[]),
     ...(identifier==="mending"?["companion.repair","companion.restore"]:[]),
     ...(identifier==="switchrapido"?["companion.switch","companion.route"]:[]),
     ...(["fortifiedposition","posizionefortificata","switchrapido"].includes(identifier)?["companion.turret","companion.options"]:[])])];
   if(!roots.length)throw Error("Capacità di campagna senza regole · "+identifier);
   return {identifier,roots,type:"campaign",edition:null,source:"campaign."+identifier,route:"events",entry:null,
     status:"partial",...link([...roots,"campaign.command"])};
 });
 const unmappedPrograms=[...available].filter(id=>!linked.has(id));
 return {version:VERSION,scope:{
    method:"Mappa statica delle definizioni e dei programmi esportati. Le righe di cataloghi diversi possono sovrapporsi. Nessuna prova di esecuzione o di equivalenza di gioco.",
    status:{program:"Risolutore principale o tutti i rami della ricetta rappresentati. Restano necessari i trigger, i dati e le porte dell’host.",
      partial:"Solo alcune fasi, formule o scelte. Il resto passa dal codice dell’host.",
      host:"Nessun piano collegato in questo percorso. Verificare il codice dell’host.",
      native:"Attività o effetto nativo delegato.","no-recipe":"Nessuna ricetta dichiarata. Eventuali passive e altri agganci sono esclusi dal conteggio delle ricette."},
    programs:"Inclusi i sottoprogrammi richiesti. Le porte elencano le dipendenze dirette del piano e dei sottoprogrammi, non l’intera infrastruttura del gioco.",
    branches:"requires indica preparazione o scelte esterne, pending i comandi ancora specifici. I comandi isolati di un ramo misto non lo rendono compilato.",
    legacy:"Solo i pacchetti Item. Le fasi catalog indicano le sole sottoscrizioni pilota. alternatePrograms identifica percorsi alternativi esclusi dai conteggi di riga.",
    unmappedPrograms:"Programmi senza un collegamento documentato in questi elenchi, anche se usati altrove o come operazioni generiche."},
   summary:{families,programs:available.size,linkedIncludingAlternates:linked.size,unmapped:unmappedPrograms.length,
     standard:counts(standard),subclasses:recipeCounts(subclasses),talents:recipeCounts(talents),legacy:counts(legacy),campaign:counts(campaign)},
   standard,subclasses,talents,legacy,campaign,unmappedPrograms};
}

export function directory(report=coverage()){
 const rows=[];
 for(const group of ["standard","subclasses","talents","legacy","campaign"])for(const r of report[group]){
   const {identifier,type,edition,source,route,definition,entry,roots,programs,status}=r;
   const aliases=Object.entries(profileAlias[edition]?.[type]??{}).filter(([,v])=>v===identifier).map(([k])=>k);
   rows.push({group,identifier,type,edition,source,class:r.class??null,subclass:r.subclass??null,aliases,
     route:route??group,definition:definition??null,entry,roots,programs,status});
 }
 return {version:report.version,rows};
}
