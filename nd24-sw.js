"use strict";

const BASE = new URL("./", self.location.href);
const PARTNER = new URL("Partner.html", BASE);
const ICON = new URL("nd24-icon-192.png", BASE).href;

const KINDS = {
  new_request: "Neue Notdienstanfrage",
  offer_selected: "Auftrag bestätigt",
  offer_not_selected: "Angebotsentscheidung"
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validTarget(value) {

  const target = new URL(PARTNER.href);

  try {

    const url = new URL(value, BASE);

    if (
      url.origin !== PARTNER.origin ||
      url.pathname !== PARTNER.pathname ||
      url.username ||
      url.password
    ) return target.href;

    const id = url.searchParams.get("nd24_job");
    const kind = url.searchParams.get("nd24_notification");

    if (
      id &&
      UUID.test(id) &&
      Object.prototype.hasOwnProperty.call(KINDS, kind)
    ) {
      target.searchParams.set("nd24_job", id);
      target.searchParams.set("nd24_notification", kind);
    }

  } catch {
    // Invalid links open the partner dashboard.
  }

  return target.href;
}

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {

  event.waitUntil((async () => {

    let payload = {};

    try {

      payload = event.data
        ? event.data.json()
        : {};

      if (!payload || typeof payload !== "object") {
        payload = {};
      }

    } catch {
      payload = {};
    }

    const deadline = Date.parse(payload.expiresAt);

    const expired =
      Number.isFinite(deadline) &&
      deadline <= Date.now();

    const known =
      Object.prototype.hasOwnProperty.call(
        KINDS,
        payload.kind
      );

    const title = expired || !known
      ? "Notdienst 24"
      : KINDS[payload.kind];

    const body = expired
      ? "Diese Meldung ist abgelaufen. Öffne den Partnerbereich für aktuelle Informationen."
      : known && typeof payload.body === "string"
        ? payload.body.slice(0, 180)
        : "Öffne den Partnerbereich für aktuelle Informationen.";

    const url = expired
      ? PARTNER.href
      : validTarget(payload.url);

    const job = new URL(url)
      .searchParams.get("nd24_job");

    const tag = job && known
      ? "nd24-" + payload.kind + "-" + job
      : "nd24-information";

    await self.registration.showNotification(title, {
      body,
      icon: ICON,
      tag,
      data: { url }
    });

  })());

});

self.addEventListener("notificationclick", event => {

  event.notification.close();

  event.waitUntil((async () => {

    const url = validTarget(
      event.notification.data?.url
    );

    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    for (const client of windows) {

      try {

        const current = new URL(client.url);

        if (
          current.origin === PARTNER.origin &&
          current.pathname === PARTNER.pathname
        ) {

          if (client.url === url) {
            await client.focus();
            return;
          }

          const navigated = await client.navigate(url);

          if (navigated) {
            await navigated.focus();
            return;
          }

        }

      } catch {
        // If a window cannot be reused, open the partner page below.
      }

    }

    await self.clients.openWindow(url);

  })());

});
