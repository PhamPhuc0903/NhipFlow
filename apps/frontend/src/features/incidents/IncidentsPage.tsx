import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Select,
    Segmented,
    Skeleton,
    Space,
    Table,
    Typography,
} from "antd";
import { PlusOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import {
    CASE_SEVERITIES,
    INCIDENT_STATES,
    PROBLEM_STATES,
    type CaseKind,
    type CaseList,
    type CaseMember,
    type CaseSummary,
} from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { useAuth } from "../auth/AuthContext";
import { ticketError } from "../tickets/TicketApi";
import { incidentApi } from "./IncidentApi";
import { CaseEditor, SeverityTag, StateTag } from "./IncidentControls";
import { statusText } from "./IncidentLabels";
import { IncidentDetail } from "./IncidentDetail";
import "./Incidents.css";

function CaseMetric({
    label,
    value,
    warning = false,
}: {
    label: string;
    value: string | number;
    warning?: boolean;
}) {
    return (
        <Card size="small" className={"inc-metric" + (warning ? " inc-critical" : "")}>
            <Typography.Text type="secondary">{label}</Typography.Text>
            <strong>{value}</strong>
        </Card>
    );
}
function elapsed(n: number | null) {
    return n === null
        ? "—"
        : n >= 1440
          ? (n / 1440).toFixed(1) + "d"
          : n >= 60
            ? (n / 60).toFixed(1) + "h"
            : Math.round(n) + "m";
}
function CasesList({
    space,
    kind,
    onOpen,
    members,
    user,
    manager,
}: {
    space: string;
    kind: CaseKind;
    onOpen: (id: string, kind: CaseKind) => void;
    members: CaseMember[];
    user: string;
    manager: boolean;
}) {
    const { t: tr, locale } = useLocale();
    const [query, setQuery] = useState(""),
        [status, setStatus] = useState("all"),
        [severity, setSeverity] = useState("all"),
        [page, setPage] = useState(1),
        [tick, setTick] = useState(0);
    const [data, setData] = useState<CaseList | null>(null),
        [error, setError] = useState(""),
        [loading, setLoading] = useState(true),
        [creating, setCreating] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        const t = setTimeout(
            () => {
                setLoading(true);
                incidentApi
                    .list(space, kind, page, query, status, severity, c.signal)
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
                    })
                    .finally(() => {
                        if (!c.signal.aborted) setLoading(false);
                    });
            },
            query ? 220 : 0,
        );
        return () => {
            clearTimeout(t);
            c.abort();
        };
    }, [space, kind, page, query, status, severity, tick]);
    return (
        <section className="inc-list">
            {data && (
                <div className="inc-metrics">
                    <CaseMetric label={tr("Active")} value={data.summary.active} />
                    <CaseMetric label="P1 / P2 active" value={data.summary.critical} warning />
                    <CaseMetric label={tr("Resolved")} value={data.summary.resolved} />
                    <CaseMetric
                        label={tr("Avg. time to resolve")}
                        value={elapsed(data.summary.averageResolutionMinutes)}
                    />
                </div>
            )}
            <Card size="small">
                <div className="inc-list-toolbar">
                    <Input
                        aria-label={tr("Search records")}
                        prefix={<SearchOutlined />}
                        placeholder={"Search " + kind + "s…"}
                        value={query}
                        allowClear
                        maxLength={120}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setPage(1);
                        }}
                    />
                    <Select
                        aria-label={tr("Filter status")}
                        value={status}
                        onChange={(v) => {
                            setStatus(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "all", label: tr("All statuses") },
                            ...(kind === "incident" ? INCIDENT_STATES : PROBLEM_STATES).map(
                                (s) => ({ value: s, label: statusText(s) }),
                            ),
                        ]}
                    />
                    <Select
                        aria-label={tr("Filter severity")}
                        value={severity}
                        onChange={(v) => {
                            setSeverity(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "all", label: tr("All severities") },
                            ...CASE_SEVERITIES.map((s) => ({ value: s, label: s })),
                        ]}
                    />
                    <Button icon={<ReloadOutlined />} onClick={() => setTick((n) => n + 1)}>
                        {tr("Refresh")}
                    </Button>
                    {data?.canCreate && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setCreating(true)}
                        >
                            {tr("New")} {kind}
                        </Button>
                    )}
                </div>
                {error ? (
                    <Alert
                        showIcon
                        type="error"
                        message={error}
                        action={
                            <Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>
                        }
                    />
                ) : (
                    <Table
                        size="middle"
                        rowKey="id"
                        loading={loading}
                        dataSource={data?.items ?? []}
                        scroll={{ x: 840 }}
                        pagination={{
                            current: page,
                            pageSize: 25,
                            total: data?.total ?? 0,
                            onChange: setPage,
                            showSizeChanger: false,
                        }}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={"No " + kind + "s match these filters"}
                                />
                            ),
                        }}
                        columns={[
                            {
                                title: kind === "incident" ? tr("Incident") : tr("Problem"),
                                dataIndex: "title",
                                render: (title: string, r: CaseSummary) => (
                                    <button
                                        type="button"
                                        className="inc-record-link"
                                        onClick={() => onOpen(r.id, r.kind)}
                                    >
                                        <span>{title}</span>
                                        <small>
                                            {r.kind === "incident" ? "INC" : "PRB"}-
                                            {r.id.slice(0, 8).toUpperCase()}
                                        </small>
                                    </button>
                                ),
                            },
                            {
                                title: tr("Severity"),
                                dataIndex: "severity",
                                render: (v) => <SeverityTag value={v} />,
                            },
                            {
                                title: tr("Status"),
                                dataIndex: "status",
                                render: (v) => <StateTag value={v} />,
                            },
                            {
                                title: tr("Owner"),
                                dataIndex: "ownerName",
                                render: (v) => v ?? "Unassigned",
                            },
                            {
                                title: tr("Updated"),
                                dataIndex: "updatedAt",
                                render: (v) => new Date(v).toLocaleString(locale),
                            },
                            ...(kind === "incident"
                                ? [
                                      {
                                          title: tr("Problem"),
                                          dataIndex: "problem",
                                          render: (p: CaseSummary["problem"]) =>
                                              p ? (
                                                  <Button
                                                      type="link"
                                                      className="inc-title-link"
                                                      onClick={() => onOpen(p.id, "problem")}
                                                  >
                                                      {p.title}
                                                  </Button>
                                              ) : (
                                                  "—"
                                              ),
                                      },
                                  ]
                                : []),
                        ]}
                    />
                )}
                <Typography.Text type="secondary" className="inc-footnote">
                    Metrics are for all {kind}s in this Space. Time to resolve is elapsed time from
                    recording to the latest resolution.
                </Typography.Text>
            </Card>
            {creating && (
                <CaseEditor
                    space={space}
                    kind={kind}
                    members={members}
                    user={user}
                    manager={manager}
                    close={() => setCreating(false)}
                    saved={(r) => {
                        setCreating(false);
                        onOpen(r.id, r.kind);
                    }}
                />
            )}
        </section>
    );
}
function IncidentWorkspace({
    space,
    kind,
    id,
    manager,
    user,
    open,
    back,
}: {
    space: string;
    kind: CaseKind;
    id: string | null;
    manager: boolean;
    user: string;
    open: (id: string, kind: CaseKind) => void;
    back: () => void;
}) {
    const [members, setMembers] = useState<CaseMember[]>([]),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        incidentApi
            .members(space, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setMembers(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space]);
    return (
        <>
            {error && <Alert type="warning" message={"Could not load members: " + error} />}
            {id ? (
                <IncidentDetail
                    key={id}
                    space={space}
                    id={id}
                    members={members}
                    user={user}
                    manager={manager}
                    open={open}
                    back={back}
                />
            ) : (
                <CasesList
                    key={kind}
                    space={space}
                    kind={kind}
                    onOpen={open}
                    members={members}
                    user={user}
                    manager={manager}
                />
            )}
        </>
    );
}
export default function IncidentsPage() {
    const { t: tr } = useLocale();
    const { workspaces, error, reload } = useWorkspaces(),
        { account } = useAuth();
    const [params, setParams] = useSearchParams();
    const space =
        workspaces?.find((w) => w.id === params.get("space")) ??
        (!params.get("space") ? workspaces?.[0] : undefined);
    const kind: CaseKind = params.get("kind") === "problem" ? "problem" : "incident",
        id = params.get("case");
    function navigate(nextKind: CaseKind, nextId: string | null, nextSpace = space?.id) {
        const p = new URLSearchParams();
        if (nextSpace) p.set("space", nextSpace);
        p.set("kind", nextKind);
        if (nextId) p.set("case", nextId);
        setParams(p);
    }
    return (
        <main className="tm-feature-page incidents-page">
            <header className="tm-page-heading">
                <div>
                    <h1>{tr("Incidents & problems")}</h1>
                    <p className="tm-page-subtitle">
                        {tr(
                            "Coordinate service recovery, investigate recurring issues and track prevention work.",
                        )}
                    </p>
                </div>
                <Select
                    aria-label={tr("Select Space")}
                    className="inc-space"
                    value={space?.id}
                    placeholder={tr("Select Space")}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    loading={!workspaces}
                    onChange={(v) => navigate(kind, null, v)}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {!workspaces && !error ? (
                <Skeleton active />
            ) : space && account ? (
                <>
                    <Space wrap className="inc-navigation">
                        <Segmented<CaseKind>
                            value={kind}
                            options={[
                                { value: "incident", label: tr("Incidents") },
                                { value: "problem", label: tr("Problems") },
                            ]}
                            onChange={(v) => navigate(v, null)}
                        />
                        <Link to="/service-desk">{tr("Service desk")}</Link>
                    </Space>
                    <IncidentWorkspace
                        key={space.id}
                        space={space.id}
                        kind={kind}
                        id={id}
                        manager={space.role === "owner" || space.role === "admin"}
                        user={account.id}
                        open={(recordId, recordKind) => navigate(recordKind, recordId)}
                        back={() => navigate(kind, null)}
                    />
                </>
            ) : (
                <Card>
                    <Empty description={tr("Join or select a Space to manage incidents")}>
                        <Link to="/spaces">
                            <Button>{tr("Manage Spaces")}</Button>
                        </Link>
                    </Empty>
                </Card>
            )}
        </main>
    );
}
