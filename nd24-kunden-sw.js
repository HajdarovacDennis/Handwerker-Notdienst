"use strict";
const BASE = new URL("./", self.location.href);
const CUSTOMER = new URL("Kunden.html", BASE);
const ICON = new URL("nd24-icon-192.png", BASE).href;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = {
  customer_first_offer: ["Ein Angebot liegt vor", "Öffnen Sie Notdienst 24, um Ihr Angebot anzusehen."],
  customer_search_timeout: ["Suchzeit abgelaufen", "Es wurde kein Angebot bestätigt. Öffnen Sie Notdienst 24 für Ihre Optionen."]
};
function target(value) {
  const safe = new URL(CUSTOMER.href);
  try {
    const url = new URL(value, BASE);
    const job = url.searchParams.get("push");
    if (url.origin === CUSTOMER.origin && url.pathname === CUSTOMER.pathname &&
        !url.username && !url.password && UUID.test(job || "")) {
      safe.searchParams.set("push", job);
    }
  } catch {}
  return safe.href;
}
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data?.json() || {}; } catch {}
    const known = Object.prototype.hasOwnProperty.call(KIND, payload.kind);
    const expires = Date.parse(payload.expiresAt);
    const expired = Number.isFinite(expires) && expires <= Date.now();
    const url = target(payload.url);
    const job = new URL(url).searchParams.get("push");
    const [title, body] = known && !expired
      ? KIND[payload.kind]
      : ["Notdienst 24", "Öffnen Sie Ihre Anfrage für den aktuellen Status."];
    await self.registration.showNotification(title, {
      body, icon: ICON,
      tag: job && known ? "nd24-customer-" + job + "-" + payload.kind : "nd24-customer-information",
      data: {url}
    });
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = target(event.notification.data?.url);
    // Do not navigate another open request away from its own token. Only
    // reuse the exact same notification target, otherwise open a fresh view.
    const windows = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    for (const client of windows) {
      if (client.url === url) { await client.focus(); return; }
    }
    await self.clients.openWindow(url);
  })());
});
