import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Button,
    Card,
    Empty,
    Progress,
    Segmented,
    Select,
    Skeleton,
    Space,
    Table,
    Tag,
    Typography,
} from "antd";
import { ReloadOutlined, ArrowRightOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { PortalAdmin, ServiceOperationsReport, ServiceSlaMetrics } from "@ticket/shared";
import { ticketError } from "../tickets/TicketApi";
import { operationsApi } from "./ServiceOperationsApi";
import "./ServiceOperations.css";

function Metric({
    label,
    value,
    detail,
    tone,
}: {
    label: string;
    value: string | number;
    detail?: string;
    tone?: string;
}) {
    return (
        <Card size="small" className={"ops-metric " + (tone ?? "")}>
            <Typography.Text type="secondary">{label}</Typography.Text>
            <strong>{value}</strong>
            {detail && (
                <Typography.Text type="secondary" className="ops-metric-note">
                    {detail}
                </Typography.Text>
            )}
        </Card>
    );
}
const duration = (n: number | null) =>
    n === null ? "—" : n >= 60 ? (n / 60).toFixed(1) + "h" : Math.round(n) + "m";
const score = (n: number | null) => (n === null ? "—" : n.toFixed(2) + " / 5");
function SlaCard({
    title,
    data,
    elapsed,
}: {
    title: string;
    data: ServiceSlaMetrics;
    elapsed: number | null;
}) {
    const { t: tr } = useLocale();
    const closed = data.met + data.missed;
    const rate = closed ? Math.round((data.met / closed) * 100) : null;
    return (
        <Card title={title} size="small">
            <div className="ops-sla-head">
                <div>
                    <Typography.Text type="secondary">
                        {tr("SLA attainment · finished clocks")}
                    </Typography.Text>
                    <strong>{rate === null ? "—" : rate + "%"}</strong>
                </div>
                <div>
                    <Typography.Text type="secondary">{tr("Avg. elapsed time")}</Typography.Text>
                    <strong>{duration(elapsed)}</strong>
                </div>
            </div>
            {rate !== null && (
                <Progress
                    percent={rate}
                    showInfo={false}
                    strokeColor="#25966a"
                    trailColor="#ec9a9c"
                />
            )}
            <div className="ops-sla-states">
                {[
                    ["Met", data.met, "green"],
                    ["Missed", data.missed, "red"],
                    ["Running", data.running, "blue"],
                    ["At risk", data.atRisk, "orange"],
                    ["Breached", data.breached, "red"],
                    ["Cancelled", data.cancelled, "default"],
                ].map(([label, value, color]) => (
                    <div key={label}>
                        <Tag color={String(color)}>{label}</Tag>
                        <b>{value}</b>
                    </div>
                ))}
            </div>
        </Card>
    );
}
function Trend({ data }: { data: ServiceOperationsReport["daily"] }) {
    const { t: tr } = useLocale();
    const max = Math.max(1, ...data.map((d) => d.intake));
    const [showTable, setShowTable] = useState(false);
    return (
        <Card
            size="small"
            title={tr("Daily intake")}
            extra={
                <Button size="small" type="text" onClick={() => setShowTable((v) => !v)}>
                    {showTable ? tr("Chart") : tr("Data table")}
                </Button>
            }
        >
            {showTable ? (
                <Table
                    size="small"
                    rowKey="date"
                    dataSource={data}
                    pagination={{ pageSize: 7, hideOnSinglePage: true }}
                    columns={[
                        { title: tr("Date"), dataIndex: "date" },
                        { title: tr("Received"), dataIndex: "intake" },
                        { title: tr("Ratings"), dataIndex: "ratings" },
                        {
                            title: "CSAT",
                            dataIndex: "csat",
                            render: (v: number | null) => score(v),
                        },
                    ]}
                />
            ) : (
                <>
                    <div className="ops-trend-scroll">
                        <div
                            className="ops-trend"
                            style={{ minWidth: Math.max(260, data.length * 18) }}
                            aria-label={tr("Daily received requests")}
                        >
                            {data.map((d, i) => (
                                <div
                                    className="ops-trend-day"
                                    key={d.date}
                                    title={d.date + ": " + d.intake + " requests"}
                                >
                                    <div className="ops-bar-track">
                                        <div
                                            className="ops-bar"
                                            style={{
                                                height: d.intake
                                                    ? Math.max(4, (d.intake / max) * 100) + "%"
                                                    : "2px",
                                            }}
                                        />
                                    </div>
                                    <span>
                                        {i === 0 || i === data.length - 1 || i % 7 === 0
                                            ? d.date.slice(5)
                                            : ""}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                    <Typography.Text type="secondary">
                        {tr("Peak daily intake:")}{" "}
                        {max === 1 && !data.some((d) => d.intake) ? 0 : max}. Rating-date
                        satisfaction is available in the data table.
                    </Typography.Text>
                </>
            )}
        </Card>
    );
}
export function ServiceOperationsPanel({
    space,
    forms,
}: {
    space: string;
    forms: PortalAdmin["forms"];
}) {
    const { t: tr, locale } = useLocale();
    const [days, setDays] = useState(30),
        [form, setForm] = useState<string>(),
        [refresh, setRefresh] = useState(0);
    const [data, setData] = useState<ServiceOperationsReport | null>(null),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        operationsApi
            .report(space, days, form, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setData(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space, days, form, refresh]);
    const reload = () => {
        setData(null);
        setError("");
        setRefresh((v) => v + 1);
    };
    return (
        <section className="ops-panel">
            <div className="ops-toolbar">
                <div>
                    <h2>{tr("Service operations")}</h2>
                    <Typography.Text type="secondary">
                        {tr("Portal request volume, service quality and active workload.")}
                    </Typography.Text>
                </div>
                <Space wrap>
                    <Select
                        aria-label={tr("Filter service")}
                        value={form}
                        placeholder={tr("All services")}
                        allowClear
                        style={{ minWidth: 170 }}
                        options={forms.map((f) => ({ value: f.id, label: f.name }))}
                        onChange={(v) => {
                            setData(null);
                            setError("");
                            setForm(v);
                        }}
                    />
                    <Segmented
                        value={days}
                        options={[
                            { label: "7d", value: 7 },
                            { label: "30d", value: 30 },
                            { label: "90d", value: 90 },
                        ]}
                        onChange={(v) => {
                            setData(null);
                            setError("");
                            setDays(v);
                        }}
                    />
                    <Button
                        aria-label={tr("Refresh operations")}
                        icon={<ReloadOutlined />}
                        onClick={reload}
                    />
                </Space>
            </div>
            <Alert
                type="info"
                showIcon
                message="Reports include only portal requests whose tickets you can access. Backlog covers all dates; other summary metrics use the selected intake cohort."
            />
            {error ? (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            ) : !data ? (
                <Skeleton active />
            ) : (
                <>
                    <div className="ops-section-label">
                        <h3>{tr("Intake cohort")}</h3>
                        <Typography.Text type="secondary">
                            {data.from} – {data.through}
                        </Typography.Text>
                    </div>
                    <div className="ops-metrics">
                        <Metric label={tr("Received")} value={data.intake} />
                        <Metric label={tr("Resolved")} value={data.cohortResolved} />
                        <Metric label={tr("Rejected")} value={data.cohortRejected} />
                        <Metric
                            label={tr("Customer satisfaction")}
                            value={score(data.cohortCsat)}
                            detail={data.cohortRatings + " ratings"}
                        />
                    </div>
                    <div className="ops-section-label">
                        <h3>{tr("Current workload")}</h3>
                        <Typography.Text type="secondary">{tr("All dates")}</Typography.Text>
                    </div>
                    <div className="ops-metrics">
                        <Metric label={tr("Active backlog")} value={data.backlog} />
                        <Metric label={tr("Unreviewed")} value={data.unreviewed} />
                        <Metric label={tr("Awaiting approval")} value={data.awaitingApproval} />
                        <Metric label={tr("At risk")} value={data.atRisk} tone="ops-risk" />
                        <Metric label={tr("Overdue")} value={data.overdue} tone="ops-overdue" />
                    </div>
                    <Trend data={data.daily} />
                    <div className="ops-two">
                        <SlaCard
                            title={tr("First response SLA")}
                            data={data.response}
                            elapsed={data.avgResponseMinutes}
                        />
                        <SlaCard
                            title={tr("Resolution SLA")}
                            data={data.resolution}
                            elapsed={data.avgResolutionMinutes}
                        />
                    </div>
                    <Card
                        size="small"
                        title={tr("Needs attention")}
                        extra={
                            <Link to={"/requests?space=" + space + "&tab=queue"}>
                                {tr("Request queue")} <ArrowRightOutlined />
                            </Link>
                        }
                    >
                        <Table
                            size="small"
                            rowKey="id"
                            dataSource={data.attention}
                            pagination={{ pageSize: 6, hideOnSinglePage: true }}
                            scroll={{ x: 700 }}
                            locale={{
                                emptyText: (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description={tr("No visible requests at risk or overdue")}
                                    />
                                ),
                            }}
                            columns={[
                                {
                                    title: tr("Request"),
                                    dataIndex: "title",
                                    render: (
                                        title: string,
                                        r: ServiceOperationsReport["attention"][number],
                                    ) => (
                                        <Link
                                            to={
                                                "/requests?space=" +
                                                space +
                                                "&tab=queue&request=" +
                                                r.id
                                            }
                                        >
                                            {title}
                                        </Link>
                                    ),
                                },
                                { title: tr("Service"), dataIndex: "service" },
                                { title: tr("Reviewer"), dataIndex: "reviewer" },
                                {
                                    title: "SLA",
                                    render: (_, r) => (
                                        <Space wrap>
                                            {r.responseState && (
                                                <Tag
                                                    color={
                                                        r.responseState === "breached"
                                                            ? "red"
                                                            : "orange"
                                                    }
                                                >
                                                    {tr("Response ·")} {r.responseState}
                                                </Tag>
                                            )}
                                            {r.resolutionState && (
                                                <Tag
                                                    color={
                                                        r.resolutionState === "breached"
                                                            ? "red"
                                                            : "orange"
                                                    }
                                                >
                                                    {tr("Resolution ·")} {r.resolutionState}
                                                </Tag>
                                            )}
                                        </Space>
                                    ),
                                },
                                {
                                    title: tr("Next deadline"),
                                    dataIndex: "dueAt",
                                    render: (s: string) => new Date(s).toLocaleString(locale),
                                },
                            ]}
                        />
                    </Card>
                    <Card
                        size="small"
                        title={tr("Reviewer performance")}
                        extra={
                            <Typography.Text type="secondary">
                                {tr("Top 50 by backlog")}
                            </Typography.Text>
                        }
                    >
                        <Table
                            rowKey="id"
                            size="small"
                            dataSource={data.reviewers}
                            scroll={{ x: 670 }}
                            pagination={{ pageSize: 8, hideOnSinglePage: true }}
                            columns={[
                                { title: tr("Intake reviewer"), dataIndex: "name" },
                                { title: tr("Received"), dataIndex: "intake" },
                                { title: tr("Resolved"), dataIndex: "resolved" },
                                { title: tr("Backlog"), dataIndex: "backlog" },
                                {
                                    title: tr("Resolution SLA"),
                                    render: (_, r) =>
                                        r.resolutionMet + r.resolutionMissed
                                            ? r.resolutionMet +
                                              " / " +
                                              (r.resolutionMet + r.resolutionMissed)
                                            : "—",
                                },
                                {
                                    title: "CSAT",
                                    render: (_, r) =>
                                        r.ratings ? score(r.csat) + " (" + r.ratings + ")" : "—",
                                },
                            ]}
                        />
                    </Card>
                    <Card
                        size="small"
                        title={tr("Service performance")}
                        extra={
                            <Typography.Text type="secondary">
                                {tr("Top 50 by backlog")}
                            </Typography.Text>
                        }
                    >
                        <Table
                            rowKey="id"
                            size="small"
                            dataSource={data.services}
                            pagination={{ pageSize: 8, hideOnSinglePage: true }}
                            columns={[
                                { title: tr("Service"), dataIndex: "name" },
                                { title: tr("Received"), dataIndex: "intake" },
                                { title: tr("Resolved"), dataIndex: "resolved" },
                                { title: tr("Backlog"), dataIndex: "backlog" },
                            ]}
                        />
                    </Card>
                    <div className="ops-two">
                        <Card title={tr("Routing outcomes")} size="small">
                            <div className="ops-sla-states">
                                {Object.entries(data.routing).map(([label, value]) => (
                                    <div key={label}>
                                        <Typography.Text className="ops-capitalize">
                                            {label}
                                        </Typography.Text>
                                        <b>{value}</b>
                                    </div>
                                ))}
                            </div>
                        </Card>
                        <Card title={tr("Second-level escalation")} size="small">
                            <div className="ops-sla-states">
                                {Object.entries(data.followups).map(([label, value]) => (
                                    <div key={label}>
                                        <Typography.Text className="ops-capitalize">
                                            {label}
                                        </Typography.Text>
                                        <b>{value}</b>
                                    </div>
                                ))}
                            </div>
                            <Typography.Text type="secondary">
                                Scheduled clocks awaiting their due time, sent or skipped at
                                processing.
                            </Typography.Text>
                        </Card>
                    </div>
                </>
            )}
        </section>
    );
}
