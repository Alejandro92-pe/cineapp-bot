/* Catalogue presentation. Playback and downloads keep their authenticated routes. */
(function(root){
  const LIMIT=24;
  const types={todo:'Todo',pelicula:'Películas',serie:'Series',anime:'Anime',biblico:'Bíblico','Peliculas anime':'Películas anime'};
  const state={type:'todo',query:'',genre:'',year:'',download:false};
  const genreLabels={accion:'Acción',aventura:'Aventura',animacion:'Animación','ciencia-ficcion':'Ciencia ficción',comedia:'Comedia',crimen:'Crimen',documental:'Documental',drama:'Drama',familia:'Familia',fantasia:'Fantasía',misterio:'Misterio',romance:'Romance',suspenso:'Suspense',terror:'Terror'};
  let revision=0, currentView='inicio', timer;
  let disposeHero=()=>{};
  // Short-lived public metadata only. Access, payments and downloads never use it.
  const publicCache=new Map();
  async function cachedPublic(key,load){
    const now=Date.now(), stored=publicCache.get(key);
    if(stored && now-stored.at<60000)return stored.value;
    const value=Promise.resolve().then(load);
    publicCache.set(key,{at:now,value});
    if(publicCache.size>24)publicCache.delete(publicCache.keys().next().value);
    try{return await value;}catch(error){if(publicCache.get(key)?.value===value)publicCache.delete(key);throw error;}
  }
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  function button(text,handler,cls='cine-button'){const n=el('button',text,cls);n.type='button';n.onclick=handler;return n;}
  async function request(filters={}){
    return cachedPublic(JSON.stringify(filters),async()=>{
    const response=await fetch('/api/contenido',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tipo:'todo',limit:LIMIT,offset:0,...filters})});
    if(!response.ok)throw new Error('No pudimos cargar el catálogo. Inténtalo de nuevo.');
    return response.json();
    });
  }
  function payload(offset=0){return {tipo:state.type,busqueda:state.query.trim(),genero:state.genre,año:state.year||null,descarga:state.download,limit:LIMIT,offset};}
  const card=item=>CatalogCards.card(item);
  function empty(title,description,action){const wrap=el('div',null,'cine-empty');wrap.append(el('h2',title),el('p',description));if(action)wrap.append(action);return wrap;}
  function explore(type,genre=''){Object.assign(state,{type,query:'',genre:genreLabels[genre]||'',year:'',download:false});root.cambiarVista('explorar');}
  async function home(container,token){
    container.replaceChildren(CatalogHome.skeleton());
    const data=await cachedPublic('home',async()=>{const response=await fetch('/api/inicio');if(!response.ok)throw new Error('No pudimos cargar el inicio. Inténtalo de nuevo.');return response.json();});
    if(token!==revision)return;
    if(!data.hero.length&&!data.rows.length){container.replaceChildren(empty('Las próximas historias están en camino.','El catálogo aparecerá aquí cuando haya títulos disponibles.'));return;}
    const hero=CatalogHome.render(container,data,AccountLibrary.recent().slice(0,12),explore);disposeHero=()=>{hero?.dispose();CatalogHome.dispose();};
  }
  function browse(container,token,focus){
    container.replaceChildren();
    const heading=el('header',null,'cine-browse-heading');heading.append(el('p','EXPLORA A TU MANERA','cine-eyebrow'),el('h1','Encuentra tu próxima historia.'),el('p','Películas, series y anime. Elige qué quieres ver hoy.'));container.append(heading);
    const controls=el('section',null,'cine-controls');controls.setAttribute('aria-label','Buscar y filtrar catálogo');
    const label=el('label','Buscar por título','cine-search');const search=el('input');search.type='search';search.placeholder='¿Qué te gustaría ver?';search.value=state.query;search.autocomplete='off';search.id='cine-search';label.append(search);controls.append(label);
    const tabs=el('div',null,'cine-type-tabs');tabs.setAttribute('aria-label','Tipo de contenido');
    for(const [id,name] of Object.entries(types)){const b=button(name,()=>{state.type=id;tabs.querySelectorAll('button').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));load();},'cine-filter');b.setAttribute('aria-pressed',String(state.type===id));tabs.append(b);}controls.append(tabs);
    const filters=el('div',null,'cine-filter-row');
    const genreLabel=el('label','Género');const genre=el('select');
    for(const g of ['',...Object.values(genreLabels)]){const o=el('option',g||'Todos los géneros');o.value=g;genre.append(o);}genre.value=state.genre;genreLabel.append(genre);
    const yearLabel=el('label','Año');const year=el('input');year.type='number';year.min='1888';year.max=String(new Date().getFullYear()+2);year.placeholder='Cualquier año';year.value=state.year;year.inputMode='numeric';yearLabel.append(year);
    const downloadLabel=el('label',null,'cine-download-filter');const download=el('input');download.type='checkbox';download.checked=state.download;downloadLabel.append(download,document.createTextNode('Con descarga'));
    const clear=button('Limpiar filtros',()=>{Object.assign(state,{type:'todo',query:'',genre:'',year:'',download:false});mount('explorar');},'cine-text-button');filters.append(genreLabel,yearLabel,downloadLabel,clear);controls.append(filters);container.append(controls);
    const status=el('p',null,'cine-result-count');status.setAttribute('role','status');const grid=el('div',null,'cine-grid');grid.setAttribute('aria-label','Resultados del catálogo');const more=button('Cargar más',()=>load(true),'cine-button secondary cine-more');more.hidden=true;container.append(status,grid,more);
    let requestId=0, offset=0, loading=false;
    async function load(append=false){
      if(append&&loading)return;
      clearTimeout(timer);const id=++requestId;loading=true;more.disabled=true;status.textContent='Buscando historias…';grid.setAttribute('aria-busy','true');
      if(!append){offset=0;grid.replaceChildren();more.hidden=true;}
      try{
        const result=await request(payload(offset));if(token!==revision||id!==requestId)return;
        if(!append)root.QueHayAnalytics?.filter({content_type:state.type,has_query:Boolean(state.query.trim()),result_count:result.total});
        offset+=result.data.length;grid.append(...result.data.map(card));status.textContent=`${result.total} ${result.total===1?'título encontrado':'títulos encontrados'}`;
        if(!offset)grid.append(empty('No encontramos ese título.','Prueba otro nombre o limpia los filtros.'));
        more.hidden=offset>=result.total||result.data.length===0;
      }catch(error){if(token!==revision||id!==requestId)return;status.textContent=error.message;const retry=button('Reintentar',()=>{retry.remove();load(append);});grid.append(retry);}
      finally{if(id===requestId){loading=false;more.disabled=false;grid.setAttribute('aria-busy','false');}}
    }
    search.oninput=()=>{state.query=search.value;++requestId;more.hidden=true;timer&&clearTimeout(timer);timer=setTimeout(()=>load(),250);};
    genre.onchange=()=>{state.genre=genre.value;load();};year.oninput=()=>{++requestId;more.hidden=true;clearTimeout(timer);if(year.checkValidity()){state.year=year.value;timer=setTimeout(()=>load(),250);}else status.textContent='Introduce un año entre 1888 y '+year.max+'.';};download.onchange=()=>{state.download=download.checked;load();};
    load();if(focus)search.focus();
  }
  async function mount(view,options={}){
    disposeHero();disposeHero=()=>{};
    clearTimeout(timer);CatalogCards.close(true);const token=++revision;currentView=view;
    root.QueHayAnalytics?.view(view);
    if(options.type)state.type=options.type;
    const container=document.getElementById('contenido');container.className='cine-main'+(view==='inicio'?' is-home':'');document.body.classList.toggle('home-view',view==='inicio');
    document.querySelectorAll('[data-cine-view]').forEach(n=>{const active=n.dataset.cineView===(view==='buscar'?'explorar':view);n.classList.toggle('active',active);if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
    container.replaceChildren(el('p','Preparando tus próximas historias…','cine-loading'));window.scrollTo({top:0,behavior:'instant'});
    try{
      if(view==='inicio')await home(container,token);
      else if(view==='guardados'){
        container.replaceChildren();const heading=el('header',null,'cine-browse-heading');heading.append(el('p','TU SELECCIÓN','cine-eyebrow'),el('h1','Mi lista'),el('p','Tus historias favoritas, listas para ver desde tu cuenta.'));container.append(heading);
        const items=getFavoritos();const grid=el('div',null,'cine-grid');grid.append(...items.map(card));container.append(items.length?grid:empty('Aquí empieza tu próxima maratón.','Pulsa + en un título para guardarlo.',button('Explorar catálogo',()=>root.cambiarVista('explorar'))));
      }else browse(container,token,view==='buscar');
    }catch(error){if(token===revision)container.replaceChildren(empty('No pudimos abrir el catálogo.',error.message,button('Reintentar',()=>mount(view,options))));}
  }
  // Over the hero the header is glass; it turns solid as soon as the page moves.
  const atTop=()=>document.body.classList.toggle('at-top',root.scrollY<24);root.addEventListener('scroll',atTop,{passive:true});atTop();
  root.CatalogBrowse={mount,card,cancel(){++revision;clearTimeout(timer);disposeHero();},refreshSaved(){if(currentView==='guardados')mount('guardados');else CatalogUI.refresh();}};
})(window);
