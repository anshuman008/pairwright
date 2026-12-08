"use client";
// Vercel Web Analytics (page views, no cookies). The stats admin key is stripped
// from URLs before a page view is recorded.
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

function dropSecrets(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  if (!url.searchParams.has("key")) return event;
  url.searchParams.delete("key");
  return { ...event, url: url.toString() };
}

export function PageAnalytics() {
  return <Analytics beforeSend={dropSecrets} />;
}
