"use strict";

/*
 * Service Worker cho Rice Pest AI - Chế độ Network-Only (pass-through) tuyệt đối.
 * Không precache, xóa mọi cache cũ khi activate, chuyển thẳng mọi request ra mạng.
 */

self.addEventListener("install", () => {
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((cacheNames) =>
                Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)))
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    event.respondWith(fetch(event.request));
});
