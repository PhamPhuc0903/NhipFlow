import type { ScheduleItem } from "@ticket/shared";
import { useEffect, useState } from "react";
import { fetchSchedule } from "./ScheduleApi";

type ScheduleResult = {
    key: string;
    events: ScheduleItem[];
    error?: string;
};

const emptyEvents: ScheduleItem[] = [];

export function useSchedule(month: string) {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<ScheduleResult>();
    const key = `${month}/${attempt}`;

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        fetchSchedule(month, signal)
            .then((events) => {
                if (!signal.aborted) setResult({ key, events });
            })
            .catch((err: unknown) => {
                if (signal.aborted) return;
                const error =
                    err instanceof Error &&
                    !(err instanceof TypeError || err instanceof SyntaxError)
                        ? err.message
                        : "Không tải được lịch. Kiểm tra kết nối tới API.";
                setResult({ key, events: emptyEvents, error });
            });
        return () => controller.abort();
    }, [month, key]);

    const current = result?.key === key ? result : undefined;
    return {
        loading: !current,
        error: current?.error,
        events: current?.events ?? emptyEvents,
        retry: () => setAttempt((previous) => previous + 1),
    };
}
