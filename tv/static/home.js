/* TV home: a full-screen feature and rows with fixed focus. The picture behind
   always belongs to the title under the remote. Nothing scrolls: rows and rails
   move with transforms, which even modest televisions can animate. */
(function(root){
 const INTERVAL=14000,VISIBLE=71;
 // Card step (width + gap) and how much a focused card grows, in 1/80 of the screen width; home.css matches.
 const SIZES={poster:{step:10.9,grow:16.7},wide:{step:19.6,grow:0},rank:{step:14.9,grow:21.2},genre:{step:15.1,grow:0}};
 /* The focused card stays on the left edge until the end of the row is visible. */
 function shift(layout,index,count){const {step,grow}=SIZES[layout];return Math.max(0,Math.min(index*step,count*step+grow-VISIBLE));}
 function lanes(data){
  const rows=data.rows.map(r=>({...r,more:r.kind?'kind='+r.kind+(r.genre?'&genre='+r.genre:''):''}));
  if(data.top10.items.length)rows.unshift({key:'top10',title:data.top10.title,layout:'rank',items:data.top10.items,more:''});
  if(data.genres.length)rows.splice(Math.min(4,rows.length),0,{key:'generos',title:'¿De qué tienes ganas hoy?',layout:'genre',items:data.genres,more:''});
  return rows;
 }
 const play='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',info='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8.5v.01"/></svg>',arrow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
 function render(data,{image,esc}){
  const card=(item,layout,i)=>{
   if(layout==='genre')return `<button data-nav class="lane-card" id="genre-tile-${item.genre}" data-genre-link="${item.genre}"><span class="lane-art"><img alt="" data-src="${image(item.image,'w500')}"></span><span class="lane-name">${esc(item.label)}</span></button>`;
   const wide=layout==='wide',art=image(wide?item.backdrop_url||item.imagen_url:item.imagen_url,wide?'w500':'w342');
   return `<button data-nav class="lane-card" id="title-${item.id}" data-title="${item.id}" data-index="${i}" aria-label="${layout==='rank'?'Puesto '+(i+1)+': ':''}${esc(item.titulo)}">${layout==='rank'?`<span class="lane-rank" aria-hidden="true">${i+1}</span>`:''}<span class="lane-art"><img alt="" data-src="${art}"></span>${wide?`<span class="lane-name">${esc(item.titulo)}</span>`:''}</button>`;
  };
  return `<section class="tv-home" data-mode="hero"><div class="home-stage" aria-hidden="true"></div>
   <div class="home-hero"><div id="hero-copy"></div><div class="home-hero-bar" data-row="hero-actions" data-lane><button data-nav class="primary" id="hero-play">${play}<span>Ver ahora</span></button><button data-nav class="secondary" id="hero-open">${info}<span>Más información</span></button><div class="home-thumbs">${data.hero.map((x,i)=>`<button data-nav id="hero-thumb-${i}" data-slide="${i}" aria-label="Destacado ${i+1}: ${esc(x.titulo)}"><img alt="" src="${image(x.backdrop_url,'w342')}"><i></i></button>`).join('')}</div></div></div>
   <div class="home-info" aria-hidden="true"></div>
   <div class="home-lanes">${lanes(data).map(row=>`<section class="lane lane-${row.layout}" data-layout="${row.layout}"><h2>${esc(row.title)}</h2><div class="lane-track" data-row="lane-${row.key}" data-lane>${row.items.map((x,i)=>card(x,row.layout,i)).join('')}${row.more?`<button data-nav class="lane-card lane-more" id="more-${row.key}" data-more="${row.more}">${arrow}<span>Ver todo</span></button>`:''}</div></section>`).join('')}</div></section>`;
 }
 function mount({data,image,esc,meta,open,play:start,go,valid}){
  const home=document.querySelector('.tv-home'),stage=home.querySelector('.home-stage'),info=home.querySelector('.home-info'),copy=home.querySelector('#hero-copy'),box=home.querySelector('.home-lanes');
  const rows=[...box.children],thumbs=[...home.querySelectorAll('[data-slide]')],titles=new Map();
  for(const list of [data.top10.items,...data.rows.map(r=>r.items)])for(const item of list)titles.set(item.id,item);
  let slide=0,elapsed=0,wanted='',artTimer=0,openTimer=0,mode='hero',wheel=0;
  function art(url,delay=0){
   const source=url?image(url,'w1280'):'';if(!source||source===wanted)return;wanted=source;clearTimeout(artTimer);
   artTimer=setTimeout(async()=>{const next=new Image();next.alt='';next.src=source;await next.decode().catch(()=>{});if(!valid()||wanted!==source)return;
    const before=[...stage.children];stage.append(next);next.getBoundingClientRect();next.classList.add('is-on');before.forEach(n=>n.classList.remove('is-on'));setTimeout(()=>before.forEach(n=>n.remove()),900);},delay);
  }
  function describe(node,item,tag){
   const logo=tag==='h1'&&item.logo_url?`<img class="home-logo" src="${image(item.logo_url,'w500')}" alt="${esc(item.titulo)}">`:esc(item.titulo);
   node.innerHTML=`<div class="home-words"><${tag}>${logo}</${tag}>${meta(item)}<p class="synopsis">${esc(item.sinopsis||'Descubre esta historia en Qué Hay.')}</p></div>`;
   const mark=node.querySelector('.home-logo');if(mark)mark.onerror=()=>{mark.parentNode.textContent=item.titulo;};
  }
  function feature(i){slide=i;elapsed=0;const item=data.hero[i];describe(copy,item,'h1');art(item.backdrop_url);thumbs.forEach((b,n)=>{b.classList.toggle('is-on',n===i);b.style.setProperty('--p',0);});}
  function load(from){for(const row of rows.slice(from,from+3))row.querySelectorAll('img[data-src]').forEach(img=>{img.src=img.dataset.src;img.removeAttribute('data-src');});}
  function closed(){clearTimeout(openTimer);home.querySelectorAll('.is-open').forEach(n=>n.classList.remove('is-open'));}
  function enter(value){if(mode===value)return;mode=value;home.dataset.mode=value;document.body.classList.toggle('home-rows',value==='rows');}
  function toHero(){enter('hero');closed();rows.forEach(r=>r.classList.remove('is-past','is-current'));box.style.transform='';art(data.hero[slide].backdrop_url);}
  function toLane(row,card){
   const at=rows.indexOf(row),track=card.parentNode,cards=[...track.children],index=cards.indexOf(card),layout=row.dataset.layout;
   enter('rows');load(at);rows.forEach((r,n)=>{r.classList.toggle('is-past',n<at);r.classList.toggle('is-current',n===at);});
   // Row 0 rests at the peek position; every row stops on the same line.
   box.style.transform=`translateY(calc(var(--lane-line) - ${row.offsetTop}px))`;
   track.style.transform=`translateX(${-shift(layout,index,cards.length)*1.25}vw)`;track.dataset.current=card.id;
   closed();const item=titles.get(Number(card.dataset.title));
   if(!item){info.replaceChildren();if(card.dataset.genreLink)art(data.genres[index]?.image,280);return;}
   describe(info,item,'h2');art(item.backdrop_url,280);
   if(SIZES[layout].grow&&item.backdrop_url)openTimer=setTimeout(()=>{
    const frame=card.querySelector('.lane-art');if(!frame.querySelector('.lane-wide')){const wide=new Image();wide.alt='';wide.className='lane-wide';wide.src=image(item.backdrop_url,'w500');const name=document.createElement('span');name.className='lane-name';name.textContent=item.titulo;frame.append(wide,name);}
    card.classList.add('is-open');},220);
  }
  const focused=e=>{const card=e.target.closest('.lane-card');if(card)return toLane(card.closest('.lane'),card);if(e.target.closest('.home-hero'))toHero();if(e.target.dataset?.slide)feature(Number(e.target.dataset.slide));};
  home.addEventListener('focusin',focused);
  // Android may scroll towards a restored focus; here only the transforms decide the position.
  const steady=()=>{home.scrollTop=0;home.scrollLeft=0;if(root.scrollY)root.scrollTo(0,0);};document.addEventListener('scroll',steady,true);
  // The header belongs to the feature: coming back up always shows it whole.
  const header=e=>{if(e.target.closest('.topbar'))toHero();};document.addEventListener('focusin',header);
  const rolled=e=>{const now=Date.now();if(now-wheel<350||Math.abs(e.deltaY)<8||document.querySelector('dialog[open]'))return;wheel=now;const at=rows.findIndex(r=>r.classList.contains('is-current'))+(e.deltaY>0?1:-1);
   if(at<0)root.TVFocus.focus(home.querySelector('#hero-play'));else if(rows[at])root.TVFocus.focus(rows[at].querySelector('[data-nav]'));};home.addEventListener('wheel',rolled,{passive:true});
  home.querySelectorAll('[data-title]').forEach(b=>b.onclick=()=>open(titles.get(Number(b.dataset.title)),b.id));
  home.querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>go(b.dataset.more,b.id));
  home.querySelectorAll('[data-genre-link]').forEach(b=>b.onclick=()=>go('kind=pelicula&genre='+b.dataset.genreLink,b.id));
  thumbs.forEach(b=>b.onclick=()=>open(data.hero[slide],b.id));
  home.querySelector('#hero-open').onclick=()=>open(data.hero[slide],'hero-open');home.querySelector('#hero-play').onclick=()=>start(data.hero[slide],'hero-play');
  if(data.hero.length)feature(0);load(0);document.body.classList.add('home-on');
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timer=setInterval(()=>{
   if(!valid()||still||data.hero.length<2||mode!=='hero'||document.hidden||document.querySelector('dialog[open]')||!document.getElementById('player').hidden||document.activeElement?.dataset.slide)return;
   elapsed+=500;if(elapsed>=INTERVAL)feature((slide+1)%data.hero.length);else thumbs[slide].style.setProperty('--p',elapsed/INTERVAL);
  },500);
  return {back(){if(mode!=='rows')return false;root.TVFocus.focus(home.querySelector('#hero-play'));return true;},
   dispose(){clearInterval(timer);clearTimeout(artTimer);clearTimeout(openTimer);home.removeEventListener('focusin',focused);document.removeEventListener('scroll',steady,true);document.removeEventListener('focusin',header);document.body.classList.remove('home-on','home-rows');}};
 }
 const api={render,mount,lanes,shift,INTERVAL};if(typeof module==='object')module.exports=api;if(root.document)root.TVHome=api;
})(typeof window!=='undefined'?window:globalThis);
