/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-6c4a2d52'], (function (workbox) { 'use strict';

  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });

  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "9555a6fad7fda3c65760b334c4f30267"
  }, {
    "url": "index.html",
    "revision": "5ce9cd504733b194db23199be3e83471"
  }, {
    "url": "icon.svg",
    "revision": "9076a76cddd292933c13fd33ce29bda9"
  }, {
    "url": "icon-512.png",
    "revision": "0d7dfb7f0aceeee252c735d175e9749e"
  }, {
    "url": "icon-192.png",
    "revision": "e8ae9b317fcd56e831e78d632d8c5d66"
  }, {
    "url": "assets/undo-2-yf13p8h7.js",
    "revision": null
  }, {
    "url": "assets/traza-t8.webp",
    "revision": null
  }, {
    "url": "assets/traza-t7.webp",
    "revision": null
  }, {
    "url": "assets/traza-t6.webp",
    "revision": null
  }, {
    "url": "assets/traza-t5.webp",
    "revision": null
  }, {
    "url": "assets/traza-t4.webp",
    "revision": null
  }, {
    "url": "assets/traza-t3.webp",
    "revision": null
  }, {
    "url": "assets/traza-t1.webp",
    "revision": null
  }, {
    "url": "assets/traza-p3.webp",
    "revision": null
  }, {
    "url": "assets/traza-p2.webp",
    "revision": null
  }, {
    "url": "assets/traza-p1.webp",
    "revision": null
  }, {
    "url": "assets/traza-18.webp",
    "revision": null
  }, {
    "url": "assets/traza-17.webp",
    "revision": null
  }, {
    "url": "assets/traza-16.webp",
    "revision": null
  }, {
    "url": "assets/traza-15.webp",
    "revision": null
  }, {
    "url": "assets/traza-14.webp",
    "revision": null
  }, {
    "url": "assets/traza-13.webp",
    "revision": null
  }, {
    "url": "assets/traza-12.webp",
    "revision": null
  }, {
    "url": "assets/traza-11.webp",
    "revision": null
  }, {
    "url": "assets/traza-10.webp",
    "revision": null
  }, {
    "url": "assets/traza-09.webp",
    "revision": null
  }, {
    "url": "assets/traza-08.webp",
    "revision": null
  }, {
    "url": "assets/traza-07.webp",
    "revision": null
  }, {
    "url": "assets/traza-06.webp",
    "revision": null
  }, {
    "url": "assets/traza-05.webp",
    "revision": null
  }, {
    "url": "assets/traza-04.webp",
    "revision": null
  }, {
    "url": "assets/traza-03.webp",
    "revision": null
  }, {
    "url": "assets/traza-02.webp",
    "revision": null
  }, {
    "url": "assets/traza-01.webp",
    "revision": null
  }, {
    "url": "assets/SketchTrace-xuN77jKF.js",
    "revision": null
  }, {
    "url": "assets/services-DDYGR-8g.js",
    "revision": null
  }, {
    "url": "assets/ServiceConnections-C2iI3TZt.js",
    "revision": null
  }, {
    "url": "assets/RegulationsPanel-jDBkkAPH.js",
    "revision": null
  }, {
    "url": "assets/regulations-BA_0tbkp.js",
    "revision": null
  }, {
    "url": "assets/RecognitionReview-fcqpsLS0.js",
    "revision": null
  }, {
    "url": "assets/ProgramReview-D97dfAbh.js",
    "revision": null
  }, {
    "url": "assets/plano-p1.svg",
    "revision": null
  }, {
    "url": "assets/plano-lateral.svg",
    "revision": null
  }, {
    "url": "assets/planner-DHtNzFi2.js",
    "revision": null
  }, {
    "url": "assets/Plan2D-D_UAlgnD.js",
    "revision": null
  }, {
    "url": "assets/p1-render.webp",
    "revision": null
  }, {
    "url": "assets/p1-recorrido.webp",
    "revision": null
  }, {
    "url": "assets/p1-aerea.webp",
    "revision": null
  }, {
    "url": "assets/obj-wc.webp",
    "revision": null
  }, {
    "url": "assets/obj-sofa.webp",
    "revision": null
  }, {
    "url": "assets/obj-refri.webp",
    "revision": null
  }, {
    "url": "assets/obj-planta.webp",
    "revision": null
  }, {
    "url": "assets/obj-mesa-centro.webp",
    "revision": null
  }, {
    "url": "assets/obj-lavabo.webp",
    "revision": null
  }, {
    "url": "assets/obj-estufa.webp",
    "revision": null
  }, {
    "url": "assets/obj-escritorio.webp",
    "revision": null
  }, {
    "url": "assets/obj-comedor.webp",
    "revision": null
  }, {
    "url": "assets/obj-closet.webp",
    "revision": null
  }, {
    "url": "assets/obj-cama.webp",
    "revision": null
  }, {
    "url": "assets/obj-cama-ind.webp",
    "revision": null
  }, {
    "url": "assets/mat-talavera.webp",
    "revision": null
  }, {
    "url": "assets/mat-porcelanato.webp",
    "revision": null
  }, {
    "url": "assets/mat-madera.webp",
    "revision": null
  }, {
    "url": "assets/mat-ladrillo.webp",
    "revision": null
  }, {
    "url": "assets/mat-concreto.webp",
    "revision": null
  }, {
    "url": "assets/mat-cemento.webp",
    "revision": null
  }, {
    "url": "assets/mat-cantera.webp",
    "revision": null
  }, {
    "url": "assets/mat-block.webp",
    "revision": null
  }, {
    "url": "assets/mat-barro.webp",
    "revision": null
  }, {
    "url": "assets/mat-aplanado.webp",
    "revision": null
  }, {
    "url": "assets/manrope-latin-800-normal-BfWYOv1c.woff2",
    "revision": null
  }, {
    "url": "assets/manrope-latin-700-normal-BZp_XxE4.woff2",
    "revision": null
  }, {
    "url": "assets/manrope-latin-600-normal-4f0koTD-.woff2",
    "revision": null
  }, {
    "url": "assets/manrope-latin-500-normal-BYYD-dBL.woff2",
    "revision": null
  }, {
    "url": "assets/index-D0TcvWG7.js",
    "revision": null
  }, {
    "url": "assets/index-CjY_TIKT.css",
    "revision": null
  }, {
    "url": "assets/ImageEnhancementPanel-BOE3ggbQ.js",
    "revision": null
  }, {
    "url": "assets/furnish-AH-64n9c.js",
    "revision": null
  }, {
    "url": "assets/FreeAccessPanel-DET_kolT.js",
    "revision": null
  }, {
    "url": "assets/exports-CMzI1dZb.js",
    "revision": null
  }, {
    "url": "assets/ExportPanel-Cxom-aaJ.js",
    "revision": null
  }, {
    "url": "assets/Editor-BHVRu5CT.js",
    "revision": null
  }, {
    "url": "assets/dist-Y0rigYas.js",
    "revision": null
  }, {
    "url": "assets/designer-B9-PBmsD.js",
    "revision": null
  }, {
    "url": "assets/CommercialPanel-CGq9gfjr.js",
    "revision": null
  }, {
    "url": "assets/CloudAutosave-BpSzCNzZ.js",
    "revision": null
  }, {
    "url": "assets/CloudAccount-D3zuKsgO.js",
    "revision": null
  }, {
    "url": "assets/casa3d.webp",
    "revision": null
  }, {
    "url": "assets/casa-plano.svg",
    "revision": null
  }, {
    "url": "assets/c17d.webp",
    "revision": null
  }, {
    "url": "assets/c17c.webp",
    "revision": null
  }, {
    "url": "assets/c17b.webp",
    "revision": null
  }, {
    "url": "assets/c16d.webp",
    "revision": null
  }, {
    "url": "assets/c16c.webp",
    "revision": null
  }, {
    "url": "assets/c16a.webp",
    "revision": null
  }, {
    "url": "assets/c15d.webp",
    "revision": null
  }, {
    "url": "assets/c15c.webp",
    "revision": null
  }, {
    "url": "assets/c15b.webp",
    "revision": null
  }, {
    "url": "assets/c14d.webp",
    "revision": null
  }, {
    "url": "assets/c14c.webp",
    "revision": null
  }, {
    "url": "assets/c14b.webp",
    "revision": null
  }, {
    "url": "assets/c13d.webp",
    "revision": null
  }, {
    "url": "assets/c13c.webp",
    "revision": null
  }, {
    "url": "assets/c13b.webp",
    "revision": null
  }, {
    "url": "assets/c12d.webp",
    "revision": null
  }, {
    "url": "assets/c12c.webp",
    "revision": null
  }, {
    "url": "assets/c12a.webp",
    "revision": null
  }, {
    "url": "assets/c11d.webp",
    "revision": null
  }, {
    "url": "assets/c11c.webp",
    "revision": null
  }, {
    "url": "assets/c11b.webp",
    "revision": null
  }, {
    "url": "assets/c10d.webp",
    "revision": null
  }, {
    "url": "assets/c10c.webp",
    "revision": null
  }, {
    "url": "assets/c10b.webp",
    "revision": null
  }, {
    "url": "assets/c09d.webp",
    "revision": null
  }, {
    "url": "assets/c09c.webp",
    "revision": null
  }, {
    "url": "assets/c09a.webp",
    "revision": null
  }, {
    "url": "assets/c08d.webp",
    "revision": null
  }, {
    "url": "assets/c08c.webp",
    "revision": null
  }, {
    "url": "assets/c08b.webp",
    "revision": null
  }, {
    "url": "assets/c07d.webp",
    "revision": null
  }, {
    "url": "assets/c07c.webp",
    "revision": null
  }, {
    "url": "assets/c07b.webp",
    "revision": null
  }, {
    "url": "assets/c06c.webp",
    "revision": null
  }, {
    "url": "assets/c06b.webp",
    "revision": null
  }, {
    "url": "assets/c06a.webp",
    "revision": null
  }, {
    "url": "assets/c05c.webp",
    "revision": null
  }, {
    "url": "assets/c05b.webp",
    "revision": null
  }, {
    "url": "assets/c05a.webp",
    "revision": null
  }, {
    "url": "assets/c04c.webp",
    "revision": null
  }, {
    "url": "assets/c04b.webp",
    "revision": null
  }, {
    "url": "assets/c04a.webp",
    "revision": null
  }, {
    "url": "assets/c03d.webp",
    "revision": null
  }, {
    "url": "assets/c03c.webp",
    "revision": null
  }, {
    "url": "assets/c03b.webp",
    "revision": null
  }, {
    "url": "assets/c03a.webp",
    "revision": null
  }, {
    "url": "assets/c02d.webp",
    "revision": null
  }, {
    "url": "assets/c02c.webp",
    "revision": null
  }, {
    "url": "assets/c02b.webp",
    "revision": null
  }, {
    "url": "assets/c02a.webp",
    "revision": null
  }, {
    "url": "assets/BudgetPanel-CEZisID5.js",
    "revision": null
  }, {
    "url": "assets/budgetExport-D4yWDWH3.js",
    "revision": null
  }, {
    "url": "assets/boceto-plano.webp",
    "revision": null
  }, {
    "url": "assets/boceto-plano.png",
    "revision": null
  }, {
    "url": "assets/boceto-foto.webp",
    "revision": null
  }, {
    "url": "assets/AlternativesPanel-CWnfSEJy.js",
    "revision": null
  }, {
    "url": "assets/AdminUsers-ZSfu6wSS.js",
    "revision": null
  }, {
    "url": "icon-192.png",
    "revision": "e8ae9b317fcd56e831e78d632d8c5d66"
  }, {
    "url": "icon-512.png",
    "revision": "0d7dfb7f0aceeee252c735d175e9749e"
  }, {
    "url": "icon.svg",
    "revision": "9076a76cddd292933c13fd33ce29bda9"
  }, {
    "url": "manifest.webmanifest",
    "revision": "d7e9ca670e0d44f7154a7bfb79defaa1"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api/]
  }));
  workbox.registerRoute(/\/assets\/3d\/.*\.hdr$/, new workbox.CacheFirst({
    "cacheName": "traza-environments",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 2,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/assets\/\d{2}-real\.webp$/, new workbox.StaleWhileRevalidate({
    "cacheName": "traza-catalog-renders",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 18,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/assets\/(?:jspdf|html2canvas|purify|index\.es)[^/]*\.js$/, new workbox.CacheFirst({
    "cacheName": "traza-export-libs",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 8,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/assets\/(?:Scene3D|three|model3d|exports3d)-.*\.js$/, new workbox.CacheFirst({
    "cacheName": "traza-3d",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 12,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [200]
    })]
  }), 'GET');

}));
