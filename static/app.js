// ============ CONFIGURACION ============
const API_BASE_URL = ""; // Siempre el mismo origen; nunca producción desde localhost.
window.Telegram?.WebApp?.expand(); // telegram.org is blocked on some networks; the site must still open.

let membresiaActiva = null; // También la lee static/catalog/identity.js.
let navigationStarted = false;

// ============ INICIALIZACIÓN ============
async function iniciar() {
  // The public catalogue does not depend on membership/profile requests.
  if (!navigationStarted) cambiarVista(new URLSearchParams(location.search).get('vista')==='guardados'?'guardados':'inicio');
  await (window.ProfileSync?.ready || AccountSession.ready);
  try {
    if (AccountSession.state.authenticated) {
      const accessResponse = await fetch('/api/payments/mine');
      if (accessResponse.ok) {
        const access = await accessResponse.json();
        if (access.active) membresiaActiva = {fecha_fin:access.expires_at,permanente:Boolean(access.permanent)};
      }
    }
  } catch (error) {
    console.error("Error cargando datos:", error);
  }
  inicializarUserChip();
}

// Name and badge are written by static/catalog/identity.js, which wraps this function.
function inicializarUserChip() {
  ProfileAvatars.render(document.getElementById('ucAvatar'));
}
window.addEventListener('avatar-changed',()=>inicializarUserChip());
window.addEventListener('storage',()=>inicializarUserChip());

window.cambiarVista = async function(vista) {
  navigationStarted = true;
  await CatalogBrowse.mount(vista);
};

// ============ FAVORITOS ============
function getFavoritos() { return AccountLibrary.saved(); }
function toggleFavorito(item) { return AccountLibrary.toggle(item); }
function esFavorito(itemId) { return AccountLibrary.has(itemId); }

// ============ MODAL DETALLE CONTENIDO ============
let contenidoSeleccionado = null;
let detallePreviousFocus = null;
let detalleOpenRevision = 0;

async function abrirModalContenido(item) {
  const opening=++detalleOpenRevision;
  try {
    const [response]=await Promise.all([
      fetch('/api/contenido',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,limit:1})}),
      DetailAssets.ready()
    ]);
    if(!response.ok)throw new Error('No se pudo abrir este título. Inténtalo de nuevo.');
    const data=await response.json();if(opening!==detalleOpenRevision)return;
    const fresh=data.data?.[0];if(!fresh)throw new Error('Este título no está disponible.');
    // Resume where this visitor stopped, wherever the title was opened from.
    const seen=window.AccountLibrary?.recent().find(row=>row.id===fresh.id)||(fresh.id===item.id?item:{});
    item={...fresh,last_episode:seen.last_episode,last_season:seen.last_season};
  }catch(error){if(opening===detalleOpenRevision)alert(error.message);return;}
  if (!document.getElementById("modalDetalle").classList.contains("active")) detallePreviousFocus = document.activeElement;
  InlinePlayback.close();
  _resetTemporadas();

  contenidoSeleccionado = item;
  window.QueHayAnalytics?.event('view_content',{content_id:String(item.id),content_name:item.titulo,content_type:item.tipo});

  const bgEl = document.getElementById('detalleHeroBg');
  if (bgEl) CatalogArtwork.detail(bgEl, {backdrop_url: item.backdrop_url ? safeImageSrc(item.backdrop_url) : '', imagen_url:safeImageSrc(item.imagen_url)});

  const imgEl = document.getElementById('detalleImagen');
  if (imgEl) { imgEl.style.display=''; imgEl.src = safeImageSrc(item.imagen_url); imgEl.onerror = () => { imgEl.onerror=null; imgEl.src='/static/placeholder.svg'; }; }

  const anioTipoEl = document.getElementById('detalleAnioTipo');
  if (anioTipoEl) {
    const ratingVal = item.rating ? parseFloat(item.rating).toFixed(1) : null;
    const rColor = ratingVal >= 7 ? '#2ecc71' : ratingVal >= 5 ? '#f1c40f' : '#e74c3c';
    let html = '';
    if (item.año)      html += `<span class="d-badge">${escapeHtml(item.año)}</span>`;
    if (item.tipo)     html += `<span class="d-badge">${escapeHtml(item.tipo.charAt(0).toUpperCase()+item.tipo.slice(1))}</span>`;
    if (ratingVal)     html += `<span class="d-badge d-badge-rating" style="color:${rColor};border-color:${rColor}22;background:${rColor}18">
      <svg viewBox="0 0 24 24" width="10" height="10" fill="${rColor}"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"/></svg>
      ${ratingVal}
    </span>`;
    anioTipoEl.innerHTML = html;
  }

  const tituloEl = document.getElementById('detalleTitulo');
  if (tituloEl) tituloEl.textContent = item.titulo || 'Sin título';
  const barEl = document.getElementById('detailBarTitle');
  if (barEl) barEl.textContent = item.titulo || '';

  const durEl = document.getElementById('detalleDuracion');
  if (durEl) {
    const parts = [];
    if (item.duracion) parts.push(item.duracion);
    if (item.genero)   parts.push(item.genero.split(',')[0].trim());
    durEl.textContent = parts.join(' · ');
  }

  const sinEl = document.getElementById('detalleSinopsis');
  CatalogSynopsis.set(sinEl, item.sinopsis, {title:item.titulo});

  const metaEl = document.getElementById('detalleMeta');
  if (metaEl) {
    let metaHtml = '';
    if (item.genero)       metaHtml += `<div class="d-meta-row"><span class="d-meta-label">Género</span><span class="d-meta-val">${escapeHtml(item.genero)}</span></div>`;
    if (item.protagonistas) metaHtml += `<div class="d-meta-row"><span class="d-meta-label">Reparto</span><span class="d-meta-val">${escapeHtml(item.protagonistas)}</span></div>`;
    if (item.creadores)    metaHtml += `<div class="d-meta-row"><span class="d-meta-label">Creadores</span><span class="d-meta-val">${escapeHtml(item.creadores)}</span></div>`;
    metaEl.innerHTML = metaHtml;
  }

  const btnFav = document.getElementById('btnFavModal');
  if (btnFav) {
    const isFav = esFavorito(item.id);
    actualizarBtnFav(btnFav, isFav);
    btnFav.onclick = () => {
      const ahora = toggleFavorito(item);
      actualizarBtnFav(btnFav, ahora);
    };
  }

  const btnLike = document.getElementById('btnLikeModal');
  if (btnLike) {
    const likeKey = `like_${item.id}`;
    const liked = localStorage.getItem(likeKey) === '1';
    actualizarBtnLike(btnLike, liked);
    btnLike.onclick = () => {
      const nowLiked = localStorage.getItem(likeKey) !== '1';
      localStorage.setItem(likeKey, nowLiked ? '1' : '0');
      actualizarBtnLike(btnLike, nowLiked);
    };
  }

  const btnDesc = document.getElementById('btnDescargar');
  if (btnDesc) {
    btnDesc.style.display = item.has_download && !['serie','anime'].includes(item.tipo) ? 'inline-flex' : 'none';
    btnDesc.onclick = () => prepararDescarga(item.id);
  }
  const infoDesc = document.getElementById('infoDescarga');
  if (infoDesc) infoDesc.style.display = 'none';

  const trailerZona = document.getElementById('trailerZona');
  const btnTrailer  = document.getElementById('btnTrailer');
  if (trailerZona && btnTrailer) {
    const trailerUrl = item.trailer_url || '';
    if (trailerUrl) {
      trailerZona.style.display = 'flex';
      btnTrailer.onclick = () => abrirTrailerEmbed(trailerUrl, item.titulo || '');
    } else {
      trailerZona.style.display = 'none';
    }
  }

  const modal = document.getElementById('modalDetalle');
  if (modal) { modal.classList.add('active'); modal.scrollTop = 0; document.body.style.overflow = 'hidden'; modal.querySelector('.detalle-back').focus(); }
  // The title is usable immediately; chapters and recommendations load in place.
  cargarRelacionados(item);
  await cargarTemporadas(item);
}

function actualizarBtnFav(btn, isFav) {
  btn.classList.toggle('d-accion-active', isFav);
  btn.querySelector('svg').setAttribute('fill', isFav ? '#e8b04b' : 'none');
  btn.querySelector('svg').setAttribute('stroke', isFav ? '#e8b04b' : 'currentColor');
  btn.querySelector('span').textContent = isFav ? 'Guardado' : 'Guardar';
  btn.setAttribute('aria-pressed', String(isFav));
}

function actualizarBtnLike(btn, liked) {
  btn.classList.toggle('d-accion-active', liked);
  btn.querySelector('svg').setAttribute('fill', liked ? '#5b9cf6' : 'none');
  btn.querySelector('svg').setAttribute('stroke', liked ? '#5b9cf6' : 'currentColor');
  btn.querySelector('span').textContent = liked ? 'Te gustó' : 'Me gusta';
}

function compartirContenido() {
  return window.QueHayShare?.share(contenidoSeleccionado);
}

// Season and episode interaction lives in static/catalog/episodes.js.
function _resetTemporadas() { EpisodeBrowser.reset(); }
async function cargarTemporadas(item) { await EpisodeBrowser.mount(item); }

async function cargarRelacionados(item) {
  const wrap = document.getElementById('detalleRelacionadosWrap');
  const grid = document.getElementById('detalleRelacionados');
  if (!wrap || !grid) return;
  wrap.style.display = 'none';
  try {
    const genero = item.genero?.split(',')[0]?.trim() || '';
    const resp = await fetch(`${API_BASE_URL}/api/contenido`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo: item.tipo, genero, limit: 8, offset: 0 })
    });
    const data = await resp.json();
    const relacionados = (data.data || []).filter(r => r.id !== item.id).slice(0, 6);
    if (!relacionados.length) return;
    if(contenidoSeleccionado?.id!==item.id)return;
    grid.className='cine-rail detail-related-rail';
    grid.replaceChildren(...relacionados.map(CatalogBrowse.card));
    wrap.style.display = 'block';
  } catch(e) { console.error('relacionados:', e); }
}

window.cerrarModalDetalle = function() {
  ++detalleOpenRevision;
  window.InlinePlayback?.close();
  document.getElementById('modalDetalle')?.classList.remove('active');
  document.body.style.overflow = '';
  contenidoSeleccionado = null;
  window.EpisodeBrowser?.reset();
  if (detallePreviousFocus?.isConnected) detallePreviousFocus.focus();
  CatalogBrowse.refreshSaved();
};

document.addEventListener('keydown', event => {
  const detail = document.getElementById('modalDetalle');
  if (!detail?.classList.contains('active') || document.querySelector('dialog[open]') ||
      !document.getElementById('inline-player')?.hidden ||
      document.getElementById('modalTrailer')?.style.display === 'flex') return;
  if (event.key === 'Escape') { event.preventDefault(); cerrarModalDetalle(); }
  if (event.key !== 'Tab') return;
  const targets = [...detail.querySelectorAll('button:not([disabled]),a[href],input,select,[tabindex="0"]')].filter(n => n.getClientRects().length);
  const first = targets[0], last = targets[targets.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
});

document.addEventListener('DOMContentLoaded', function() {
  const detail = document.getElementById('modalDetalle');
  detail?.addEventListener('scroll', () => detail.classList.toggle('is-scrolled', detail.scrollTop > 160), { passive:true });
  const btnVer = document.getElementById('btnVerAhora');
  if (btnVer) {
    btnVer.addEventListener('click', async function() {
      if(contenidoSeleccionado) await InlinePlayback.start(contenidoSeleccionado);
    });
  }
});

// La URL del reproductor se obtiene del backend tras verificar la vigencia.

// Escape closes whatever is on top: the trailer first, then the player.
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (document.getElementById('modalTrailer')?.style.display === 'flex') cerrarTrailer();
  else if (document.getElementById('inline-player')?.hidden === false) InlinePlayback.close();
});

// ============ TRAILER YOUTUBE ============
function abrirTrailerEmbed(youtubeUrl, titulo) {
  const embedUrl = TrailerURL.embed(youtubeUrl);
  if (!embedUrl) return;

  const modal  = document.getElementById('modalTrailer');
  const iframe = document.getElementById('trailerIframe');
  const titEl  = document.getElementById('trailerTitulo');

  if (!modal || !iframe) return;

  iframe.src = embedUrl;
  if (titEl) titEl.textContent = titulo || '';
  modal.style.display = 'flex';
  document.addEventListener('visibilitychange', _pausarTrailerAlOcultar);
}

function cerrarTrailer() {
  const modal  = document.getElementById('modalTrailer');
  const iframe = document.getElementById('trailerIframe');
  if (iframe) iframe.src = '';
  if (modal)  modal.style.display = 'none';
  document.removeEventListener('visibilitychange', _pausarTrailerAlOcultar);
}

function _pausarTrailerAlOcultar() {
  if (document.hidden) {
    const iframe = document.getElementById('trailerIframe');
    if (iframe && iframe.src) { iframe._savedSrc = iframe.src; iframe.src = ''; }
  } else {
    const iframe = document.getElementById('trailerIframe');
    if (iframe && iframe._savedSrc) { iframe.src = iframe._savedSrc; iframe._savedSrc = ''; }
  }
}

// ============ INICIAR ============
iniciar();
// Shareable content URLs also make local import results directly reviewable.
document.addEventListener('DOMContentLoaded', async () => {
  const contentId = new URLSearchParams(location.search).get('contenido');
  if (!contentId || !/^\d+$/.test(contentId)) return;
  try {
    await abrirModalContenido({id:Number(contentId)});
  } catch { /* Catalogue remains usable if a shared item is unavailable. */ }
});

window.addEventListener("library-changed",()=>{CatalogBrowse.refreshSaved();const button=document.getElementById("btnFavModal");if(button&&contenidoSeleccionado)actualizarBtnFav(button,esFavorito(contenidoSeleccionado.id));});
