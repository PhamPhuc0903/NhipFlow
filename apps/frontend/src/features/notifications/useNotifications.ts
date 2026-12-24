import { useEffect, useRef, useState } from "react";
import type { NotificationAction, NotificationFolder, NotificationList } from "@ticket/shared";
import * as api from "./NotificationApi";

type Feedback = { message: string; undo?: () => Promise<void> };
type State = NotificationList & { key: string; error?: string };
const moves = {
    clear: ["Notification cleared.", "unclear"],
    unclear: ["Notification restored.", "clear"],
    trash: ["Notification deleted.", "restore"],
    restore: ["Notification restored.", "trash"],
} as const;

function messageFor(error: unknown) {
    return error instanceof api.NotificationError
        ? error.message
        : "Could not reach the notification service. Please try again.";
}

export function useNotifications(folder: NotificationFolder) {
    const [revision, setRevision] = useState(0);
    const [page, setPage] = useState<State>();
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const [feedback, setFeedback] = useState<Feedback>();
    const [failure, setFailure] = useState<string>();
    const key = folder + "/" + revision;
    const current = page?.key === key ? page : undefined;
    const visibleKey = useRef(key);

    useEffect(() => {
        visibleKey.current = key;
        const controller = new AbortController();
        const { signal } = controller;
        api.listNotifications(folder, undefined, signal).then(
            (result) => {
                if (!signal.aborted) setPage({ ...result, key });
            },
            (error) => {
                if (!signal.aborted)
                    setPage({ key, items: [], nextCursor: null, error: messageFor(error) });
            },
        );
        return () => controller.abort();
    }, [folder, key]);

    function refresh() {
        setFailure(undefined);
        setRevision((old) => old + 1);
    }

    async function run(task: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setFailure(undefined);
        try {
            await task();
        } catch (error) {
            if (error instanceof api.NotificationError && error.status === 401) {
                setFeedback(undefined);
                refresh();
            } else {
                setFailure(messageFor(error));
            }
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }

    function change(id: string, action: NotificationAction) {
        return run(async () => {
            await api.changeNotification(id, action);
            if (action === "read" || action === "unread") {
                setPage(
                    (old) =>
                        old && {
                            ...old,
                            items: old.items.map((item) =>
                                item.id === id ? { ...item, isRead: action === "read" } : item,
                            ),
                        },
                );
                return;
            }
            const [message, inverse] = moves[action];
            setFeedback({ message, undo: () => api.changeNotification(id, inverse) });
            setPage((old) =>
                old?.key === key
                    ? { ...old, items: old.items.filter((item) => item.id !== id) }
                    : old,
            );
            // A different tab may have loaded before this move reached MySQL.
            if (current?.items.length === 1 || visibleKey.current !== key) refresh();
        });
    }

    function clearAll() {
        return run(async () => {
            const { batchId } = await api.clearAll();
            setFeedback(
                batchId
                    ? {
                          message: "All notifications cleared.",
                          undo: () => api.undoClearAll(batchId),
                      }
                    : undefined,
            );
            refresh();
        });
    }

    function undo() {
        return run(async () => {
            if (!feedback?.undo) return;
            await feedback.undo();
            setFeedback({ message: "Change undone." });
            refresh();
        });
    }

    function loadMore() {
        const cursor = current?.nextCursor;
        if (!cursor) return;
        return run(async () => {
            const next = await api.listNotifications(folder, cursor);
            setPage((old) =>
                old?.key === key ? { ...next, key, items: [...old.items, ...next.items] } : old,
            );
        });
    }

    return { current, busy, feedback, failure, change, clearAll, undo, refresh, loadMore };
}
