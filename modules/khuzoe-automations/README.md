# Khuzoe Automations

Versione **0.30.0** per **Foundry VTT 14.367 / D&D5e 5.3.3**. Le copie già presenti sugli attori si aggiornano dall'icona Khuzoe nella barra della scheda oppure dal Medkit CAT. Le capacità introdotte nella 0.25.0 sono descritte nello [storico delle capacità di campagna](CAMPAIGN-FEATURES-0.25.0.md). Per Arcane Ward e le capacità Armorer di Valdor consulta la [guida Ward e Armorer](WARD-ARMORER-0.26.0.md).

Automazioni D&D 5e per Foundry VTT v14 basate su Coven's Automation Toolkit, Midi-QOL e DAE.

## Edizione delle automazioni

Per una voce importata dal 2024 Khuzoe cerca prima la versione 2024, sia nel compendio sia tra le regole integrate. Se trova solo l’automazione 2014, usa quella e mostra un **!** giallo accanto al nome nella scheda. Passa sul simbolo o selezionalo con Tab per leggere l’avviso. L’edizione dell’oggetto resta 2024 e le due versioni delle regole possono differire.

Per le automazioni da compendio usa la **bacchetta Khuzoe** sulla scheda e controlla le voci segnalate prima di confermare. Per esempio, puoi applicare Heat Metal 2014 a una copia 2024 senza reimportarla. Armor of Agathys usa direttamente la propria automazione 2024. Le regole integrate si attivano come di consueto. Le voci 2014, quelle senza automazione e le configurazioni manuali restano invariate.

## Focus del catalogo e azioni leggendarie

Khuzoe Wiki Sync trasferisce i dati degli oggetti e delle capacità dei PNG. Khuzoe Automations gestisce la scelta degli incantesimi tramite focus, i bonus al lancio e i tiri successivi dalla chat. Gestisce anche **Configura uso leggendario** e il comando sulla scheda del PNG. Le schede esistenti conservano attività e costi sincronizzati. Queste funzioni di gioco richiedono Automations anche quando la wiki è scollegata.

Con il motore nativo, per **Misty Step** e **Far Step** scegli la destinazione sulla mappa prima di confermare il lancio. **Esc** annulla la scelta senza spendere lo slot. Se il punto è oltre la portata indicata, scegli un altro punto o conferma la distanza con **Maiusc + clic**. Il token si sposta solo dopo il lancio.

## Scelta delle attività

Quando usi un oggetto gestito da Khuzoe, il menu nasconde i passaggi automatici e i doppioni standard rimasti dopo l’importazione. Se rimane una sola azione, Foundry passa direttamente al suo utilizzo, salvo richiesta esplicita di aprire il menu. Restano le normali conferme per bersagli, risorse e slot.

Con **Heat Metal** puoi lanciare l’incantesimo e, mentre l’effetto e la concentrazione sono attivi, scegliere anche **Riscalda di nuovo**. Il danno e il tiro salvezza sono gestiti dal lancio. Le alternative di **Lay on Hands** e le due forme di **Fire Shield** rimangono distinte.

Il filtro riguarda la scelta delle attività. Le attività originali restano sulla scheda e le macro possono richiamarle direttamente. Per le copie già automatizzate basta ricaricare il client.

## Aggiornamento 0.30.0 · 12 dicembre 2026

**Khuzoe Engine** gestisce 15 automazioni 2014, tra cui Aid, Lay on Hands e Colpo Energico. CAT continua a registrare e invocare le macro. Le altre 162 automazioni mantengono il comportamento precedente. I compendi e gli identificatori delle sorgenti sono invariati.

- Dopo l'aggiornamento riavvia Foundry e ricarica tutti i client. Gli oggetti già collegati alla sorgente Khuzoe non richiedono una nuova importazione.
- Il GM può disattivare **Motore Khuzoe · 15 automazioni pilota** per l'intero mondo o escludere singole voci in **Gestisci automazioni**. Le modifiche valgono dal prossimo lancio. Il motore è attivo per impostazione predefinita.
- **Lay on Hands** controlla che la condizione sia stata effettivamente rimossa. Se l'effetto rimane sulla scheda, avvia il rimborso dei 5 punti anche quando si usa la gestione precedente.

La [guida al motore](ENGINE.md) elenca le 15 regole, spiega come controllare i lanci e descrive la prova comparativa disponibile con `npm run test:engine`.

## Aggiornamento 0.29.0 · 12 dicembre 2026

Riavvia Foundry e ricarica i client. Gli oggetti che usano già Khuzoe ricevono le correzioni al nuovo lancio. La versione delle singole sorgenti CAT resta invariata. Controlla la sorgente sulla scheda se lo stesso incantesimo esiste in più copie. Gli effetti già incoerenti richiedono un controllo del GM prima della rimozione.

- **Aid** aggiorna massimo e PF attuali per ogni attore distinto. Il rilancio rinnova l'inizio e accredita solo l'eventuale differenza in aumento. Se l'aggiornamento dei PF viene rifiutato, il modulo prova a ripristinare il solo destinatario coinvolto. Alla rimozione legge i PF salvati prima del limite imposto dal sistema.
- **PF e risorse**. Armor of Agathys 2014 conserva l'origine dei PF temporanei dopo il danno nativo. Toll the Dead e Lay on Hands leggono il massimo effettivo. Divine Smite conserva la ricevuta anche senza Boon. Il modulo controlla gli addebiti per slot, usi, Defensive Field e Dadi Vita di Wither and Bloom.
- **Danni**. Ginevra distingue i lanci e le due fasi di Midi. Con danni manuali, Ginevra, Disintegrate, Guardian of Faith, Vampiric Touch, Colpo Purificante, Colpo Energico e Warding Bond attendono la conferma quando la carta è collegabile. Usa l'importo calcolato da Midi. Il collegamento dura cinque minuti, fino a 128 fasi nel client che ha prodotto il tiro. Un ricaricamento interrompe l'attesa. Per carte scollegate, importi modificati o annullamenti dopo l'applicazione, controlla anche le conseguenze sulla scheda. Un secondo clic sulla stessa conferma non ripete l'accredito.
- **Effetti**. Il consenso di Enlarge/Reduce e Vortex Warp vale solo per quel lancio e quel token. Hex, Hunter's Mark e Warding Bond controllano la fonte. I trasferimenti di Warding Bond registrano gli esiti separatamente. Aura of Life ripristina solo la modifica ancora sospesa.
- **Regole di campagna**. Rinasci richiede lo stato morto o tre fallimenti ai tiri salvezza contro la morte. Mending ripara la torretta fino al massimo effettivo.

### Diagnostica del GM

Nelle impostazioni di Khuzoe attiva **Diagnostica locale delle automazioni**, ripeti il lancio e scegli **Apri cronologia**. Puoi aggiornare, esportare il JSON oppure svuotare la cronologia. Il registro conserva in memoria fino a 50 esecuzioni e 100 eventi per esecuzione. Raccoglie i passaggi di tiro CAT eseguiti su questo client e i saldi strumentati, con bersagli numerati. Disattivarlo elimina i dati. Per conoscere un esito eseguito esclusivamente da un giocatore serve riprodurlo dal client del GM.

### Verifiche per chi aggiunge automazioni

Dalla cartella del modulo, con Node 22 e l'installazione di sviluppo disponibile, esegui `npm test` per le prove ordinarie. `npm run test:regression` ripete gli scenari di gioco e le prove isolate. `npm run test:release` include anche le suite senza browser e controlla le asserzioni collegate a ciascuna voce. Le prove usano i moduli locali, le mappe di CAT e D&D5e, Khuzoe Token Stats e copie temporanee dei compendi. Per salvare i JSON imposta `KHUZOE_REPORT_DIR` su una cartella esistente prima del comando.

Per i nuovi incantesimi estesi registra in `scripts/expanded-spell-catalog.mjs` solo i passaggi necessari. Aggiorna `tools/regression/coverage.json` mantenendo l'ordine del registro. Aggiungi un comportamento osservabile, una condizione limite e, se esiste uno stato persistente, una prova di rimozione. Il controllo segnala ID disallineati, riferimenti mancanti e asserzioni non eseguite. Le prove di interfaccia in Edge restano separate.

## Torrette di Archimede nella 0.28.26

Puoi evocare un’altra torretta anche quando ne hai già sulla mappa. Scegli una delle quattro modalità e paga un uso gratuito o uno slot per ciascuna. Con *Fortified Position* puoi piazzarne due nella stessa azione.

Se cancelli un token per sbaglio, apri **Gestisci evocazioni** dalla capacità di Archimede. Scegli **Ripiazza torretta senza token** e indica la nuova posizione. La stessa torretta conserva PF e durata residua e il ripiazzamento è gratuito. Per rimuoverla definitivamente scegli **Congeda**. Il congedo elenca anche le tue torrette senza token e quelle su altre scene.

## Boon del Verdetto Radiante nella 0.28.24

Dalla scheda di Sir Elric Cavalcavento usa la bacchetta Khuzoe per aggiornare il talento esistente. La soglia di critico si abbassa di uno per ogni tiro per colpire, anche quando l’arma ha già una soglia migliorata.

Dopo un colpo in mischia con un’arma, scegli lo slot nella proposta **Divine Smite**. Per un tiro separato, seleziona il bersaglio, apri **Divine Smite** dal Boon e indica lo slot e se il colpo era critico. Entrambi i percorsi spendono uno slot disponibile, anche del Patto. Il danno radiante arriva a 7d8, o 8d8 contro i non morti, prima del critico. Gli immondi ricevono il d8 aggiuntivo della Punizione fino al limite di 7d8.

Con uno slot di 4° livello o superiore **Taglio nella trama** chiede al bersaglio un TS di Costituzione con CD 8 + competenza + modificatore di Carisma di Elric. Se fallisce, perde 1d4 slot a partire dal livello disponibile più basso. Gli slot del Patto partecipano al loro livello effettivo. A parità di livello il modulo consuma prima quelli ordinari. Il risultato in chat mostra quanti slot il bersaglio ha effettivamente perso. [Scheda di Sir Elric](https://khuzoe.github.io/sigillo-del-male/pages/characters/character.html?id=sir-elric&type=player&campaign=mago-folle)

## Piazzamento delle evocazioni nella 0.28.23

Ogni clic lascia sulla mappa un’anteprima numerata, visibile al giocatore che sta piazzando. Puoi usarla come riferimento per il punto successivo. Dopo l’ultimo clic le evocazioni vengono preparate fino a quattro per volta e ogni token prende il posto della sua anteprima. Annullando durante la scelta recuperi la mappa libera e conservi tutte le risorse.

Le quattro modalità di T.R.O.I.A. occupano **0,5 × 0,5 caselle**. Al primo accesso del GM la stessa misura viene applicata alle torrette delle versioni precedenti, mantenendole centrate sul punto che occupavano.

## Iniziativa di Conjure Woodland Beings nella 0.28.22

Quando le fate entrano in un combattimento, Foundry tira una volta l’iniziativa usando la prima creatura del lancio presente in scena. Il tiro appare in chat e tutte le creature di quel lancio agiscono allo stesso valore per l’intero combattimento. Se ritiri l’iniziativa di una di loro dal tracker, il nuovo risultato vale per il gruppo. Ogni altro lancio e ogni nuovo combattimento hanno un tiro proprio.

## Tiro per colpire di T.R.O.I.A. nella 0.28.21

La Ballista di Forza usa a ogni colpo il modificatore di attacco con incantesimo a distanza di Archimede. Foundry tiene conto della sua competenza, della caratteristica da artefice e dei bonus attivi sulla sua scheda, compresi quelli espressi in dadi. Il colpo parte dal token della torretta. La correzione vale anche per le torrette già evocate con la .20.

## Evocazioni nella 0.28.20

Apri la capacità sulla scheda e usa **Evoca**. Il giocatore sceglie sulla scena il centro di ogni token, anche a grande distanza o sopra altri token. Può annullare fino all’ultimo piazzamento conservando tutte le risorse. **Gestisci evocazioni** raccoglie i comandi e il congedo.

| Evocazione | Configurazione e costo |
|---|---|
| Torrette di Archimede | **Immagine token** consente di scegliere l’aspetto di ogni tipo di cannone. Il modulo prepara PF, CA e azioni. Ogni torretta costa un uso gratuito o uno slot. Con *Fortified Position* si possono piazzare due torrette nello stesso lancio. |
| Mano Tonante di Valdor | Ha un’immagine predefinita personalizzabile da **Immagine token**. Costa 5 Cariche Tonanti, dura un minuto e propone lo Schiaffone al piazzamento. |
| Nythera di Ran’Dra | In **Associa Actor** seleziona Nythera dal mondo o trascinala da un compendio. *Nythera, torna!* usa una carica per riposo lungo. |
| Fate di Lila | **Associa Actor** accetta uno o più modelli. *Summon Fey* permette di collegarli al temperamento, *Conjure Fey* evoca una creatura e *Conjure Woodland Beings* permette di comporre il gruppo. Ogni lancio consuma un solo slot e avvia la concentrazione. |

Le immagini e i collegamenti si salvano sulla capacità del personaggio. In **Immagine token** puoi anche premere il mirino **Usa il token selezionato** o trascinare un Actor sulla riga per copiarne l’aspetto. Per usare un modello di creatura riservato al GM, il GM può trascinarlo e salvare l’associazione una volta. Per le torrette e la Mano il modulo prepara automaticamente il documento temporaneo usato da Foundry per bersagli, danni e PF.

## Attivazioni manuali nella 0.28.19

Quando un giocatore usa una capacità Khuzoe, il tavolo decide portata, taglia, equipaggiamento e idoneità del bersaglio. La gittata sulla scheda è un riferimento. Il modulo applica il costo in usi, cariche, slot e reazioni e risolve i tiri e i salvataggi. Una capacità che agisce su una creatura richiede la selezione del bersaglio. Le aree, le aure passive e gli effetti che scattano dopo un colpo continuano a usare i propri criteri.

## Enlarge/Reduce: taglia e ingombro del token

Da 0.28.17, Enlarge/Reduce modifica la taglia effettiva dell'Actor e le dimensioni `width`/`height` del token. Non salva né ripristina `texture.scaleX` o `texture.scaleY`, nemmeno per gli effetti precedenti: i valori preparati dei token dinamici di D&D5e potevano altrimenti diventare una scala permanente errata alla fine dell'effetto. Le modifiche manuali alla scala rimangono intatte.

Un nuovo lancio sostituisce il precedente calcolando la taglia senza il vecchio effetto e conserva l'ingombro originale, anche personalizzato. Il token bersagliato viene ridimensionato anche senza una ricerca sul canvas; le altre copie NPC non collegate restano indipendenti. La taglia di Enlarge può aumentare quella già conferita da Giant's Might e, alla fine, viene rispettata l'eventuale altra modifica di taglia ancora attiva. Concentrazione, bonus ai danni delle armi e vantaggio/svantaggio alle prove e ai TS di Forza restano gestiti dall'effetto.

Ricaricare GM e giocatori con Ctrl+F5; non occorre riapplicare l'automazione sulla scheda. Per riprovare un effetto già attivo, terminarlo e rilanciare l'incantesimo dopo il ricaricamento. I test dedicati includono il codice di preparazione degli anelli dinamici della versione D&D5e installata.

## Armorer: uso senza vincoli di armatura

Da 0.28.15, Thunder Gauntlets, Defensive Field e Lightning Launcher possono essere usati anche senza armatura indossata o associata, senza configurare un modello e senza possedere entrambe le capacità Arcane Armor e Armor Model. Restano il consumo degli usi, i limiti per turno e la scelta della caratteristica d'attacco.

Arcane Armor permette un'associazione facoltativa a un'armatura dell'inventario, anche non indossata, oppure di continuare senza armatura. Armor Model permette di cambiare modello e caratteristica direttamente dalla capacità. Il modello Infiltrator selezionato gestisce i benefici passivi di movimento e Furtività senza verificare l'equipaggiamento. Togliere, eliminare o cambiare l'armatura non disattiva il modello né elimina i PF temporanei del Defensive Field.

Ricaricare completamente Foundry e i client GM/giocatori. Le automazioni già applicate beneficiano della modifica senza riapplicazione; nessuna scheda viene modificata dagli strumenti di generazione e compilazione.

## Abbraccio di Ginevra

La capacità di Garun usa le regole 2024. Il suo effetto base conferisce scurovisione a 60 piedi e resistenza radiante. L'automazione non modifica classi, progressione degli slot o incantesimi; Attacco Extra rimane invariato.

L'attività bonus manifesta lo Spirito per 1 minuto e consuma un uso della capacità (usi pari al modificatore di Saggezza, recuperati al riposo lungo). Durante la manifestazione Garun resiste a tutti i danni e aggiunge 2d4 radianti agli attacchi in mischia che colpiscono. I danni effettivamente subiti da nemici, inclusi quelli ai PF temporanei, generano fino a 100 cariche; i danni in eccesso oltre i PF rimasti non contano. Le attività **Angelo della Vita** e **Angelo della Morte** spendono tutte le cariche sul bersaglio scelto. La Morte chiede al proprietario del bersaglio un TS Destrezza contro la CD dei suoi incantesimi e dimezza i danni radianti se riesce. Se il tiro viene annullato, le cariche restano disponibili. La fine dell'effetto elimina le cariche non spese.

L'applicazione alla scheda avviene dalla bacchetta Khuzoe; gli strumenti di generazione e compilazione non modificano i mondi.

Le cariche compaiono nel nome dell'effetto attivo su Garun, nella scheda **Effetti** e sull'icona del token: `Abbraccio di Ginevra (0/100)` già all'attivazione, aggiornato dopo i danni. Gli utilizzi della capacità sono separati e contano soltanto le attivazioni disponibili.

## Capacità della campagna — primo gruppo

Sono supportate **Difesa Impenetrabile**, **Premonizione Ripetuta**, **Ragionamento Preciso**, **Salvaculo Ragionato** e **Regeneration da 10 PF** del guardiano. Difesa Impenetrabile può essere attivata dalla scheda in qualsiasi turno. La proposta automatica compare all'inizio del proprio turno, prima del primo attacco. Fino all'inizio del turno successivo tutti i propri attacchi hanno svantaggio obbligatorio, anche in presenza di vantaggio, e tutti gli attacchi contro il difensore hanno svantaggio. La precedente condizione di visibilità e il bonus di +2 CA sono stati rimossi. Le capacità della campagna restano classificate come regole 2024; Regeneration mantiene quelle 2014. Il nome storico del compendio delle capacità di classe resta invariato.

Dalla 0.25.1 lo **Shield del guardiano non è automatizzato**: rimosse reazione, configurazione dell'amuleto e sorgente del compendio. L'incantesimo Shield resta disponibile. Riavviare completamente l'applicazione Foundry per caricare codice e compendi aggiornati. Anche i vecchi riferimenti all'automazione eventualmente presenti sulle schede diventano inerti; nessuna scheda viene modificata automaticamente. Un'eventuale vecchia attività “Configura amuleto” già copiata sulla scheda resta priva di automatismo e può essere eliminata dalla scheda.

## Accesso diretto dalla scheda

La bacchetta Khuzoe si trova nella barra superiore della scheda, prima del menu con i tre puntini. Il rosso (!) indica automazioni da applicare, il giallo (↑) versioni da aggiornare e il verde (✓) versioni già aggiornate. Il grigio indica che non sono presenti capacità supportate. Il suggerimento mostra i conteggi.

Il **? giallo** indica che ci sono configurazioni importate da verificare. Premi la bacchetta sulla scheda di un PG o PNG. Le importazioni compatibili compaiono con la dicitura **collegamento** insieme alle automazioni da applicare o aggiornare. Conferma una sola volta con **Applica**. Khuzoe conserva attività, effetti e macro originali e usa la propria automazione al lancio. La **i azzurra** segnala voci protette. Clicca per leggerne i motivi.

Il GM o il proprietario della scheda può usare la bacchetta. Per i collegamenti serve un GM connesso e una connessione HTTPS o localhost. Il GM può annullarli dalla **Cronologia** di [Migrazione schede](MIGRAZIONE.md). Aprire la scheda non modifica alcun oggetto. Il pulsante del Medkit usa la stessa procedura.

## Bless

CAT riconosce gli oggetti `Bless` tramite `system.identifier = "bless"`. Dallo scudo CAT della scheda dell'oggetto o dell'Actor propone **Khuzoe Automations** come sorgente; l'applicazione resta sempre una scelta esplicita dell'utente.

L'automazione conserva nome, descrizione, sorgente, materiali, utilizzi e immagine personalizzata dell'oggetto esistente, mentre aggiorna attività ed effetto operativo.

## Armor of Agathys

CAT riconosce `system.identifier = "armor-of-agathys"` sia con regole 2014 sia con regole 2024. L'automazione gestisce i punti ferita temporanei scalati, la durata, il danno da freddo riflesso sugli attacchi in mischia e la rimozione dell'effetto quando i punti ferita temporanei si esauriscono. L'attività tecnica del danno riflesso resta nascosta nella normale scheda dell'incantesimo.

## Create Bonfire 2014

CAT riconosce `system.identifier = "create-bonfire"`. L'automazione posiziona una Regione persistente di 1,5 metri, risolve il tiro salvezza iniziale e richiama l'attività tecnica nascosta quando una creatura entra per la prima volta in un turno oppure termina il turno nell'area. I due eventi hanno contatori distinti: ciascuno può applicare il danno una volta, anche nello stesso turno; il danno del trucchetto scala automaticamente ai livelli 5, 11 e 17.

## Wall of Fire 2014

CAT riconosce `system.identifier = "wall-of-fire"`. Al lancio consente di scegliere un muro lineare o un anello, le dimensioni consentite, l'altezza e il lato caldo. Crea una Regione sottile e opaca per le fiamme e una seconda Regione per i 10 ft del lato caldo, entrambe collegate alla concentrazione. Il TS iniziale riguarda soltanto le creature nel muro; ingresso e attraversamento condividono il limite del primo ingresso per turno; il danno di fine turno ha un contatore distinto e rispettano il livello dello slot. Se Sequencer e una libreria JB2A compatibile sono attivi, viene aggiunta anche l'animazione persistente del muro.

La Regione viene collegata all'effetto di concentrazione nativo: terminare la concentrazione la elimina. L'accensione degli oggetti infiammabili incustoditi rimane intenzionalmente descrittiva, perché Foundry non dispone di un modello attendibile per classificare gli oggetti nell'area.

## Grapple e Shove 2014

Il compendio delle capacità 2014 include **Grapple** e **Shove** come azioni tecniche autonome. Seleziona un altro token sulla scena. Il proprietario del difensore sceglie Atletica o Acrobazia contro Atletica dell'attaccante. Il difensore vince i pareggi.

Grapple applica due effetti collegati, mostra la condizione sul bersaglio e gli aggiunge automaticamente **Escape Grapple**. La distanza tra i token può cambiare durante la presa. Se più creature trattengono il bersaglio, chi tenta la fuga sceglie da quale liberarsi. Quando termina l’ultima presa, scompare anche l’azione di fuga. Se il grappler diventa incapacitato, i collegamenti vengono conclusi. Shove consente di scegliere tra **Prone** e uno spostamento di 5 ft lontano dall'attaccante, con collisioni e muri affidati al movimento nativo di CAT.

Il tavolo decide se l’attaccante ha una mano libera. Come nelle regole 2014, le due azioni possono sostituire un singolo attacco dell'azione Attack; l'economia degli attacchi multipli non viene consumata automaticamente dal sistema.

## Incantesimi 2014

Il compendio 2014 include inoltre **Booming Blade**, **Protection from Evil and Good**, **Sanctuary**, **Shield of Faith**, **Shield**, **Aid**, **Aura of Vitality**, **Guardian of Faith**, **Aura of Life**, **Death Ward** e **Circle of Power**. Il Medkit CAT li rileva tramite il loro identificatore standard e può applicarli singolarmente o insieme alle altre automazioni Khuzoe. Durante Wall of Fire, il passaggio del cursore sulle scelte del lato caldo mostra sul canvas un'anteprima semitrasparente della parete e dell'area pericolosa; funziona sia per linea sia per anello e non crea Region temporanee.

Sono gestiti gli attacchi e il movimento di Booming Blade, il tiro imposto da Sanctuary, i bonus difensivi, lo scaling e la scadenza di Aid, la cura bonus di Aura of Vitality, l'evocazione e il limite di 60 danni del Guardian, le due aure da 30 ft e l'intercettazione del danno letale di Death Ward. Shield viene proposto sui colpi e su Magic Missile; finché è attivo applica +5 CA e annulla i danni di Magic Missile.

Shield termina all'inizio del prossimo turno dell'incantatore, anche quando viene lanciato come reazione durante un altro turno nello stesso round. Alla creazione dell'effetto Khuzoe imposta la scadenza nativa e la collega al combattente corretto, evitando la vecchia durata DAE `turnStartSource`. Fuori dal combattimento conserva una durata di 6 secondi. La correzione vale per i nuovi effetti dopo il ricaricamento dei client; gli effetti già presenti non vengono riscritti.

La versione 0.17 aggiunge **78 automazioni 2014 facili e medie** rilevate dal catalogo Cauldron installato. Sono incluse, tra le altre, le famiglie Smite, Hex/Hunter's Mark, i proiettili multipli, teletrasporti e spostamenti, le aure di Aura of Purity/Crusader's Mantle/Pass without Trace, Grease con Region native v14, armi generate, trasformazioni e protezioni persistenti. Gli effetti incorporati sono stati migrati allo schema v14 e le meccaniche Khuzoe non dipendono dal runtime di Chris's Premades.

Tutte le aure Khuzoe usano un confine circolare coerente con il disegno, anche quando gli effetti passano da CAT. Gli aggiornamenti dei buff sono serializzati sul GM e abbinati tramite UUID della sorgente. Per la cura manuale di Aura of Vitality, con l'aura attiva si sceglie una creatura sulla scena. Spirit Shroud usa il cerchio per il danno extra e il rallentamento a inizio turno. Gli effetti già applicati da Spirit Shroud mantengono la loro durata anche dopo l'uscita. Gli incantesimi a bersaglio limitato rispettano il numero di bersagli previsto, mentre stati come charmed, paralyzed, incapacitated, blinded e frightened sono effetti v14 espliciti. Animazioni JB2A/Sequencer puramente estetiche di Cauldron non vengono duplicate. Dettagli e verifiche in [AURA-CIRCLES.md](AURA-CIRCLES.md).

## Sword Bard 2014

- **Bardic Inspiration** valida il bersaglio, usa il dado corretto della scala del bardo e lo propone nel pannello CAT per attacchi, prove di caratteristica, prove di abilità e tiri salvezza. L'effetto viene consumato solo quando il bonus viene scelto.
- **Blade Flourish** gestisce il bonus di movimento e quattro attività tecniche native v14: movimento, Defensive Flourish, Mobile Flourish e Slashing Flourish. Il flourish è limitato a una volta per turno e consuma Bardic Inspiration.
- **Master's Flourish** abilita il d6 gratuito; se il bardo dispone ancora di Bardic Inspiration, lascia scegliere quale dado usare.

Le attività tecniche di Blade Flourish restano nascoste durante l'uso ordinario e vengono richiamate dall'automazione.

## Rune Knight 2014

Le richieste di reazione a fine turno e durante gli attacchi sono disattivate per impostazione predefinita. Il GM può riattivarle nelle impostazioni di Khuzoe Automations con **Rune Knight — proponi reazioni a fine turno e durante gli attacchi**. L'opzione riguarda Stone Rune a fine turno, Cloud Rune e Runic Shield su un colpo, e Storm Rune sul tiro per colpire.

- **Giant's Might**, inclusi taglia del token, vantaggio alle prove e ai TS di Forza, danno extra una volta per turno e usi pari al bonus di competenza. Il danno extra viene confermato dal proprietario attivo dell'attore, non dal GM; il GM è usato soltanto se nessun owner è connesso. Le taglie normale e di Runic Juggernaut sono configurabili sulla singola capacità dalla sua intestazione o dal Medkit dell'attore; i valori ufficiali restano Large e Huge. Il rinnovo dell'effetto conserva senza scatti la dimensione originale del token.
- **Cloud, Fire, Frost, Hill, Stone e Storm Rune**, con vantaggi passivi, reazioni, tiri salvezza, condizioni, danni ricorrenti e durate gestiti in modo nativo per v14. Le attività attivabili dal giocatore restano visibili, mentre quelle tecniche usano copie runtime non-rider e non compaiono sulla scheda. Con le richieste attive, Cloud Rune permette di deviare un colpo diretto a un bersaglio `Friendly` verso un'altra creatura a scelta. Storm Rune applica direttamente la scelta dell'owner senza chiedere una seconda conferma a chi effettua il tiro.
- **Runic Shield**, con ripetizione del solo d20 del tiro per colpire, conservazione degli altri dadi e ricalcolo dell’esito contro la CA.
- **Great Stature, Master of Runes e Runic Juggernaut**, rilevati automaticamente per aumentare il dado, portare ogni runa a due invocazioni, consentire la taglia Huge e aumentare la portata in mischia.

Le icone degli effetti temporanei derivano dall'icona corrente della capacità sull'attore. L'applicazione o l'aggiornamento dell'automazione conserva inoltre l'icona personalizzata e il numero di usi già spesi. Gli usi e le reazioni sono serializzati per evitare doppi consumi su eventi simultanei; Fire Rune e Stone Rune provenienti da Rune Knight diversi possono convivere sullo stesso bersaglio.

## Paladino 2014

- **Lay on Hands** mantiene una riserva pari a cinque volte il livello da Paladino. Il giocatore sceglie liberamente quanti punti spendere per la cura; neutralizzare un veleno o curare una malattia costa 5 punti e rimuove l'effetto scelto. Il tavolo sceglie quali creature curare. Il modulo spende i punti scelti anche a PF pieni.
- **Divine Smite** viene proposto dopo un colpo con arma da mischia. Il giocatore sceglie lo slot da consumare; i dadi radianti scalano fino al limite di 5d8 e ricevono il d8 aggiuntivo contro immondi e non morti.
- **Aura of Protection** applica il modificatore di Carisma, con minimo +1, ai tiri salvezza del Paladino e degli alleati nell'area.
- **Aura of Courage** rende il Paladino e gli alleati nell'area immuni a `frightened`.
- **Holy Nimbus** consuma il suo uso a riposo lungo e dura 1 minuto. Infligge 10 danni radianti a ogni nemico che inizia il proprio turno nell'aura circolare da 30 ft, mostrata da Khuzoe Auras. Il danno segue il cerchio anche attraverso i muri e indipendentemente dall'illuminazione: questa è la modalità scelta per l'automazione. La luce nativa di Foundry resta un effetto separato, intensa entro 30 ft e fioca per altri 30 ft. Il Paladino riceve inoltre vantaggio ai TS contro incantesimi lanciati da immondi o non morti.

Aura of Protection e Aura of Courage sono operative soltanto mentre il Paladino è cosciente e passano automaticamente da 10 ft a 30 ft al livello 18. Un riconciliatore serializzato aggiorna gli effetti quando i token si muovono o lo stato della sorgente cambia: più spostamenti simultanei vengono accorpati, ogni attore conserva una sola copia dell'effetto e gli eventuali residui importati dalle precedenti aure CAT/Chris's Premades vengono migrati o rimossi. Per questa gestione deve esserci un GM attivo.

Aura of Protection, Aura of Courage e Holy Nimbus usano la geometria circolare di Khuzoe Auras: il raggio parte dal bordo della sorgente e il centro del bersaglio deve essere nel cerchio, considerando anche la differenza di quota. Il calcolo resta circolare anche senza il modulo opzionale e non cambia con il costo delle diagonali della griglia. Nelle scene in metri, il raggio visualizzato viene convertito dai piedi della capacità. Dopo questa correzione del codice basta ricaricare completamente i client, incluso quello del GM che riconcilia gli effetti; non occorre riapplicare CAT.

## Wizard e Bladesinger 2014

- **Arcane Recovery** mostra soltanto gli slot dal 1° al 5° livello realmente spesi e applica un budget pesato pari a metà del livello da Wizard, arrotondato per eccesso. Pact Magic viene esclusa. Il giocatore può attivare il comando dalla scheda. L’utilizzo viene riservato per evitare consumi concorrenti e restituito se il recupero fallisce.
- **Bladesong** applica per 1 minuto il modificatore di Intelligenza alla CA e ai TS di concentrazione, +10 ft al movimento e vantaggio ad Acrobatics. Può essere conclusa manualmente e termina a 0 PF o quando il personaggio diventa incapacitato.
- **Song of Defense** viene proposta soltanto durante Bladesong e se la reazione e almeno uno slot sono disponibili. Consuma lo slot scelto, marca la reazione e riduce il danno di `5 × livello dello slot`.
- **Song of Victory** aggiunge automaticamente il modificatore di Intelligenza ai danni degli attacchi con arma da mischia durante Bladesong.

L'applicazione dell'automazione conserva icona e configurazione degli utilizzi già presenti su Arcane Recovery e Bladesong. Una capacità SCAG configurata con due usi per riposo breve rimane quindi tale; una nuova Bladesong proveniente dal compendio usa invece il bonus di competenza per riposo lungo secondo Tasha.

## Incantesimi speciali 2014 — primo blocco (0.23.0)

Il catalogo incantesimi 2014 comprende ora **99 spell**. Questo blocco aggiunge sei automazioni indipendenti in `special-spells-2014.mjs`, senza hook globali sul danno né dipendenza runtime da Cauldron:

- **Mirror Image**: tre duplicati con conteggio nel nome dell'effetto; deviazione degli attacchi, CA del duplicato, critici e sensi speciali. Non protegge dai tiri salvezza.
- **Heat Metal**: danno iniziale e attività bonus **Riscalda di nuovo**, con lo slot originale; dialogo al proprietario del bersaglio per lasciare l'oggetto, tentare di trattenerlo o dichiararlo non rimovibile. Il tavolo identifica l'oggetto metallico: si bersagliano le creature in contatto con esso. Chi lo lascia non viene più danneggiato automaticamente; per un nuovo contatto, selezionare le creature. Lo svantaggio termina all'inizio del prossimo turno dell'incantatore.
- **Dragon's Breath**: scelta del tipo, capacità temporanea sul destinatario con cono di 15 ft, CD dell'incantatore e scaling dello slot. La capacità viene rimossa insieme all'effetto/concentrazione.
- **Holy Weapon**: selezione dell'arma, proprietà magica e 2d8 radianti solo per i suoi attacchi. Luce sul token del portatore (ATL, se attivo, oppure ripristino controllato dei valori precedenti). **Detona arma sacra** è un'azione bonus; consente di scegliere i bersagli sulla scena, termina la concentrazione e lascia l'accecamento ai bersagli che falliscono, con TS COS ripetuto a fine turno. L'annullamento del selettore non termina la spell. Lo spostamento materiale dell'arma ad altri portatori o come oggetto a terra non è tracciato: riapplicare la spell al nuovo portatore.
- **Vampiric Touch**: primo attacco al lancio e attacchi successivi senza altri slot; cura tramite Midi-QOL metà del danno necrotico dopo resistenze e riduzioni. L'attività successiva richiede che la concentrazione sia ancora attiva.
- **Chaos Bolt**: scelta del tipo dai due d8 originali e rimbalzo su un'altra creatura a scelta dopo il completamento del danno. Le creature già bersagliate sono escluse dalla stessa catena, le catene di lanci distinti non condividono flag sull'Item e i rimbalzi non consumano altre risorse.

Dopo l'aggiornamento riavviare Foundry, ricaricare i client e applicare le nuove spell dal Medkit con sorgente **Khuzoe Automations**. Nessun attore del mondo viene aggiornato dal build del modulo. Il nuovo pack fisico è `khuzoe-spells-2014-v11`; gli UUID logici di tutte le spell preesistenti rimangono invariati.

Verifica automatica: `node tools/test-special-spells-2014.mjs` e suite completa `npm test`. I test simulano workflow e documenti e non sostituiscono le prove in Foundry con gli altri moduli attivi. Per il collaudo: usare un lancio a livello superiore, ripetere le attività nel turno successivo, terminare la concentrazione, provare immunità/resistenza, annullare i dialoghi e verificare da un client giocatore proprietario dell'attore.

## Rogue 2014

- **Sneak Attack** viene proposto soltanto dopo un colpo valido con arma a distanza o finesse. Richiede vantaggio oppure un altro nemico attivo entro 5 ft dal bersaglio in assenza di svantaggio, ricava i dadi dalla scala del Rogue e ne permette un solo uso per turno. Un attacco di reazione effettuato in un turno differente può quindi applicarlo di nuovo; i critici vengono gestiti dal normale motore dei danni.
- **Cunning Action** espone Dash, Disengage e Hide come tre attività bonus separate, utilizzabili dalla scheda e dalle barre rapide con il tracciamento dell'economia delle azioni di Midi-QOL.
- **Uncanny Dodge** controlla attacco, visibilità, danno e disponibilità della reazione; dopo conferma dimezza il danno totale dell'attacco e marca la reazione come usata.
- **Evasion** usa il supporto Super Saver di Midi-QOL soltanto per effetti che prevedono metà danni su un TS di Destrezza: zero danni sul successo e metà sul fallimento.
- **Reliable Talent** usa la regola nativa di D&D5e 5.3: nelle prove di caratteristica con competenza, un risultato naturale inferiore a 10 viene trattato come 10. Non modifica attacchi, tiri salvezza o prove senza competenza.

L'applicazione o l'aggiornamento delle cinque automazioni conserva l'icona personalizzata della capacità esistente.

## Goliath 2014

**Stone's Endurance** viene proposta al proprietario del Goliath quando sta per subire danni e dispone ancora della reazione e di almeno un uso. Dopo la conferma tira `1d12 + Costituzione`, riduce il danno effettivo senza poterlo portare sotto zero e registra pubblicamente il risultato; un errore tecnico durante il tiro ripristina uso e reazione. La capacità nuova usa un utilizzo per riposo breve o lungo secondo la versione classica 2014, mentre l'aggiornamento conserva eventuali usi e recuperi già personalizzati sull'attore.

## NPC homebrew

Il compendio **Khuzoe Automations — Capacità NPC 2014** contiene le capacità operative di **El'Athel**, **Na'Niss** e **Spirito Elementale Fatato**. Il Medkit CAT le riconosce sugli oggetti originali senza sostituirne nome, descrizione, immagine, attività o flag appartenenti ad altri moduli.

Dalla versione runtime **0.27.3**, i TS aggiuntivi di Psychic Strike, i TS ripetuti di Brain Storm e il TS di Colpo Purificante vengono richiesti al proprietario connesso del bersaglio. Il personaggio assegnato ha precedenza fra più proprietari; senza proprietari giocatori connessi tira il GM. Il tiro conserva bonus e dialoghi nativi D&D5e/Midi/CAT. Una richiesta annullata o non riuscita non provoca un nuovo tiro sul client dell'attaccante. Dopo l'aggiornamento ricaricare GM e giocatori: non occorre riapplicare le capacità alla scheda.

- **El'Athel**: Psychic Strike in mischia e a distanza condividono il conteggio dei colpi e applicano lo stordimento previsto al secondo colpo; Brain Storm gestisce il danno corretto e i TS ripetuti contro il veleno; Impenetrable Ego e Appeal to the Fervent intervengono automaticamente nei rispettivi tiri. Multiattack riceve un comando dedicato solo su questo attore. **Bend the Spoon è intenzionalmente esclusa.**
- **Na'Niss**: Aura Rinvigorente, evocazione dello Spirito, Danza Incoraggiante, Multiattacco e Colpo Purificante sono collegati tra loro. Il secondo colpo può potenziare le cure dell'aura e lo Spirito evocato segue l'iniziativa di Na'Niss.
- **Spirito Elementale Fatato**: Aura Rinvigorente Espansa, Esplosione Radiosa, Protettore Spirituale, Multiattacco e Colpo Energico gestiscono cure, punti ferita temporanei e trasferimento del danno nell'area condivisa.

Le due aure possono sovrapporsi e funzionano come sorgenti indipendenti. Per distanza e bersagli usano **Khuzoe Auras**; il modulo è quindi indicato tra le dipendenze consigliate.

Protettore Spirituale usa la stessa aura configurata dello Spirito anche per distribuire il proprio effetto. La riconciliazione conserva l'area configurata delle aure NPC esistenti; le nuove aure da 15 ft vengono convertite nelle unità della scena.

## Applicazione multipla dal Medkit

Nel tab **Automazioni** del Medkit CAT dell'attore è disponibile **Applica tutte le automazioni Khuzoe**. Il comando è disponibile al GM e a qualsiasi utente proprietario dell'Actor, indipendentemente dalla soglia di ruolo scelta per modificare le altre automazioni CAT. Rileva gli incantesimi supportati, Keeper of Giant's Strength e le capacità Sword Bard, Rune Knight, Paladino, Wizard, Bladesinger, Rogue, Goliath, Barbaro e Druido compatibili; salta quelle già aggiornate e chiede conferma prima di applicare le rimanenti. Oggetti non supportati e automazioni di altre fonti non vengono modificati.

## Keeper of Giant's Strength (Homebrew 2014)

CAT riconosce `system.identifier = "keeper-of-giants-strength"`. Sugli attacchi in mischia basati su Forza propone prima del tiro l'opzione **−5 al tiro per colpire / +10 ai danni**, ma soltanto quando il bersaglio è più piccolo o risulta afferrato dall'attaccante. Il collegamento del grapple viene riconosciuto dagli effetti creati dalle automazioni CPR/CAT o da un effetto con origine esplicita; il solo stato generico `grappled`, privo di sorgente, non viene attribuito arbitrariamente all'attaccante.

Su un colpo critico contro un bersaglio più piccolo aggiunge il modificatore di Forza per ogni categoria di differenza, una sola volta durante il proprio turno; i critici ottenuti con reazioni nel turno altrui non lo attivano. Il nuovo Grapple Khuzoe viene riconosciuto direttamente. Entrambi i bonus sono valori fissi e non vengono raddoppiati dal critico. Il danno usa lo stesso tipo dell'attacco.

## Wild Shape (Druido 2014)

CAT rileva `system.identifier = "wild-shape"` e applica una capacità che usa la trasformazione nativa di D&D5e 5.3. Il selettore propone i PNG delle sorgenti configurate dal GM, anche con volo, nuoto o GS elevato. Una forma elementale costa due usi, le altre uno. Archdruid può trasformarsi gratuitamente. Gli incantesimi della scheda e i relativi slot seguono il druido nella forma. Gli utilizzi vengono consumati soltanto dopo una trasformazione riuscita; la durata, il ritorno volontario e il danno eccedente a 0 PF vengono gestiti dal modulo.

Il GM configura le sorgenti predefinite da **Impostazioni modulo → Wild Shape — sorgenti**. Dal Medkit dell'attore, oppure dalla scheda della capacità, può assegnare compendi, cartelle e forme conosciute alla singola abilità di trasformazione. Se lo stesso attore possiede più capacità Wild Shape, il Medkit mostra quale si sta configurando: ciascuna può quindi usare sorgenti differenti. Le precedenti configurazioni salvate sull'attore restano valide come fallback e vengono copiate sull'abilità al primo salvataggio, senza cancellare dati. Le creature sorgente non vengono copiate né modificate.

## Rage e Bear Totem (Barbaro 2014)

CAT rileva `system.identifier = "rage"`. **Attiva Rage** consuma gli utilizzi già configurati sulla capacità e crea un effetto di 1 minuto con vantaggio alle prove e ai TS di Forza, bonus ai danni degli attacchi in mischia basati su Forza e resistenza a contundente, perforante e tagliente. Se l'attore possiede `totem-spirit-bear` (anche con nome italiano riconosciuto), l'effetto applica tutte le resistenze standard tranne psichico. **Termina Rage** consente la conclusione manuale come azione bonus.

Il mantenimento viene controllato tra due fini-turno: un attacco effettuato, anche senza bersaglio selezionato o senza colpire, oppure qualsiasi danno realmente subito ai PF o ai PF temporanei mantiene Rage. In assenza di entrambi, Rage termina automaticamente alla fine del turno. **Persistent Rage** esclude questa conclusione anticipata. L’attivazione termina la concentrazione in corso. Durante l’Ira il giocatore può lanciare incantesimi. I benefici dell’Ira si applicano anche in armatura pesante.

Circle of the Moon aggiunge automaticamente attivazione come azione bonus, guarigione con slot, CR di Circle Forms, Primal Strike e le quattro forme elementali. Un GM attivo è necessario quando un giocatore non possiede il permesso globale di creare Attori: l'operazione viene delegata in modo ristretto tramite SocketLib.

## Cariche di Abbraccio di Ginevra e widget Energia radiosa

Da 0.28.10, Energia radiosa 1.2.0 può leggere e modificare la stessa riserva dell'effetto attivo di Ginevra. Il widget rileva automaticamente la capacità sul personaggio associato, mostra 0–100 cariche e conserva slider e campo numerico per GM e proprietari. Quando Abbraccio termina, il widget mostra «Abbraccio non attivo». Una nuova attivazione riparte da 0. Le modifiche vengono gestite sul GM attivo insieme a guadagni, spesa e rimborsi; una correzione basata su un valore cambiato nel frattempo viene rifiutata con un avviso. Ricaricare completamente GM e giocatori; non serve riapplicare l'automazione per il collegamento e non vengono migrati i contatori precedenti.

Da 0.28.12, Angelo della Morte usa `MidiQOL.DamageOnlyWorkflow` con un tiro di danno già valutato dall'importo delle cariche riservate. Il TS viene richiesto una sola volta al proprietario del bersaglio; il danno è pieno oppure metà per difetto. Il danno viene eseguito sul client che ha avviato l'azione, anche quando è il GM con il proprietario del lanciatore connesso. Questo percorso evita che un secondo uso di un'attività temporanea produca soltanto la carta senza tirare danni, come osservato dopo la precedente correzione 0.28.11. Si attende il completamento `ready` di Midi e si verifica che il bersaglio sia stato elaborato. Restano attivi reazioni, resistenze, immunità, PF temporanei e concentrazione, con le normali impostazioni Midi di applicazione del danno. Un bersaglio immune può subire 0 danni consumando correttamente le cariche; un'esecuzione annullata o fallita le restituisce. Ricaricare GM e giocatori con Ctrl+F5; non occorre riapplicare la capacità.

Da 0.28.13 anche Angelo della Vita usa il medesimo percorso risolto di Midi con tipo `healing`, per curare il bersaglio scelto di un importo pari a tutte le cariche riservate. La cura può essere diretta anche a sé stessi, entro il normale limite dei PF massimi; non consuma PF temporanei e rispetta le immunità alla guarigione. Si attende il completamento del flusso e si controlla il bersaglio elaborato prima di confermare la spesa. Un errore, un annullamento o un flusso che non elabora il bersaglio restituisce le cariche con un avviso. Il semplice raggiungimento dei PF massimi o un'immunità alla cura non costituisce un errore e consuma le cariche. Non richiede TS o un secondo uso di attività. Ricaricare il client che avvia l'azione; non occorre riapplicare la capacità.

Da 0.28.14, Ginevra e Warding Bond creano la resistenza a tutti i danni con `system.traits.dr.value = "ALL"` e tipo `add`, come previsto da DAE v14. Il precedente `system.traits.dr.all` produceva un avviso di deprecazione. Il buff di Ginevra già attivo corregge la sola chiave obsoleta durante il normale aggiornamento delle cariche, preservando origine, durata, altri bonus e cariche. È possibile aggiornare il formato anche risalvando lo stesso numero dal widget. Non vengono eseguite scansioni o migrazioni dei mondi all'avvio. Ricaricare i client per caricare la correzione.

Altri moduli possono usare `game.modules.get("khuzoe-automations").api.ginevra`:

```js
const ginevra = game.modules.get("khuzoe-automations").api.ginevra;
const stato = ginevra.get(actor); // active, value, min, max, effectId, origin
await ginevra.set(actor, 40, stato); // GM/owner, buff attivo e GM connesso
```

Passare lo stato letto all'inizio dell'interazione protegge dalle modifiche contemporanee. Omettendolo, viene usato lo stato presente al momento della chiamata. L'API aggiorna cariche e nome del buff senza scrivere una seconda riserva sull'attore. Il flag resta `flags.khuzoe-automations.charges` sull'ActiveEffect identificato da `flags.cat.identifier = "khuzoe-ginevra-embrace"`; per modificare le cariche usare l'API.

## Crown of Stars (2014)

Disponibile nel compendio incantesimi 2014 e nel pulsante automazioni della scheda, identificatore `crown-of-stars`. **Crea la corona** consuma lo slot e prepara 7/9/11 stelle con slot di 7°/8°/9° livello; dura 1 ora senza concentrazione. **Scaglia una stella** è un attacco con incantesimo a distanza, azione bonus, contro una creatura o un oggetto entro 120 ft, per 4d12 radianti. L'attività consuma nativamente un utilizzo anche su un mancato: mantenere abilitato il consumo degli utilizzi nel dialogo.

Gli utilizzi di «Scaglia una stella» indicano le stelle rimaste e non si recuperano con i riposi. L'icona dell'effetto riporta il conteggio. Con almeno 4 stelle la luce intensa raggiunge 30 ft e quella fioca 60 ft; con 1–3 stelle rimane solo luce fioca entro 30 ft. L'effetto non riduce altre fonti di luce più forti. All'ultima stella, alla scadenza o eliminando l'effetto, l'attacco successivo viene nascosto. Un nuovo lancio sostituisce la corona precedente. Non aggiunge dipendenze da moduli di animazione.

La versione 0.28.0 aggiunge un nuovo compendio compilato senza sovrascrivere quello aperto: tornare alla schermata di configurazione e riaprire il mondo, poi ricaricare i client e applicare l'automazione dalla scheda (o importare Crown of Stars dal compendio Khuzoe).

## Comandi e comportamento dopo la revisione

Nel Medkit è disponibile **Aiuta / termina un effetto**: rimozione dell’acido di Tasha’s Caustic Brew, liberazione dal ghiaccio di Rime’s Binding Ice, risveglio da Hypnotic Pattern, termine volontario di Gaseous Form, uso di Death Ward contro una morte istantanea senza danni e rilascio/richiamo di Shadow Blade. Le azioni di aiuto richiedono una creatura capace di agire; il richiamo della lama consuma un’azione bonus.

Booming Blade e Green-Flame Blade aggiungono i dadi iniziali al tiro dell’arma, affinché critici e reazioni vedano un unico attacco. I danni ceduti da Legame del Danno e Protettore Spirituale vengono applicati dopo la risoluzione del danno originale. Le guarigioni generate usano il sistema nativo e rispettano le sue protezioni e limitazioni.

Da 0.28.1, il danno da movimento di Booming Blade conserva il livello del lanciatore al momento del lancio: 1d8 ai livelli 1–4, 2d8 ai livelli 5–10, 3d8 ai livelli 11–16 e 4d8 dal 17°. Il tiro sul client del proprietario riceve la formula salvata, evitando che Midi ricarichi l'attività base da 1d8. Gli effetti precedenti con dadi già salvati rimangono validi; se mancano, si usa il livello del lanciatore originale. Per questa correzione basta ricaricare GM e giocatori con Ctrl+F5, senza riapplicare l'automazione o modificare i dati dei mondi.

Da 0.28.2, Fire Shield crea il proprio effetto soltanto durante la scelta Warm o Chill: l'attività tecnica del danno di ritorsione non può applicare lo scudo all'attaccante. Il danno di ritorno resta diretto all'attaccante. Nella configurazione di Giant's Might, le due scelte di taglia indicano esplicitamente la taglia da impostare con e senza Runic Juggernaut. È sufficiente ricaricare GM e giocatori con Ctrl+F5; non serve riapplicare le automazioni già installate.

Da 0.28.3, Sneak Attack legge il vantaggio effettivo del tiro d'attacco di Midi, anche quando Elven Accuracy aggiunge un terzo d20 e il vecchio indicatore del workflow resta vuoto. Restano necessari un colpo valido con arma a distanza o finesse, le altre condizioni di Sneak Attack e il limite di un uso per turno. Basta ricaricare GM e giocatori con Ctrl+F5.

Grease, Earth Tremor, Ice Storm e le forme pertinenti di Guardian of Nature e Investiture of Ice creano terreno difficile tramite Regioni. Earth Tremor resta finché il terreno non viene ripulito e il GM elimina la relativa Regione. Lo spazio disponibile per crescere, le mani libere, gli oggetti e le altre condizioni narrative richiedono una decisione del tavolo.

Da 0.28.7 il modello di terreno difficile viene registrato anche nelle fasi successive all'avvio, per i client in cui Foundry non lo aveva ancora reso disponibile durante `init`. Prima di creare una Regione, l'automazione verifica che il modello sia presente e mostra un errore esplicito se manca. Dopo l'aggiornamento è necessario ricaricare completamente sia il client GM sia quelli dei giocatori.
