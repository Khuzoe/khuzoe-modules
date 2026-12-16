import {branches} from "./subclass-model.mjs";
import {throwDice,choose} from "./spell-tools.mjs";
const menus={
 maneuver:"Precisione>boost attack U|Attacco minaccioso>d U physical;f wis combat;b 6 frightened|Attacco provocatorio>d U physical;f wis combat;b 6 protect|Attacco con spinta>d U physical;f str combat;go|Sbilanciare>d U physical;f str combat;prone|Disarmare>d U physical;f str combat;notice Oggetto_a_terra|Distrarre>d U physical;b 6 exposed,nexthit|Manovrare>d U physical|Attacco esteso>d U physical|Attacco radente>d U physical|Parata>reduce U+D|Risposta>attack;d U physical|Finta>b 6 attackadv,nextattack|Rincuorare>t U+H|Passo evasivo>guard U|Scambio>go;guard U|Agguato>r U|Presenza dominante>r U|Valutazione tattica>r U|Comandare>attack;d U physical|Prepararsi>attack;d U physical|Lancio rapido>attack;d U physical|Attacco in lotta>r U",
 shot:"Esilio>f cha int;b 6 incapacitated,banished|Esplosione>d A force|Ammaliamento>d A psychic;f wis int;b 6 charmed,damaged|Rovi>d A poison;b 60 speed:-10|Perforante>d P piercing dex half|Ricerca>d P force dex half|Ombra>d A psychic;f wis int;b 6 shadow|Indebolimento>d A necrotic;f con int;b 6 weakened",
 rune:"Nuvola>reroll attack|Fuoco>d 2d6 fire;f str con;b 60 restrained,repeat:str|Gelo>b 600 save:str:2,save:con:2|Pietra>f wis con;b 60 incapacitated,charmed,damaged|Collina>b 60 physical|Tempesta>b 60 storm|Vantaggio>b 6 alladv,nexttest|Svantaggio>b 6 disadv,nextattack",
 discipline:"Onda tonante>use ki.2;sp thunderwave|Mani brucianti>use ki.2;sp burninghands|Frantumare>use ki.3;sp shatter|Folata>use ki.2;sp gustofwind|Immobilizzare>use ki.3;sp holdperson|Palla di fuoco>use ki.4;sp fireball|Volare>use ki.4;sp fly|Forma gassosa>use ki.4;sp gaseousform|Pelle di pietra>use ki.5;sp stoneskin|Muro di fuoco>use ki.5;sp walloffire|Muro di pietra>use ki.6;sp wallofstone|Cono di freddo>use ki.6;sp coneofcold|Frusta d’acqua>number;use ki.X;d whip bludgeoning dex half;push|Pugno d’aria>number;use ki.X;d whip bludgeoning str half;push|Zanne di fuoco>use ki;d 1d10 fire|Plasmare il ghiaccio>use ki;notice Scegli_la_forma_sulla_scena",
 totem:"Orso>b 60 bear|Aquila>b 60 dash|Lupo>b 60 exposed|Alce>b 60 speed:15|Tigre>b 60 jump|Falco>b 60 fly|Ariete>f str str;prone|Leone>b 60 protect|Pantera>go|Gufo>b 86400 dark:60|Salmone>b 86400 swim|Ragno>b 86400 climb",
 aspect:"Orso>b 86400 advskill:ath|Aquila>b 86400 advskill:prc|Tigre>skillpick|Lupo>b 86400 advskill:sur|Alce>notice Velocità_di_viaggio_raddoppiata",
 lunar:"Piena>b 86400 light:10:20,advskill:prc,advskill:inv|Nuova>b 86400 advskill:ste|Crescente>b 86400 dr:necrotic,dr:radiant",
 lunarPower:"Piena · cura>h 3d8|Piena · luce>f con;b 6 blinded|Nuova>selfbuff 6 invisible,break;f dex;d 3d10 necrotic;b 6 stop|Crescente>go;b 6 resistall",
 eye:"Scurovisione>b 86400 dark:120|Invisibilità>b 86400 seeInvisible|Piano Etereo>b 86400 ethereal|Lettura>b 86400 comprehend",
 stone:"Scurovisione>b 86400 dark:60|Velocità>b 86400 speed:10|Costituzione>b 86400 saveprof:con|Resistenza>element standard;b 86400 dr:element",
 restoreStone:"Panacea>clean blinded,deafened,paralyzed,poisoned,stunned;h maxhp|Ritorno in vita>sp raisedead|Trasmutazione>copy|Giovinezza>r 3d10",
 push:"Caduta>prone|Spostamento>go",
 emotion:"Affascinato>b TIME charmed|Spaventato>b TIME frightened",
 psimove:"Volo>b 6 fly,doublefly|Trasporto>go",
 stelle:"Arciere>b 600 light:10:20,archer|Calice>b 600 light:10:20,chalice|Drago>b 600 light:10:20,dragonchecks|Dardo>a stars radiant ranged|Cura>h stars",
 inspire:"Difesa>boost ac 1dJ|Danno>element physical;d 1dJ element",
 reveal:"Volo>b 600 fly,hover|Acqua>b 600 swim,water|Invisibili>b 600 seeInvisible|Corpo fluido>b 600 slippery",
 restore:"Recupera un uso>refill bardic 1|Concedi il dado>b 600 inspiration",
 curseAbility:"Forza>b 3600 curse:str|Destrezza>b 3600 curse:dex|Costituzione>b 3600 curse:con|Intelligenza>b 3600 curse:int|Saggezza>b 3600 curse:wis|Carisma>b 3600 curse:cha"
};
const elixirs=["Cura>h 2d4+I","Rapidità>b 3600 speed:10","Resilienza>b 600 ac:1","Audacia>b 60 attacks:1d4,saves:1d4","Volo>b 600 fly:10","Trasformazione>b 600 altered"];
const barbarian=["Ombre>selftemp 1d12;d 1d12 necrotic con none","Teletrasporto>go","Spirito>d 1d6 force dex none","Arma di forza>b 60 forceweapon","Ritorsione>d 1d6 force","Luci>b 60 ac:1","Terreno difficile>b 60 growth","Raggio>d 1d6 radiant con none;b 6 blinded"];
const tales=["Animale astuto>b 600 mentaldie","Duellante>a 2dJ+H force","Amici>t 1dJ+H","Fuga>go","Vendicatore>b 60 avenger","Viaggio>t 1dJ+L;b 600 speed:10,ac:1","Inganno>d 2dJ psychic wis none;b 6 charmed","Fantasma>b 6 invisible,break","Bruto>d 3dJ thunder str none;prone","Drago>d 4dJ fire dex half","Angelo>h 2dJ+H;cleanone blinded,deafened,paralyzed,petrified,poisoned","Follia>d 3dJ psychic int none;b 6 stunned"];
const spirits=["Amato>h 1dJ+H","Cecchino>d 1dJ+H force","Vendicatore>b 6 avenger",tales[3],"Fortuna>b 6 alladv","Viandante>t 1dJ+L;b 600 speed:10",tales[6],tales[7],tales[9],"Codardo>f wis;b 6 frightened",tales[8],"Sacerdote>h 2dJ;cleanone blinded,charmed,deafened,paralyzed,poisoned"];
const wild=[
 "Nuova ondata ogni turno>b 60 surge","Vedi invisibili>b 60 seeInvisible","Modron>summon 60","Palla di fuoco>sp fireball 3","Dardo incantato>sp magicmissile 5","Altezza>r 1d10","Confusione>sp confusion","Rigenerazione>b 60 regen:5","Barba di piume","Unto>sp grease",
 "Svantaggio al TS>b 60 savepen,nextsave","Pelle blu","Terzo occhio>b 60 advskill:prc","Magie rapide>b 60 quicken","Teletrasporto>go","Piano Astrale>b 6 astral","Danno massimo>b 60 maximize:all","Età>r 1d10","Flumph>r 1d6;summon 60","Guarigione>h 2d10",
 "Vaso>b 6 incapacitated,vulnerable","Balzo>go","Levitazione>sp levitate","Unicorno>summon 60","Silenzio musicale>b 60 music","Scudo>b 60 ac:2","Sobrietà","Perdita dei capelli","Tocco ardente>b 60 kindle","Slot minimo>lowest",
 "Grida","Nebbia>sp fogcloud","Fulmini>d 4d10 lightning","Paura>b 6 frightened","Invisibilità>b 60 invisible,break","Resistenza>b 60 resistall","Veleno>b 3600 poisoned","Luce>b 60 light:30:60","Metamorfosi>sp polymorph","Farfalle",
 "Azione aggiuntiva>b 6 extraTurn","Assorbimento>d 1d10 necrotic;drain","Immagini speculari>sp mirrorimage","Volo>sp fly","Invisibilità personale>b 60 invisible,break","Reincarnazione>b 60 reincarnate","Taglia>b 60 size:lg","Vulnerabilità>b 60 piercing","Musica","Punti stregoneria>refill sorcery 999"];
const modern=[wild[0],"Alleato>r 1d4;summon 60",wild[7],wild[10],"Mutazione>r 1d8",wild[13],wild[15],wild[16],wild[35],wild[20],wild[21],wild[34],wild[25],wild[40],"Magia casuale>randomspell",wild[28],"Reincarnazione>b 3600 reincarnate",wild[33],wild[14],wild[36],wild[37],wild[41],wild[32],wild[47],"Beneficio>fortune"];
const randomspell=["confusion","fireball","fogcloud","fly","grease","levitate","magicmissile","mirrorimage","polymorph","seeinvisibility"].map(t=>t+">sp "+t+(t==="magicmissile"?" 5":""));
const fortune=["Cura>h 2d10","Cura alleato>h 2d10","Slot>lowest","Slot alleato>lowest","Punti stregoneria>refill sorcery 999","Mutazioni simultanee>notice Applica_le_mutazioni_della_riga_17–20"];
export const isMenu=k=>Object.hasOwn(menus,k)||["tale","tale2","elixir","surge","fortune","randomspell","storm"].includes(k);
export async function expandMenu(i,key,param){
 const L=i.stats.L;
 if(key==="storm"){
    const bonus=2+[5,10,15,20].filter(k=>L>=k).length;
    return choose(i,"Ambiente",branches("Deserto>d "+bonus+" fire|Mare>d "+(1+[10,15,20].filter(k=>L>=k).length)+"d6 lightning dex half|Tundra>t "+bonus));
 }
 if(Object.hasOwn(menus,key)){
   const U=i.spec.row===11?6:L>=18?12:L>=10?10:8;
   let recipe=menus[key].replaceAll("TIME",param??"60");
   if(key==="emotion"&&[140,406].includes(i.spec.n))recipe=recipe.replaceAll("charmed","charmed,damaged").replaceAll("frightened","frightened,damaged");
   if(key==="maneuver")recipe=recipe.replace(/\bU\b/g,"1d"+U);
   if(key==="shot")recipe=recipe.replace(/\bA\b/g,L>=18?"4d6":"2d6").replace(/\bP\b/g,L>=18?"2d6":"1d6");
   if(key==="stelle"&&L>=10)recipe=recipe.replace("dragonchecks","dragonchecks,fly:20,hover");
   if(key==="maneuver")i.dc=8+i.stats.B+Math.max(i.stats.D,i.stats.S);
   if(key==="rune")i.dc=8+i.stats.B+i.stats.C;
   const choice=await choose(i,"Scegli l’effetto",branches(recipe));
   if(key==="rune"&&choice)i.rune=choice.label;
   return choice;
 }
 const bar=param?.includes("barbarian"),story=key.startsWith("tale");
 const table=key==="elixir"?elixirs:key==="fortune"?fortune:key==="randomspell"?randomspell:story?(i.spec.n===1210?spirits:tales):bar?barbarian:i.spec.edition===2024?modern:wild;
 const all=table.map((s,n)=>{const entry=branches(s.includes(">")?s:s+">notice "+s.replaceAll(" ","_"))[0];return {...entry,label:(n+1)+" · "+entry.label};});
 if(param==="choose")return choose(i,"Manifestazione",all);
 if(key==="elixir"){
   const opt=await choose(i,"Elisir",[{label:"Casuale"},...all]);
   if(!opt||opt.steps)return opt;
 }
 const sides=story?i.stats.J:key==="surge"&&!bar?100:table.length;
 const rolled=[];
 for(let n=0;n<(key==="tale2"||param?.includes("double")?2:1);n++){
   const value=await throwDice(i,"1d"+sides);
   const k=sides===100?Math.floor((value-1)/(100/table.length)):value-1;
   rolled.push(all[k]);
 }
 return choose(i,"Applica il risultato sui destinatari scelti",rolled.length===2&&rolled[0]===rolled[1]?all:rolled);
}
