// Conta le asserzioni effettivamente eseguite, senza contare le mere importazioni.
import assert from 'node:assert/strict';
const hits=new Set();
for(const name of Object.keys(assert)){
  const fn=assert[name]; if(typeof fn!=='function'||name==='strict'||name.startsWith('Assert'))continue;
  assert[name]=new Proxy(fn,{apply(handler,self,args){
    const stack=new Error().stack.match(/test-([\w-]+)\.mjs:(\d+):\d+/);
    const result=Reflect.apply(handler,self,args);
    if(stack)hits.add(+stack[2]);return result;
  }});
}
process.on('exit',()=>console.log("CHECKS "+JSON.stringify([...hits])));
