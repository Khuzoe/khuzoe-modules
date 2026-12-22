# Talenti senza pulsante di attivazione

Le 35 voci classificate come parziali nella versione 0.55.0 corrispondono a tutti i profili di talento privi di ricetta attiva. In questa versione il loro punto di ingresso può essere la preparazione della scheda, un tiro o l’applicazione di un danno. L’assenza di un pulsante è prevista.

La prova `tools/test-blocks-response-passives.mjs` seleziona i profili dal catalogo, esporta i loro programmi in JSON, ricompila i dati e controlla i risultati per ogni profilo. Confronta inoltre gli identificativi eseguiti con quelli dichiarati per ciascuna voce. La prova copre 35 profili e 73 programmi distinti. I casi usano valori simulati. Il test di scheda verifica anche la corrispondenza di 125 profili trasferibili con le definizioni di origine, inclusi i 27 che aggiungono bonus o scelte ai 35 in tabella.

| ID | Talento | Comportamento verificato | Dato o scelta ancora richiesti |
|---|---|---|---|
| 8 | Dual Wielder | +1 CA con due armi da mischia equipaggiate che non richiedono due mani | Equipaggiamento |
| 10 | Heavy Armor Master | +1 Forza e riduzione di 3 ai danni fisici non magici in armatura pesante | Tipo e proprietà dei danni |
| 18 | Alert | +5 iniziativa | Sorpresa e visibilità sono valutate dal GM |
| 24 | Durable | +1 Costituzione e minimo al recupero del dado vita | Modificatore di Costituzione |
| 28 | Heavily Armored | +1 Forza e competenza nelle armature pesanti | Nessuna scelta di attivazione |
| 30 | Keen Mind | +1 Intelligenza | Orientamento e memoria spettano al GM |
| 31 | Lightly Armored | Competenza nelle armature leggere | Scegliere Forza o Destrezza |
| 36 | Medium Armor Master | +1 CA per limite di Destrezza 2, modificatore almeno 3 e formula standard | Eventuale svantaggio di armatura già impostato sulla scheda |
| 37 | Mobile | +10 piedi alla velocità | Terreno e attacchi di opportunità al tavolo |
| 38 | Moderately Armored | Competenza nelle armature medie e negli scudi | Scegliere Forza o Destrezza |
| 40 | Observant | +5 a Percezione e Indagare passive | Scegliere Intelligenza o Saggezza |
| 42 | Resilient | Scelta della caratteristica con competenza nel TS corrispondente | Caratteristica scelta |
| 50 | Tough | +2 PF per livello | Livello del personaggio |
| 68 | Elven Accuracy | Abilitazione del terzo d20 su caratteristica idonea | Il sistema di tiro applica il vantaggio |
| 80 | Gunner | +1 Destrezza, competenza nelle armi da fuoco e rimozione dello svantaggio isolato da distanza ravvicinata | Causa esplicita dello svantaggio |
| 81 | Infernal Constitution | +1 Costituzione, resistenze a freddo e veleno, vantaggio contro avvelenamento | Condizione riconoscibile |
| 94 | Revenant Blade | +1 CA con scimitarra a due lame, bonus di Destrezza quando superiore a Forza | Arma identificabile |
| 114 | Archery | +2 al tiro per colpire con arma a distanza | Stile e tipo di arma |
| 115 | Defense | +1 CA con armatura | Armatura indossata |
| 116 | Dueling | +2 ai danni con una sola arma da mischia a una mano | Armi equipaggiate |
| 117 | Great Weapon Fighting | Minimo 3 sui dadi dell’arma a due mani | Impugnatura |
| 120 | Thrown Weapon Fighting | +2 ai danni di lancio | Attacco a distanza con arma lanciabile |
| 128 | Speedy | +10 piedi alla velocità, svantaggio agli attacchi di opportunità | Bersaglio e attacco di opportunità identificabili |
| 136 | Boon of Spell Recall | Rilevamento di un solo slot consumato tra 1° e 4°, recupero quando il d4 coincide | Saldo verificato dopo il consumo |
| 138 | Boon of Truesight | Visione del vero fino a 60 piedi | Unità di misura dell’applicazione |
| 144 | Boon of Fortitude | +40 PF massimi e bonus di Costituzione alla prima cura utile | Conferma della variazione PF e turno |
| 148 | Blind Fighting | Vista cieca fino a 10 piedi | Unità di misura dell’applicazione |
| 167 | Martial Weapon Training | Competenza nelle armi marziali | Scegliere Forza o Destrezza |
| 215 | Boon of Bountiful Health | +5 PF temporanei e recupero massimo del dado vita | Tipo di cura |
| 217 | Boon of Desperate Resilience | Soglia di metà PF e resistenze con esclusione della forza | PF attuali e massimi |
| 228 | Boon of the Furious Storm | Resistenza a fulmine e tuono, immunità da ferito e svantaggio ai TS abilitati | Tipo di danno riconoscibile nella magia |
| 231 | Bomber | +1 Destrezza e rimozione dello svantaggio isolato da lunga distanza | Causa esplicita e arma lanciabile |
| 243 | Greater Mark of Healing | Dado di intuizione d6, usi secondo competenza e minimo 3 sui dadi di Cura Ferite | Marchio base e magia associata |
| 245 | Greater Mark of Making | Dado di intuizione d6 e Arma Magica di 3° | Marchio base e magia associata |
| 249 | Greater Mark of Shadow | Dado di intuizione d6 e Invisibilità di 3° | Marchio base e magia associata |

Gli ID sono i numeri del catalogo `talent.N`. I test controllano le decisioni elencate e la serializzazione. Restano da verificare separatamente tutte le combinazioni di effetti, gli interventi di altri moduli e i casi in cui una scheda non fornisce i dati di ingresso.

## Riproduzione

Dalla radice del modulo con gli strumenti di sviluppo installati si possono eseguire i seguenti comandi.

```sh
node tools/test-blocks-response-passives.mjs
node tools/test-blocks-response-events.mjs
node tools/test-blocks-sheet.mjs
node tools/test-blocks-party-rolls.mjs
```
