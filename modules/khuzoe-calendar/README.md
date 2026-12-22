# Khuzoe Calendar · 0.4.0

## Migrare da Simple Calendar Reborn

Il GM può importare un calendario per campagna. Servono Khuzoe Calendar, la libreria Khuzoe UI installata e Khuzoe Wiki Sync. Per la sola anteprima si può lavorare senza accesso alla wiki. La versione 0.4.0 usa le operazioni esistenti della wiki.

1. In Foundry apri **Maiusc + K → Importa da Simple Calendar**. Se Reborn è ancora attivo, scegli **Leggi dal mondo** per leggere l’ultima configurazione salvata e le voci del diario associate. In alternativa usa **Scegli file JSON** con un [backup di Reborn](https://github.com/Fireblight-Studios/foundryvtt-simple-calendar/blob/main/simple-calendar-docs/docs/global-configuration/import-export.md) in formato v2. Durante l’esportazione seleziona sia la configurazione sia le note. Sono compatibili anche i backup v2 di Simple Calendar originale.
2. Scegli il calendario se il file ne contiene diversi. Verifica ora, mesi, giorni della settimana, note e destinatari. **Salva originale** conserva il file di origine. **Scarica conversione** salva una copia in formato Khuzoe per l’ispezione. Conserva questi file in privato perché possono includere informazioni riservate.
3. Per il trasferimento accedi alla wiki con un account che possa modificare la campagna. Controlla **Campagna wiki** e imposta **Modalità sincronizzazione → Bidirezionale**. Se l’orologio Khuzoe è già collegato, completa prima gli aggiornamenti in sospeso e scollegalo. Reborn può restare attivo durante l’importazione.
4. Premi **Verifica destinazione**. Controlla l’identificativo della campagna e usa **Backup destinazione** per scaricare una copia della situazione precedente. Verifica i conteggi e conferma con **Importa nella wiki**. L’importazione sostituisce la struttura e la data quando la struttura è diversa. A parità di struttura puoi scegliere se impostare anche la data di origine. Gli eventi già presenti vengono conservati. Date incompatibili o modifiche concorrenti fermano il trasferimento.
5. Se l’operazione si interrompe, rileggi la destinazione e riprova con lo stesso backup e le stesse scelte. La configurazione e ogni nota vengono salvate in passaggi separati. Le voci già migrate, anche se modificate o archiviate, vengono saltate. Cambiare l’opzione di condivisione a posteriori non modifica le note già salvate.
6. Dopo aver verificato il risultato, disattiva Simple Calendar Reborn, ricarica Foundry, apri **Maiusc + K** e premi **Collega calendario a Foundry**. Il trasferimento lascia intatti il calendario originale, i diari, gli effetti e il tempo di gioco.

### Cosa viene convertito

- Nome ed era, mesi anche intercalari, giorni della settimana, orari personalizzati, data e ora. La data corrente mantiene il giorno della settimana di origine. La wiki accetta fino a 48 mesi, 32 giorni della settimana e 1 MiB per calendario. I secondi di minuti non standard sono riportati su una scala da 0 a 59.
- Note e festività, intervalli, categorie come tag, testo delle pagine in ordine e riferimenti ai media. I testi lunghi sono divisi in parti. Il diario di Foundry conserva impaginazione, allegati, macro e promemoria individuali. L’importazione non esegue script.
- Le note importate sono **Solo DM** per impostazione iniziale. Il GM può destinare a **Giocatori** quelle con lettura generale e senza restrizioni individuali rilevate. Le autorizzazioni per singolo utente Foundry non vengono trasferite agli account wiki. Nessun contenuto viene reso pubblico dall’importatore. Il nome e la struttura del calendario sono condivisi.
- Le serie settimanali, mensili e annuali compaiono in Foundry a partire dalla versione 0.4.0. Il sito mostra la voce nella data originale. Modifica e archiviazione agiscono sull’intera serie.
- La wiki usa anni di durata fissa e settimane continue. L’anteprima indica i mesi con durata adattata. Si conserva la durata ordinaria, estesa per eventuali date bisestili presenti. Un mese esclusivamente bisestile diventa fisso. I giorni della settimana in altre date possono differire. Il GM può importare un **Almanacco** privato con stagioni, orari del sole, lune e regole speciali. Questi dati sono consultabili senza automatismi.

Per eseguire le prove locali usa `node --test tests/calendar.test.mjs tests/clock-widget.test.mjs tests/migration.test.mjs`. La variabile opzionale `KHUZOE_CALENDAR_WORKER` può indicare la cartella `workers/main-worker/src` della wiki per provare le operazioni reali con un archivio fittizio in memoria.

## Interfaccia

Con la colonna compatta di Khuzoe Token Stats, l’orologio è fisso fra il gruppo e le scene. Gli utenti rimangono in alto sopra il combattimento. Gli strumenti della mappa sono in fondo sotto le scene. Senza la colonna compatta, l’orologio resta sopra i controlli audio e video o sopra l’elenco nativo dei giocatori se la barra è nascosta, ridotta o spostata. Funziona anche con il gruppo vuoto o con Khuzoe Token Stats disattivato.

Premi **−** per nascondere la data e i comandi rapidi. L’ora resta visibile e apre il calendario completo con un clic. Premi **+** per espandere il widget. Ogni giocatore conserva la propria preferenza, indipendente da quella del gruppo.

Il widget e la finestra usano i colori della barra delle azioni. Funzionano anche se Khuzoe Action Bar è disattivata.

## Correzioni 0.3.2

Con il calendario collegato, il widget e SmallTime aggiornano giorno e ora anche quando Foundry recupera dal server un avanzamento perso dal client. Tornando alla scheda di gioco viene riletta l’ora del mondo. Dopo una breve disconnessione viene recuperata anche un’eventuale correzione della data fatta dal GM. Per vedere l’orologio condiviso basta entrare nel mondo, anche senza un account wiki.

Dopo l’aggiornamento, il GM e i giocatori devono ricaricare una volta la pagina di Foundry.

## Correzioni 0.3.1

- Corretto il calcolo delle durate ActiveEffect di Foundry v14: gli intervalli in secondi, minuti, ore, giorni, mesi e anni non sottraggono più lo scarto della data della campagna. Il difetto poteva rendere subito negativa la durata di un buff, anche senza usare i comandi del calendario. Le date complete e `game.time.set` mantengono invece la conversione assoluta; `game.time.advance` usa sempre durate.
- Il widget mostra data, ora e pulsanti; le etichette di stato compaiono solo durante un aggiornamento o in presenza di un problema.
- Gli stili dei pulsanti sono limitati al contenuto: X e menu della finestra conservano le icone native. Le caselle delle note conservano lo stile nativo senza bordi o spunte sovrapposti.

Ricaricare i client Foundry, incluso quello del GM che gestisce gli effetti. Non occorre cambiare data, scollegare il calendario o ripubblicare il Worker. Gli effetti eventualmente già rimossi non vengono ricreati automaticamente. I test riproducono la conversione usando il metodo ActiveEffect della versione installata, senza aprire o modificare mondi.

Calendario condiviso tra la wiki Khuzoe e Foundry VTT 14.367. Richiede **Khuzoe Wiki Sync** con il servizio calendario incluso in questa modifica.

## Primo avvio

1. Pubblicare il Worker aggiornato (`workers/main-worker`): include secondi, salvataggi serializzati per campagna e protezione dai doppi invii. Pubblicare anche il FE aggiornato per vedere automaticamente i cambiamenti di Foundry.
2. Abilitare Khuzoe Wiki Sync e Khuzoe Calendar nel mondo desiderato. Nessun mondo viene configurato dall'installazione dei file.
3. Nelle impostazioni di Wiki Sync scegliere la campagna, accedere con il proprio account wiki e impostare **Bidirezionale** per sincronizzare l'orologio. I permessi provengono dall'account wiki: essere GM in Foundry non concede accesso ai dati riservati della wiki.
4. Aprire il calendario dall'orologio compatto, dal pulsante nei controlli token, dalle impostazioni del modulo o con **Maiusc+K**.
5. Il GM autorizzato preme **Collega calendario a Foundry**. Serve un calendario già salvato sulla wiki. Se è ancora quello predefinito, configurarlo e salvarlo dal sito prima del collegamento.

Con il widget visibile, la data della wiki viene caricata automaticamente all’apertura di Foundry, anche prima del collegamento e senza aprire la finestra. Il tempo si modifica con i comandi manuali o con gli avanzamenti già previsti dal gioco. Se non è ancora collegato, il widget legge nuovamente la wiki ogni 15 minuti; i giocatori già collegati ricevono invece l’ora nativa senza letture periodiche aggiuntive. Attivare il widget dalle impostazioni o cambiare campagna/account carica i dati necessari senza clic ulteriori.

Il collegamento iniziale assegna la data della wiki all'istante attuale senza modificare `core.time`, durate o istanti iniziali degli effetti. Prima del collegamento il modulo legge la wiki e consente eventi/note secondo i permessi; non assume il controllo dell'orologio.

## Cosa è disponibile

- Mese, agenda del giorno, eventi di più giorni, note personali/condivise, visibilità, stato e tag. Gli eventuali riferimenti di eventi già esistenti vengono conservati.
- Creazione, modifica e archiviazione dalla stessa API usata dal sito. Archiviare non elimina il record. I testi non sono interpretati come HTML o script.
- Data/ora e passi rapidi, mesi e settimane personalizzati, giorni di durata diversa da 24 ore. La struttura del calendario si configura dalla wiki, raggiungibile con **Apri wiki**.
- Il GM dispone dei passi rapidi configurati nel calendario wiki quando collegamento e permessi lo consentono. I valori predefiniti sono **−1 h, −15 m, +15 m, +1 h**.
- Un solo GM controlla gli aggiornamenti wiki ogni 15 minuti. Gli avanzamenti automatici di Foundry vengono raggruppati ogni 15 minuti reali, solo se l'orologio è cambiato. La wiki può quindi mostrare un orario arretrato fino a circa 15 minuti reali, indipendentemente dalla velocità di gioco. **Aggiorna** forza l’allineamento. La precisione del valore salvato rimane al secondo; combattimenti e riposi che avanzano già `game.time` non vengono conteggiati di nuovo.
- I comandi **Avanza** e **Imposta data**, gli eventi e le note vengono salvati subito. Gli altri utenti caricano i propri eventi all'apertura del calendario e, se lo tengono aperto, quando arriva una notifica di modifica. A finestra chiusa, i client già collegati non interrogano periodicamente la wiki; un widget visibile non ancora collegato legge invece la data ogni 15 minuti.
- Un GM coordina il tempo: quello che ha collegato il calendario, se attivo, altrimenti il GM attivo designato da Foundry. Deve avere accesso in scrittura alla campagna wiki.
- Ultima definizione disponibile anche offline. Un GM può usare i passi locali anche dopo un riavvio senza connessione, se il calendario era già collegato e Wiki Sync è Bidirezionale; le scritture remote richiedono sempre una verifica dei permessi. Un rifiuto esplicito di accesso impedisce i comandi del modulo. Gli avanzamenti locali restano rilevabili attraverso il tempo del mondo e l'ultimo istante confermato. I POST incerti vengono ritentati con lo stesso identificativo.
- Conflitti espliciti fra modifiche alla stessa data o allo stesso evento. Le finestre evento non vengono ridisegnate dai refresh: la bozza rimane disponibile.

La scelta **Mantieni data wiki** durante un conflitto corregge l'etichetta dell'istante corrente senza far scorrere effetti. Gli avanzamenti ordinari e **Imposta data** fanno invece scorrere `game.time`, con le consuete conseguenze sulle scadenze. Se si cambia la struttura del calendario sulla wiki, viene riallineata la data senza ricalcolare gli effetti esistenti.

## Interfaccia e comandi manuali

- Data e ora attuali sono sempre separate dal mese che si sta consultando. Mese e anno si scelgono direttamente; **Data attuale** riporta al giorno della campagna senza modificarlo.
- **Modifica data e ora** apre l'impostazione esplicita della data. **Fai passare tempo** raccoglie i passi rapidi e rimane aperto per eseguire più avanzamenti consecutivi.
- Selezionare un giorno e premere **Aggiungi evento** (o **Aggiungi nota**). Titolo, destinatari, data e descrizione sono subito disponibili; tipo, stato e tag sono sotto **Altri dettagli**. I secondi già salvati sono conservati anche se non sono mostrati nell'editor.
- Lo stato del collegamento è distinto dalle azioni quotidiane: espandere **Collegato a Foundry** per i dettagli di sincronizzazione o per scollegarlo.
- Lo scorrimento con il tempo reale è disabilitato. Non vengono mostrati Avvia, Pausa o velocità e una vecchia configurazione non può riavviare il timer. Restano disponibili gli avanzamenti manuali, i riposi e i combattimenti gestiti dagli altri moduli.
- La visualizzazione stagionale di D&D5e mostra una data normale quando non sono definite stagioni.

La versione 0.3.0 non richiede modifiche al Worker, a Merchant o a Wiki Sync rispetto al collegamento già funzionante. Ricaricare Foundry e la pagina wiki dopo l'aggiornamento dei file. L'installazione non altera dati del mondo; l'intervallo di sincronizzazione Foundry resta di 15 minuti.

## Permessi e compatibilità

Nessun token viene inviato via socket o salvato nelle impostazioni del modulo. Le notifiche via socket contengono solo un avviso di modifica, campagna e mittente Foundry, senza testi di eventi o note: ogni destinatario rilegge i dati con il proprio account e i propri permessi. Gli eventi restano nella memoria del client che li ha richiesti e vengono filtrati dal Worker. Le impostazioni condivise contengono solo definizione del calendario, data e stato di sincronizzazione. Le note personali seguono i permessi attuali della wiki, che le rendono leggibili anche ai gestori della campagna.

Scollegare ripristina il provider precedente senza cancellare il calendario wiki o cambiare i secondi del mondo. Gli aggiornamenti non ancora confermati vengono abbandonati. Non abilitare due provider calendario: Simple Calendar/Reborn, Calendaria, Simple Timekeeping e Seasons & Stars sono rilevati prima del collegamento.

Questo modulo usa le API native v14 e non implementa `SimpleCalendar.api`. Le integrazioni di altri moduli che richiedono quell’API restano invariate. Alcuni moduli e alcune durate D&D5e assumono giorni di 24 ore, mesi di 30 giorni o anni di 365. Un calendario personalizzato non cambia tali regole. Non include automazioni meteo, cicli lunari o anni bisestili dinamici. Per SmallTime viene adattata in memoria la lettura dell’ora con giorni standard di 24 ore e 60 minuti per ora. Nessun file di SmallTime viene modificato. Con giorni personalizzati la sua interfaccia e l’oscurità collegata restano incompatibili e viene mostrato un avviso. Khuzoe Merchant 1.21.3 calcola i cicli in giorni di gioco usando la durata del calendario. Le produzioni basate sul tempo reale restano di 24 ore.

## Backend e distribuzione

Il nuovo Durable Object `CalendarStore` conserva i calendari per campagna e serializza tutte le modifiche; documento e ricevuta di un invio vengono salvati nella stessa transazione. Le ultime 512 ricevute consentono retry senza doppi avanzamenti. Un indice limitato evita di rileggere tutte le ricevute a ogni salvataggio.

I calendari già in KV vengono importati al primo accesso, anche quando esiste solo il formato precedente. L'assenza di dati viene registrata per evitare nuove letture KV dopo ogni riavvio dell'oggetto. Le vecchie chiavi KV non vengono modificate o cancellate. I successivi accessi al documento usano memoria locale e archivio del Durable Object; i permessi vengono invece verificati per ogni richiesta. Dopo la migrazione non ritornare al vecchio Worker per gestire calendari: leggerebbe la copia KV precedente.

Anche la pagina wiki controlla gli aggiornamenti ogni 60 secondi, solo quando è visibile e senza editor aperti. Le richieste fallite vengono diradate fino a cinque minuti, senza richiedere di nuovo il calendario legacy a ogni tentativo. Il modulo mantiene gli avanzamenti locali e ritenta gli invii incerti senza duplicarli. Senza un GM coordinatore connesso le modifiche wiki si recuperano riaprendo il calendario o con **Aggiorna**; l'orologio Foundry continua a usare la definizione già disponibile.

Come riferimento, sei client Foundry con calendario già collegato per quattro ore con il calendario fermo producono 16 controlli periodici. Aperture, salvataggi, notifiche e sincronizzazione del tempo si aggiungono a questo conteggio. Il consumo totale del piano gratuito dipende anche dal resto della wiki e dal numero di campagne attive: questa ottimizzazione non verifica le quote dell'account Cloudflare.

L'orologio verifica le capacità del backend prima del collegamento: un Worker precedente permette lettura ed eventi ma non il nuovo collegamento nativo. Nessuna pubblicazione o abilitazione è eseguita dal modulo.

## Verifica offline

`node --test tests/calendar.test.mjs tests/clock-widget.test.mjs` dalla cartella del modulo. I test usano anche i metodi della classe calendario v14 installata, senza avviare Foundry e senza scrivere dati di mondi. `node tests/widget-preview.mjs --serve` apre un'anteprima locale del widget su `http://127.0.0.1:8859/`, con dati fittizi e senza collegamenti alla wiki o a Foundry. Nel repository wiki: `npm run test:calendar`. Dopo la compilazione locale del Worker in `output/khuzoe-calendar-worker-check`, `node scripts/test-calendar-runtime.mjs` verifica l'integrazione in un runtime Cloudflare temporaneo con dati fittizi.

Riferimenti API: [GameTime v14](https://foundryvtt.com/api/v14/classes/foundry.helpers.GameTime.html), [CalendarData v14](https://foundryvtt.com/api/v14/classes/foundry.data.CalendarData.html), [transazioni SQLite dei Durable Objects](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#transaction).
