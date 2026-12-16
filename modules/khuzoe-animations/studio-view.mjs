export const content=`<div class="kza-mount">
<div class="kza-grid">
<aside class="kza-nav">
  <div class="kza-brand"><i class="fa-solid fa-clapperboard"></i> Animazioni</div>
  <div class="kza-tabs" role="group" aria-label="Librerie">
    <button type="button" data-tab="catalog">Catalogo</button>
    <button type="button" data-tab="mine">Le mie</button>
    <button type="button" data-tab="rule" title="Associazioni del mondo">Regole</button>
  </div>
  <div class="kza-search"><i class="fa-solid fa-magnifying-glass"></i><input name="search" type="search" placeholder="Cerca animazioni…" aria-label="Cerca animazioni"></div>
  <select name="filter" aria-label="Categoria"></select>
  <div class="kza-results"></div>
  <small class="kza-count"></small>
  <button type="button" class="kza-new"><i class="fa-solid fa-plus"></i> Nuova animazione</button>
</aside>
<section class="kza-detail">
  <div class="kza-body">
    <div class="kza-title"><strong></strong><span></span></div>
    <div class="kza-line kza-scope">
      <label class="kza-for">Applica a<select name="scope"></select></label>
      <label>Movimento<select name="mode"></select></label>
      <label class="kza-diameter">Diametro<input type="number" placeholder="Auto" min="0" max="100" step="0.5" name="diameter" title="Caselle di griglia. Lascia vuoto per seguire la sagoma."></label>
    </div>
    <div class="kza-steps" role="group" aria-label="Fase da personalizzare">
      <button type="button" data-phase="start"><i class="fa-solid fa-wand-sparkles"></i><span>Lancio<small></small></span></button>
      <button type="button" data-phase="file"><i class="fa-solid fa-arrow-right-long"></i><span>Viaggio<small></small></span></button>
      <button type="button" data-phase="impact"><i class="fa-solid fa-burst"></i><span>Impatto<small></small></span></button>
    </div>
    <div class="kza-axis-tools" hidden>
      <div class="kza-axis-row">
        <button type="button" data-select-pin="a"><span>A</span> Attaccante</button>
        <button type="button" data-select-pin="b"><span>B</span> Bersaglio</button>
        <button type="button" class="kza-swap" title="Scambia i punti e ruota l’animazione di 180°"><i class="fa-solid fa-right-left"></i> Inverti</button>
        <output class="kza-angle"></output>
      </div>
      <div class="kza-axis-description"></div>
    </div>
    <div class="kza-settings">
      <div class="kza-screen">
        <div class="kza-viewport" aria-label="Anteprima locale della fase"><i class="fa-solid fa-film"></i></div>
        <div class="kza-controls"><button type="button" class="kza-replay" title="Riproduci dall’inizio" aria-label="Riproduci dall’inizio"><i class="fa-solid fa-rotate-left"></i></button><input type="range" class="kza-seek" min="0" max="1" step="0.001" value="0" aria-label="Fotogramma dell’animazione" hidden><span>Anteprima</span><button type="button" class="kza-toggle" aria-label="Riproduci o metti in pausa"><i class="fa-solid fa-play"></i></button><button type="button" class="kza-anchors" title="Posiziona le ancore e ruota l’animazione verso il bersaglio" disabled><i class="fa-solid fa-crosshairs"></i> Ancore</button></div>
      </div>
      <div class="kza-fields">
        <div class="kza-field">
          <div class="kza-caption"><b>Video o immagine</b><button type="button" data-clear="file" title="Rimuovi video"><i class="fa-solid fa-xmark"></i></button></div>
          <input type="text" name="file" autocomplete="off" placeholder="Cerca in JB2A o incolla il percorso" aria-label="Video o immagine">
          <div class="kza-pickers"><button type="button" data-pick="file"><i class="fa-solid fa-folder-open"></i> Sfoglia</button><button type="button" data-upload="file"><i class="fa-solid fa-upload"></i> Carica WebM</button></div>
        </div>
        <div class="kza-line">
          <label>Scala ×<input type="number" name="scale" min="0.1" max="8" step="0.1"></label>
          <label>Opacità %<input type="number" name="opacity" min="5" max="100" step="1"></label>
          <label class="kza-delay">Ritardo (ms)<input type="number" name="delay" min="0" max="30000" step="10"></label>
        </div>
        <label class="kza-reference" title="Cambia la dimensione dell’impatto mantenendo il punto di arrivo. La scala si applica alla dimensione scelta.">Dimensione da
          <select name="scaleFrom" aria-label="Dimensione dell’impatto"><option value="target">Bersaglio</option><option value="source">Attaccante</option></select>
        </label>
        <div class="kza-tint"><label class="kza-check"><input type="checkbox" name="tint"> Tinta</label><input type="color" name="color" aria-label="Scegli tinta"><label class="kza-check kza-hit" title="Questa scelta vale per tutta la sequenza"><input name="hitsOnly" type="checkbox"> Solo se colpisce</label></div>
      </div>
    </div>
    <div class="kza-audio">
      <div class="kza-caption"><b>Suono della fase</b>
        <div class="kza-embedded" hidden>
          <label class="kza-check" title="Riproduce anche la traccia integrata nel video, se presente."><input type="checkbox" name="webmAudio"> Includi audio WebM</label>
          <button type="button" class="kza-listen" title="Ascolta una volta l’audio del video" aria-label="Ascolta o ferma l’audio del video" aria-pressed="false" disabled><i class="fa-solid fa-circle-play"></i></button>
        </div>
        <button type="button" data-clear="sound" title="Rimuovi suono"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="kza-line">
        <input type="text" name="sound" autocomplete="off" placeholder="Nessun suono" aria-label="File audio o PSFX">
        <button type="button" data-pick="sound" title="Sfoglia audio" aria-label="Sfoglia audio"><i class="fa-solid fa-folder-open"></i></button>
        <button type="button" data-upload="sound" title="Carica audio" aria-label="Carica audio"><i class="fa-solid fa-upload"></i></button>
        <button type="button" class="kza-audition" title="Ascolta o ferma il suono" aria-label="Ascolta o ferma il suono"><i class="fa-solid fa-volume-high"></i></button>
        <label class="kza-volume">Volume %<input type="number" name="volume" min="0" max="100" step="1"></label>
      </div>
    </div>
    <small class="kza-hint"></small>
    <small class="kza-axis-help" hidden>Trascina i due punti sul fotogramma o selezionane uno e fai clic. Con le frecce regoli la posizione, con Maiusc e le frecce la sposti più velocemente.</small>
    <div class="kza-form" hidden>
      <div class="kza-caption"><b></b><button type="button" class="kza-cancel" title="Annulla" aria-label="Annulla"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="kza-line">
        <label>Nome<input name="label" type="text" maxlength="90" autocomplete="off"></label>
        <label class="kza-type">Tipo<select name="type"></select></label>
        <label class="kza-id">Identificativo<input name="identifier" type="text" maxlength="180" placeholder="fire-bolt" autocomplete="off"></label>
      </div><small></small>
      <div class="kza-line"><button type="button" class="kza-remove"></button><button type="button" class="kza-copy" title="Scegli un nome diverso per la copia">Salva copia</button><button type="button" class="kza-commit"></button></div>
    </div>
  </div>
  <div class="kza-footer">
    <div class="kza-note" role="status" aria-live="polite"></div>
    <div class="kza-buttons">
      <button type="button" class="kza-play" title="Prova tutta la sequenza in locale, senza consumare risorse"><i class="fa-solid fa-play"></i> In scena</button>
      <button type="button" class="kza-axis-reset" title="Rimuove le due ancore per questa fase" hidden>Rimuovi ancore</button>
      <button type="button" class="kza-axis-cancel" hidden>Annulla</button>
      <button type="button" class="kza-axis-apply" hidden><i class="fa-solid fa-check"></i> Applica ancore</button>
      <button type="button" class="kza-model" title="Crea o modifica un modello nella tua libreria"><i class="fa-regular fa-bookmark"></i> Salva modello</button>
      <button type="button" class="kza-link" title="Crea o modifica una regola per tutte le schede con lo stesso identificativo"><i class="fa-solid fa-link"></i> Associa</button>
      <button type="button" class="kza-reset" title="Rimuovi solo la personalizzazione di questa scheda">Automatico</button>
      <button type="button" class="kza-save" title="Salva soltanto nella scheda selezionata"><i class="fa-solid fa-check"></i> Salva</button>
    </div>
  </div>
</section>
</div></div>`;
