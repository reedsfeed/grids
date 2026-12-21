/* reeds — service worker
   Subir este archivo a GitHub JUNTO a index.html en cada publicación
   (y manifest.webmanifest + iconos, que ya están en el repo).

   Por qué existe esta versión: el sw.js viejo servía el index.html
   desde caché y la app instalada se quedó en una versión dinosaurio
   aunque se publicara index nuevo. Este service worker es
   network-first para la página: siempre intenta bajar el index.html
   fresco y solo usa la caché si no hay conexión. Al activarse borra
   todas las cachés viejas y, si venía de una versión anterior,
   recarga las ventanas abiertas para salir de la versión vieja sin
   que nadie tenga que borrar datos.

   Al publicar una versión nueva de reeds, sube también el número de
   VERSION aquí y el de GRIDS_VERSION / meta grids-version en
   index.html, para que el aviso de nueva versión compare bien. */
'use strict';

var VERSION = '2026.12.21.50';
var CACHE = 'grids-cache-' + VERSION;

self.addEventListener('install', function (event) {
  /* Activarse ya, sin esperar a que se cierren todas las pestañas. */
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      var hadOldCache = keys.some(function (key) { return key !== CACHE; });
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      })).then(function () {
        return self.clients.claim().then(function () { return hadOldCache; });
      });
    }).then(function (hadOldCache) {
      if (!hadOldCache) return null;
      /* Venía de un service worker viejo con cachés viejas: recargar
         las ventanas abiertas para que carguen el index.html nuevo
         (network-first) en vez de seguir en la versión dinosaurio.
         La sesión y los datos de la cuenta no se tocan. */
      return self.clients.matchAll({ type: 'window' }).then(function (clients) {
        return Promise.all(clients.map(function (client) {
          try {
            return client.navigate(client.url).catch(function () { return null; });
          } catch (e) {
            return null;
          }
        }));
      });
    })
  );
});

self.addEventListener('message', function (event) {
  var data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (key) { return caches.delete(key); }));
      })
    );
  }
});

function isPageRequest(url, request) {
  if (request.mode === 'navigate') return true;
  var path = url.pathname;
  return path.endsWith('/') || path.endsWith('/index.html') || path.endsWith('.html');
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  /* Solo mismo origen: Firebase, fuentes y demás van directo. */
  if (url.origin !== self.location.origin) return;

  /* La comprobación de nueva versión siempre va a la red, sin caché,
     para comparar contra el index.html realmente publicado. */
  if (url.search.indexOf('grids-version-check') >= 0) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (isPageRequest(url, request)) {
    /* Network-first para la página: index.html fresco siempre que
       haya conexión; la caché solo es respaldo sin conexión. */
    event.respondWith(
      fetch(request, { cache: 'no-store' }).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put('index.html', copy);
          }).catch(function () {});
        }
        return response;
      }).catch(function () {
        return caches.match('index.html', { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          return caches.match(request, { ignoreSearch: true });
        });
      })
    );
    return;
  }

  /* Resto de archivos propios (iconos, imágenes, manifest):
     caché primero y actualización en segundo plano. */
  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put(request, copy);
          }).catch(function () {});
        }
        return response;
      }).catch(function () {
        return cached;
      });
      return cached || network;
    })
  );
});
