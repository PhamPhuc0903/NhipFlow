import { useEffect, useState } from "react";
const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api/google";

export function useGoogleEnabled() {
    const [enabled, setEnabled] = useState<boolean | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        fetch(base + "/status", { credentials: "include", signal: controller.signal })
            .then((response) => (response.ok ? response.json() : Promise.reject()))
            .then((data) => setEnabled(data.enabled === true))
            .catch(() => {
                if (!controller.signal.aborted) setEnabled(false);
            });
        return () => controller.abort();
    }, []);
    return enabled;
}

export async function openGoogle(kind: "login" | "calendar", month?: string) {
    const response = await fetch(base + "/" + kind, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-TM-Request": "auth" },
        body: JSON.stringify(month ? { month } : {}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Could not connect to Google.");
    const url = new URL(data.url);
    if (url.origin !== "https://accounts.google.com")
        throw new Error("Unexpected authorization URL.");
    window.location.assign(url.href);
}
