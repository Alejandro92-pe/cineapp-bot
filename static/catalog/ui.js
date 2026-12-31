/* Small shared pieces of the catalogue interface. */
(function(root){
 const paths={
  play:'<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8.5v.01"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
  pause:'<path d="M8 5v14M16 5v14"/>',
  muted:'<path d="M4 9v6h4l5 4V5L8 9H4Zm12 .5 5 5m0-5-5 5"/>',sound:'<path d="M4 9v6h4l5 4V5L8 9H4Zm12-.5a5 5 0 0 1 0 7m2.5-10a9 9 0 0 1 0 13"/>'};
 function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined&&text!==null)node.textContent=text;return node;}
 function icon(name){const span=el('span','ui-icon');span.setAttribute('aria-hidden','true');span.innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;return span;}
 function button(cls,label,handler,iconName,text){
  const b=el('button',cls);b.type='button';if(iconName)b.append(icon(iconName));if(text)b.append(el('span','',text));else b.setAttribute('aria-label',label);
  b.onclick=handler;return b;
 }
 const media=query=>Boolean(root.matchMedia?.(query).matches);
 const types={pelicula:'Película',serie:'Serie',anime:'Anime',biblico:'Bíblico','Peliculas anime':'Película anime'};
 const genres=(item,count=3)=>(item.genero||'').split(',').map(g=>g.trim()).filter(Boolean).slice(0,count);
 const rating=item=>{const value=Number(item.rating);return Number.isFinite(value)&&value>0&&value<=10?value.toFixed(1):'';};
 function meta(item,cls='ui-meta'){
  const line=el('p',cls);const score=rating(item);if(score)line.append(el('span','ui-score','★ '+score));
  for(const value of [item.año,types[item.tipo]||item.tipo])if(value)line.append(el('span','',value));return line;
 }
 /* The "+ Mi lista" round button: every copy of the same title stays in step. */
 function save(item,cls='ui-round',text=''){
  const b=button(cls,'',()=>{root.toggleFavorito(item);refresh();},'plus',text);b.dataset.saveId=String(item.id);paint(b,root.esFavorito(item.id));return b;
 }
 function paint(b,active){b.setAttribute('aria-pressed',String(active));b.setAttribute('aria-label',active?'Quitar de Mi lista':'Añadir a Mi lista');b.title=active?'Quitar de Mi lista':'Añadir a Mi lista';b.querySelector('.ui-icon').replaceWith(icon(active?'check':'plus'));}
 function refresh(){document.querySelectorAll('[data-save-id]').forEach(b=>paint(b,root.esFavorito(b.dataset.saveId)));}
 /* Title artwork when TMDB has it, plain text otherwise. */
 function title(node,item){
  node.replaceChildren();const sized=root.CatalogArtwork.sized(item.logo_url,500);
  if(!item.logo_url||!/^https:\/\/image\.tmdb\.org\//.test(sized)){node.textContent=item.titulo;return;}
  const logo=el('img','ui-logo');logo.alt=item.titulo;logo.src=sized;logo.onerror=()=>{node.textContent=item.titulo;};node.append(logo);
 }
 async function play(item){
  await root.abrirModalContenido(item);const go=document.getElementById('btnVerAhora');
  if(document.getElementById('modalDetalle')?.classList.contains('active')&&go&&!go.disabled)go.click();
 }
 root.CatalogUI={el,icon,button,media,types,genres,rating,meta,save,refresh,title,play,
  hovers:()=>media('(hover:hover) and (pointer:fine)'),still:()=>media('(prefers-reduced-motion: reduce)'),saving:()=>Boolean(root.navigator.connection?.saveData)};
})(window);
