import {compile} from "./core.mjs";

// Compose immediate calls and per-target programs with one explicit host.
// Delayed triggers on persistent effects are subscribed by the application,
// not recursively executed when the effect is created.
const conditional=new Set(["activity.current","distribution.choose","activity.select","spell.prepare","hitDice.select"]);
const nested=(op,args)=>iterators.has(op)||conditional.has(op)&&typeof args?.program==="string";
const iterators=new Set(["effect.each","target.each","damage.each","recipient.run","class.evaluate","resource.lock","resource.counted","action.special"]);
export function compose(source,options){
  const engine=compile(source,options);
  const links=new Map(),cache=new Map();
  for(const {id,steps} of engine.manifest.rules){
    const paths=[];
    for(const {op,args} of steps){
      if(op!=="program.run"&&!nested(op,args))continue;
      if(typeof args?.program!=="string")throw TypeError("Programma statico richiesto · "+id);
      engine.describe(args.program);
      paths.push(args.program);
    }
    links.set(id,paths);
  }
  function inspect(id,path=new Set()){
    if(path.has(id))throw TypeError("Dipendenza ciclica · "+id);
    if(cache.has(id))return cache.get(id);
    if(path.size>=32)throw TypeError("Troppi programmi annidati");
    const info=engine.describe(id);
    const needs=new Set(info.ports.filter(op=>op!=="program.run"));
    path.add(id);
    let depth=1;
    for(const child of links.get(id)){
      const nested=inspect(child,path);
      depth=Math.max(depth,1+nested.depth);
      for(const op of nested.ports)needs.add(op);
    }
    if(depth>32)throw TypeError("Troppi programmi annidati");
    path.delete(id);
    const result=Object.freeze({...info,ports:Object.freeze([...needs]),depth});
    cache.set(id,result);
    return result;
  }
  for(const id of links.keys())inspect(id);
  function invoke(sync,id,input={},ports={},settings={}){
    const host=Object.create(null);
    const required=inspect(id).ports;
    for(const op of required){
      const fn=Object.getOwnPropertyDescriptor(ports,op)?.value;
      if(typeof fn!=="function")throw TypeError("Adattatore mancante · "+op);
      if(sync && fn.constructor?.name==="AsyncFunction")throw TypeError("Adattatore asincrono · "+op);
      host[op]=fn;
    }
    function execute(key,facts,context){
      const local=Object.create(null);
      for(const op of engine.describe(key).ports){
        if(op==="program.run")local[op]=args=>execute(args.program,args.input??{},context);
        else if(iterators.has(op)||conditional.has(op))local[op]=args=>!nested(op,args)?host[op](args,context):host[op](args,context,
          sync?(values={},target=context)=>execute(args.program,{...args.input,...values},target)??null
              :async(values={},target=context)=>(await execute(args.program,{...args.input,...values},target))??null);
        else local[op]=args=>host[op](args,context);
      }
      return (sync?engine.runSync:engine.run)(key,facts,local,settings);
    }
    return execute(id,input,settings.context);
  }
  const runSync=(...args)=>invoke(true,...args);
  const run=async(...args)=>invoke(false,...args);
  function evaluate(id,input={}){
    if(inspect(id).ports.length)throw TypeError("Solo calcoli puri · "+id);
    return runSync(id,input);
  }
  return Object.freeze({manifest:engine.manifest,forEvent:engine.forEvent,describe:id=>inspect(id),evaluate,run,runSync});
}
