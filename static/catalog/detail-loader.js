/* Load playback and episode controls only when a title is opened. */
(() => {
  const resources = [
    '/static/downloads.js?v=password-1', '/static/catalog/episodes.js?v=episodes-2', '/static/catalog/synopsis.js?v=2',
    '/static/catalog/episode-downloads.js?v=own-links-1', '/static/catalog/trailers.js',
    '/static/catalog/player-screen.js?v=2', '/static/catalog/playback.js?v=episodes-2'
  ];
  const loaded = new Map();
  function script(src) {
    if (!loaded.has(src)) loaded.set(src, new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = src;
      node.onload = resolve;
      node.onerror = () => { loaded.delete(src); node.remove(); reject(new Error('No se pudieron cargar los controles. Vuelve a abrir el título.')); };
      document.head.append(node);
    }));
    return loaded.get(src);
  }
  window.DetailAssets = {ready: () => Promise.all(resources.map(script))};
})();
