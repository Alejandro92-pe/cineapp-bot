/* The home page: hero, ranking, varied rows, large billboards and genres. The
   server composes it (services/home.py) so that no title repeats between rows. */
(function(root){
 const UI=root.CatalogUI,Cards=root.CatalogCards,{el,button}=UI;
 let watcher=null;
 function rail(title,nodes,cls=''){
  const wrap=el('div','cine-rail-wrap'),track=el('div','cine-rail '+cls);track.setAttribute('aria-label',title);track.append(...nodes);
  const move=direction=>track.scrollBy({left:direction*track.clientWidth*.86,behavior:UI.still()?'instant':'smooth'});
  const back=button('cine-rail-edge is-back','Anterior en '+title,()=>move(-1),'left'),next=button('cine-rail-edge is-next','Siguiente en '+title,()=>move(1),'right');
  const sync=()=>{back.disabled=track.scrollLeft<8;next.disabled=track.scrollLeft>track.scrollWidth-track.clientWidth-8;};
  track.addEventListener('scroll',sync,{passive:true});track.addEventListener('pointerenter',sync);back.disabled=true;wrap.append(back,track,next);return wrap;
 }
 function section(title,subtitle,content,more){
  const node=el('section','cine-section'),head=el('div','cine-section-heading'),copy=el('div');copy.append(el('h2','',title));if(subtitle)copy.append(el('p','',subtitle));head.append(copy);
  if(more){const all=button('cine-text-button','',more,null,'Ver todo');all.append(UI.icon('right'));all.setAttribute('aria-label','Ver todo: '+title);head.append(all);}
  node.append(head,content);return node;
 }
 function billboard(item){
  const node=el('section','cine-billboard');node.setAttribute('aria-label','Recomendado: '+item.titulo);
  const art=Cards.landscape(item,'(max-width:700px) 100vw, 1280px');art.className='cine-billboard-art '+art.className;const video=el('div','cine-billboard-video');
  const copy=el('div','cine-billboard-copy');const title=el('h2','cine-billboard-title');UI.title(title,item);const actions=el('div','cine-actions');
  actions.append(button('cine-button primary','',()=>UI.play(item),'play','Reproducir'),button('cine-button secondary','',()=>root.abrirModalContenido(item),'info','Más información'));
  copy.append(el('p','cine-eyebrow','ELEGIDA PARA HOY'),title,UI.meta(item),el('p','cine-billboard-text',item.sinopsis),actions);node.append(art,video,el('div','cine-billboard-shade'),copy);
  let clip=null;
  node.enter=()=>{if(clip||!item.trailer_url||!UI.hovers()||UI.still()||UI.saving())return;clip=root.TrailerURL.preview(video,item.trailer_url,{onplay:()=>node.classList.add('is-playing')});};
  node.leave=()=>{clip?.dispose();clip=null;node.classList.remove('is-playing');};
  return node;
 }
 function genres(tiles,go){
  const nodes=tiles.map(tile=>{const b=button('cine-genre','',()=>go('pelicula',tile.genre),null,tile.label);b.prepend(Cards.landscape({backdrop_url:tile.image},'260px'));return b;});
  return section('¿De qué tienes ganas hoy?','Elige un género y empieza por ahí.',rail('Géneros',nodes,'is-genres'));
 }
 function apps(){
  const promo=el('aside','cine-install-promo qh-apps');promo.id='tus-pantallas';promo.setAttribute('aria-labelledby','apps-title');
  const heading=el('h2','app-heading');heading.id='apps-title';heading.append('Tu pantalla. Tu momento.',el('br'),el('em','','Tu Qué Hay.'));
  promo.append(el('p','app-kicker','QUÉ HAY VA CONTIGO'),heading,el('p','app-intro','Del celular al sofá, con tu misma cuenta. Elige dónde empieza tu próxima historia.'));
  const grid=el('div','app-grid');
  for(const [key,label,hint,shape,title,description,cta] of [
   ['android','APK MÓVIL','Para llevar','mobile','Android','Tu próxima maratón va contigo. Entra con tu cuenta y sigue explorando.','Instalar en Android'],
   ['tv','APK TV','Para el sofá','television','Android TV / Google TV','Pantalla grande, control remoto y tu cuenta vinculada desde el celular.','Instalar en mi TV'],
   ['navegador','DESDE TU NAVEGADOR','Sin archivo APK','browser','A un toque','Añade Qué Hay a tu pantalla de inicio. Menos vueltas para volver a tus historias.','Cómo añadirla']]){
   const tile=el('article','app-card '+key),row=el('div','app-label');row.append(el('span','',label),el('span','',hint));
   const stage=el('div','app-device-stage');stage.setAttribute('aria-hidden','true');const device=el('div','app-device '+shape),face=el('img');face.src='/static/logo-que-hay-live.png';face.alt='';face.width=42;face.height=42;face.loading='lazy';device.append(face);stage.append(device);
   const link=el('a','app-link',cta);link.href='/instalar#'+key;const arrow=el('span','','↗');arrow.setAttribute('aria-hidden','true');link.append(arrow);
   tile.append(row,stage,el('h3','',title),el('p','',description),link);grid.append(tile);
  }
  const note=el('p','app-footnote');note.append(el('strong','','La misma cuenta. Tus favoritos contigo.'),el('span','','Instalar no activa ni renueva una membresía.'));promo.append(grid,note);return promo;
 }
 function footer(){const node=el('footer','cine-page-footer');const link=el('a','','Descubre la membresía');link.href='/membresia';node.append(el('strong','','QUEHAY CINE'),el('span','','Historias que nos acompañan.'),link);return node;}
 function skeleton(){
  const node=el('div','cine-skeleton');node.setAttribute('role','status');node.setAttribute('aria-label','Preparando tus próximas historias');node.append(el('div','cine-skeleton-hero'));
  const row=el('div','cine-skeleton-row');for(let i=0;i<6;i++)row.append(el('i'));node.append(row);return node;
 }
 /* Rows rise softly the first time they are seen; billboards play only on screen. */
 function watch(container){
  watcher?.disconnect();const nodes=container.querySelectorAll('.cine-section,.cine-billboard');
  if(!root.IntersectionObserver)return;
  nodes.forEach(n=>n.classList.add('will-rise'));
  watcher=new IntersectionObserver(entries=>entries.forEach(({target,isIntersecting,intersectionRatio})=>{
   if(isIntersecting)target.classList.add('has-risen');
   if(target.enter){if(intersectionRatio>=.6)target.enter();else if(intersectionRatio<.2)target.leave();}
   else if(isIntersecting)watcher.unobserve(target);
  }),{rootMargin:'0px 0px 40px 0px',threshold:[0,.2,.6]});
  nodes.forEach(n=>watcher.observe(n));
 }
 /* go(type,genre) opens the catalogue already filtered. Returns the hero, to be disposed. */
 function render(container,data,recent,go){
  const parts=[];let hero=null;
  if(data.hero.length){hero=root.CatalogHero.create(data.hero,item=>root.abrirModalContenido(item));parts.push(hero.element);}
  if(recent.length)parts.push(section('Sigue donde te quedaste','',rail('Sigue donde te quedaste',recent.map(item=>Cards.wide(item,item.last_episode?'Continuar la serie':'Volver a verla')))));
  if(data.top10.items.length){const node=section(data.top10.title,data.top10.subtitle,rail(data.top10.title,data.top10.items.map((item,i)=>Cards.ranked(item,i+1)),'is-rank'));node.classList.add('cine-top10');parts.push(node);}
  const rows=data.rows.map(row=>section(row.title,row.subtitle,rail(row.title,row.items.map(item=>row.layout==='wide'?Cards.wide(item):Cards.card(item)),row.layout==='wide'?'is-wide':'is-poster'),()=>go(row.kind||'todo',row.genre)));
  const boards=data.banners.map(billboard);
  rows.forEach((row,i)=>{
   parts.push(row);
   if(i===1&&boards[0])parts.push(boards[0]);
   if(i===3&&data.genres.length)parts.push(genres(data.genres,go));
   if(i===5&&boards[1])parts.push(boards[1]);
  });
  parts.push(apps(),footer());container.replaceChildren(...parts);watch(container);return hero;
 }
 root.CatalogHome={render,skeleton,dispose(){watcher?.disconnect();watcher=null;Cards.close(true);}};
})(window);
