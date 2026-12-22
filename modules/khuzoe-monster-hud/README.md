# Khuzoe Action Bar

Barra per PG e PNG in Foundry VTT 14.367 con D&D 5e 5.3.3. Conserva l'ID `khuzoe-monster-hud` e le configurazioni esistenti.

## Uso della barra

Seleziona un token di cui sei proprietario. La puntina lo mantiene nella barra anche quando cambi selezione. Il ritratto apre la scheda. Senza una selezione il giocatore ritrova il personaggio assegnato al proprio utente, anche fuori scena. Per le funzioni che operano su un token serve il token in scena. Il GM mantiene le impostazioni di inseguimento del turno.

Con **Khuzoe Character Sheet** attivo, l’icona dorata con lo scudo sopra il volume apre la scheda Khuzoe del PG o PNG mostrato nella barra. Se è già aperta la riporta in primo piano, mantenendo la sezione corrente. Nell’overlay mobile l’icona è a sinistra del ritratto. Il clic sul ritratto della barra integrata continua ad aprire la scheda predefinita.

In **Azioni** le tre icone a sinistra filtrano per azione, azione bonus e reazione. Un secondo clic sul filtro attivo mostra di nuovo tutto. Anche il grimorio, le azioni aggiuntive e i numeri seguono il filtro.

Con l’ingranaggio puoi cercare per nome, categoria e attivazione, oppure vedere soltanto le scelte **In barra**. Le caselle numerate mostrano l’ordine delle scorciatoie. Trascinale o usa le frecce. Con **Svuota** prepari una barra manuale vuota e con **Automatico** ripristini i suggerimenti. Le puntine dell’inventario sono personali e precedono le scelte salvate sulla scheda. Le modifiche si applicano con **Salva configurazione**.

- **Azioni** mostra le scelte salvate con l'ingranaggio. Se la selezione è vuota, i suggerimenti automatici includono le azioni preferite, quelle equipaggiate e le capacità attive. Il pulsante **…** apre **Altre azioni**. Le azioni concesse dagli effetti Khuzoe compaiono quando disponibili.
- **Standard** contiene prove, tiri salvezza, abilità, iniziativa e azioni comuni. Le capacità della scheda hanno la precedenza. In loro assenza, Nascondersi e Cercare tirano Furtività e Percezione. Khuzoe Automations può applicare Schivare, Scatto e Disimpegno. Le azioni senza automatismo, come Aiutare o Preparare, vengono dichiarate in chat.
- **Consumabili** elenca le scorte disponibili su più righe. Seleziona un oggetto e premi **Usa** per avviare l'attività di D&D5e. Per una pila semplice priva di attività, **Consuma 1** scala una sola unità. Puoi annullare quest'ultima operazione finché la quantità resta invariata e rimani nella scheda dello stesso token.
- **Macro** mostra le icone e i nomi delle macro nello stesso stile delle altre schede. Conserva gli slot nativi di Foundry, le pagine personali, il trascinamento e il menu del clic destro.

Il **Grimorio** (tasto **0**) raccoglie gli incantesimi per livello. Passa il puntatore sul libro per vedere gli slot rimasti. Per aggiungere un incantesimo o un trucchetto ai tasti rapidi, selezionalo dall'ingranaggio insieme alle altre azioni da tenere sulla barra. Questa scelta vale anche per gli incantesimi preferiti sulla scheda.

I tratti passivi privi di attivazione rimangono sulla scheda del personaggio. Le etichette sotto le icone occupano al massimo due righe. Il nome del token va a capo quando lo spazio è ridotto. Sui client stretti le schede usano solo le icone.

I tasti **1–0** attivano i pulsanti numerati della scheda visibile. In Consumabili selezionano l'oggetto e richiedono un clic di conferma. In Macro o con la barra nascosta tornano a Foundry. Il clic destro su un'azione o un consumabile apre la scheda dell'oggetto.

Per tornare all'overlay mobile disattiva **Integra nella hotbar** nelle impostazioni del modulo sul singolo client.

## Funzioni del token

- Abilità rapide selezionabili dalla scheda dell'NPC, con la loro icona originale.
- Suggerimento automatico delle principali abilità quando non esiste una configurazione.
- In **Azioni**, i contatori laterali **LA** (azioni leggendarie) e **LR** (resistenze leggendarie) mostrano le risorse rimanenti di D&D5e. Un clic spende un punto, **Maiusc + clic** ne recupera uno.
- L'icona del drago applica una resistenza leggendaria all'ultimo TS fallito compatibile.
- Grimorio diviso per livello con slot e utilizzi nativi.
- Posizione e scala configurabili per client.
- Overlay mobile trascinabile dalla testata, con posizione salvata sul client e ripristino tramite doppio clic.
- Con **Rivela nome** il GM mostra il nome a chi passa il puntatore sul token. **Limita nome** lo riserva al GM e ai proprietari.
- Per i PNG già sincronizzati con **Khuzoe Wiki Sync 0.11.50** o successivo in modalità bidirezionale, **Rivela nome** pubblica il dossier e **Limita nome** lo riporta a **solo DM**. Cambiare la visibilità del dossier dalla wiki aggiorna anche l’occhio sulla barra. La scelta vale per il token predefinito e per i token dello stesso PNG in tutte le scene. Le statistiche e i capitoli riservati mantengono i loro permessi.
- Compatibilità con token collegati e non collegati.
- Ogni proprietario può vedere, usare e configurare la barra per i propri PG e PNG.

Per gli oggetti con attività il modulo usa `Item.use()` oppure `Activity.use()` di D&D5e e osserva l'hook nativo `dnd5e.postUseActivity`. Il sistema gestisce i tiri e il consumo delle risorse.

## Multiattacco nell'overlay mobile

Solo l'overlay mobile gestisce gruppi e conteggi del Multiattacco. La hotbar integrata conserva le impostazioni dei gruppi già salvati e suggerisce le singole azioni dei gruppi sui tasti liberi. Le scelte manuali e i preferiti hanno la precedenza. Per gestire i gruppi disattiva **Integra nella hotbar**.

1. Seleziona il token e usa l'ingranaggio nella barra delle azioni.
2. Crea un gruppo, includi le abilità desiderate e imposta il campo **Volte** per ciascuna.

Quando si apre una configurazione senza gruppi, il modulo prova a leggere la capacità Multiattack dell'NPC. Compila automaticamente le quantità soltanto se il testo associa numeri inequivocabili alle singole abilità. In caso di alternative esplicite con “o/or” crea gruppi separati, mentre in caso di dubbio lascia la configurazione manuale.

Una volta raggiunto il limite del Multiattacco, la barra mostra un avviso e permette di eseguire ancora l'abilità.

## Dati

- La configurazione è in `flags.khuzoe-monster-hud.config` sull'Actor base.
- L'overlay mobile salva il conteggio del turno in `flags.khuzoe-monster-hud.turnUsage` sul Combatant.
- Legendary Actions, Legendary Resistances, slot e utilizzi rimangono dati nativi D&D5e.

Il modulo non crea macro, non riserva pagine e non richiede una migrazione delle schede.

## Verifica locale

```text
npm run validate
```
