# Khuzoe UI

La libreria fornisce il tema condiviso e l'ordine dei pannelli di Khuzoe Action Bar, Token Stats e Calendar. I widget importano direttamente `../../khuzoe-ui/scripts/ui.mjs`. La cartella `modules/khuzoe-ui` deve essere distribuita con questi moduli. Non serve attivarla separatamente nel mondo.

## Tema

`styles/theme.css` contiene i colori, i separatori, il carattere, le ombre e le dimensioni riutilizzate. Il foglio viene inserito una sola volta nel documento. Solo i selettori dei widget usano le variabili `--khuzoe-hud-*`. I valori che dipendono da font e scala di Foundry sono dichiarati sul body.

## Pannelli

`leftColumn` individua la barra delle videocamere e il ripiego sulla colonna nativa. `placeWidget` dispone le scene sopra gli utenti, seguiti da combattimento, party, calendario e strumenti. L’elenco delle scene si estende verso il basso. Ogni pannello gestisce i propri dati, permessi, azioni e impostazioni. Il posizionamento avviene al montaggio o alla sostituzione del contenitore. La libreria non installa osservatori, timer o hook sul canvas.

`motionOnly` riconosce le modifiche di sola posizione di Foundry 14, inclusi ID e cronologia del movimento. Un aggiornamento misto continua a seguire la normale gestione dei documenti.

Da Data si possono eseguire le prove di base con `node --test modules/khuzoe-ui/tests/ui.test.mjs`.
