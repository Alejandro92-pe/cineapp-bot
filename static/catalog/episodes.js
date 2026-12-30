/* Season/episode UI, isolated from the legacy catalogue. */
(function (root) {
  class EpisodeController {
    constructor(load, render) { this.load = load; this.render = render; this.version = 0; this.state = {}; }
    reset() { this.version++; this.state = { seasons: [], episodes: [], selected: null }; this.render(this.state); }
    async mount(item) {
      this.reset();
      if (!['serie', 'anime', 'biblico'].includes(item.tipo)) return;
      const version = this.version;
      this.state = { ...this.state, item, loading: true }; this.render(this.state);
      try {
        const result = await this.load(`/api/temporadas/${item.id}`);
        if (version !== this.version) return;
        this.state.seasons = result.temporadas || [];
        const first = this.state.seasons.find(s=>s.numero===item.start_season) || this.state.seasons.find(s=>s.id===item.last_season) || this.state.seasons.find(s => s.numero > 0 && s.episodios > 0) || this.state.seasons[0];
        if (first) {
          await this.season(first.id, item.last_episode);
          if(this.state.item===item && this.state.episodes.some(e=>e.id===item.last_episode))this.select(item.last_episode);
          return;
        }
        this.state.loading = false; this.render(this.state);
      } catch (error) { if (version === this.version) this.fail(error); }
    }
    async season(id, around = null) {
      const season = this.state.seasons.find(s => s.id === Number(id));
      if (!season) return;
      const version = ++this.version;
      this.state = { ...this.state, season, selected: null, episodes: [], loading: true, fetching: false, error: '', page: 0, start_page: 1, around, has_next: false };
      this.render(this.state);
      await this.more(version);
    }
    async more(version = this.version) {
      if (!this.state.season || this.state.fetching) return;
      this.state.fetching = true; this.render(this.state);
      try {
        const resume=this.state.page===0 && this.state.around ? `&around=${encodeURIComponent(this.state.around)}` : '';
        const result = await this.load(`/api/episodios/${this.state.item.id}/${this.state.season.id}?page_size=12${resume}&page=${(this.state.page || 0)+1}`);
        if (version !== this.version) return;
        this.state = { ...this.state, start_page: this.state.page===0 ? result.page : this.state.start_page, episodes: [...this.state.episodes, ...result.episodios], page: result.page,
          has_next: result.has_next, total: result.total, fetching: false, loading: false, error: '' };
        this.state.selected ||= this.state.episodes[0] || null;
        this.render(this.state);
      } catch (error) { if (version === this.version) this.fail(error); }
    }
    select(id) { this.state.selected = this.state.episodes.find(e => e.id === Number(id)) || null; this.render(this.state); }
    hasNext() {
      const s=this.state,index=s.episodes?.findIndex(e=>e.id===s.selected?.id);
      return index>=0 && (index<s.episodes.length-1 || s.has_next || s.seasons.slice(s.seasons.findIndex(x=>x.id===s.season?.id)+1).some(x=>x.episodios>0));
    }
    async next() {
      if(this.state.loading||this.state.fetching)return null;
      const selected=this.state.selected?.id, seasonId=this.state.season?.id;
      let index=this.state.episodes.findIndex(e=>e.id===selected);
      if(index<0)return null;
      if(index===this.state.episodes.length-1 && this.state.has_next){await this.more();if(this.state.error)throw Error(this.state.error);if(this.state.season?.id!==seasonId)return null;}
      const next=this.state.episodes[index+1];
      if(next){this.select(next.id);return next;}
      const seasonIndex=this.state.seasons.findIndex(s=>s.id===seasonId);
      const upcoming=this.state.seasons.slice(seasonIndex+1).find(s=>s.episodios>0);
      if(upcoming){await this.season(upcoming.id);if(this.state.error)throw Error(this.state.error);return this.state.selected;}
      return null;
    }
    fail(error) { this.state = { ...this.state, error: error.message, loading: false, fetching: false }; this.render(this.state); }
  }
  // Many imported titles are just "Episodio 3": do not print the number twice.
  function episodeName(ep) {
    const title = String(ep.titulo || '').trim(), number = Number(ep.numero);
    const generic = title.match(/^(?:episodio|cap[ií]tulo|episode)\s*0*(\d+)\.?$/i);
    if (!title || (generic && Number(generic[1]) === number)) return { eyebrow: '', title: `Episodio ${number}` };
    return { eyebrow: `Episodio ${number}`, title };
  }
  if (typeof module !== 'undefined') module.exports = { EpisodeController, episodeName };
  if (!root.document) return;
  const el = (tag, className, text) => {
    const node = document.createElement(tag); if (className) node.className = className;
    if (text !== undefined) node.textContent = text; if (tag === 'button') node.type = 'button'; return node;
  };
  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path'); shape.setAttribute('d', path); svg.append(shape); return svg;
  }
  function actionButton(label, path) {
    const button = el('button'); button.title = label; button.setAttribute('aria-label', label); button.append(icon(path)); return button;
  }
  const fetchData = async url => {
    const response = await fetch(url); const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudieron cargar los capítulos.');
    return data;
  };
  const opened = new Set(); // Synopses the visitor expanded; they survive a redraw.

  function episodeRow(state, ep) {
    const pending = ep.has_playback === false, name = episodeName(ep);
    const selected = state.selected?.id === ep.id;
    const playing = selected && Boolean(document.getElementById('iframeReproductor')?.hasAttribute('src'));
    const resume = !playing && state.item.last_episode === ep.id;
    // `episode-row` and aria-pressed are also read by the Android app to page the list.
    const row = el('article', 'episode-row ep' + (playing || resume ? ' is-current' : '') + (pending ? ' is-pending' : ''));
    const open = el('button', 'ep-open'); open.dataset.focus = 'play-' + ep.id; open.disabled = pending;
    open.setAttribute('aria-label', `Reproducir episodio ${ep.numero}: ${ep.titulo}`);
    open.setAttribute('aria-pressed', String(selected));
    open.onclick = () => { controller.select(ep.id); root.InlinePlayback.start(state.item); };
    const thumb = el('span', 'ep-thumb');
    const image = el('img'); image.src = safeImageSrc(ep.imagen_url || state.item.backdrop_url || state.item.imagen_url); image.alt = ''; image.loading = 'lazy';
    image.onerror = () => { image.onerror = null; image.src = '/static/placeholder.svg'; };
    thumb.append(image);
    if (!pending) { const play = el('span', 'ep-play'); play.append(icon('M8 5v14l11-7z')); thumb.append(play); }
    if (ep.duracion) thumb.append(el('span', 'ep-time', `${ep.duracion} min`));
    if (playing || resume) thumb.append(el('span', 'ep-chip', playing ? 'Viendo' : 'Continuar'));
    open.append(thumb); row.append(open);

    const body = el('div', 'ep-body'), head = el('div', 'ep-head'), titles = el('div', 'ep-titles');
    // Phones read the length here; from 700px it sits on the picture (.ep-time).
    const eyebrow = el('span', 'ep-eyebrow'); if (name.eyebrow) eyebrow.append(el('span', '', name.eyebrow));
    if (ep.duracion) eyebrow.append(el('span', 'ep-min', `${ep.duracion} min`));
    if (eyebrow.children.length) titles.append(eyebrow);
    titles.append(el('strong', 'ep-title', name.title));
    if (pending) titles.append(el('span', 'ep-eyebrow', 'Vídeo pendiente'));
    head.append(titles);
    const actions = el('div', 'ep-actions');
    if (ep.has_download) {
      const download = actionButton(`Descargar episodio ${ep.numero}`, 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5');
      download.onclick = () => root.EpisodeDownloads.download(state.item.id, ep.id); actions.append(download);
    }
    if (root.AccountSession?.state.is_admin) {
      const edit = actionButton(`Editar descarga del episodio ${ep.numero}`, 'm14 5 5 5M4 20l4-1L20 7a2 2 0 0 0-4-4L4 15z');
      edit.onclick = () => root.EpisodeDownloads.edit(state.item.id, ep, () => controller.render(controller.state)); actions.append(edit);
    }
    if (actions.children.length) head.append(actions);
    body.append(head);
    if (ep.sinopsis) {
      const synopsis = el('button', 'ep-synopsis'); synopsis.dataset.focus = 'text-' + ep.id; synopsis.append(el('span', '', ep.sinopsis));
      const show = () => { const on = opened.has(ep.id); synopsis.classList.toggle('is-open', on); synopsis.setAttribute('aria-expanded', String(on)); };
      synopsis.title = 'Ver la sinopsis completa';
      synopsis.onclick = () => { opened.has(ep.id) ? opened.delete(ep.id) : opened.add(ep.id); show(); };
      show(); body.append(synopsis);
    }
    row.append(body); return row;
  }

  const controller = new EpisodeController(fetchData, state => {
    const wrap = document.getElementById('detalleTemporadasWrap');
    const play = document.getElementById('btnVerAhora');
    if (!wrap || !play) return;
    const focused = wrap.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
    wrap.replaceChildren(); wrap.style.display = state.item && !(state.item.tipo==='biblico'&&!state.loading&&!state.seasons.length) ? 'block' : 'none';
    play.disabled = Boolean(state.item && (state.loading || state.selected?.has_playback===false || (!state.selected && !['vimeus','okru'].includes(state.item.fuente))));
    const download=document.getElementById('btnDescargar');if(download&&state.item?.tipo==='biblico')download.style.display=state.seasons.length?'none':state.item.has_download?'inline-flex':'none';
    play.setAttribute('aria-label',state.selected ? `Reproducir temporada ${state.season.numero}, episodio ${state.selected.numero}` : 'Reproducir');
    play.querySelector('.action-label').textContent='Reproducir';
    if (!state.item) { opened.clear(); return; }

    const top = el('div', 'ep-toolbar'), heading = el('div');
    heading.append(el('h2', '', 'Episodios'));
    const status = el('p', 'ep-count'); status.setAttribute('role', 'status');
    status.textContent = state.error || (state.loading ? 'Cargando capítulos…' : state.episodes.length ?
      `${state.total} ${state.total === 1 ? 'episodio' : 'episodios'}` : 'Los episodios de este título aún no están disponibles.');
    heading.append(status); top.append(heading);
    if (state.seasons.length) {
      const select = el('select', 'ep-season'); select.dataset.focus = 'season'; select.setAttribute('aria-label', 'Seleccionar temporada');
      state.seasons.forEach(s => { const option = el('option', '', `${s.numero===0?'Especiales':'Temporada '+s.numero} · ${s.episodios || 0} cap.`); option.value = s.id; select.append(option); });
      if (state.season) select.value = state.season.id;
      select.onchange = () => controller.season(select.value); top.append(select);
    }
    wrap.append(top);
    if (state.start_page > 1) {
      const first = el('button', 'episodes-more', 'Ver desde el primer capítulo'); first.onclick = () => controller.season(state.season.id); wrap.append(first);
    }
    const grid = el('div', 'ep-grid');
    if (state.loading) for (let i = 0; i < 6; i++) { const ghost = el('div', 'ep ep-ghost'); ghost.setAttribute('aria-hidden', 'true'); ghost.append(el('span', 'ep-thumb'), el('span', 'ep-body')); grid.append(ghost); }
    else grid.append(...state.episodes.map(ep => episodeRow(state, ep)));
    wrap.append(grid);
    if (state.has_next || state.error) {
      const more = el('button', 'episodes-more', state.fetching ? 'Cargando…' : state.error ? 'Reintentar' : 'Ver más capítulos'); more.dataset.focus = 'more'; more.disabled = state.fetching;
      more.onclick = () => state.season ? controller.more() : controller.mount(state.item); wrap.append(more);
    }
    if (focused) wrap.querySelector(`[data-focus="${focused}"]`)?.focus({ preventScroll: true });
  });
  root.EpisodeBrowser = { mount: item => controller.mount(item), reset: () => controller.reset(),next:()=>controller.next(),hasNext:()=>controller.hasNext(),
    refresh: () => controller.render(controller.state),
    selection: () => ({ episode: controller.state.selected, season: controller.state.season }) };
})(typeof window === 'undefined' ? {} : window);
