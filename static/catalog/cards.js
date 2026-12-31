/* Title cards (poster, landscape, ranked) and the panel that opens on hover. */
(function(root){
 const UI=root.CatalogUI,{el,button,icon}=UI;
 const OPEN_DELAY=420,CLOSE_DELAY=160,TRAILER_DELAY=500,WIDTH=344;
 const openTitle=item=>root.abrirModalContenido(item);

 function poster(item){const img=el('img');img.alt='';img.loading='lazy';img.decoding='async';root.CatalogArtwork.poster(img,root.safeImageSrc(item.imagen_url));img.onerror=()=>{img.onerror=null;img.srcset='';img.src='/static/placeholder.svg';};return img;}
 /* Landscape picture; without one, the poster is shown whole over the panel colour. */
 function landscape(item,sizes='(max-width:700px) 66vw, 320px'){
  const img=el('img');img.alt='';img.loading='lazy';img.decoding='async';const url=root.CatalogArtwork.backdrop(item);
  if(!url){img.className='is-poster';root.CatalogArtwork.poster(img,root.safeImageSrc(item.imagen_url));}
  else{const safe=root.safeImageSrc(url);img.sizes=sizes;const at=w=>root.CatalogArtwork.sized(safe,w);if(at(500)!==safe||/\/w500\//.test(safe))img.srcset=[300,500,780].map(w=>`${at(w)} ${w}w`).join(', ');img.src=at(500);}
  img.onerror=()=>{img.onerror=null;img.srcset='';img.className='is-poster';img.src='/static/placeholder.svg';};return img;
 }

 function card(item){
  const node=el('article','cine-card');
  const open=button('cine-poster','Ver detalles de '+item.titulo,()=>openTitle(item));open.append(poster(item));
  const score=UI.rating(item);if(score)open.append(el('span','cine-rating','★ '+score));
  if(item.has_download&&!['serie','anime'].includes(item.tipo)){const tag=el('span','cine-download-tag');tag.setAttribute('aria-label','Descarga disponible');tag.title='Descarga disponible';open.append(tag);}
  const title=button('cine-card-title','',()=>openTitle(item),null,item.titulo);
  const kind=UI.types[item.tipo]||item.tipo;
  node.append(open,UI.save(item,'cine-save'),title,el('p','cine-card-meta',[kind,item.año,UI.genres(item,1)[0]].filter(Boolean).join(' · ')));
  preview(node,open,item);return node;
 }
 function wide(item,note=''){
  const node=el('article','cine-card cine-card-wide');
  const open=button('cine-wide','Ver detalles de '+item.titulo,()=>openTitle(item));open.append(landscape(item));
  const copy=el('span','cine-wide-copy');copy.append(el('strong','',item.titulo),el('small','',note||[item.año,UI.genres(item,1)[0]].filter(Boolean).join(' · ')));open.append(copy);
  if(note){const play=el('span','cine-wide-play');play.append(icon('play'));open.append(play);}
  node.append(open,UI.save(item,'cine-save'));preview(node,open,item);return node;
 }
 function ranked(item,position){
  const node=el('article','cine-card cine-card-rank');
  const rank=el('span','cine-rank',String(position));rank.setAttribute('aria-hidden','true');
  const open=button('cine-poster',`Puesto ${position}: ${item.titulo}`,()=>openTitle(item));open.append(poster(item));
  node.append(rank,open);preview(node,open,item);return node;
 }

 /* One floating panel for the whole page: it grows from the card under the mouse. */
 let panel=null,opening=0,closing=0,clip=null;
 const cancel=()=>{clearTimeout(opening);opening=0;};
 function close(now=false){
  cancel();clearTimeout(closing);clip?.dispose();clip=null;const old=panel;panel=null;if(!old)return;
  old.classList.remove('is-open');if(now||UI.still())old.remove();else setTimeout(()=>old.remove(),220);
 }
 function show(anchor,item){
  close(true);const from=anchor.getBoundingClientRect();if(!from.width||!anchor.isConnected||document.querySelector('#modalDetalle.active'))return;
  const width=Math.max(WIDTH,Math.min(from.width*1.22,430)),edge=16;
  const box=el('div','cine-preview');panel=box;box.setAttribute('role','group');box.setAttribute('aria-label',item.titulo);
  const media=el('div','cine-preview-media');media.append(landscape(item,'430px'));const video=el('div','cine-preview-video');media.append(video,el('strong','cine-preview-title',item.titulo));media.onclick=()=>{close(true);openTitle(item);};
  const body=el('div','cine-preview-body'),actions=el('div','cine-preview-actions');
  const act=work=>()=>{close(true);work(item);};
  const more=button('ui-round','Más información',act(openTitle),'down');more.classList.add('is-last');
  actions.append(button('ui-round is-play','Reproducir '+item.titulo,act(UI.play),'play'),UI.save(item),more);
  const tags=el('p','cine-preview-genres');UI.genres(item).forEach(g=>tags.append(el('span','',g)));
  body.append(actions,UI.meta(item));if(item.sinopsis)body.append(el('p','cine-preview-text',item.sinopsis));body.append(tags);box.append(media,body);
  box.style.width=width+'px';document.body.append(box);
  const height=box.offsetHeight,left=Math.max(edge,Math.min(from.left+from.width/2-width/2,document.documentElement.clientWidth-width-edge));
  const top=Math.max(80,Math.min(from.top+from.height/2-height/2,innerHeight-height-edge));
  box.style.left=left+'px';box.style.top=top+'px';
  box.style.transformOrigin=`${from.left+from.width/2-left}px ${from.top+from.height/2-top}px`;box.style.setProperty('--from',Math.min(.9,from.width/width));
  box.onmouseenter=()=>clearTimeout(closing);box.onmouseleave=()=>{closing=setTimeout(close,CLOSE_DELAY);};
  box.getBoundingClientRect();box.classList.add('is-open');
  if(item.trailer_url&&!UI.still()&&!UI.saving())setTimeout(()=>{if(panel===box)clip=root.TrailerURL.preview(video,item.trailer_url,{onplay:()=>box.classList.add('is-playing')});},TRAILER_DELAY);
 }
 function preview(node,anchor,item){
  if(!UI.hovers())return;
  const start=()=>{cancel();clearTimeout(closing);opening=setTimeout(()=>show(anchor,item),OPEN_DELAY);};
  node.addEventListener('mouseenter',start);
  // Scrolling cancels the panel; moving again over the same card asks for it once more.
  node.addEventListener('mousemove',()=>{if(!opening&&!panel)start();});
  node.addEventListener('mouseleave',()=>{cancel();if(panel)closing=setTimeout(close,CLOSE_DELAY);});
  node.addEventListener('mousedown',()=>clearTimeout(opening)); // keeps `opening` set: no panel while clicking
 }
 root.addEventListener('scroll',()=>close(),{passive:true,capture:true});
 document.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
 root.CatalogCards={card,wide,ranked,landscape,close};
})(window);
