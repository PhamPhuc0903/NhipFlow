import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { WorkTimer } from "@ticket/shared";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import { personalApi, requestId } from "./PersonalApi";
import { TimerContext, type TimerAction } from "./TimerContext";

export function TimerProvider({ children }: { children: ReactNode }) {
    const [value, setValue] = useState<{
        timer: WorkTimer | null;
        received: number;
        loaded: boolean;
    }>({ timer: null, received: 0, loaded: false });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [open, setOpen] = useState(false);
    const [revision, setRevision] = useState(0);
    const live = useLiveRevision();
    const inFlight = useRef(false);
    const startKey = useRef<{ ticket: string; id: string } | null>(null);
    const reload = useCallback(() => {
        setError("");
        setRevision((n) => n + 1);
    }, []);
    const apply = useCallback(
        (timer: WorkTimer | null) => setValue({ timer, received: performance.now(), loaded: true }),
        [],
    );
    useEffect(() => {
        if (busy) return;
        const c = new AbortController();
        personalApi
            .timer(c.signal)
            .then((timer) => {
                if (!c.signal.aborted && !inFlight.current) {
                    if (timer?.id === startKey.current?.id) startKey.current = null;
                    apply(timer);
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setError(ticketError(e));
                    setValue((old) => ({ ...old, loaded: true }));
                }
            });
        return () => c.abort();
    }, [revision, live, busy, apply]);
    async function start(ticket: string) {
        if (inFlight.current) return false;
        inFlight.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        if (startKey.current?.ticket !== ticket) startKey.current = { ticket, id: requestId() };
        try {
            apply(await personalApi.start(ticket, startKey.current.id));
            startKey.current = null;
            return true;
        } catch (e) {
            setError(ticketError(e));
            return false;
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    }
    async function act(action: TimerAction) {
        if (!value.timer || inFlight.current) return false;
        inFlight.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const result = await personalApi.act(action, value.timer.id);
            apply(result.timer);
            if (result.savedMinutes !== undefined)
                setNotice("Saved " + result.savedMinutes + " min to the ticket worklog.");
            if (action === "discard") setNotice("Timer discarded. No time logged.");
            return true;
        } catch (e) {
            setError(ticketError(e));
            return false;
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    }
    return (
        <TimerContext.Provider
            value={{ ...value, busy, error, notice, open, setOpen, start, act, reload }}
        >
            {children}
        </TimerContext.Provider>
    );
}
