import { displayStage, displayPriority } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Badge,
    Button,
    Card,
    Empty,
    Select,
    Space,
    Spin,
    Table,
    Tabs,
    Typography,
} from "antd";
import {
    ArrowRightOutlined,
    BellOutlined,
    ClockCircleOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import type { NotificationItem, Ticket } from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { priorities, getStatusColor } from "../tickets/TicketStatuses";
import {
    changeNotification,
    listNotifications,
    unreadCount,
} from "../notifications/NotificationApi";
import { clockText, useElapsed, useTimer } from "./TimerContext";
import "./Personal.css";

function InboxPreview() {
    const { t: tr } = useLocale();
    const [notices, setNotices] = useState<NotificationItem[]>();
    const [count, setCount] = useState(0);
    const [error, setError] = useState("");
    const [revision, setRevision] = useState(0);
    const live = useLiveRevision();
    const navigate = useNavigate();
    useEffect(() => {
        const change = () => setRevision((n) => n + 1);
        window.addEventListener("tm-notifications-changed", change);
        const timer = window.setInterval(() => {
            if (!document.hidden) change();
        }, 30000);
        return () => {
            window.removeEventListener("tm-notifications-changed", change);
            window.clearInterval(timer);
        };
    }, []);
    useEffect(() => {
        const c = new AbortController();
        Promise.all([listNotifications("News", undefined, c.signal), unreadCount(c.signal)])
            .then(([data, total]) => {
                if (!c.signal.aborted) {
                    setNotices(data.items.filter((n) => !n.isRead).slice(0, 5));
                    setCount(total);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setNotices(undefined);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [live, revision]);
    async function open(n: NotificationItem) {
        try {
            await changeNotification(n.id, "read");
            navigate(
                n.ticketId
                    ? "/tasks/tickets/" + n.ticketId
                    : n.pageId
                      ? "/pages/" + n.pageId
                      : "/notifications",
            );
        } catch (e) {
            setError(ticketError(e));
        }
    }
    return (
        <Card
            title={
                <Space>
                    <BellOutlined /> {tr("Inbox")} <Badge count={count} />
                </Space>
            }
            extra={
                <Link to="/notifications">
                    {tr("View all")} <ArrowRightOutlined />
                </Link>
            }
        >
            {error ? (
                <Alert type="error" showIcon title={error} />
            ) : !notices ? (
                <Spin />
            ) : !notices.length ? (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                        count
                            ? tr("Open Inbox to see older unread alerts")
                            : tr("You're all caught up")
                    }
                />
            ) : (
                <div className="personal-inbox">
                    {notices.map((n) => (
                        <button
                            type="button"
                            className="personal-inbox-item"
                            key={n.id}
                            onClick={() => void open(n)}
                        >
                            <span className="personal-unread-dot" />
                            <span>
                                <strong>{n.title}</strong>
                                <small>{n.message}</small>
                                <time>{dayjs(n.createdAt).format("MMM D, HH:mm")}</time>
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </Card>
    );
}
function TimerSummary() {
    const { t: tr } = useLocale();
    const ctx = useTimer();
    const ms = useElapsed(ctx.timer, ctx.received);
    return (
        <Card
            title={
                <Space>
                    <ClockCircleOutlined /> {tr("Time tracker")}
                </Space>
            }
            extra={
                <Button size="small" onClick={() => ctx.setOpen(true)}>
                    {tr("Open")}
                </Button>
            }
        >
            {ctx.timer ? (
                <>
                    <div className="personal-summary-clock">{clockText(ms)}</div>
                    <Typography.Text type="secondary">
                        {ctx.timer.ticketTitle ?? tr("Ticket unavailable")}
                    </Typography.Text>
                </>
            ) : (
                <Typography.Text type="secondary">
                    {tr("No active timer. Start one on a ticket to log your work.")}
                </Typography.Text>
            )}
        </Card>
    );
}
type Filter = "active" | "overdue" | "today" | "upcoming" | "undated" | "completed";
const filterOptions = [
    { value: "active", label: "All active" },
    { value: "overdue", label: "Overdue" },
    { value: "today", label: "Due today" },
    { value: "upcoming", label: "Upcoming" },
    { value: "undated", label: "No due date" },
    { value: "completed", label: "Completed" },
];
export default function MyWorkPage() {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const [tickets, setTickets] = useState<Ticket[]>();
    const [error, setError] = useState("");
    const [tab, setTab] = useState("assigned");
    const [filter, setFilter] = useState<Filter>("active");
    const [reload, setReload] = useState(0);
    const live = useLiveRevision();
    const timer = useTimer();
    useEffect(() => {
        const c = new AbortController();
        ticketApi
            .list(undefined, c.signal)
            .then((data) => {
                if (!c.signal.aborted) {
                    setTickets(data);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setTickets(undefined);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [live, reload]);
    const assigned = (tickets ?? []).filter((t) => t.assignees.includes(account?.id ?? ""));
    const following = (tickets ?? []).filter((t) => t.following === true);
    const source = tab === "assigned" ? assigned : following;
    const today = dayjs().format("YYYY-MM-DD");
    const active = source.filter((t) => t.status !== "completed");
    const overdue = active.filter((t) => t.endDate && t.endDate < today);
    const dueToday = active.filter((t) => t.endDate === today);
    const rows = (
        filter === "completed"
            ? source.filter((t) => t.status === "completed")
            : filter === "overdue"
              ? overdue
              : filter === "today"
                ? dueToday
                : filter === "upcoming"
                  ? active.filter((t) => t.endDate && t.endDate > today)
                  : filter === "undated"
                    ? active.filter((t) => !t.endDate)
                    : active
    )
        .slice()
        .sort(
            (a, b) =>
                (a.endDate ?? "9999").localeCompare(b.endDate ?? "9999") ||
                priorities.findIndex((p) => p.value === b.priority) -
                    priorities.findIndex((p) => p.value === a.priority) ||
                a.title.localeCompare(b.title),
        );
    return (
        <section className="personal-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("My Work")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Your assigned work, followed tickets and latest alerts.")}
                    </p>
                </div>
                <Button icon={<ReloadOutlined />} onClick={() => setReload((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
            </div>
            <div className="personal-metrics">
                <button
                    type="button"
                    onClick={() => setFilter("active")}
                    className="personal-metric"
                >
                    <span>{tr("Active")}</span>
                    <strong>{active.length}</strong>
                </button>
                <button
                    type="button"
                    onClick={() => setFilter("overdue")}
                    className="personal-metric"
                >
                    <span>{tr("Overdue")}</span>
                    <strong className="personal-overdue">{overdue.length}</strong>
                </button>
                <button
                    type="button"
                    onClick={() => setFilter("today")}
                    className="personal-metric"
                >
                    <span>{tr("Due today")}</span>
                    <strong>{dueToday.length}</strong>
                </button>
            </div>
            <div className="personal-work-grid">
                <Card className="personal-work-list">
                    <div className="personal-work-toolbar">
                        <Tabs
                            activeKey={tab}
                            onChange={setTab}
                            items={[
                                {
                                    key: "assigned",
                                    label: "Assigned to me (" + assigned.length + ")",
                                },
                                { key: "following", label: "Following (" + following.length + ")" },
                            ]}
                        />
                        <Select
                            value={filter}
                            options={filterOptions}
                            onChange={setFilter}
                            aria-label={tr("Filter my work")}
                            style={{ minWidth: 135 }}
                        />
                    </div>
                    {error && <Alert type="error" showIcon title={error} />}
                    {timer.error && <Alert type="error" showIcon title={timer.error} />}
                    <Table<Ticket>
                        dataSource={rows}
                        rowKey="id"
                        loading={!tickets && !error}
                        size="middle"
                        pagination={{ pageSize: 12, hideOnSinglePage: true }}
                        scroll={{ x: 600 }}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No matching tickets")}
                                />
                            ),
                        }}
                        columns={[
                            {
                                title: tr("Ticket"),
                                key: "title",
                                render: (_, t) => (
                                    <div className="personal-ticket-title">
                                        <Link to={"/tasks/tickets/" + t.id}>{t.title}</Link>
                                        <small>{t.workspaceName}</small>
                                    </div>
                                ),
                            },
                            {
                                title: tr("Status"),
                                key: "status",
                                width: 105,
                                render: (_, t) => (
                                    <span className="personal-status">
                                        <i
                                            style={{
                                                background: getStatusColor(
                                                    t.status,
                                                    t.workflowStage,
                                                ),
                                            }}
                                        />
                                        {displayStage(t.workflowStage, tr, t.status)}
                                    </span>
                                ),
                            },
                            {
                                title: tr("Priority"),
                                key: "priority",
                                width: 90,
                                render: (_, t) => <span>{displayPriority(t.priority, tr)}</span>,
                            },
                            {
                                title: tr("Due"),
                                key: "due",
                                width: 86,
                                render: (_, t) => (
                                    <span
                                        className={
                                            t.endDate &&
                                            t.endDate < today &&
                                            t.status !== "completed"
                                                ? "personal-overdue"
                                                : ""
                                        }
                                    >
                                        {t.endDate
                                            ? dayjs(t.endDate).format(
                                                  dayjs.locale() === "vi" ? "D MMM" : "MMM D",
                                              )
                                            : "—"}
                                    </span>
                                ),
                            },
                            {
                                title: "",
                                key: "timer",
                                width: 48,
                                render: (_, t) =>
                                    t.canMove && (
                                        <Button
                                            title={tr("Start timer")}
                                            aria-label={"Track time on " + t.title}
                                            icon={<ClockCircleOutlined />}
                                            type="text"
                                            disabled={
                                                !timer.loaded ||
                                                timer.busy ||
                                                (!!timer.timer && timer.timer.ticketId !== t.id)
                                            }
                                            onClick={async () => {
                                                if (timer.timer || (await timer.start(t.id)))
                                                    timer.setOpen(true);
                                            }}
                                        />
                                    ),
                            },
                        ]}
                    />
                </Card>
                <aside className="personal-work-aside">
                    <TimerSummary />
                    <InboxPreview />
                </aside>
            </div>
        </section>
    );
}
