# Khuzoe Character Sheet

Schede selezionabili per personaggi giocanti, PNG e mostri in **Foundry VTT 14.367** con **D&D 5e 5.3.3**. La scheda è in italiano anche quando Foundry è in inglese. Le 18 abilità standard mantengono i nomi inglesi e l’ordine alfabetico inglese. Gli oggetti, le categorie personali e le abilità aggiunte dal mondo conservano i loro nomi. Le finestre native di Foundry e D&D 5e seguono la lingua del client.

## Come aprire una scheda

1. Tieni `khuzoe-character-sheet` e `khuzoe-ui` affiancati nella cartella `Data/modules`. Se hai aggiunto la cartella a server avviato, riavvia Foundry.
2. Entra nel mondo come GM e abilita **Khuzoe Character Sheet** in **Gestisci moduli**. Khuzoe UI viene importato direttamente. Non occorre attivarlo separatamente.
3. Apri un PG o un PNG. Khuzoe è la scheda predefinita per entrambi, salvo scelte esplicite già salvate nel mondo o sul singolo attore. Usa **⋮ → Apri scheda D&D 5e** per passare alla scheda originale e **⋮ → Apri scheda Khuzoe** per tornare. Il cambio vale per la finestra corrente e mantiene le preferenze di tutti gli utenti.

Con **Khuzoe Action Bar** puoi anche cliccare sull’icona dorata con lo scudo a sinistra della barra, sopra il volume. Apre la scheda del personaggio o mostro mostrato nella barra, anche se hai fissato un token con la puntina. Se la finestra è già aperta, la riporta in primo piano nella sezione che stavi consultando.

Per cambiare la scelta in modo permanente usa **⋮ → Configura scheda**. La scelta sul personaggio vale per tutti i giocatori che lo aprono. Il GM può scegliere un valore predefinito per ciascun tipo di attore.

## Durante la partita

L’intestazione mostra il ritratto intero, il nome in primo piano e il livello del PG. Per i PNG mostra il grado di sfida, il tipo di creatura e gli XP assegnati da D&D 5e. Gli XP si aggiornano quando cambi il GS o lo stato **Nella tana**. La velocità è espressa in piedi (ft) con la conversione di D&D 5e, ad esempio 9 m equivalgono a 30 ft. Le unità e i valori salvati sull’attore restano invariati. Clicca sul ritratto per aprire l’illustrazione. In **Generale** trovi classe, razza e background, seguiti da biografia, tratti e competenze.

- **Prove e tiri salvezza**. Clicca la parte superiore di una caratteristica per la prova oppure la riga **TS** per il tiro salvezza. Clicca un’abilità o **Iniziativa** per tirare. I rombi pieni indicano competenza, il doppio bordo indica maestria. Il suggerimento su ogni abilità mostra anche il valore passivo.
- **Trasporto e sollevamento** compaiono sotto le abilità in **Panoramica**. Il primo valore indica il carico attuale rispetto al massimo calcolato da D&D 5e, in kg o lb secondo le impostazioni del mondo. Il secondo indica il limite per sollevare, spingere o trascinare.
- **Salto in lungo e in alto** mostrano in oro la distanza con rincorsa e accanto quella da fermo, entrambe in ft. I valori indicano il potenziale del personaggio. Il movimento disponibile può limitare il salto. Sono inclusi gli effetti di Khuzoe Automations per Salto e Passo del Vento del 2014. I calcoli seguono il [glossario delle regole di D&D](https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary).
- **Punti ferita**. Premi la barra e inserisci una quantità positiva. Scegli **Danni**, **Cura** o **PF temporanei**. D&D 5e gestisce assorbimento e limiti. I PF temporanei sostituiscono il valore precedente solo quando il nuovo valore è superiore. **Esc** chiude i controlli. A zero PF compare il tiro salvezza contro morte per i PG e per i PNG che D&D 5e considera importanti.
- **Difese**. In Panoramica trovi resistenze, immunità ai danni e alle condizioni, vulnerabilità e modificatori. Passa il puntatore su un simbolo per leggere il tipo di danno. I contrassegni sui simboli corrispondono alle righe sottostanti. Clicca una riga per aprire la relativa configurazione di D&D 5e.
- **Azioni** raccoglie armi, oggetti e capacità utilizzabili. Gli incantesimi, compresi i trucchetti, si trovano nel **Grimorio**. La stella gestisce i preferiti dei PG in D&D 5e. Il nome apre la scheda dell’oggetto. **Usa** avvia l’attività.
- **CD incantesimi** appare in testata accanto a **Competenza** per PG e PNG incantatori. Clicca la bacchetta per aprire il **Grimorio**. Per i multiclasse compare la CD della classe principale o, in mancanza di una scelta, la prima CD valida del Grimorio. Passa il puntatore sulla bacchetta per leggere i valori delle singole classi.
- **Inventario e capacità**. Lo scudo cambia lo stato di equipaggiamento, la gemma gestisce la sintonia. Il valore di CA dell’armatura è quello dell’oggetto, mentre lo scudo mostra il suo bonus con il segno più. Puoi cercare un oggetto, combinarlo con un filtro, aggiungerlo o trascinarlo sulla scheda.
- **Grimorio**. Il sole pieno indica un incantesimo preparato, quello vuoto permette di prepararlo. L’infinito indica un incantesimo sempre pronto. La C nel rombo viola indica che serve concentrazione. Nella barra degli slot, premi il rombo corrispondente al numero di slot che vuoi lasciare disponibili, oppure l’ultimo pieno per spenderne uno.
- **Danni e tiri**. Le righe mostrano i dadi e i tipi di danno o di cura disponibili, il bonus per colpire e la caratteristica del tiro salvezza con la CD. Le formule usano le informazioni dell’attività preparate dal sistema. Il valore finale può variare in base allo slot e alle opzioni scelte al lancio. La scheda nasconde la CD tecnica 9999 nei riepiloghi e conserva i valori originali per i tiri.
- **Effetti**. Premi una condizione per applicarla o rimuoverla. Il nome apre l’effetto. Il comando di attivazione appare per gli effetti modificabili. Durante la concentrazione è disponibile anche il relativo tiro salvezza.
- **Generale**. Le classi sono ordinate per livello. Nella sezione delle competenze puoi anche tirare le prove con gli strumenti.
- **Riposi e ispirazione**. I pulsanti in basso seguono i permessi di riposo del mondo. Il sole accanto a **Ispirazione** indica se il beneficio è disponibile.

## PNG e mostri

Con **Khuzoe Token Stats** il GM può assegnare gli XP ai PG del gruppo, anche fuori scena. Seleziona i PNG sulla mappa e premi **XP** accanto a **Movimento libero** nel pannello **Gruppo**. Puoi usare gli XP dei PNG selezionati oppure inserire un importo. Scegli i destinatari e usa **Dividi il totale** o **A ciascuno**. Controlla i valori prima e dopo l’assegnazione, poi conferma con **Assegna XP**. Gli eventuali punti di resto vanno ai primi PG selezionati in ordine di gruppo.

Dopo la conferma, il gruppo vede in chat il totale assegnato e la quota ricevuta da ciascun PG. Sotto ogni nome, una barra mostra i progressi verso il livello successivo. Passa il mouse sulla barra per vedere il livello di destinazione e la percentuale. Se la ricompensa sblocca uno o più livelli, il riepilogo li evidenzia in oro e la barra riparte dagli XP in eccesso. Al livello massimo resta piena. Il saldo XP di ciascun PG resta fuori dalla chat e il passaggio di livello si effettua dalla scheda.

Nei PNG la scheda **Azioni e tratti** riunisce le capacità passive e le azioni. I gruppi seguono il tipo di attivazione di D&D 5e e includono azioni bonus, reazioni, azioni leggendarie, mitiche e di tana quando presenti. Le armi condivise tra più elenchi compaiono una volta sola. Gli incantesimi restano nel **Grimorio**.

Il gruppo **Azioni leggendarie** è contrassegnato dalla corona. I rombi dorati accanto a **Usa** mostrano il costo dell’azione. Il filtro con la corona include anche le azioni leggendarie spostate in categorie personali. Sui PG le sezioni **Azioni** e **Capacità** restano separate.

Con **Khuzoe Automations 0.52.7** o successivo attivo, il GM e il proprietario vedono anche le azioni configurate per l’uso leggendario nella scheda D&D 5e. **Usa** sulla replica attiva l’attività scelta con il costo indicato. L’originale resta nella sua categoria e mantiene l’uso normale. In **Modifica** premi la corona sulla riga per scegliere l’attività, impostare il costo o disattivare la replica. Le due schede condividono la configurazione, anche senza Wiki Sync. La gestione delle categorie elenca l’originale una volta sola.

In **Generale** trovi tipo di creatura, taglia, allineamento, velocità e habitat. In basso compaiono le risorse leggendarie disponibili. I rombi pieni indicano gli utilizzi rimasti. Premi l’ultimo pieno per spenderne uno o un rombo vuoto per recuperarli fino a quel punto. Con le regole 2024, **Tana** cambia lo stato della creatura nella tana e il sistema ricalcola le risorse. Con le regole precedenti la scheda mostra l’iniziativa della tana, se configurata.

## Gruppi automatici

- **Inventario** separa armi, equipaggiamento, consumabili, strumenti, contenitori e bottino. Eventuali tipi aggiunti da altri moduli usano l’etichetta del sistema. Gli oggetti nelle borse rimangono nei rispettivi contenitori.
- **Capacità** raggruppa classi, origini, talenti e tratti dei PG in base al tipo registrato da D&D 5e.
- Premi il titolo per richiudere un gruppo. Puoi cercare anche il nome del gruppo e combinarlo con un filtro. Alla cancellazione di ricerca e filtri si ripristinano i gruppi che avevi chiuso. L’ordine e la visibilità dei gruppi automatici non richiedono scritture sull’attore.

## Categorie delle azioni

Il proprietario della scheda e il GM possono aprire **Categorie** in **Azioni** per i PG o **Azioni e tratti** per i PNG. Le categorie sono condivise da chi consulta quell’attore. Ogni altro personaggio ha il proprio elenco.

1. Scrivi il nome in **Nuova categoria** e premi **+** o **Invio**.
2. Seleziona una categoria e spunta le azioni da inserirvi. Ogni azione può appartenere a una sola categoria. Spuntarla in un altro gruppo la sposta. Togliendo la spunta dalla categoria personale, sui PG la voce passa in **Senza categoria** e sui PNG torna nel gruppo automatico corrispondente.
3. Usa il campo con la matita per rinominare la categoria, le frecce per riordinarla e il cestino per eliminarla. Eliminare una categoria equivale a togliere la spunta da tutte le sue voci.
4. Premi **Salva** per applicare le modifiche o **Annulla** per scartarle.

In **Azioni** puoi richiudere i gruppi cliccando sul titolo. La ricerca considera anche il nome della categoria e mostra i gruppi che contengono risultati. Togliendo ricerca e filtri ritrovi i gruppi aperti o chiusi come prima. Le categorie vuote restano disponibili nella finestra di gestione. Senza categorie personali i PG hanno un elenco unico e i PNG mantengono i gruppi automatici.

La scheda salva nomi, ordine e riferimenti agli oggetti nel flag `flags.khuzoe-character-sheet.actionCategories` del personaggio. Le assegnazioni restano valide quando un oggetto cambia nome o torna utilizzabile. Inventario, preferiti, incantesimi e Action Bar mantengono il proprio ordinamento.

## Modifica integrata

Premi **Modifica** nella testata. La sezione corrente resta aperta e i campi diventano modificabili. Le modifiche vengono salvate quando confermi un valore o lasci il campo. **Fine** riporta alla modalità di gioco. Le modifiche già salvate restano applicate.

- **Testata e Panoramica** permettono di modificare nome, ritratto, PF, caratteristiche di base, competenze nei tiri salvezza, abilità e GS dei PNG. Gli ingranaggi aprono le configurazioni D&D 5e per i parametri avanzati. La scheda usa i valori di base per evitare che un bonus temporaneo venga salvato nel punteggio.
- In **Inventario** puoi cambiare valuta e quantità. Nelle liste la matita apre la scheda di modifica dell’oggetto e il cestino richiede conferma.
- In **Grimorio** puoi scegliere la caratteristica principale del PG tra quelle delle classi. Per un PNG senza classe da incantatore puoi impostare caratteristica e livello. Sono disponibili le configurazioni di slot e concentrazione.
- In **Generale** puoi aggiornare livello di classe, taglia, informazioni personali, biografia e tratti. Gli avanzamenti seguono il flusso di D&D 5e. Per i PNG puoi gestire anche la descrizione pubblica, le risorse leggendarie e la tana. Espandi **Tratti speciali e bonus** per le opzioni supplementari del sistema.

## Moduli e dati

- **Khuzoe UI** fornisce tema e caratteri. Usa la cartella della libreria già installata insieme ad Action Bar.
- **Khuzoe D&D 5e Extensions** è facoltativo. La lampada indica i danni Geniali (`genie`). La scheda mostra anche la vulnerabilità predefinita del mondo, quando è attiva e l’attore non possiede già resistenza, immunità o vulnerabilità esplicita ai danni Geniali. Il riepilogo lascia invariati i dati dell’attore.
- **Khuzoe Action Bar** e **Khuzoe Inventory** sono facoltativi. Se sono attivi, **Azioni** permette di configurare la barra e **Inventario** apre la gestione delle borse. Le scorciatoie manuali restano separate dai preferiti. Senza Action Bar, **Usa** chiama direttamente `Item.use`.
- Il modulo mantiene il documento Actor e i flussi nativi di D&D 5e. I valori e i preferiti sono condivisi sul PG. Ricerca e filtri rimangono nella finestra. Nessuna migrazione o importazione di dati.
- Gli osservatori possono consultare le sezioni in sola lettura. Per i permessi limitati viene usata la vista limitata di D&D 5e. Il cambio di modalità è riservato ai proprietari con permessi di modifica.

## Prestazioni

I [benchmark locali](BENCHMARK.md) confrontano le versioni della scheda e includono prove dedicate all’Inventario.

La scheda costruisce le sezioni alla prima visita, prepara il testo della biografia e le opzioni avanzate quando servono e condivide i riepiloghi degli oggetti tra le sezioni. Oltre le 18 voci, Inventario, Capacità, Azioni e Grimorio mostrano subito le prime righe. Quando il browser ha tempo libero, preparano le righe vicine in gruppi di quattro. Le righe prossime allo schermo hanno la precedenza anche se si trascina la barra di scorrimento. Le sezioni nascoste sospendono il caricamento. La ricerca e i filtri controllano sempre l’intero elenco, anche quando la voce cercata si trova in fondo.

In modalità di gioco le variazioni ordinarie dei PF correnti e temporanei, dell’ispirazione e degli slot aggiornano i controlli interessati. Il passaggio a zero PF, nuovi slot temporanei, modifiche agli oggetti, agli effetti o ai permessi richiedono un aggiornamento completo della vista. La chiusura della finestra libera i dati preparati.

## Verifica locale

Dalla cartella `Data` esegui `node --test modules/khuzoe-character-sheet/tests/sheet.test.mjs` con Node 22. I test coprono registrazione per PG e PNG, modifica integrata, categorie automatiche, risorse dei mostri, traduzioni, dati derivati, ricerca, permessi, categorie delle azioni, difese e danni Geniali, icone, armi, armature, sintonia, oggetti non identificati, preferiti, punti ferita, preparazione, concentrazione, effetti, separazione degli incantesimi, CD automatiche e limiti degli aggiornamenti parziali.
