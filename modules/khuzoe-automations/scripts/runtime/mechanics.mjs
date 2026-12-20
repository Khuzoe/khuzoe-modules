// Private host boundaries. Bind only local functions, never a method name supplied
// by an item or by a socket packet. Keep the synchronous paths synchronous.
export function createMechanics() {
  const handlers=new Map(), commands=new Map();
  const phases = new Set(["ac.bonus","save.advantage","save.around","roll.after","activity.use",
    "cost.validate","damage.parts","damage.settle","damage.direct"]);
  function bind(phase, fn) {
    if(!phases.has(phase) || typeof fn!=="function") throw Error("Fase non valida");
    if(!handlers.has(phase)) handlers.set(phase,[]);
    const rows=handlers.get(phase);
    if(!rows.includes(fn))rows.push(fn);
  }
  function command(id, fn) {
    if(typeof id!=="string"||!id||typeof fn!=="function"||commands.has(id))throw Error("Comando non valido");
    commands.set(id,fn);
  }
  function *rows(phase) { yield* (handlers.get(phase)??[]); }
  return Object.freeze({
    bind,command,
    // Only the GM bridge may invoke these, after verifying the sender.
    handler:id=>commands.get(id),
    bonus(token) {
      let value=0;
      for(const fn of handlers.get("ac.bonus")??[])value+=fn(token);
      return value;
    },
    advantage(w,actor) {return handlers.get("save.advantage")?.some(fn=>fn(w,actor))??false;},
    valid(w,usage) {return !(handlers.get("cost.validate")?.some(fn=>fn(w,usage)===false));},
    save(actor,config,roll) {
      for(const fn of rows("save.around")){const previous=roll;roll=()=>fn(actor,config,previous);}
      return roll();
    },
    async use(...args) {
      for(const fn of rows("activity.use")) {const result=await fn(...args);if(result!==undefined)return result;}
    },
    async reduce(phase,value,...args) {
      for(const fn of rows(phase))value=await fn(value,...args)??value;
      return value;
    },
    async settle(phase,w) {
      for(const fn of rows(phase))await fn(w);
    }
  });
}
export const mechanics=createMechanics();
