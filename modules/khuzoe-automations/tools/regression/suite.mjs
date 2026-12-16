import {readdirSync,writeFileSync,readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const root=new URL('.',import.meta.url);
const result={};
for(const file of readdirSync(cwd+"tools").filter(n=>/^test-.*\.mjs$/.test(n)&&!n.includes('browser'))){
 const name=file.slice(5,-4);
 const p=spawnSync(process.execPath,['--import',new URL("traccia.mjs",root).href,'tools/'+file],{cwd,encoding:'utf8',windowsHide:true,timeout:60000});
 const lines=JSON.parse(p.stdout.match(/^CHECKS (.*)$/m)?.[1]??'[]');
 result[name]={ok:p.status===0,lines};
 if(!result[name].ok){console.error(name,p.stderr.slice(-600));process.exitCode=2;}
}
if(process.env.KHUZOE_REPORT_DIR)writeFileSync(process.env.KHUZOE_REPORT_DIR+"/suite.json",JSON.stringify(result,null,1));
const coverage=JSON.parse(readFileSync(new URL("coverage.json",root),"utf8"));
for(const row of coverage.filter(c=>c.suite)){
 const name=row.suite.slice(11,-4);
 const source=readFileSync(cwd+row.suite,"utf8").split(/\r?\n/);
 const hits=result[name]?.lines??[];
 for(const expected of row.assertions){
   if(!hits.some(n=>source[n-1]?.trim()===expected.trim())){
     console.error("Asserzione assente o non eseguita",row.id,row.suite,expected);
     process.exitCode=2;
   }
 }
}
console.log('Suite superate',Object.values(result).filter(t=>t.ok).length,'su',Object.keys(result).length);
