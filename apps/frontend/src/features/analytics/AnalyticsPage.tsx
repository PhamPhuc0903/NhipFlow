import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Card, Empty, Select, Spin, Table, Tag, Tooltip } from "antd";
import { ReloadOutlined, LineChartOutlined } from "@ant-design/icons";
import {
    calendarIndex,
    calendarDay,
    type AgilePlan,
    type SprintAnalytics,
    type SprintDay,
} from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { agileApi } from "../agile/AgileApi";
import { useLiveRevision } from "../realtime/LiveStore";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { request, ticketError } from "../tickets/TicketApi";
import { boardStatuses } from "../tickets/TicketStatuses";
import "./Analytics.css";

const date = (value: string) => dayjs(value).format(dayjs.locale() === "vi" ? "D MMM" : "MMM D");
const hours = (minutes: number) => Math.round(minutes / 6) / 10;
function Burndown({ days, plannedEnd }: { days: SprintDay[]; plannedEnd: string }) {
    const w = 760,
        h = 252,
        left = 42,
        right = 18,
        top = 16,
        bottom = 33;
    const max = Math.max(1, ...days.map((d) => Math.max(d.remaining, d.ideal ?? 0, d.total)));
    const first = calendarIndex(days[0].date),
        last = calendarIndex(days.at(-1)!.date);
    const end = Math.max(last, calendarIndex(plannedEnd));
    const span = Math.max(1, end - first);
    const x = (i: number) => left + (i / span) * (w - left - right);
    const y = (n: number) => h - bottom - (n / max) * (h - top - bottom);
    const line = (key: "remaining" | "ideal" | "total") => {
        const points = days.flatMap((d, i) => (d[key] === null ? [] : [x(i) + "," + y(d[key]!)]));
        if (key === "ideal" && points.length && end > last)
            points.push(x(end - first) + "," + y(0));
        return points.join(" ");
    };
    const ticks = [...new Set(Array.from({ length: 5 }, (_, i) => Math.round((max * i) / 4)))];
    const labels = [
        ...new Set([
            0,
            Math.floor((end - first) / 3),
            Math.floor(((end - first) * 2) / 3),
            end - first,
        ]),
    ];
    return (
        <div className="analytics-chart-scroll">
            <svg
                viewBox={`0 0 ${w} ${h}`}
                role="img"
                aria-label="Sprint burndown, actual remaining tickets, scope and ideal target"
            >
                {ticks.map((n) => (
                    <g key={n}>
                        <line
                            x1={left}
                            x2={w - right}
                            y1={y(n)}
                            y2={y(n)}
                            stroke="var(--border-color)"
                        />
                        <text x={left - 10} y={y(n) + 4} textAnchor="end">
                            {n}
                        </text>
                    </g>
                ))}
                {labels.map((i) => (
                    <text
                        key={i}
                        x={x(i)}
                        y={h - 9}
                        textAnchor={i === 0 ? "start" : i === end - first ? "end" : "middle"}
                    >
                        {date(calendarDay(first + i))}
                    </text>
                ))}
                <polyline points={line("total")} fill="none" stroke="#95a3b8" strokeWidth="1.5" />
                <polyline
                    points={line("ideal")}
                    fill="none"
                    stroke="#95a3b8"
                    strokeDasharray="5 5"
                    strokeWidth="2"
                />
                <polyline
                    points={line("remaining")}
                    fill="none"
                    stroke="#375cce"
                    strokeWidth="3"
                    strokeLinejoin="round"
                />
                {days.map((d, i) => (
                    <circle
                        key={d.date}
                        cx={x(i)}
                        cy={y(d.remaining)}
                        r={days.length > 40 ? 2 : 3.5}
                        fill="#375cce"
                    >
                        <title>
                            {date(d.date)}: {d.remaining} remaining / {d.total} total ·{" "}
                            {hours(d.remainingMinutes)}h estimated remaining
                        </title>
                    </circle>
                ))}
            </svg>
        </div>
    );
}
function Flow({ days }: { days: SprintDay[] }) {
    const { t: tr } = useLocale();
    const max = Math.max(1, ...days.map((d) => d.total));
    return (
        <>
            <div
                className="analytics-flow-scroll"
                role="group"
                aria-label={tr("Daily cumulative flow by status")}
            >
                {days.map((d) => (
                    <Tooltip
                        key={d.date}
                        title={
                            date(d.date) +
                            ": " +
                            boardStatuses
                                .map((s) => s.label + " " + d.statuses[s.value])
                                .join(" · ")
                        }
                    >
                        <div className="analytics-flow-day" aria-label={d.date}>
                            <div className="analytics-flow-bar">
                                {boardStatuses
                                    .slice()
                                    .reverse()
                                    .map((s) => (
                                        <div
                                            key={s.value}
                                            style={{
                                                height: (d.statuses[s.value] / max) * 100 + "%",
                                                background: s.color,
                                            }}
                                        />
                                    ))}
                            </div>
                            <span>{date(d.date)}</span>
                        </div>
                    </Tooltip>
                ))}
            </div>
            <div className="analytics-legend">
                {boardStatuses.map((s) => (
                    <span key={s.value}>
                        <i style={{ background: s.color }} />
                        {tr(s.label)}
                    </span>
                ))}
            </div>
        </>
    );
}
function AnalyticsView({ spaceId }: { spaceId: string }) {
    const { t: tr } = useLocale();
    const [plan, setPlan] = useState<AgilePlan | null>(null),
        [data, setData] = useState<SprintAnalytics | null>(null),
        [error, setError] = useState(""),
        [revision, setRevision] = useState(0),
        [params, setParams] = useSearchParams();
    const live = useLiveRevision();
    const requested = params.get("sprint");
    const selected =
        plan?.sprints.find((s) => s.id === requested) ??
        plan?.sprints.find((s) => s.status === "active") ??
        plan?.sprints.find((s) => s.status === "closed") ??
        plan?.sprints[0];
    const id = selected?.id;
    const [loaded, setLoaded] = useState<string | null>(null);
    useEffect(() => {
        const c = new AbortController();
        agileApi
            .plan(spaceId, c.signal)
            .then((p) => {
                if (!c.signal.aborted) {
                    setPlan(p);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [spaceId, revision, live]);
    useEffect(() => {
        if (!id) return;
        const c = new AbortController();
        request<{ data: SprintAnalytics }>(
            "/analytics/" + spaceId + "/" + id,
            "GET",
            undefined,
            c.signal,
        )
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r.data);
                    setLoaded(id);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [spaceId, id, revision, live]);
    const current = loaded === id ? data : null;
    const last = current?.days.at(-1),
        velocity = current?.velocity ?? [],
        maxVelocity = Math.max(1, ...velocity.map((v) => v.committed)),
        avg = velocity.length
            ? Math.round((velocity.reduce((n, v) => n + v.completed, 0) / velocity.length) * 10) /
              10
            : 0;
    return (
        <>
            <div className="analytics-toolbar">
                <Select
                    aria-label={tr("Analytics sprint")}
                    placeholder={tr("Select a sprint")}
                    value={id}
                    options={(plan?.sprints ?? []).map((s) => ({
                        value: s.id,
                        label: s.name + " · " + s.status,
                    }))}
                    onChange={(s) => setParams({ sprint: s }, { replace: true })}
                />
                <Button icon={<ReloadOutlined />} onClick={() => setRevision((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
                {selected && <Tag>{selected.status}</Tag>}
            </div>
            {error && <Alert type="error" showIcon title={error} />}
            {!plan && !error ? (
                <Spin />
            ) : !selected ? (
                <Card>
                    <Empty description={tr("Create a sprint to start measuring progress")}>
                        <Link to={"/spaces/" + spaceId + "/plan"}>{tr("Open Planning")}</Link>
                    </Empty>
                </Card>
            ) : !current && !error ? (
                <Spin />
            ) : (
                current && (
                    <>
                        <div className="analytics-metrics">
                            <Card>
                                <span>{tr("Tracked scope")}</span>
                                <strong>{last?.total ?? "—"}</strong>
                                <small>{tr("Visible tickets in sprint")}</small>
                            </Card>
                            <Card>
                                <span>{tr("Remaining work")}</span>
                                <strong>{last?.remaining ?? "—"}</strong>
                                <small>
                                    {last
                                        ? hours(last.remainingMinutes) + "h estimated"
                                        : tr("No recorded daily history")}
                                </small>
                            </Card>
                            <Card>
                                <span>{tr("Completed")}</span>
                                <strong>{last?.statuses.completed ?? "—"}</strong>
                                <small>{tr("Completed status only")}</small>
                            </Card>
                            <Card>
                                <span>{tr("Average velocity")}</span>
                                <strong>{avg}</strong>
                                <small>Tickets / closed sprint · last {velocity.length}</small>
                            </Card>
                        </div>
                        <Card title={tr("Sprint burndown")} extra={<LineChartOutlined />}>
                            {current.trackedFrom && current.days.length ? (
                                <>
                                    <p className="analytics-muted">
                                        {tr("Tracking since")} {date(current.trackedFrom)}. Actual
                                        end-of-day scope; today updates as work changes.{" "}
                                        {current.truncated ? "Showing the latest 120 days." : ""}
                                    </p>
                                    <Burndown days={current.days} plannedEnd={selected.endDate} />
                                    <div className="analytics-legend">
                                        <span>
                                            <i style={{ background: "#375cce" }} />{" "}
                                            {tr("Remaining tickets")}
                                        </span>
                                        <span>
                                            <i style={{ background: "#95a3b8" }} /> {tr("Scope")}
                                        </span>
                                        <span>
                                            <i className="analytics-dashed" /> {tr("Ideal target")}
                                        </span>
                                    </div>
                                </>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={
                                        selected.status === "planned"
                                            ? tr("Tracking starts when the sprint begins.")
                                            : "This sprint closed before tracking was installed. Historical burndown is unavailable."
                                    }
                                />
                            )}
                        </Card>
                        <Card title={tr("Cumulative flow")}>
                            {current.days.length ? (
                                <>
                                    <p className="analytics-muted">
                                        Daily ticket counts in each workflow stage (scope can
                                        change).
                                    </p>
                                    <Flow days={current.days} />
                                </>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No recorded daily flow yet")}
                                />
                            )}
                        </Card>
                        <Card
                            title={tr("Sprint velocity")}
                            extra={
                                <span className="analytics-muted">
                                    {tr("Last")} {velocity.length} {tr("closed sprints")}
                                </span>
                            }
                        >
                            {velocity.length ? (
                                <>
                                    <div className="analytics-velocity">
                                        {velocity.map((v) => (
                                            <div className="analytics-velocity-row" key={v.id}>
                                                <span title={v.name}>{v.name}</span>
                                                <div
                                                    className="analytics-velocity-track"
                                                    title={
                                                        v.completed +
                                                        " / " +
                                                        v.committed +
                                                        " tickets"
                                                    }
                                                >
                                                    <div
                                                        style={{
                                                            width:
                                                                (v.committed / maxVelocity) * 100 +
                                                                "%",
                                                        }}
                                                    />
                                                    <div
                                                        style={{
                                                            width:
                                                                (v.completed / maxVelocity) * 100 +
                                                                "%",
                                                        }}
                                                    />
                                                </div>
                                                <strong>
                                                    {v.completed}/{v.committed}
                                                </strong>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="analytics-legend">
                                        <span>
                                            <i style={{ background: "#dbe3f6" }} />{" "}
                                            {tr("Scope at close")}
                                        </span>
                                        <span>
                                            <i style={{ background: "#375cce" }} />{" "}
                                            {tr("Completed at close")}
                                        </span>
                                    </div>
                                    <Table
                                        size="small"
                                        rowKey="id"
                                        dataSource={velocity}
                                        pagination={false}
                                        scroll={{ x: 510 }}
                                        columns={[
                                            { title: "Sprint", dataIndex: "name" },
                                            {
                                                title: tr("Completed / scope"),
                                                render: (_, v) => v.completed + " / " + v.committed,
                                            },
                                            {
                                                title: tr("Completed estimate"),
                                                render: (_, v) => hours(v.completedMinutes) + "h",
                                            },
                                            {
                                                title: tr("Scope estimate"),
                                                render: (_, v) => hours(v.committedMinutes) + "h",
                                            },
                                        ]}
                                    />
                                </>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("Close a sprint to see velocity")}
                                />
                            )}
                        </Card>
                        <p className="analytics-muted">
                            Metrics include only tickets you can currently view. Estimate totals
                            exclude tickets without an estimate. Historical access changes can
                            affect visible totals.
                        </p>
                    </>
                )
            )}
        </>
    );
}
export default function AnalyticsPage() {
    const { t: tr } = useLocale();
    const { spaceId } = useParams(),
        { workspaces } = useWorkspaces();
    const space = workspaces?.find((w) => w.id === spaceId);
    return (
        <div className="tm-feature-page analytics-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Sprint Analytics")}</h1>
                    <p className="tm-page-subtitle">
                        {space?.name ?? tr("Space")} · Delivery and sprint progress
                    </p>
                </div>
            </div>
            {space ? (
                <>
                    <SpaceNavigation space={space} active="analytics" />
                    <AnalyticsView key={space.id} spaceId={space.id} />
                </>
            ) : workspaces ? (
                <Empty description={tr("Space unavailable")} />
            ) : (
                <Spin />
            )}
        </div>
    );
}
