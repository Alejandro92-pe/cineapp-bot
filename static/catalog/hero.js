/* Large rotating header: crossfaded landscape art, thumbnails and an occasional silent trailer. */
(function(root){
 const SLIDE=8000,TRAILER=26000,STEP=200;
 /* Time only advances while nobody is interacting, so the progress bar never lies. */
 function rotation(count,render,{schedule=setInterval,cancel=clearInterval,blocked=()=>false,paused=false,duration=()=>SLIDE,progress=()=>{}}={}){
  let index=0,elapsed=0,stopped=false;
  const show=value=>{index=(value+count)%count;elapsed=0;render(index,paused);progress(0);};
  const handle=count>1?schedule(()=>{
   if(stopped||paused||blocked())return;
   elapsed+=STEP;if(elapsed>=duration(index))show(index+1);else progress(elapsed/duration(index));
  },STEP):null;
  return {go(value){if(!stopped&&count)show(value);},step(delta){this.go(index+delta);},
   toggle(){paused=!paused;render(index,paused);},
   dispose(){stopped=true;if(handle!==null)cancel(handle);},get index(){return index;}};
 }
 function create(items,onOpen){
  const UI=root.CatalogUI,{el,button}=UI;
  const hero=el('section','cine-hero');hero.setAttribute('aria-roledescription','carrusel');hero.setAttribute('aria-label','Destacados');
  const stage=el('div','cine-hero-stage'),video=el('div','cine-hero-video');stage.setAttribute('aria-hidden','true');
  const copy=el('div','cine-hero-copy'),strip=el('div','cine-hero-strip');strip.setAttribute('role','group');strip.setAttribute('aria-label','Elegir destacado');
  const announcement=el('span','hero-announcement');announcement.setAttribute('aria-live','off');
  const tools=el('div','cine-hero-tools');const sound=button('ui-round','Activar sonido',()=>{loud=!loud;clip?.sound(loud);paintSound();},'muted');sound.hidden=true;
  const pause=button('ui-round','Pausar destacados',()=>model.toggle(),'pause');tools.append(sound,pause);
  const thumbs=items.map((item,i)=>{const b=button('cine-hero-thumb','Mostrar '+item.titulo,()=>model.go(i));b.append(root.CatalogCards.landscape(item,'160px'),el('span','cine-hero-thumb-name',item.titulo),el('i'));strip.append(b);return b;});
  hero.append(stage,video,el('div','cine-hero-shade'),copy,tools,strip,announcement);
  let model,clip=null,waiting=0,loud=false,current=-1;
  const canPlay=()=>UI.hovers()&&!UI.still()&&!UI.saving()&&root.innerWidth>=1000;
  // Only every other slide moves; the rest stay as pictures.
  const moving=i=>i%2===0&&Boolean(items[i].trailer_url)&&canPlay();
  function paintSound(){sound.replaceChildren(UI.icon(loud?'sound':'muted'));sound.setAttribute('aria-label',loud?'Silenciar':'Activar sonido');}
  function quiet(){clearTimeout(waiting);clip?.dispose();clip=null;loud=false;sound.hidden=true;hero.classList.remove('is-playing');}
  function picture(item){
   const img=el('img','cine-hero-art');img.alt='';img.fetchPriority='high';img.onerror=()=>{img.onerror=null;img.srcset='';img.src='/static/placeholder.svg';};
   root.CatalogArtwork.hero(img,{backdrop_url:item.backdrop_url?root.safeImageSrc(item.backdrop_url):'',imagen_url:root.safeImageSrc(item.imagen_url)});
   const before=[...stage.children];stage.append(img);let done=false;
   const enter=()=>{if(done)return;done=true;img.classList.add('is-on');before.forEach(n=>n.classList.remove('is-on'));setTimeout(()=>before.forEach(n=>n.remove()),1100);};
   if(img.complete)requestAnimationFrame(enter);else{img.onload=enter;setTimeout(enter,1500);}
  }
  function words(item){
   const box=el('div','cine-hero-words');const title=el('h1','cine-hero-title');UI.title(title,item);
   const line=UI.meta(item,'ui-meta cine-hero-meta');UI.genres(item).forEach(g=>line.append(el('span','',g)));
   const actions=el('div','cine-actions');
   actions.append(button('cine-button primary','',()=>UI.play(item),'play','Reproducir'),button('cine-button secondary','',()=>onOpen(item),'info','Más información'),UI.save(item));
   box.append(title,line,el('p','cine-hero-summary',item.sinopsis||'Descubre esta historia en nuestro catálogo.'),actions);copy.replaceChildren(box);
  }
  function render(index,paused){
   pause.replaceChildren(UI.icon(paused?'play':'pause'));pause.setAttribute('aria-label',paused?'Reanudar destacados':'Pausar destacados');
   if(index===current)return;current=index;const item=items[index];quiet();picture(item);words(item);
   thumbs.forEach((b,i)=>{b.classList.toggle('is-on',i===index);b.setAttribute('aria-pressed',String(i===index));b.style.setProperty('--p',0);});
   announcement.textContent=`${index+1} de ${items.length}: ${item.titulo}`;
   if(moving(index))waiting=setTimeout(()=>{if(current!==index||!hero.isConnected||document.hidden||away())return;
    clip=root.TrailerURL.preview(video,item.trailer_url,{onplay(){hero.classList.add('is-playing');sound.hidden=false;paintSound();}});},1800);
  }
  const away=()=>document.querySelector('#modalDetalle.active')||hero.getBoundingClientRect().bottom<140;
  model=rotation(items.length,render,{paused:UI.still(),duration:i=>clip&&current===i?TRAILER:SLIDE,progress:p=>thumbs[current]?.style.setProperty('--p',p),
   blocked(){if(!hero.isConnected||document.hidden)return true;if(away()){if(clip)quiet();return true;}return copy.contains(document.activeElement)&&document.activeElement.matches(':focus-visible');}});
  render(0,UI.still());if(items.length<2){strip.hidden=true;pause.hidden=true;}
  let touch;
  hero.addEventListener('touchstart',event=>{touch=event.touches[0];},{passive:true});
  hero.addEventListener('touchend',event=>{if(!touch)return;const end=event.changedTouches[0],dx=end.clientX-touch.clientX,dy=end.clientY-touch.clientY;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))model.step(dx<0?1:-1);touch=null;},{passive:true});
  strip.addEventListener('keydown',event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();model.step(event.key==='ArrowRight'?1:-1);thumbs[model.index].focus();}});
  return {element:hero,dispose(){quiet();model.dispose();}};
 }
 root.CatalogHero={create};
 if(typeof module!=='undefined')module.exports={rotation};
})(typeof window==='undefined'?{}:window);
