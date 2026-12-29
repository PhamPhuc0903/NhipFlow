import { createContext, useContext, useEffect, useState } from "react";
import type { WorkTimer } from "@ticket/shared";

export type TimerAction = "pause" | "resume" | "stop" | "discard";
type State = {
    timer: WorkTimer | null;
    received: number;
    loaded: boolean;
    busy: boolean;
    error: string;
    notice: string;
    open: boolean;
    setOpen: (open: boolean) => void;
    start: (ticket: string) => Promise<boolean>;
    act: (action: TimerAction) => Promise<boolean>;
    reload: () => void;
};
export const TimerContext = createContext<State | null>(null);
export function useTimer() {
    const ctx = useContext(TimerContext);
    if (!ctx) throw new Error("TimerProvider is required");
    return ctx;
}
export const maxTimerMs = 86400000;
export function useElapsed(timer: WorkTimer | null, received: number) {
    const [now, tick] = useState(0);
    useEffect(() => {
        if (!timer?.running) return;
        const handle = window.setInterval(() => tick(performance.now()), 1000);
        return () => window.clearInterval(handle);
    }, [timer?.running]);
    return !timer
        ? 0
        : Math.min(maxTimerMs, timer.elapsedMs + (timer.running ? Math.max(0, now - received) : 0));
}
export function clockText(ms: number) {
    const seconds = Math.floor(ms / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((value) => String(value).padStart(2, "0"))
        .join(":");
}
