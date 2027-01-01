import { useSyncExternalStore } from "react";

type Connection = "connecting" | "live" | "reconnecting";
let snapshot: { revision: number; connection: Connection } = {
    revision: 0,
    connection: "connecting",
};
const listeners = new Set<() => void>();
const subscribe = (callback: () => void) => {
    listeners.add(callback);
    return () => {
        listeners.delete(callback);
    };
};
const getSnapshot = () => snapshot;
function change(connection: Connection, refresh = false) {
    if (!refresh && snapshot.connection === connection) return;
    snapshot = { connection, revision: snapshot.revision + (refresh ? 1 : 0) };
    listeners.forEach((l) => l());
}
export function useLive() {
    return useSyncExternalStore(subscribe, getSnapshot);
}
export function refreshLive() {
    change(snapshot.connection, true);
}
export function useLiveRevision() {
    return useLive().revision;
}
export function connectLive(onExpired: () => void) {
    const url = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api/live";
    change("connecting");
    const source = new EventSource(url, { withCredentials: true });
    source.onopen = () => change("live");
    source.onerror = () => change("reconnecting");
    source.addEventListener("refresh", () => change("live", true));
    source.addEventListener("expired", () => {
        source.close();
        onExpired();
    });
    // When a proxy is interrupted, do not require a reload of the whole SPA.
    // Revalidate visible queries periodically while offline, and after reconnect.
    const timer = window.setInterval(() => {
        if (!document.hidden && snapshot.connection !== "live") change(snapshot.connection, true);
    }, 30000);
    return () => {
        source.close();
        window.clearInterval(timer);
        change("connecting");
    };
}
