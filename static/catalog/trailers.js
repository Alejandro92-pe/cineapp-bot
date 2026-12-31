/* Only recognized YouTube URLs may become privacy-enhanced embeds. */
(function(root){
 const START=5,SETTLE=4200; // skip studio cards; let YouTube hide its own buttons
 const PLAYER='https://www.youtube-nocookie.com';
 function id(value){
  try{
   const url=new URL(value);
   if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
   const hosts=['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtube-nocookie.com'];
   if(!hosts.includes(url.hostname))return null;
   const found=url.hostname==='youtu.be'?url.pathname.slice(1):url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.startsWith('/embed/')?url.pathname.slice(7):null;
   return /^[A-Za-z0-9_-]{11}$/.test(found||'')?found:null;
  }catch{return null;}
 }
 function embed(value){const video=id(value);return video?`${PLAYER}/embed/${video}?autoplay=1&rel=0`:null;}
 function ambient(value,origin){
  const video=id(value);if(!video)return null;
  return `${PLAYER}/embed/${video}?`+new URLSearchParams({autoplay:1,mute:1,controls:0,playsinline:1,rel:0,start:START,loop:1,playlist:video,iv_load_policy:3,disablekb:1,enablejsapi:1,origin});
 }
 /* A silent preview: it stays invisible until YouTube confirms that it is playing,
    so a blocked or removed trailer never leaves a black box. */
 function preview(container,value,{onplay=()=>{},onfail=()=>{}}={}){
  const src=ambient(value,root.location.origin);if(!src)return null;
  const frame=document.createElement('iframe');frame.src=src;frame.title='Avance sin sonido';frame.tabIndex=-1;frame.allow='autoplay; encrypted-media';frame.referrerPolicy='origin';
  let alive=true,playing=false,settle=0;
  const send=(func,args=[])=>frame.contentWindow?.postMessage(JSON.stringify({event:'command',func,args}),PLAYER);
  const hello=setInterval(()=>frame.contentWindow?.postMessage(JSON.stringify({event:'listening',id:1,channel:'widget'}),PLAYER),400);
  const giveUp=setTimeout(()=>{if(!playing){dispose();onfail();}},9000);
  function heard(event){
   if(!alive||event.origin!==PLAYER||event.source!==frame.contentWindow)return;
   let data;try{data=JSON.parse(event.data);}catch{return;}
   if(data.event==='onError'){dispose();onfail();return;}
   const state=data.event==='onStateChange'?data.info:data.info?.playerState;
   if(state===1&&!playing){playing=true;clearInterval(hello);clearTimeout(giveUp);settle=setTimeout(onplay,SETTLE);}
  }
  function dispose(){if(!alive)return;alive=false;clearInterval(hello);clearTimeout(giveUp);clearTimeout(settle);root.removeEventListener('message',heard);frame.remove();}
  root.addEventListener('message',heard);container.append(frame);
  return {dispose,sound(on){send(on?'unMute':'mute');if(on)send('setVolume',[60]);}};
 }
 root.TrailerURL={embed,ambient,preview};
 if(typeof module!=='undefined')module.exports={embed,ambient};
})(typeof window==='undefined'?{}:window);
