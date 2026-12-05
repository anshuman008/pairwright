"use client";
import { Icon } from "./icon";
import { useEffect, useState } from "react";
import type { CarryRecord } from "@/lib/carry-store";
import { usd } from "./shared";

interface WatchState {
  threshold: number;
  below: number;
  lastMargin: number | null;
  checked: number | null;
  triggered: number | null;
}
export function MarginAlert({
  authority,
  record,
  onReview,
}: {
  authority: string;
  record: CarryRecord;
  onReview: () => void;
}) {
  const key = "pairwright-alert:" + authority + ":" + record.id;
  const [watch, setWatch] = useState<WatchState | null>(null);
  const [threshold, setThreshold] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      const token = localStorage.getItem(key);
      if (!token) return;
      try {
        const res = await fetch("/api/margin-alert", {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (alive) setWatch(data.watch);
      } catch {
        if (alive) setMessage("Alert status unavailable. Retrying.");
      }
    };
    void read();
    const timer = setInterval(read, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key]);
  async function save(remove = false) {
    setBusy(true);
    setMessage("");
    try {
      let token = localStorage.getItem(key);
      if (!token) {
        token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
        localStorage.setItem(key, token);
      }
      const headers = {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      };
      if (remove) {
        const res = await fetch("/api/margin-alert", {
          method: "DELETE",
          headers,
        });
        if (!res.ok) throw new Error("Could not disable the alert.");
        setWatch(null);
        localStorage.removeItem(key);
        return;
      }
      if (!(
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window
      ))
        throw new Error(
          "This browser needs Web Push support to alert you with the tab closed.",
        );
      if ((await Notification.requestPermission()) !== "granted")
        throw new Error(
          "Enable notifications in your browser to receive alerts.",
        );
      await navigator.serviceWorker.register("/margin-sw.js");
      const worker = await navigator.serviceWorker.ready;
      const config = await fetch("/api/margin-alert", {
        headers,
        cache: "no-store",
      }).then((r) => r.json());
      const bytes = Uint8Array.from(
        atob(config.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
        (c) => c.charCodeAt(0),
      );
      const subscription =
        (await worker.pushManager.getSubscription()) ||
        (await worker.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        }));
      const value = Number(threshold);
      const res = await fetch("/api/margin-alert", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          authority,
          symbol: record.shortSymbol,
          positionId: record.id,
          threshold: value,
          subscription,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      setWatch({
        threshold: value,
        below: 0,
        lastMargin: null,
        checked: null,
        triggered: null,
      });
      setThreshold("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Alert update failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="margin-alert" aria-label="Margin alert">
      <strong>Margin alert</strong>
      <p className="accountnote">
        {watch
          ? "Watching account free margin below " + usd(watch.threshold) + "."
          : "Notify this device if account free margin falls below your threshold, including while this tab is closed."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="alert-controls"
      >
        <label>
          Threshold (USD){" "}
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={threshold}
            placeholder={String(watch?.threshold ?? 20)}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </label>
        <button className="outline" disabled={busy}>
          {watch ? "Update alert" : "Enable alert"}
        </button>
        {watch && (
          <button type="button" disabled={busy} onClick={() => void save(true)}>
            Disable
          </button>
        )}
      </form>
      {watch?.checked && (
        <p className="accountnote">
          Last checked {new Date(watch.checked).toLocaleTimeString()} ·{" "}
          {usd(watch.lastMargin)} available
        </p>
      )}
      {!!watch?.below && (
        <p className="notice">
          Margin below threshold.{" "}
          <button className="all" onClick={onReview}>
            Review close <Icon name="next" />
          </button>
        </p>
      )}
      {message && (
        <p className="accountnote" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
