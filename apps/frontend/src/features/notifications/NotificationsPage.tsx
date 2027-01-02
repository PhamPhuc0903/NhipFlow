import { BellOutlined, CheckCircleOutlined } from "@ant-design/icons";
import { EmptyState } from "../../components/EmptyState";
import { Alert, Button, Modal, Spin } from "antd";
import { NOTIFICATION_FOLDERS, type NotificationItem } from "@ticket/shared";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { NotificationRow } from "./NotificationRow";
import { useNotificationFolder } from "./useNotificationFolder";
import { useNotifications } from "./useNotifications";
import "./NotificationsPage.css";

function groupByDay(items: NotificationItem[]) {
    const now = dayjs();
    const groups = new Map<string, NotificationItem[]>();
    for (const item of items) {
        const date = dayjs(item.createdAt);
        const label = date.isSame(now, "day")
            ? "Today"
            : date.isSame(now.subtract(1, "day"), "day")
              ? "Yesterday"
              : date.format("MMMM D, YYYY");
        const group = groups.get(label);
        if (group) group.push(item);
        else groups.set(label, [item]);
    }
    return groups;
}

export default function NotificationsPage() {
    const navigate = useNavigate();
    const { active, select } = useNotificationFolder();
    const { current, busy, feedback, failure, change, clearAll, undo, refresh, loadMore } =
        useNotifications(active);
    const [openedId, setOpenedId] = useState<string>();
    const opened = current?.items.find((item) => item.id === openedId);
    const panel = useRef<HTMLElement>(null);
    const groups = groupByDay(current?.items ?? []);
    const error = current?.error || failure;

    useEffect(() => {
        const timer = window.setInterval(() => {
            if (!document.hidden && !openedId && !busy) refresh();
        }, 30000);
        return () => window.clearInterval(timer);
    }, [openedId, busy, refresh]);
    function tabKeys(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const tabs = NOTIFICATION_FOLDERS;
        const next = {
            ArrowRight: (index + 1) % tabs.length,
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(tabs[next]);
        document.getElementById("notice-tab-" + tabs[next])?.focus();
    }

    function open(item: NotificationItem) {
        setOpenedId(item.id);
        if (!item.isRead) void change(item.id, "read");
    }

    return (
        <div className="notifications-page">
            <div className="tm-page-heading">
                <div>
                    <h1>Notifications</h1>
                    <p className="tm-page-subtitle">
                        Stay up to date with changes to your tickets and pages.
                    </p>
                </div>
            </div>
            <div role="tablist" aria-label="Notification status" className="notice-tabs">
                {NOTIFICATION_FOLDERS.map((tab, i) => (
                    <button
                        key={tab}
                        type="button"
                        role="tab"
                        id={"notice-tab-" + tab}
                        aria-selected={tab === active}
                        aria-controls="notice-panel"
                        tabIndex={tab === active ? 0 : -1}
                        onClick={() => select(tab)}
                        onKeyDown={(event) => tabKeys(event, i)}
                    >
                        {tab}
                    </button>
                ))}
            </div>
            <section
                id="notice-panel"
                className="notice-panel"
                ref={panel}
                tabIndex={0}
                role="tabpanel"
                aria-labelledby={"notice-tab-" + active}
                aria-busy={!current || busy}
            >
                {active === "News" && (
                    <button
                        className="notice-clear"
                        type="button"
                        onClick={clearAll}
                        disabled={busy || !current?.items.length}
                    >
                        <span>Clear All</span>
                    </button>
                )}
                {error && (
                    <Alert
                        showIcon
                        type="warning"
                        title={error}
                        action={
                            <Button size="small" onClick={refresh} disabled={busy}>
                                Retry
                            </Button>
                        }
                    />
                )}
                {!current && (
                    <div className="notice-loading">
                        <Spin aria-label="Loading notifications" />
                    </div>
                )}
                {Array.from(groups, ([label, items]) => (
                    <div key={label} className="notice-group">
                        <h2>{label}</h2>
                        <ul aria-label={label}>
                            {items.map((item) => (
                                <NotificationRow
                                    key={item.id}
                                    item={item}
                                    folder={active}
                                    busy={busy}
                                    onOpen={() => open(item)}
                                    onChange={(action) => {
                                        if (action !== "read" && action !== "unread")
                                            panel.current?.focus({ preventScroll: true });
                                        void change(item.id, action);
                                    }}
                                />
                            ))}
                        </ul>
                    </div>
                ))}
                {current && !error && !current.items.length && (
                    <EmptyState
                        icon={active === "News" ? <CheckCircleOutlined /> : <BellOutlined />}
                        title={
                            active === "News"
                                ? "You’re all caught up"
                                : "No " + active.toLowerCase() + " notifications"
                        }
                        description={
                            active === "News"
                                ? "New notifications about your tickets and workspace will appear here."
                                : active === "Deleted"
                                  ? "Notifications you delete will appear here."
                                  : "Notifications you clear will appear here."
                        }
                    />
                )}
                {current?.nextCursor && (
                    <Button disabled={busy} onClick={loadMore}>
                        Load more
                    </Button>
                )}
            </section>
            <div role="status" className="notice-feedback">
                {feedback?.message}
                {feedback?.undo && (
                    <button type="button" onClick={undo} disabled={busy}>
                        Undo
                    </button>
                )}
            </div>
            <Modal
                open={Boolean(opened)}
                centered
                title={opened?.title}
                onCancel={() => setOpenedId(undefined)}
                footer={[
                    active === "News" && opened && (
                        <Button
                            key="clear"
                            disabled={busy}
                            onClick={() => {
                                void change(opened.id, "clear");
                                setOpenedId(undefined);
                            }}
                        >
                            Clear
                        </Button>
                    ),
                    (opened?.ticketId || opened?.pageId) && (
                        <Button
                            key="open-resource"
                            type="primary"
                            onClick={() =>
                                navigate(
                                    opened.ticketId
                                        ? "/tasks/tickets/" + opened.ticketId
                                        : "/pages/" + opened.pageId,
                                )
                            }
                        >
                            Open {opened.ticketId ? "ticket" : "page"}
                        </Button>
                    ),
                    <Button key="close" onClick={() => setOpenedId(undefined)}>
                        Close
                    </Button>,
                ]}
            >
                <p className="notice-details">{opened?.message}</p>
                {opened && (
                    <time dateTime={opened.createdAt}>
                        {dayjs(opened.createdAt).format("MMMM D, YYYY · h:mm A")}
                    </time>
                )}
            </Modal>
        </div>
    );
}
