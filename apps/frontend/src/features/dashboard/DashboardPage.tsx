import { displayStage, displayPriority } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import { Alert, Button, Card, Empty, Progress, Select, Skeleton, Space, Tag } from "antd";
import {
    ArrowRightOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    FolderOutlined,
    UnorderedListOutlined,
    SettingOutlined,
    RocketOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import {
    defaultDashboardLayout,
    dueSoon,
    PRIORITIES,
    type DashboardLayout,
    type DashboardWidget,
    type Ticket,
} from "@ticket/shared";
import { DashboardLayoutEditor } from "./DashboardLayoutEditor";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { request, ticketApi, ticketError } from "../tickets/TicketApi";
import { boardStatuses, priorityColors, getPriorityAppearance } from "../tickets/TicketStatuses";
import { GettingStarted } from "./GettingStarted";
import {
    parseSetupPreference,
    setupStorageKey,
    showSetupGuide,
    type SetupPreference,
} from "./Onboarding";
import { deadlineState, taskViewPath } from "../tasks/WorkspaceView";
import "./Dashboard.css";

export default function DashboardPage() {
    const { account } = useAuth();
    return <DashboardContent key={account?.id ?? "guest"} />;
}

function DashboardContent() {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const { workspaces, error: spacesError } = useWorkspaces();
    const [setupPreference, setSetupPreference] = useState<SetupPreference>(() => {
        try {
            return account
                ? parseSetupPreference(localStorage.getItem(setupStorageKey(account.id)))
                : "auto";
        } catch {
            return "auto";
        }
    });
    function updateSetupPreference(preference: SetupPreference) {
        setSetupPreference(preference);
        try {
            if (account) localStorage.setItem(setupStorageKey(account.id), preference);
        } catch {
            // The guide still works if browser storage is unavailable.
        }
    }
    const [tickets, setTickets] = useState<Ticket[] | null>(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const live = useLiveRevision();
    const [spaceFilter, setSpaceFilter] = useState("all");
    const selectedSpace = workspaces?.some((space) => space.id === spaceFilter)
        ? spaceFilter
        : "all";
    const [layout, setLayout] = useState<DashboardLayout | null>(null);
    const [layoutError, setLayoutError] = useState("");
    const [layoutAttempt, setLayoutAttempt] = useState(0);
    const [editing, setEditing] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        request<{ data: DashboardLayout }>(
            "/experience/dashboard",
            "GET",
            undefined,
            controller.signal,
        )
            .then(({ data }) => {
                if (!controller.signal.aborted) {
                    setLayout(data);
                    setLayoutError("");
                }
            })
            .catch((e) => {
                if (!controller.signal.aborted) setLayoutError(ticketError(e));
            });
        return () => controller.abort();
    }, [layoutAttempt]);
    const configured = layout ?? defaultDashboardLayout();
    const selectedSpaces = workspaces?.filter(
        (space) => selectedSpace === "all" || space.id === selectedSpace,
    );
    const taskPath = (filters: Record<string, string> = {}) => taskViewPath(selectedSpace, filters);

    useEffect(() => {
        const c = new AbortController();
        ticketApi
            .list(undefined, c.signal)
            .then((rows) => {
                if (!c.signal.aborted) {
                    setTickets(rows);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setError(ticketError(e));
                    setTickets(null);
                }
            });
        return () => c.abort();
    }, [attempt, live]);
    const setupReady = !!account && !!workspaces && !!tickets && !error && !spacesError;
    const guideVisible = showSetupGuide(setupPreference, setupReady, tickets?.length ?? 0);
    const rows = (tickets ?? []).filter(
        (ticket) => selectedSpace === "all" || ticket.workspaceId === selectedSpace,
    );
    const today = dayjs().format("YYYY-MM-DD");
    const mine = rows.filter((t) => t.assignees.includes(account?.id ?? ""));
    const complete = rows.filter((t) => t.status === "completed");
    const active = rows.filter((t) => t.status !== "completed");
    const overdue = active.filter((t) => t.endDate && t.endDate < today);
    const upcoming = active
        .filter((t) => dueSoon(t, today))
        .sort((a, b) => a.endDate!.localeCompare(b.endDate!))
        .slice(0, 6);
    const myOpen = mine
        .filter((t) => t.status !== "completed")
        .sort((a, b) => (a.endDate ?? "9999").localeCompare(b.endDate ?? "9999"))
        .slice(0, 6);
    const metric = [
        {
            label: tr("Total tickets"),
            value: rows.length,
            icon: <UnorderedListOutlined />,
            color: "blue",
            path: taskPath({ view: "list" }),
        },
        {
            label: tr("In progress"),
            value: rows.filter((t) => t.status === "in progress").length,
            icon: <ClockCircleOutlined />,
            color: "info",
            path: taskPath({ status: "in progress", view: "list" }),
        },
        {
            label: tr("Completed"),
            value: complete.length,
            icon: <CheckCircleOutlined />,
            color: "green",
            path: taskPath({ status: "completed", view: "list" }),
        },
        {
            label: tr("Overdue"),
            value: overdue.length,
            icon: <CalendarOutlined />,
            color: "red",
            path: taskPath({ due: "overdue", view: "list" }),
        },
    ];
    function ticketRows(list: Ticket[], empty: string) {
        return list.length ? (
            <div className="dashboard-ticket-list">
                {list.map((t) => (
                    <Link className="dashboard-ticket" key={t.id} to={"/tasks/tickets/" + t.id}>
                        <span className="dashboard-ticket-text">
                            <strong>{t.title}</strong>
                            <small>
                                {t.workspaceName} · {displayStage(t.workflowStage, tr, t.status)}
                            </small>
                        </span>
                        <span className="dashboard-ticket-right">
                            <Tag style={getPriorityAppearance(t.priority)}>{t.priority}</Tag>
                            {t.endDate && (
                                <small
                                    className={
                                        deadlineState(t, today) === "overdue"
                                            ? "dashboard-overdue"
                                            : deadlineState(t, today) === "today"
                                              ? "dashboard-due-today"
                                              : ""
                                    }
                                >
                                    {deadlineState(t, today) === "overdue"
                                        ? tr("Overdue ·")
                                        : deadlineState(t, today) === "today"
                                          ? tr("Today ·")
                                          : ""}
                                    {dayjs(t.endDate).format(
                                        dayjs.locale() === "vi" ? "D MMM" : "MMM D",
                                    )}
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
    function renderWidget(widget: DashboardWidget) {
        switch (widget) {
            case "progress":
                return (
                    <div key={widget} className="dashboard-widget">
                        <Card
                            title={tr("Ticket progress")}
                            extra={
                                <Link to={taskPath()}>
                                    {tr("View board")} <ArrowRightOutlined />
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
                                    strokeColor="var(--tm-success)"
                                />
                                <div>
                                    <strong>
                                        {complete.length} {tr("of")} {rows.length}
                                    </strong>
                                    <p>{tr("tickets completed")}</p>
                                </div>
                            </div>
                            {boardStatuses.map((s) => {
                                const count = rows.filter((t) => t.status === s.value).length;
                                return (
                                    <Link
                                        key={s.value}
                                        className="dashboard-progress-row dashboard-progress-link"
                                        to={taskPath({ status: s.value, view: "list" })}
                                        aria-label={`${tr(s.label)}: ${count} ${count === 1 ? "ticket" : "tickets"}`}
                                    >
                                        <span>
                                            <i style={{ background: s.color }} />
                                            {tr(s.label)}
                                        </span>
                                        <Progress
                                            percent={rows.length ? (count / rows.length) * 100 : 0}
                                            showInfo={false}
                                            strokeColor={s.color}
                                            size="small"
                                        />
                                        <strong>{count}</strong>
                                    </Link>
                                );
                            })}
                        </Card>
                    </div>
                );
            case "upcoming":
                return (
                    <div key={widget} className="dashboard-widget">
                        <Card
                            title={tr("Due in the next 7 days")}
                            extra={
                                <Link to={taskPath({ due: "next7", sort: "due", view: "list" })}>
                                    {tr("View deadlines")} <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {ticketRows(upcoming, "No deadlines in the next 7 days")}
                        </Card>
                    </div>
                );
            case "assigned":
                return (
                    <div key={widget} className="dashboard-widget">
                        <Card
                            title={tr("Assigned to me")}
                            extra={
                                <Link
                                    to={taskPath({
                                        scope: "assigned",
                                        status: "active",
                                        view: "list",
                                    })}
                                >
                                    {tr("All tasks")} <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {ticketRows(myOpen, "No active tickets assigned to you")}
                        </Card>
                    </div>
                );
            case "spaces":
                return (
                    <div key={widget} className="dashboard-widget">
                        <Card
                            title={tr("Your spaces")}
                            extra={
                                <Link to="/spaces">
                                    {tr("Manage")} <ArrowRightOutlined />
                                </Link>
                            }
                        >
                            {selectedSpaces?.length ? (
                                selectedSpaces.map((s) => (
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
                                            {tr("tickets")}
                                        </span>
                                        <ArrowRightOutlined />
                                    </Link>
                                ))
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No spaces yet")}
                                >
                                    <Link to="/spaces">
                                        <Button>{tr("Create a space")}</Button>
                                    </Link>
                                </Empty>
                            )}
                        </Card>
                    </div>
                );

            case "priority":
                return (
                    <Card key={widget} title={tr("Priority breakdown")}>
                        {[...PRIORITIES].reverse().map((priority) => {
                            const count = active.filter((t) => t.priority === priority).length;
                            const color = priorityColors[priority];
                            return (
                                <Link
                                    key={displayPriority(priority, tr)}
                                    className="dashboard-progress-row dashboard-priority"
                                    to={taskPath({ priority, status: "active", view: "list" })}
                                >
                                    <span>
                                        <i style={{ background: color }} />
                                        {displayPriority(priority, tr)}
                                    </span>
                                    <Progress
                                        percent={active.length ? (count / active.length) * 100 : 0}
                                        showInfo={false}
                                        strokeColor={color}
                                        size="small"
                                    />
                                    <strong>{count}</strong>
                                </Link>
                            );
                        })}
                        <p className="dashboard-editor-note">
                            {active.length} {tr("active tickets")}
                        </p>
                    </Card>
                );
            case "overdue":
                return (
                    <Card
                        key={widget}
                        title={tr("Overdue tickets")}
                        extra={
                            <Link to={taskPath({ due: "overdue", view: "list", sort: "due" })}>
                                {tr("View all")} <ArrowRightOutlined />
                            </Link>
                        }
                    >
                        {ticketRows(
                            [...overdue]
                                .sort((a, b) => a.endDate!.localeCompare(b.endDate!))
                                .slice(0, 6),
                            "No overdue tickets",
                        )}
                    </Card>
                );
            case "planning":
                return (
                    <Card
                        key={widget}
                        title={tr("Planning health")}
                        extra={
                            <Link
                                to={
                                    selectedSpace === "all"
                                        ? "/workload"
                                        : "/workload?space=" + selectedSpace
                                }
                            >
                                {tr("Workload")} <ArrowRightOutlined />
                            </Link>
                        }
                    >
                        {[
                            [
                                "Unassigned",
                                active.filter((t) => !t.assignees.length).length,
                                taskPath({
                                    status: "active",
                                    assignee: "unassigned",
                                    view: "list",
                                }),
                            ],
                            [
                                "Missing due date",
                                active.filter((t) => !t.endDate).length,
                                taskPath({ due: "none", view: "list" }),
                            ],
                            [
                                "Missing estimate",
                                active.filter((t) => t.estimate == null).length,
                                selectedSpace === "all"
                                    ? "/workload"
                                    : "/workload?space=" + selectedSpace,
                            ],
                            [
                                "Blocked",
                                active.filter((t) => t.blocked).length,
                                taskPath({ blocked: "yes", view: "list" }),
                            ],
                        ].map(([name, count, path]) => (
                            <Link key={name} to={String(path)} className="dashboard-planning-row">
                                <span>{name}</span>
                                <strong>{count}</strong>
                                <ArrowRightOutlined />
                            </Link>
                        ))}
                    </Card>
                );
        }
    }
    return (
        <section className="tm-feature-page dashboard">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Overview")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Welcome back,")} {account?.fullName ?? tr("there")}
                        {tr(". Here’s what’s happening in your workspace.")}
                    </p>
                </div>
                <Space wrap className="dashboard-controls">
                    {setupReady && !guideVisible && (
                        <Button
                            icon={<RocketOutlined />}
                            onClick={() => updateSetupPreference("open")}
                        >
                            {tr("Setup guide")}
                        </Button>
                    )}
                    <Select
                        aria-label={tr("Dashboard space")}
                        value={selectedSpace}
                        onChange={setSpaceFilter}
                        options={[
                            { value: "all", label: tr("All spaces") },
                            ...(workspaces ?? []).map((space) => ({
                                value: space.id,
                                label: space.name,
                            })),
                        ]}
                        className="dashboard-space-select"
                    />
                    <Button
                        icon={<SettingOutlined />}
                        disabled={!layout}
                        onClick={() => setEditing(true)}
                    >
                        {tr("Customize")}
                    </Button>
                    <Link to={taskPath()}>
                        <Button type="primary" icon={<ArrowRightOutlined />} iconPosition="end">
                            {tr("Open tasks")}
                        </Button>
                    </Link>
                </Space>
            </div>
            {layoutError && (
                <Alert
                    type="warning"
                    title={"Could not load your saved layout: " + layoutError}
                    action={
                        <Button onClick={() => setLayoutAttempt((n) => n + 1)}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {editing && layout && (
                <DashboardLayoutEditor
                    layout={layout}
                    onClose={() => setEditing(false)}
                    onSave={setLayout}
                />
            )}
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
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {guideVisible && workspaces && tickets && account && (
                <GettingStarted
                    spaces={workspaces}
                    ticketCount={tickets.length}
                    accountId={account.id}
                    onKeepOpen={() => updateSetupPreference("open")}
                    onDismiss={() => updateSetupPreference("dismissed")}
                    onTicketCreated={() => setAttempt((n) => n + 1)}
                />
            )}
            {!tickets ? (
                !error && <Skeleton active />
            ) : (
                <>
                    <div className="dashboard-metrics">
                        {metric.map((m) => (
                            <Link
                                key={m.label}
                                to={m.path}
                                className="dashboard-metric-link"
                                aria-label={`${m.label}: ${m.value} ${m.value === 1 ? "ticket" : "tickets"}`}
                            >
                                <Card className="dashboard-metric">
                                    <div className={"dashboard-metric-icon " + m.color}>
                                        {m.icon}
                                    </div>
                                    <div className="dashboard-metric-copy">
                                        <small>{m.label}</small>
                                        <strong>{m.value}</strong>
                                    </div>
                                    <ArrowRightOutlined
                                        className="dashboard-metric-arrow"
                                        aria-hidden="true"
                                    />
                                </Card>
                            </Link>
                        ))}
                    </div>
                    <div className="dashboard-grid">
                        {configured.order
                            .filter((id) => !configured.hidden.includes(id))
                            .map(renderWidget)}
                    </div>
                </>
            )}
        </section>
    );
}
