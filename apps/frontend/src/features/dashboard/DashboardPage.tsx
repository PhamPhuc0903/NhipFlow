import { useLiveRevision } from "../realtime/LiveStore";
import { Alert, Button, Card, Empty, Progress, Skeleton, Tag } from "antd";
import {
    ArrowRightOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    FolderOutlined,
    UnorderedListOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import type { Ticket } from "@ticket/shared";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { boardStatuses } from "../tickets/TicketStatuses";
import "./Dashboard.css";

export default function DashboardPage() {
    const { account } = useAuth();
    const { workspaces } = useWorkspaces();
    const [tickets, setTickets] = useState<Ticket[] | null>(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const live = useLiveRevision();
    useEffect(() => {
        const c = new AbortController();
        ticketApi
            .list(undefined, c.signal)
            .then((rows) => {
                if (!c.signal.aborted) setTickets(rows);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [attempt, live]);
    const rows = tickets ?? [];
    const today = dayjs().format("YYYY-MM-DD");
    const mine = rows.filter((t) => t.assignees.includes(account?.id ?? ""));
    const complete = rows.filter((t) => t.status === "completed");
    const active = rows.filter((t) => t.status !== "completed");
    const overdue = active.filter((t) => t.endDate && t.endDate < today);
    const upcoming = active
        .filter((t) => t.endDate)
        .sort((a, b) => a.endDate!.localeCompare(b.endDate!))
        .slice(0, 6);
    const myOpen = mine
        .filter((t) => t.status !== "completed")
        .sort((a, b) => (a.endDate ?? "9999").localeCompare(b.endDate ?? "9999"))
        .slice(0, 6);
    const metric = [
        {
            label: "Total tickets",
            value: rows.length,
            icon: <UnorderedListOutlined />,
            color: "blue",
        },
        {
            label: "In progress",
            value: rows.filter((t) => t.status === "in progress").length,
            icon: <ClockCircleOutlined />,
            color: "purple",
        },
        {
            label: "Completed",
            value: complete.length,
            icon: <CheckCircleOutlined />,
            color: "green",
        },
        { label: "Overdue", value: overdue.length, icon: <CalendarOutlined />, color: "red" },
    ];
    function ticketRows(list: Ticket[], empty: string) {
        return list.length ? (
            <div className="dashboard-ticket-list">
                {list.map((t) => (
                    <Link className="dashboard-ticket" key={t.id} to={"/tasks/tickets/" + t.id}>
                        <span className="dashboard-ticket-text">
                            <strong>{t.title}</strong>
                            <small>
                                {t.workspaceName} ·{" "}
                                {boardStatuses.find((s) => s.value === t.status)?.label}
                            </small>
                        </span>
                        <span className="dashboard-ticket-right">
                            <Tag
                                color={
                                    t.priority === "urgent"
                                        ? "red"
                                        : t.priority === "high"
                                          ? "orange"
                                          : t.priority === "normal"
                                            ? "blue"
                                            : "default"
                                }
                            >
                                {t.priority}
                            </Tag>
                            {t.endDate && (
                                <small className={t.endDate < today ? "dashboard-overdue" : ""}>
                                    {dayjs(t.endDate).format("MMM D")}
                                </small>
                            )}
                        </span>
                    </Link>
                ))}
            </div>
        ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />
        );
    }
    return (
        <section className="tm-feature-page dashboard">
            <div className="tm-page-heading">
                <div>
                    <h1>Overview</h1>
                    <p className="tm-page-subtitle">
                        Welcome back, {account?.fullName ?? "there"}. Here’s what’s happening in
                        your workspace.
                    </p>
                </div>
                <Link to="/tasks">
                    <Button type="primary" icon={<ArrowRightOutlined />} iconPosition="end">
                        Open tasks
                    </Button>
                </Link>
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button
                            onClick={() => {
                                setError("");
                                setAttempt((a) => a + 1);
                            }}
                        >
                            Retry
                        </Button>
                    }
                />
            )}
            {!tickets ? (
                !error && <Skeleton active />
            ) : (
                <>
                    <div className="dashboard-metrics">
                        {metric.map((m) => (
                            <Card key={m.label} className="dashboard-metric">
                                <div className={"dashboard-metric-icon " + m.color}>{m.icon}</div>
                                <div>
                                    <small>{m.label}</small>
                                    <strong>{m.value}</strong>
                                </div>
                            </Card>
                        ))}
                    </div>
                    <div className="dashboard-grid">
                        <Card
                            title="Ticket progress"
                            extra={
                                <Link to="/tasks">
                                    View board <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            <div className="dashboard-completion">
                                <Progress
                                    type="circle"
                                    percent={
                                        rows.length
                                            ? Math.round((complete.length / rows.length) * 100)
                                            : 0
                                    }
                                    size={102}
                                    strokeColor="#259866"
                                />
                                <div>
                                    <strong>
                                        {complete.length} of {rows.length}
                                    </strong>
                                    <p>tickets completed</p>
                                </div>
                            </div>
                            {boardStatuses.map((s) => {
                                const count = rows.filter((t) => t.status === s.value).length;
                                return (
                                    <div key={s.value} className="dashboard-progress-row">
                                        <span>
                                            <i style={{ background: s.color }} />
                                            {s.label}
                                        </span>
                                        <Progress
                                            percent={rows.length ? (count / rows.length) * 100 : 0}
                                            showInfo={false}
                                            strokeColor={s.color}
                                            size="small"
                                        />
                                        <strong>{count}</strong>
                                    </div>
                                );
                            })}
                        </Card>
                        <Card
                            title="Upcoming deadlines"
                            extra={
                                <Link to="/schedule">
                                    Calendar <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {ticketRows(upcoming, "No upcoming deadlines")}
                        </Card>
                        <Card
                            title="Assigned to me"
                            extra={
                                <Link to="/tasks">
                                    All tasks <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {ticketRows(myOpen, "No active tickets assigned to you")}
                        </Card>
                        <Card
                            title="Your spaces"
                            extra={
                                <Link to="/spaces">
                                    Manage <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {workspaces?.length ? (
                                workspaces.map((s) => (
                                    <Link
                                        className="dashboard-ticket"
                                        key={s.id}
                                        to={"/spaces/" + s.id}
                                    >
                                        <FolderOutlined />
                                        <span className="dashboard-ticket-text">
                                            <strong>{s.name}</strong>
                                            <small>{s.role}</small>
                                        </span>
                                        <span>
                                            {rows.filter((t) => t.workspaceId === s.id).length}{" "}
                                            tickets
                                        </span>
                                        <ArrowRightOutlined />
                                    </Link>
                                ))
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description="No spaces yet"
                                >
                                    <Link to="/spaces">
                                        <Button>Create a space</Button>
                                    </Link>
                                </Empty>
                            )}
                        </Card>
                    </div>
                </>
            )}
        </section>
    );
}
