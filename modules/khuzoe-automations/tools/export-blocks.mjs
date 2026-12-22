import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {exportRules,requirements,inventory,compose} from "../scripts/blocks/index.mjs";
import {coverage,directory} from "./blocks-coverage.mjs";

const base=fileURLToPath(new URL("../",import.meta.url));
const dest=process.argv[2];
if(!dest)throw Error("Uso: node tools/export-blocks.mjs <cartella> [id ...]");
const folder=path.resolve(dest);
const version=JSON.parse(await fs.readFile(path.join(base,"module.json"),"utf8")).version;
const selected=process.argv.length>3?[...new Set(process.argv.slice(3))]:undefined;
const data=exportRules(selected), contracts=requirements(selected), index=inventory();
const composed=compose(data);
contracts.rules=contracts.rules.map(row=>({...row,composedPorts:composed.describe(row.id).ports}));
const ids=new Set(data.rules.map(r=>r.id));
const files=new Map();
for(const name of ["core.mjs","compose.mjs","client.mjs","manual.mjs","recipes-language.mjs","scaling.mjs"])
  files.set(name,await fs.readFile(path.join(base,"scripts/blocks",name)));
if(["npc.protect","npc.transfer"].every(id=>ids.has(id)))
  files.set("esempio.mjs",await fs.readFile(path.join(base,"tools/blocks-example.mjs")));
files.set("README.md",await fs.readFile(path.join(base,"tools/blocks-README.md")));
files.set("manifest.json",JSON.stringify(data)+"\n");
files.set("contracts.json",JSON.stringify(contracts,null,2)+"\n");
if(!selected){
  files.set("verifica-decisioni.mjs",await fs.readFile(path.join(base,"tools/blocks-verify-decisions.mjs")));
  files.set("talenti-passivi.md",await fs.readFile(path.join(base,"tools/blocks-response-passives.md")));
  files.set("esempio-client.mjs",await fs.readFile(path.join(base,"tools/blocks-client-example.mjs")));
  files.set("inventory.json",JSON.stringify(index,null,2)+"\n");
  const report=coverage();
  files.set("directory.json",JSON.stringify(directory(report))+"\n");
  files.set("coverage.json",JSON.stringify(report,null,2)+"\n");
}
const info={moduleVersion:version,formatVersion:data.version,selected:selected??null,
  programs:ids.size,ports:Object.keys(contracts.ports).length,files:[...files.keys()]};
const marker="khuzoe-blocks.json";
await fs.mkdir(folder,{recursive:true});
const entries=await fs.readdir(folder);
if(entries.length){
  if(!entries.includes(marker))throw Error("Scegli una cartella vuota per l’esportazione");
  const existing=JSON.parse(await fs.readFile(path.join(folder,marker),"utf8"));
  if(JSON.stringify(existing.selected)!==JSON.stringify(info.selected))throw Error("Selezione diversa, scegli una cartella vuota");
}
files.set(marker,JSON.stringify(info,null,2)+"\n");
for(const name of files.keys()){
  if(entries.includes(name)&&!(await fs.lstat(path.join(folder,name))).isFile())throw Error("Destinazione non regolare · "+name);
}
for(const [name,content] of files)await fs.writeFile(path.join(folder,name),content);
console.log(version,ids.size,"programmi",info.ports,"operazioni esterne",folder);
