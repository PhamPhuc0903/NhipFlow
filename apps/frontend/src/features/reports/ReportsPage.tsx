import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    BarChartOutlined,
    CalendarOutlined,
    ClockCircleOutlined,
    DownloadOutlined,
    ReloadOutlined,
    TeamOutlined,
    WarningOutlined,
} from "@ant-design/icons";
import { Alert, Button, Card, Empty, Progress, Select, Skeleton, Tag } from "antd";
import {
    filterTicketView,
    summarizeTicketReport,
    ticketReportCsv,
    type Ticket,
} from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { boardStatuses, priorityColors } from "../tickets/TicketStatuses";
import "./Reports.css";

const time = (minutes: number) =>
    (Math.round((minutes / 60) * 10) / 10).toLocaleString(
        dayjs.locale() === "vi" ? "vi-VN" : "en-US",
        { maximumFractionDigits: 1 },
    ) + "h";
const percent = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

export default function ReportsPage() {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const { workspaces } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const space = params.get("space") ?? "all";
    const scope = params.get("scope") === "assigned" ? "assigned" : "all";
    const [tickets, setTickets] = useState<Ticket[] | null>(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const live = useLiveRevision();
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
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [attempt, live]);
    const today = dayjs().format("YYYY-MM-DD");
    const filterParams = new URLSearchParams();
    if (space !== "all") filterParams.set("space", space);
    if (scope === "assigned") filterParams.set("scope", "assigned");
    // If a bookmarked space is no longer available, never broaden the report.
    const visible = filterTicketView(
        (tickets ?? []).filter((t) => space === "all" || t.workspaceId === space),
        filterParams.toString(),
        account?.id ?? "",
        today,
    );
    const summary = summarizeTicketReport(visible, today);
    const busy = tickets === null && !error;
    const updateParam = (key: string, value: string) =>
        setParams(
            (prev) => {
                const q = new URLSearchParams(prev);
                if (value === "all") q.delete(key);
                else q.set(key, value);
                return q;
            },
            { replace: true },
        );
    const target = (filters: Record<string, string>) => {
        const q = new URLSearchParams(filterParams);
        q.set("view", "list");
        Object.entries(filters).forEach(([k, v]) => q.set(k, v));
        return "/tasks?" + q.toString();
    };
    function exportCsv() {
        const blob = new Blob([ticketReportCsv(visible)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "TM-report-" + today + ".csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }
    const metrics = [
        {
            label: tr("Total tickets"),
            value: summary.total,
            icon: <BarChartOutlined />,
            to: target({}),
            className: "",
        },
        {
            label: tr("Not completed"),
            value: summary.active,
            icon: <ClockCircleOutlined />,
            to: target({ status: "active" }),
            className: "",
        },
        {
            label: tr("Overdue"),
            value: summary.overdue,
            icon: <WarningOutlined />,
            to: target({ due: "overdue" }),
            className: "report-danger",
        },
        {
            label: tr("Due in 7 days"),
            value: summary.soon,
            icon: <CalendarOutlined />,
            to: target({ due: "next7" }),
            className: "",
        },
        {
            label: tr("Blocked"),
            value: summary.blocked,
            icon: <WarningOutlined />,
            to: target({ blocked: "yes" }),
            className: "report-warning",
        },
        {
            label: tr("Unassigned"),
            value: summary.unassigned,
            icon: <TeamOutlined />,
            to: target({ status: "active", assignee: "unassigned" }),
            className: "",
        },
    ];
    const spaceOptions = [
        { value: "all", label: tr("All spaces") },
        ...(workspaces ?? []).map((w) => ({ value: w.id, label: w.name })),
    ];
    if (!spaceOptions.some((o) => o.value === space))
        spaceOptions.push({ value: space, label: "Unavailable space" });
    return (
        <section className="tm-feature-page reports-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Reports")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Current delivery, deadlines and team workload")}
                    </p>
                </div>
                <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    onClick={exportCsv}
                    disabled={!tickets || !!error}
                >
                    {tr("Export CSV")}
                </Button>
            </div>
            <div className="reports-filters">
                <Select
                    aria-label={tr("Report space")}
                    value={space}
                    onChange={(v) => updateParam("space", v)}
                    options={spaceOptions}
                />
                <Select
                    aria-label={tr("Report scope")}
                    value={scope}
                    onChange={(v) => updateParam("scope", v)}
                    options={[
                        { value: "all", label: tr("All visible tickets") },
                        { value: "assigned", label: tr("Assigned to me") },
                    ]}
                />
                <Button
                    icon={<ReloadOutlined />}
                    aria-label={tr("Refresh report")}
                    onClick={() => {
                        setError("");
                        setTickets(null);
                        setAttempt((n) => n + 1);
                    }}
                />
            </div>
            <p className="reports-note">
                {tr("Snapshot as of")}{" "}
                {dayjs(today).format(dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY")} · Only
                tickets you can access are included.
            </p>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button
                            size="small"
                            onClick={() => {
                                setError("");
                                setTickets(null);
                                setAttempt((n) => n + 1);
                            }}
                        >
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {busy ? (
                <Skeleton active paragraph={{ rows: 8 }} />
            ) : (
                tickets &&
                !error && (
                    <>
                        <div className="report-metrics">
                            {metrics.map((m) => (
                                <Link
                                    key={m.label}
                                    to={m.to}
                                    className={"report-metric " + m.className}
                                >
                                    <span className="report-icon">{m.icon}</span>
                                    <span>{m.label}</span>
                                    <strong>{m.value}</strong>
                                </Link>
                            ))}
                        </div>
                        <div className="report-panels">
                            <Card
                                title={tr("Delivery status")}
                                extra={
                                    <Tag color="blue">
                                        {percent(summary.completed, summary.total)}
                                        {tr("% complete")}
                                    </Tag>
                                }
                            >
                                <div
                                    className="report-stacked"
                                    aria-label={tr("Status distribution")}
                                >
                                    {boardStatuses.map((s) => {
                                        const n =
                                            summary.statuses.find((x) => x.status === s.value)
                                                ?.count ?? 0;
                                        return (
                                            n > 0 && (
                                                <div
                                                    key={s.value}
                                                    style={{ flex: n, background: s.color }}
                                                    title={s.label + ": " + n}
                                                />
                                            )
                                        );
                                    })}
                                </div>
                                <div className="report-distribution">
                                    {boardStatuses.map((s) => {
                                        const n =
                                            summary.statuses.find((x) => x.status === s.value)
                                                ?.count ?? 0;
                                        return (
                                            <Link
                                                key={s.value}
                                                to={target({ status: s.value })}
                                                className="report-distribution-row"
                                            >
                                                <span
                                                    className="report-dot"
                                                    style={{ background: s.color }}
                                                />
                                                <span>{tr(s.label)}</span>
                                                <strong>{n}</strong>
                                                <small>{percent(n, summary.total)}%</small>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </Card>
                            <Card title={tr("Active work by priority")}>
                                <div className="report-distribution">
                                    {(["urgent", "high", "normal", "low"] as const).map((p) => {
                                        const n =
                                            summary.priorities.find((x) => x.priority === p)
                                                ?.count ?? 0;
                                        return (
                                            <Link
                                                key={p}
                                                className="report-priority-row"
                                                to={target({ priority: p, status: "active" })}
                                            >
                                                <span>{p}</span>
                                                <Progress
                                                    percent={percent(n, summary.active)}
                                                    showInfo={false}
                                                    strokeColor={priorityColors[p]}
                                                />
                                                <strong>{n}</strong>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </Card>
                            <Card title={tr("Effort overview")}>
                                <div className="report-effort">
                                    <div>
                                        <span>{tr("Estimated")}</span>
                                        <strong>{time(summary.estimateMinutes)}</strong>
                                        <small>
                                            {summary.estimatedCount} {tr("of")} {summary.total}{" "}
                                            tickets estimated
                                        </small>
                                    </div>
                                    <div>
                                        <span>{tr("Total logged")}</span>
                                        <strong>{time(summary.actualMinutes)}</strong>
                                        <small>{tr("All visible worklogs")}</small>
                                    </div>
                                </div>
                                <div className="report-effort-compare">
                                    <span>{tr("Logged on estimated tickets")}</span>
                                    <strong>{time(summary.actualOnEstimated)}</strong>
                                </div>
                                {summary.estimateMinutes > 0 ? (
                                    <Progress
                                        percent={Math.min(
                                            100,
                                            percent(
                                                summary.actualOnEstimated,
                                                summary.estimateMinutes,
                                            ),
                                        )}
                                        format={() =>
                                            percent(
                                                summary.actualOnEstimated,
                                                summary.estimateMinutes,
                                            ) + "%"
                                        }
                                        status={
                                            summary.actualOnEstimated > summary.estimateMinutes
                                                ? "exception"
                                                : "normal"
                                        }
                                    />
                                ) : (
                                    <p className="reports-note">
                                        {tr(
                                            "Set ticket estimates to compare planned and actual effort.",
                                        )}
                                    </p>
                                )}
                            </Card>
                        </div>
                        <Card
                            title={tr("Team workload")}
                            extra={
                                <Tag>
                                    {summary.workload.length} {tr("assigned members")}
                                </Tag>
                            }
                        >
                            <p className="reports-note">
                                Active ticket counts and assigned estimates. A ticket with multiple
                                assignees is counted once for each member; estimates are not
                                individual time logs.
                            </p>
                            {summary.workload.length || summary.unassigned ? (
                                <div className="reports-table-wrap">
                                    <table className="reports-table">
                                        <thead>
                                            <tr>
                                                <th>{tr("Assignee")}</th>
                                                <th>{tr("Active tickets")}</th>
                                                <th>{tr("Overdue")}</th>
                                                <th>{tr("Blocked")}</th>
                                                <th>{tr("Assigned estimate")}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {summary.workload.map((m) => (
                                                <tr key={m.id}>
                                                    <td>
                                                        <Link
                                                            to={target({
                                                                assignee: m.id,
                                                                status: "active",
                                                            })}
                                                        >
                                                            {m.name}
                                                        </Link>
                                                    </td>
                                                    <td>{m.active}</td>
                                                    <td
                                                        className={m.overdue ? "report-danger" : ""}
                                                    >
                                                        {m.overdue}
                                                    </td>
                                                    <td>{m.blocked}</td>
                                                    <td>
                                                        {m.estimated
                                                            ? time(m.estimateMinutes)
                                                            : "—"}{" "}
                                                        <small>
                                                            ({m.estimated}/{m.active})
                                                        </small>
                                                    </td>
                                                </tr>
                                            ))}
                                            {summary.unassigned > 0 && (
                                                <tr>
                                                    <td>
                                                        <Link
                                                            to={target({
                                                                assignee: "unassigned",
                                                                status: "active",
                                                            })}
                                                        >
                                                            {tr("Unassigned")}
                                                        </Link>
                                                    </td>
                                                    <td>{summary.unassigned}</td>
                                                    <td>
                                                        {
                                                            visible.filter(
                                                                (t) =>
                                                                    !t.assignees.length &&
                                                                    t.status !== "completed" &&
                                                                    t.endDate &&
                                                                    t.endDate < today,
                                                            ).length
                                                        }
                                                    </td>
                                                    <td>
                                                        {
                                                            visible.filter(
                                                                (t) =>
                                                                    !t.assignees.length &&
                                                                    t.status !== "completed" &&
                                                                    t.blocked,
                                                            ).length
                                                        }
                                                    </td>
                                                    <td>—</td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No active tickets in this view")}
                                />
                            )}
                        </Card>
                        <Card title={tr("Delivery by space")}>
                            {summary.spaces.length ? (
                                <div className="reports-table-wrap">
                                    <table className="reports-table">
                                        <thead>
                                            <tr>
                                                <th>{tr("Space")}</th>
                                                <th>{tr("Completed / total")}</th>
                                                <th>{tr("Progress")}</th>
                                                <th>{tr("Overdue")}</th>
                                                <th>{tr("Blocked")}</th>
                                                <th>{tr("Logged")}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {summary.spaces.map((s) => (
                                                <tr key={s.id}>
                                                    <td>
                                                        <Link to={target({ space: s.id })}>
                                                            {s.name}
                                                        </Link>
                                                    </td>
                                                    <td>
                                                        {s.completed}/{s.total}
                                                    </td>
                                                    <td>
                                                        <Progress
                                                            size="small"
                                                            percent={percent(s.completed, s.total)}
                                                        />
                                                    </td>
                                                    <td
                                                        className={s.overdue ? "report-danger" : ""}
                                                    >
                                                        {s.overdue}
                                                    </td>
                                                    <td>{s.blocked}</td>
                                                    <td>{time(s.loggedMinutes)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No tickets to report")}
                                />
                            )}
                        </Card>
                    </>
                )
            )}
        </section>
    );
}
