# Khuzoe Blocks

## Prova in locale

Con Node.js 22, dalla cartella esportata esegui `node esempio.mjs`. L'esempio usa PF in memoria, simula una reazione, la rinuncia e l'annullamento, poi crea una nuova capacità senza modificare il motore. Non accede al mondo di gioco.

- `manifest.json` contiene le regole in formato JSON v1. Un programma può essere una fase, un'opzione di menù o il lavoro su un singolo bersaglio. Il numero di programmi non equivale al numero di capacità.
- `contracts.json` elenca per ogni programma evento, riferimenti letti, operazioni dirette e operazioni richieste da compose. Per ogni operazione riporta le forme degli argomenti e alcuni chiamanti. È un inventario delle chiamate. Il significato dei dati, le unità e i tipi di risposta vanno concordati con l'adattatore.
- `inventory.json` nell'esportazione completa associa i rami alle rispettive capacità. `requires` indica le preparazioni dell'applicazione e `pending` i passaggi ancora esterni. `coverage.json` distingue le definizioni collegate dai casi che richiedono ancora codice del gioco. Un collegamento può coprire solo una fase della capacità.
- `core.mjs` compila e valuta le regole. `compose.mjs` risolve anche i sottoprogrammi. `recipes-language.mjs` espande le formule dei talenti e delle sottoclassi usando le statistiche fornite. Il tiro dei dadi resta all'applicazione.
- `khuzoe-blocks.json` identifica la versione del modulo e il sottoinsieme esportato. Gli ID basati su numeri di riga vanno risolti tramite l'inventario della stessa versione.

## Addebiti e reazioni dalla versione 0.56.2

Usa il motore e i dati della stessa esportazione. Una preparazione può dichiarare `rollback` su una chiamata e `commit: true` sulla conferma successiva. La conferma esplicita con risultato `false` rifiuta l'operazione. Al primo ritorno anticipato, errore o interruzione prima della conferma, il motore attende una sola compensazione con gli argomenti originali. Nel singolo programma può esserci una sola prenotazione aperta alla volta.

- `resource.pay` restituisce un booleano. Conserva nel contesto dell'esecuzione una ricevuta solo dopo un addebito riuscito. Alla chiamata di `resource.refund` restituisci soltanto quella spesa e ignora le ricevute assenti. Se la scrittura fallisce prima di rispondere, l'adattatore deve riconciliare il proprio tentativo.
- `flow.commit` verifica che l'operazione sia ancora valida e rende definitiva la ricevuta. La cancellazione della carta successiva alla conferma non deve interrompere gli effetti. Per annullare prima, usa `flow.active` oppure `AbortSignal`. La pulizia deve poter operare anche a segnale già annullato.
- `response.recipient` sceglie il destinatario della reazione usando le autorizzazioni dell'attore che ha l'abilità. Fornisci i booleani `assigned`, `explicit` e `playerOwned` anche per le assegnazioni offline, i corrispondenti elenchi di ID attivi `assignedOnline`, `explicitOnline`, `ownersOnline` e l'ID `gm` per gli attori senza proprietari giocanti. Un risultato nullo chiude la proposta.

## Selezionare una capacità

Esegui `node esempio-client.mjs` nell'esportazione completa. L'esempio compila un solo client, sceglie Sacred Flame 2024, evita un secondo tiro, risolve il ripiego su Heat Metal 2014 e verifica una reazione abbandonata. Usa solo dati locali.

- Passa a `createClient` i dati JSON di `manifest.json` e `directory.json` della stessa esportazione. Per selezionare una capacità usa `client.select({type:"spell",identifier:"heat-metal",edition:2024})`. Il ripiego va soltanto dal 2024 al 2014. Si disattiva con `fallback:false`. Per le capacità di campagna usa `type:"campaign"` e l'identificativo canonico, senza edizione.
- Se più origini sono valide, `client.find` le elenca e `select` richiede un filtro come `group`, `source` o `subclass`. Una ricerca vuota restituisce `null`. La scelta di un profilo non consuma risorse.
- Per le estensioni passa a `plan` i fatti raccolti dall'attività. Un esito nullo interrompe l'estensione. Un piano valido indica i destinatari e il primo programma. Per le classi l'ingresso è la preparazione del profilo. Passa il profilo ottenuto a `policy.class-use` per selezionare e addebitare la risorsa. I programmi successivi sono indicizzati per evento. Per le ricette parti da `entry`, oppure da `setup` se la scelta del ramo è già avvenuta. Avvia `program` direttamente solo con i dati già preparati.
- Per un effetto persistente o passivo consulta `events(nomeEvento)`. `emit` esegue un unico programma compatibile e si ferma se la scelta è ambigua. `run` richiede un ID appartenente al profilo. Non riprodurre in serie tutti i programmi elencati. I programmi nativi già risolti dal sistema devono ricevere `nativeHandled:true`.
- `compose` inoltra i sottoprogrammi tramite `program.run`. Le operazioni di selezione e iterazione con un campo `program` ricevono come terzo parametro una funzione asincrona con cui valutare il sottoprogramma per il singolo candidato. Il calcolo `fold` attraversa un elenco con accumulatore iniziale e riferimenti locali `$row`, `$index` e `$memo`. Il motore limita il lavoro complessivo degli attraversamenti annidati.
- `client.describe(id)` elenca le operazioni richieste prima dell'esecuzione. Il client ospitante convalida i permessi al momento della scrittura, rende idempotenti le conferme e annulla i pagamenti prenotati se l'azione si interrompe. Le applicazioni che consumano il formato v1 devono usare il runtime incluso per supportare tutti gli operatori.

## Uso da un'applicazione

```js
import {compose} from "./compose.mjs";
const response = await fetch(new URL("./manifest.json", import.meta.url));
if (!response.ok) throw Error("Catalogo non disponibile");
const rules = compose(await response.json());
const id = "resource.scale";
console.log(rules.describe(id));
const bonus = await rules.run(id, {level: 4, baseLevel: 2, base: 5, perLevel: 5});
console.log(bonus); // 15
```

Per una selezione ridotta usa un ID incluso nell'esportazione. L'esempio eseguibile viene incluso quando sono presenti sia `npc.protect` sia `npc.transfer`.

1. Compila una sola volta. Per un evento usa `forEvent(evento)` e seleziona la regola per capacità ed edizione prima di eseguirla. Due programmi sullo stesso evento possono riferirsi a personaggi o momenti differenti.
2. Prepara un oggetto JSON di fatti verificati. Solo i campi propri sono leggibili. Un riferimento assente vale `null`. Un confronto numerico richiede valori finiti. `$ref` legge `input` o un risultato precedente, `$calc` applica un operatore del catalogo. `guard` interrompe, `set` assegna un valore locale, `when` condiziona un singolo passo e `return` conclude.
3. Fornisci le operazioni indicate da `describe(id).ports` come funzioni proprie di un oggetto. La firma è `(args, context) => risultato`. I risultati catturati con `as` sono dati JSON. Per `target.each`, `damage.each` e `recipient.run` il terzo parametro è la funzione asincrona del sottoprogramma da chiamare con i fatti e il contesto di ogni bersaglio. Anche `action.special`, `class.evaluate`, `resource.lock` e `resource.counted` ricevono questa funzione. Chiamala dopo avere preparato i dati di classe o acquisito la prenotazione richiesta e attendine l'esito prima di rilasciare la risorsa. Rispetta l'ordine, i limiti e l'eventuale cancellazione. `program.run` è risolto internamente da compose. Le azioni pubblicate contengono una lista `programs` nello stesso ordine dei comandi seguita da `follow.settle`, da eseguire dopo il successo. I riferimenti a eventi ritardati negli effetti vanno registrati dall'applicazione per il momento indicato.
4. Esegui `await rules.run(id, fatti, operazioni, {context, signal})`. Il contesto è privato dell'adattatore. Il segnale interrompe tra due passi. Per i tiri sincroni usa `rules.runSync(id, fatti, operazioni, {context, signal})`. La composizione richiama anche i sottoprogrammi. Le operazioni e le funzioni di iterazione devono essere sincrone. Il motore controlla le porte di tutto il grafo prima del primo effetto. Per i calcoli privi di operazioni esterne si può usare `rules.evaluate(id, fatti)`.

### Eventi e pulsanti

Su un profilo selezionato, `runSync` applica lo stesso controllo di appartenenza di `run`. Usa gli ID in `row.programs` e i relativi contratti. Ogni programma può richiedere un insieme diverso di fatti. Esegui solo la fase corrispondente all'evento corrente. Il pulsante di un impulso e la conferma successiva devono leggere nuovamente il turno e l'ultima attivazione. I programmi dei modificatori producono operazioni come `roll.bonus` e `roll.convert` prima del tiro. La registrazione di un uso per turno richiede una porta atomica condivisa fra i client.

Il file `verifica-decisioni.mjs` mostra come verificare le decisioni dall'esportazione completa senza un client di gioco.
5. Le operazioni restano sotto il controllo dell'applicazione. Controlla proprietà, permessi, tipo di bersaglio, distanza, risorse e identificativo univoco dell'evento prima delle scritture. Per regole di terzi usa una lista esplicita `{allow: [...]}` in compilazione e convalida i parametri nelle operazioni. Applica limiti e tempi massimi anche ai servizi esterni.

## Reazioni e costi

In `npc.protect` le verifiche di idoneità, l'offerta, la prenotazione e la prevenzione restituiscono booleani. Se chi tira prosegue, chiudi l'offerta e restituisci `false`. L'offerta da sola non consuma la reazione. Al termine del danno usa `npc.transfer` con l'esito reale. Se il protettore non può ricevere il danno, il programma prova a ripristinarlo sul bersaglio. L'adattatore conserva la ricevuta, rilascia le prenotazioni rimaste aperte su interruzione e non ripete mai una scrittura dall'esito incerto.

Le fasi di evocazione sono separate per permettere all'applicazione di ottenere il consenso prima di bloccare le risorse. Risolvi la fase di piazzamento sotto il blocco del proprietario, verifica di nuovo la posizione e gestisci il ripristino in caso di fallimento.

## Interpretare la copertura

Il controllo automatico in `tools/test-blocks-coverage.mjs` fallisce se una definizione nei cataloghi censiti resta senza collegamento, salvo le attività native dichiarate. Controlla anche le dipendenze dei sottoprogrammi e richiede un programma per ogni ramo di ricetta. Il controllo statico non certifica che tutte le decisioni siano già in formato portabile.

- In `coverage.json` cerca `partial` per trovare le regole dove sono documentate alcune fasi. Anche per un programma completo di risoluzione possono servire preparazione, costi e controlli locali. Gli elenchi si sovrappongono per capacità ed edizione.
- Le progressioni condivise di superiorità e fuoco magico seguono il livello della classe. Visions of the Past e Detect Portal preparano la riserva, il GM decide il risultato narrativo.
- `campaign` collega le capacità speciali del Mago Folle ai rispettivi eventi. I programmi senza un collegamento nominativo includono operazioni generiche di ricetta, azioni manuali, conteggi dei danni e progressioni. Rimangono accessibili tramite manifest e contratti.
- Quando aggiungi una capacità, descrivi in dati evento, requisiti, scelta, effetto e costo. Mantieni nel codice dell'applicazione solo i servizi necessari. Verifica almeno il successo, la rinuncia, le risorse insufficienti e un bersaglio cambiato. Controlla in revisione che un nuovo adattatore non contenga l'intera abilità.

## Esportazione dal modulo

Dalla directory di khuzoe-automations esegui `node tools/export-blocks.mjs <cartella-vuota>`. Per un sottoinsieme aggiungi gli ID separati da spazi. Le dipendenze dichiarate sono incluse. Da Foundry il GM può leggere le stesse definizioni con `const api = await game.modules.get("khuzoe-automations").api.engine.blocks()` e poi `api.exportRules(["npc.protect","npc.transfer"])`, `api.requirements()` e `api.inventory()`. Il modulo non espone un endpoint di esecuzione remota.
