import { ClockCircleOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Empty, Spin } from "antd";
import type { TicketHistoryEntry } from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { useLiveRevision } from "../realtime/LiveStore";
import { request, ticketError } from "./TicketApi";
import "../attachments/Attachments.css";
import "./TicketHistory.css";
type Page = { entries: TicketHistoryEntry[]; next: string | null };
function load(id: string, before?: string, signal?: AbortSignal) {
    return request<{ data: Page }>(
        "/history/" + id + (before ? "?before=" + encodeURIComponent(before) : ""),
        "GET",
        undefined,
        signal,
    ).then((r) => r.data);
}
export function TicketHistoryPanel({ ticketId }: { ticketId: string }) {
    const [open, setOpen] = useState(false),
        [page, setPage] = useState<Page | null>(null),
        [error, setError] = useState(""),
        [busy, setBusy] = useState(false),
        [revision, setRevision] = useState(0);
    const live = useLiveRevision();
    useEffect(() => {
        if (!open) return;
        const c = new AbortController();
        load(ticketId, undefined, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setPage(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [ticketId, open, revision, live]);
    async function more() {
        if (!page?.next || busy) return;
        setBusy(true);
        try {
            const r = await load(ticketId, page.next);
            setPage((current) =>
                current === page
                    ? { entries: [...page.entries, ...r.entries], next: r.next }
                    : current,
            );
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="ticket-extra-panel" aria-label="Ticket history">
            <div className="extra-panel-heading">
                <h2>
                    <ClockCircleOutlined /> History
                </h2>
                <div>
                    <Button type="text" size="small" onClick={() => setOpen((v) => !v)}>
                        {open ? "Hide history" : "Show history"}
                    </Button>
                    {open && (
                        <Button
                            aria-label="Refresh history"
                            type="text"
                            size="small"
                            icon={<ReloadOutlined />}
                            onClick={() => setRevision((n) => n + 1)}
                        />
                    )}
                </div>
            </div>
            {open && (
                <>
                    {error && <Alert type="error" showIcon title={error} />}
                    {!page && !error ? (
                        <Spin />
                    ) : page?.entries.length ? (
                        <div className="ticket-history-list">
                            {page.entries.map((e) => (
                                <div className="ticket-history-row" key={e.id}>
                                    <span className="ticket-history-dot" />
                                    <div>
                                        <strong>{e.action}</strong>
                                        <small>
                                            {e.actor} ·{" "}
                                            {dayjs(e.createdAt).format("MMM D, YYYY h:mm A")}
                                        </small>
                                        {e.fields.map((f) => (
                                            <div className="ticket-history-field" key={f.name}>
                                                {f.name}
                                                {f.from !== undefined
                                                    ? " · " + f.from + " → " + f.to
                                                    : " changed"}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="No recorded activity"
                        />
                    )}
                    {page?.next && (
                        <Button size="small" loading={busy} onClick={() => void more()}>
                            Load older activity
                        </Button>
                    )}
                </>
            )}
        </section>
    );
}
