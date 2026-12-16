# Khuzoe Inventory

Inventario per personaggi e PNG in Foundry VTT 14 e D&D5e 5.3. Disponibile per il GM e per chi ha i permessi di proprietario della scheda.

## Aprire l’inventario

- Premi **I** per aprire o chiudere l’inventario dell’ultimo token selezionato. Senza una selezione si apre il personaggio assegnato al tuo utente Foundry, anche se non è in scena. Se non hai un personaggio assegnato, la scorciatoia usa il token della Action Bar, se disponibile.
- Dalla scheda usa il menu della finestra e **Apri inventario**.
- Con Khuzoe Action Bar 0.2.6 la borsa nella scheda **Consumabili** apre sempre l’inventario del token mostrato nella barra.
- Per le macro sono disponibili `game.khuzoeInventory.open(actor)` e `game.khuzoeInventory.toggle()`.

## Cercare nelle tre schede

Usa **Inventario**, **Incantesimi** e **Talenti** per consultare lo stesso personaggio. La ricerca combina più parole e ignora accenti e maiuscole. Puoi abbinarla ai filtri di categoria e alla borsa aperta. Gli incantesimi sono divisi per livello. I talenti includono le capacità attive e i tratti passivi.

Durante Forma Selvatica e le trasformazioni supportate da Khuzoe e D&D5e, l’inventario e i consumabili risalgono al personaggio originale. Per aprirlo servono i permessi anche su quella scheda. Se il collegamento è interrotto, l’inventario non scrive nella forma temporanea.

## Spostare e gestire le scorte

- Trascina un oggetto o una borsa sul nome di una borsa in basso. Trascinalo su **Principale** o sullo zaino in alto per riportarlo fuori dai contenitori. Lo spostamento riguarda l’intera pila.
- Trascina l’icona sulla mappa per lasciarla a terra tramite Khuzoe Merchant. Per una pila, scegli la quantità oppure tieni premuto **Alt** quando inizi a trascinare per lasciarne una sola unità.
- Con **−** e **+** regoli quantità e cariche disponibili, incluse quelle delle singole attività. Gli oggetti a quantità zero si trovano in **Esauriti**.
- Il cestino elimina la voce completa dopo la conferma. Prima di eliminare una borsa devi svuotarla, comprese le eventuali sottoborse.

## Consultare e usare gli oggetti

Le categorie mostrano anche gli oggetti dentro i contenitori. Seleziona una borsa per vederne il contenuto, comprese le borse annidate. Premi di nuovo la stessa borsa o l’icona in alto a sinistra per tornare all’elenco completo. Le borse omonime ricevono un numero solo nella finestra.

Un clic seleziona l’oggetto. Il pulsante con il libro, il titolo, l’anteprima e il clic destro sull’icona aprono la scheda originale. Equipaggiamento e consumi aggiornano i documenti del personaggio. Le attività passano dal sistema o dalla Action Bar. Per i consumabili semplici senza attività, **Usa 1** aggiorna la quantità e consente di annullare finché resta invariata.

**Barra** assegna una priorità personale nella scheda Azioni, fino a nove oggetti per personaggio. Un consumabile fissato apre la conferma in Consumabili. Le scorciatoie salvate sulla scheda restano invariate.

## Creare un oggetto

1. Premi **I** e verifica il nome del personaggio. Se vuoi riporre l’oggetto in una borsa, puoi aprirla prima di premere **+ Crea**.
2. Scegli una delle 81 icone. Puoi filtrare per categoria e cercare in italiano o in inglese. Prova con “fogli”, “razioni” o “ruby”.
3. Usa il colore originale, uno dei sei colori proposti o il selettore multicolore. Per le gemme l’azzurro suggerisce **Diamante**, il rosso **Rubino** e il verde **Smeraldo**. Se scrivi un nome, la scelta del colore lo conserva.
4. Verifica nome, tipo, quantità, peso e valore unitari, valuta e destinazione, quindi premi **Aggiungi all’inventario**. Ogni conferma crea una voce separata con la quantità indicata. I contenitori si creano uno alla volta.

Il modulo crea oggetti base D&D5e. La scelta dell’icona di una pozione o di una pergamena non importa attività, effetti o automazioni dal compendio. Puoi completare la scheda con prezzo, peso e proprietà.

## Cambiare un’icona

Seleziona un oggetto, anche importato, e premi **Cambia icona** sotto l’immagine nel pannello dei dettagli. Per una borsa, aprila e usa **Cambia icona** accanto al nome. Scegli un’icona del catalogo, personalizzane il colore e confronta l’anteprima con l’immagine attuale.

**Salva icona** aggiorna solo l’immagine dell’oggetto sulla scheda condivisa. Quantità, contenuto, effetti e attività restano invariati. Per annullare prima del salvataggio usa la freccia indietro.

Le icone e le sei tinte predefinite sono file WebP del modulo. Una tinta personalizzata viene salvata nel riferimento all’immagine e ricostruita dal client senza caricamenti di file. Nelle viste che usano soltanto il file, senza il rendering di Khuzoe, compare il colore predefinito più vicino.

## Immagini

**Adattate** è l’impostazione iniziale. Il client attenua gli sfondi chiari, mantiene le proporzioni e conserva le maschere in memoria. Se un’immagine non è analizzabile viene mostrata nella sua forma originale. **Originali** mostra le immagini senza adattamenti. I file e i riferimenti della scheda rimangono invariati. Le preferenze su immagini e nomi sono locali al client.

## Verifica

Eseguire `npm.cmd run validate` dalla cartella del modulo. Per verificare la griglia, aprire un inventario con più di 70 oggetti e scorrere fino all’ultima riga, con e senza nomi. Selezionare più oggetti con sfondo chiaro e controllare che le miniature mantengano posizione e maschera. Ripetere in modalità Originali, poi richiudere e riaprire per verificare la preferenza.
