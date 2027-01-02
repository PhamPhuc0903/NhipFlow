import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Badge, Button, Card, Empty, Skeleton, Space, Switch, Tag } from "antd";
import { BellOutlined, CheckOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import type { PortalEventKind, PortalInbox as Inbox } from "@ticket/shared";
import { communicationApi } from "./CommunicationApi";
import { portalDate } from "./PortalApi";
import { ticketError } from "../tickets/TicketApi";

const labels: Record<PortalEventKind, string> = {
    received: "Request received",
    reply: "Support team replied",
    reviewed: "Request reviewed",
    approved: "Request approved",
    rejected: "Request rejected",
    progress: "Work started",
    resolved: "Request resolved · rate your support",
    reopened: "Request reopened",
    attachment: "Support team shared a file",
};
export function PortalInboxBadge({ space, tick }: { space: string; tick: number }) {
    const { t: tr } = useLocale();
    const [unread, setUnread] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        const load = () =>
            communicationApi
                .inbox(space, 1, c.signal)
                .then((r) => {
                    if (!c.signal.aborted) setUnread(r.unread);
                })
                .catch(() => {});
        void load();
        const timer = window.setInterval(() => void load(), 15000);
        return () => {
            c.abort();
            clearInterval(timer);
        };
    }, [space, tick]);
    return (
        <Badge count={unread} size="small" offset={[7, -1]}>
            <span className="portal-updates-label">
                <BellOutlined /> {tr("Updates")}
            </span>
        </Badge>
    );
}
export function PortalInbox({
    space,
    open,
    changed,
}: {
    space: string;
    open: (id: string) => void;
    changed: () => void;
}) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<Inbox | null>(null),
        [error, setError] = useState(""),
        [page, setPage] = useState(1),
        [tick, setTick] = useState(0),
        [busy, setBusy] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        const load = () =>
            communicationApi
                .inbox(space, page, c.signal)
                .then((r) => {
                    if (!c.signal.aborted) {
                        setData(r);
                        setError("");
                    }
                })
                .catch((e) => {
                    if (!c.signal.aborted) setError(ticketError(e));
                });
        void load();
        const timer = window.setInterval(() => void load(), 15000);
        return () => {
            c.abort();
            clearInterval(timer);
        };
    }, [space, page, tick]);
    async function run(fn: () => Promise<unknown>, after?: () => void) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await fn();
            changed();
            setTick((n) => n + 1);
            after?.();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Card
            title={tr("Request updates")}
            extra={
                <Button
                    icon={<CheckOutlined />}
                    disabled={busy || !data?.unread}
                    onClick={() => void run(() => communicationApi.read(space, null))}
                >
                    {tr("Mark all read")}
                </Button>
            }
        >
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>}
                />
            )}
            {!data ? (
                <Skeleton active />
            ) : (
                <>
                    <div className="portal-inbox-settings">
                        <div>
                            <strong>{tr("Email updates")}</strong>
                            <p>
                                Receive an email when your requests change. No private ticket
                                details are sent.
                            </p>
                        </div>
                        <Switch
                            aria-label={tr("Email updates")}
                            checked={data.emailEnabled}
                            disabled={busy}
                            onChange={(value) =>
                                void run(() => communicationApi.preference(space, value))
                            }
                        />
                    </div>
                    {data.items.map((e) => (
                        <button
                            type="button"
                            className={
                                "portal-request-row portal-event" +
                                (e.read ? "" : " portal-event-unread")
                            }
                            key={e.id}
                            disabled={busy}
                            onClick={() =>
                                void run(
                                    () => communicationApi.read(space, e.id),
                                    () => open(e.requestId),
                                )
                            }
                        >
                            <div>
                                <strong>{labels[e.kind]}</strong>
                                <span>
                                    {e.title} · {portalDate(e.createdAt)}
                                </span>
                            </div>
                            {!e.read && <Tag color="blue">{tr("New")}</Tag>}
                        </button>
                    ))}
                    {!data.items.length && <Empty description={tr("No request updates yet")} />}
                    <Space>
                        <Button disabled={page === 1 || busy} onClick={() => setPage((n) => n - 1)}>
                            {tr("Previous")}
                        </Button>
                        <span>
                            {tr("Page")} {page}
                        </span>
                        <Button
                            disabled={!data.hasMore || busy}
                            onClick={() => setPage((n) => n + 1)}
                        >
                            {tr("Next")}
                        </Button>
                    </Space>
                </>
            )}
        </Card>
    );
}
