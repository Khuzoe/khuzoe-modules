export const streakContract = {
  id:'counter.streak', kind:'write', label:'Conta i colpi consecutivi',
  description:'Serie sullo stesso bersaglio nello stesso turno, separata per attaccante e famiglia. Registra ogni attacco risolto, anche un mancato (hit=false), prima di uscire per un mancato. Escludi gli annullamenti. Un mancato azzera la serie, un colpo su un altro bersaglio ne apre una nuova. Vero solo al raggiungimento della soglia. Il contesto fornisce attaccante, bersaglio, turno e ID dell’attacco.',
  returns:['boolean'],
  parameters:{
    family:{label:'Famiglia della serie',types:['string'],minLength:1,pattern:'\\S'},
    threshold:{label:'Colpi consecutivi richiesti',types:['integer'],minimum:2,maximum:Number.MAX_SAFE_INTEGER},
    hit:{label:'Attacco a segno',types:['boolean']}
  },
  variants:[{fields:['family','threshold','hit'],readsResult:true}]
};

function id(value,key) {
  if (typeof value !== 'string' || !value.trim()) throw TypeError('counter.streak · identificativo mancante · ' + key);
  return value;
}

// Una istanza per combattimento. L’host passa gli attacchi risolti in ordine
// e usa un ID di turno univoco anche tra round diversi. Non dipende da Foundry.
export function createStreakCounter() {
  const groups = new Map();
  let activeTurn;
  return function record({family,threshold,hit},{attacker,target,turn,event}) {
    const key = JSON.stringify([id(attacker,'attacker'),id(family,'family')]);
    id(turn,'turn'); id(target,'target'); id(event,'event');
    if (!Number.isSafeInteger(threshold) || threshold < 2 || typeof hit !== 'boolean')
      throw TypeError('counter.streak · servono una soglia intera di almeno 2 e un esito booleano.');
    if (activeTurn !== turn) {
      groups.clear();
      activeTurn = turn;
    }
    const group = groups.get(key) ?? {seen:new Set(),count:0};
    if (group.seen.has(event)) return false;
    group.seen.add(event);
    group.count = hit ? (group.target === target ? group.count + 1 : 1) : 0;
    group.target = target;
    groups.set(key,group);
    return group.count === threshold;
  };
}
