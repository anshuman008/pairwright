self.addEventListener("push", (event) => {
  const data = event.data?.json();
  if (!data || !/^[1-9A-HJ-NP-Za-km-z]{16}$/.test(data.positionId)) return;
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: "margin-" + data.positionId,
      data: { positionId: data.positionId },
      actions: [{ action: "review", title: "Review close" }],
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data.positionId;
  const url = new URL(
    "/carry#" +
      (event.action === "review" ? "review-" : "carry-") +
      encodeURIComponent(id),
    self.location.origin,
  ).href;
  event.waitUntil(self.clients.openWindow(url));
});
