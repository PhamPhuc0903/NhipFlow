import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    DatePicker,
    Empty,
    Input,
    Popconfirm,
    Segmented,
    Select,
    Skeleton,
    Space,
    Table,
    Typography,
} from "antd";
import { ArrowLeftOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { Link, useSearchParams } from "react-router-dom";
import dayjs from "dayjs";
import {
    CHANGE_STATES,
    RELEASE_STATES,
    type ChangeSummary,
    type ReleaseSummary,
    type ChangeList,
    type ReleaseList,
    type ChangeLinkType,
    type CaseMember,
    type ChangeEvent,
} from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { useAuth } from "../auth/AuthContext";
import { incidentApi } from "../incidents/IncidentApi";
import { ticketError } from "../tickets/TicketApi";
import { changeApi, type Kind, type Detail } from "./ChangeApi";
import { Editor, ConfirmAction, RecordPicker, Status } from "./ChangeControls";
import { label, options, date } from "./ChangeLabels";
import "../inventory/Inventory.css";
import "./Changes.css";
type View = "change" | "release" | "calendar";
type Summary = ChangeSummary | ReleaseSummary;
type Navigation = (view: View, id?: string) => void;
type Context = {
    space: string;
    user: string;
    manager: boolean;
    members: CaseMember[];
    navigate: Navigation;
};
const actionNames: Record<string, string> = {
    review: "Submit for review",
    approved: "Approve",
    rejected: "Reject",
    draft: "Return to draft",
    scheduled: "Schedule",
    implementing: "Start implementation",
    completed: "Complete",
    failed: "Mark failed",
    rolled_back: "Record rollback",
    cancelled: "Cancel record",
    ready: "Approve release",
};
function ListView({
    space,
    user,
    manager,
    members,
    navigate,
    view,
    relatedType,
    relatedId,
}: Context & { view: View; relatedType: string | null; relatedId: string | null }) {
    const kind: Kind = view === "release" ? "release" : "change";
    const [q, setQ] = useState(""),
        [status, setStatus] = useState("all"),
        [page, setPage] = useState(1),
        [month, setMonth] = useState(dayjs().startOf("month")),
        [tick, setTick] = useState(0),
        [data, setData] = useState<ChangeList | ReleaseList | null>(null),
        [loading, setLoading] = useState(true),
        [error, setError] = useState(""),
        [create, setCreate] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        const timer = setTimeout(
            () => {
                setLoading(true);
                const p = new URLSearchParams({ q, status, page: String(page) });
                if (kind === "change" && relatedType && relatedId) {
                    p.set("relatedType", relatedType);
                    p.set("relatedId", relatedId);
                }
                if (view === "calendar") {
                    p.set("from", String(month.startOf("month").valueOf()));
                    p.set("to", String(month.add(1, "month").startOf("month").valueOf()));
                }
                changeApi
                    .list(space, kind, p, c.signal)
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
            q ? 220 : 0,
        );
        return () => {
            clearTimeout(timer);
            c.abort();
        };
    }, [space, kind, view, q, status, page, month, tick, relatedType, relatedId]);
    const metricLabels: Record<string, string> = {
        review: "Awaiting approval",
        scheduled: "Scheduled",
        implementing: "Implementing",
        highRisk: "Open high-risk changes",
        draft: "Draft releases",
        staged: "Staging validated",
        deployed: "Deployed",
        failed: "Failed",
    };
    return (
        <section className="inv-list">
            {data && (
                <div className="inv-metrics">
                    {Object.entries(data.metrics).map(([k, v]) => (
                        <Card size="small" key={k}>
                            <Typography.Text type="secondary">
                                {metricLabels[k] ?? label(k)}
                            </Typography.Text>
                            <strong>{v}</strong>
                        </Card>
                    ))}
                </div>
            )}
            <Card size="small">
                <div className="inv-toolbar inv-list-toolbar">
                    <Input
                        aria-label="Search records"
                        placeholder="Search title or version…"
                        prefix={<SearchOutlined />}
                        value={q}
                        onChange={(e) => {
                            setQ(e.target.value);
                            setPage(1);
                        }}
                        allowClear
                        maxLength={120}
                    />
                    <Select
                        aria-label="Filter status"
                        value={status}
                        options={[
                            { label: "All statuses", value: "all" },
                            ...options(kind === "change" ? CHANGE_STATES : RELEASE_STATES),
                        ]}
                        onChange={(v) => {
                            setStatus(v);
                            setPage(1);
                        }}
                    />
                    {view === "calendar" && (
                        <DatePicker
                            picker="month"
                            value={month}
                            allowClear={false}
                            onChange={(v) => {
                                if (v) {
                                    setMonth(v);
                                    setPage(1);
                                }
                            }}
                        />
                    )}
                    <Button
                        icon={<ReloadOutlined />}
                        aria-label="Refresh"
                        onClick={() => setTick((x) => x + 1)}
                    />
                    {data?.canCreate && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setCreate(true)}
                        >
                            New {kind}
                        </Button>
                    )}
                </div>
                {error ? (
                    <Alert type="error" showIcon message={error} />
                ) : (
                    <Table<Summary>
                        rowKey="id"
                        loading={loading}
                        size="middle"
                        scroll={{ x: 760 }}
                        dataSource={data?.items ?? []}
                        pagination={{
                            current: page,
                            pageSize: 25,
                            total: data?.total ?? 0,
                            showSizeChanger: false,
                            onChange: setPage,
                        }}
                        columns={[
                            {
                                title: kind === "release" ? "Release" : "Change",
                                key: "title",
                                render: (_, r) => (
                                    <button
                                        className="inv-record"
                                        onClick={() => navigate(kind, r.id)}
                                    >
                                        <small>{"version" in r ? r.version : label(r.type)}</small>
                                        <strong>{r.title}</strong>
                                    </button>
                                ),
                            },
                            {
                                title: "Status",
                                key: "status",
                                render: (_, r) => <Status value={r.status} />,
                            },
                            ...(kind === "change"
                                ? [
                                      {
                                          title: "Risk",
                                          key: "risk",
                                          render: (_: unknown, r: Summary) =>
                                              "risk" in r ? <Status value={r.risk} /> : null,
                                      },
                                  ]
                                : []),
                            {
                                title: "Owner",
                                key: "owner",
                                render: (_, r) => r.ownerName ?? "Unassigned",
                            },
                            {
                                title: view === "calendar" ? "Planned window" : "Planned",
                                key: "date",
                                render: (_, r) =>
                                    "risk" in r ? (
                                        <>
                                            <div>{date(r.startMs)}</div>
                                            {r.endMs !== null && (
                                                <Typography.Text type="secondary">
                                                    to {date(r.endMs)}
                                                </Typography.Text>
                                            )}
                                        </>
                                    ) : (
                                        date(r.plannedMs)
                                    ),
                            },
                        ]}
                    />
                )}
            </Card>
            {create && (
                <Editor
                    space={space}
                    kind={kind}
                    members={members}
                    user={user}
                    manager={manager}
                    close={() => setCreate(false)}
                    saved={(r) => {
                        setCreate(false);
                        navigate(kind, r.id);
                    }}
                />
            )}
        </section>
    );
}
function DetailView({
    space,
    user,
    manager,
    members,
    navigate,
    kind,
    id,
}: Context & { kind: Kind; id: string }) {
    const [record, setRecord] = useState<Detail | null>(null),
        [loading, setLoading] = useState(true),
        [error, setError] = useState(""),
        [tick, setTick] = useState(0),
        [busy, setBusy] = useState(false),
        [edit, setEdit] = useState(false),
        [action, setAction] = useState<string | null>(null),
        [linkType, setLinkType] = useState<ChangeLinkType>("inventory"),
        [events, setEvents] = useState<ChangeEvent[]>([]),
        [page, setPage] = useState(1),
        [more, setMore] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        changeApi
            .detail(space, kind, id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setRecord(r);
                    setEvents(r.events);
                    setMore(r.eventsMore);
                    setPage(1);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setRecord(null);
                    setError(ticketError(e));
                }
            })
            .finally(() => {
                if (!c.signal.aborted) setLoading(false);
            });
        return () => c.abort();
    }, [space, kind, id, tick]);
    function saveRecord(r: Detail) {
        setRecord(r);
        setEvents(r.events);
        setMore(r.eventsMore);
        setPage(1);
        setAction(null);
        setEdit(false);
        setError("");
    }
    async function mutate(endpoint: string, body: object) {
        if (!record || busy) return;
        setBusy(true);
        setError("");
        try {
            saveRecord(
                await changeApi.action(space, kind, id, endpoint, {
                    ...body,
                    revision: record.revision,
                }),
            );
        } catch (e) {
            setError(ticketError(e));
            setAction(null);
        } finally {
            setBusy(false);
        }
    }
    async function loadMore() {
        if (busy) return;
        setBusy(true);
        try {
            const r = await changeApi.events(space, kind, id, page + 1);
            setEvents((v) => [...v, ...r.items.filter((x) => !v.some((y) => y.id === x.id))]);
            setPage((v) => v + 1);
            setMore(r.hasMore);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    if (!record)
        return loading ? (
            <Skeleton active />
        ) : (
            <Alert
                type="error"
                showIcon
                message={error}
                action={<Button onClick={() => setTick((x) => x + 1)}>Retry</Button>}
            />
        );
    const c = "risk" in record ? record : null,
        r = "version" in record ? record : null;
    const deployment =
        action === "staging" || action === "production" || action === "rollback"
            ? action
            : undefined;
    return (
        <section className="inv-detail">
            <div className="inv-toolbar">
                <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(kind)}>
                    Back to {kind}s
                </Button>
                <Button
                    icon={<ReloadOutlined />}
                    onClick={() => setTick((x) => x + 1)}
                    disabled={busy}
                >
                    Refresh
                </Button>
            </div>
            {error && (
                <Alert
                    showIcon
                    type="error"
                    message={error}
                    action={<Button onClick={() => setTick((x) => x + 1)}>Reload</Button>}
                />
            )}
            <Card className="inv-hero">
                <div className="inv-toolbar">
                    <Space wrap>
                        <Status value={record.status} />
                        {c && <Status value={c.risk} />}
                        <Typography.Text type="secondary">
                            {r ? r.version : label(c!.type)}
                        </Typography.Text>
                    </Space>
                    <Space wrap>
                        {record.canEdit && (
                            <Button onClick={() => setEdit(true)} disabled={busy}>
                                Edit draft
                            </Button>
                        )}
                        {record.actions.map((s) => (
                            <Button
                                key={s}
                                disabled={busy}
                                danger={["rejected", "failed", "cancelled", "rolled_back"].includes(
                                    s,
                                )}
                                type={
                                    [
                                        "review",
                                        "approved",
                                        "scheduled",
                                        "implementing",
                                        "completed",
                                        "ready",
                                    ].includes(s)
                                        ? "primary"
                                        : "default"
                                }
                                onClick={() => setAction(s)}
                            >
                                {actionNames[s] ?? label(s)}
                            </Button>
                        ))}
                    </Space>
                </div>
                <h2>{record.title}</h2>
                <div className="inv-meta">
                    <div>
                        <span>Owner</span>
                        <b>{record.ownerName ?? "Unassigned"}</b>
                    </div>
                    <div>
                        <span>{c ? "Planned window" : "Planned release"}</span>
                        <b>{c ? date(c.startMs) : date(r!.plannedMs)}</b>
                        {c && c.endMs !== null && <span>to {date(c.endMs)}</span>}
                    </div>
                    {c && (
                        <div>
                            <span>Independent reviewer</span>
                            <b>{c.reviewerName ?? "Not reviewed"}</b>
                        </div>
                    )}
                    {r && (
                        <div>
                            <span>Repository</span>
                            <b>{r.repository ?? "Not connected"}</b>
                        </div>
                    )}
                </div>
                {c?.decisionNote && (
                    <Alert
                        className="inv-notice"
                        type={c.status === "rejected" ? "warning" : "info"}
                        message="Review decision"
                        description={c.decisionNote}
                    />
                )}
                {c?.releases.some((x) => x.status !== "cancelled") && (
                    <Alert
                        className="inv-notice"
                        type="info"
                        message="This change is managed by a release. Use its release deployment controls to update the change."
                    />
                )}
            </Card>
            {c && (
                <>
                    <div className="inv-columns">
                        {[
                            ["Description / impact", c.description],
                            ["Implementation plan", c.implementation],
                            ["Validation plan", c.validation],
                            ["Rollback plan", c.rollback],
                        ].map(([title, body]) => (
                            <Card size="small" title={title} key={title}>
                                <div className="inv-prose">{body || "Not documented"}</div>
                            </Card>
                        ))}
                    </div>
                    <Card size="small" title="Related records">
                        {record.canEdit && (
                            <>
                                <Segmented<ChangeLinkType>
                                    value={linkType}
                                    onChange={setLinkType}
                                    options={[
                                        { value: "inventory", label: "Inventory" },
                                        { value: "ticket", label: "Tickets" },
                                        { value: "case", label: "Incidents / problems" },
                                    ]}
                                />
                                <RecordPicker
                                    key={linkType}
                                    space={space}
                                    type={linkType}
                                    busy={busy}
                                    exclude={c.links
                                        .filter((x) => x.type === linkType)
                                        .map((x) => x.id)}
                                    onPick={(target) =>
                                        void mutate("links", {
                                            type: linkType,
                                            target,
                                            action: "add",
                                        })
                                    }
                                />
                            </>
                        )}
                        {c.links.length ? (
                            c.links.map((l) => (
                                <div className="inv-row" key={l.type + l.id}>
                                    <Link
                                        to={
                                            l.type === "inventory"
                                                ? "/inventory?" +
                                                  new URLSearchParams({
                                                      space,
                                                      kind: l.kind,
                                                      item: l.id,
                                                  })
                                                : l.type === "case"
                                                  ? "/incidents?" +
                                                    new URLSearchParams({
                                                        space,
                                                        kind: l.kind,
                                                        case: l.id,
                                                    })
                                                  : "/tasks/tickets/" + l.id
                                        }
                                    >
                                        {l.title}
                                    </Link>
                                    <Status value={l.status} />
                                    <Typography.Text type="secondary">
                                        {label(l.kind)}
                                    </Typography.Text>
                                    {record.canEdit && (
                                        <Popconfirm
                                            title="Remove this link?"
                                            onConfirm={() =>
                                                mutate("links", {
                                                    type: l.type,
                                                    target: l.id,
                                                    action: "remove",
                                                })
                                            }
                                        >
                                            <Button danger type="text" disabled={busy}>
                                                Remove
                                            </Button>
                                        </Popconfirm>
                                    )}
                                </div>
                            ))
                        ) : (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="No visible linked records"
                            />
                        )}
                    </Card>
                    <Card size="small" title="Releases">
                        {c.releases.length ? (
                            c.releases.map((x) => (
                                <div className="inv-row" key={x.id}>
                                    <button
                                        className="inv-record"
                                        onClick={() => navigate("release", x.id)}
                                    >
                                        {x.version}
                                    </button>
                                    <Status value={x.status} />
                                </div>
                            ))
                        ) : (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="Not linked to a release"
                            />
                        )}
                    </Card>
                </>
            )}
            {r && (
                <>
                    <Card size="small" title="Release notes">
                        <div className="inv-prose">{r.notes || "Not documented"}</div>
                        <div className="cr-commit">
                            <Typography.Text type="secondary">Commit SHA</Typography.Text>
                            <Typography.Text code copyable={!!r.commit}>
                                {r.commit || "Not selected"}
                            </Typography.Text>
                        </div>
                    </Card>
                    <Card size="small" title="Included changes">
                        {r.canEdit && (
                            <RecordPicker
                                space={space}
                                type="change"
                                busy={busy}
                                exclude={r.changes.map((x) => x.id)}
                                onPick={(target) =>
                                    void mutate("changes", { target, action: "add" })
                                }
                            />
                        )}
                        {r.changes.length ? (
                            r.changes.map((x) => (
                                <div className="inv-row" key={x.id}>
                                    <button
                                        className="inv-record"
                                        onClick={() => navigate("change", x.id)}
                                    >
                                        {x.title}
                                    </button>
                                    <Status value={x.status} />
                                    <Status value={x.risk} />
                                    {r.canEdit && (
                                        <Popconfirm
                                            title="Remove this change?"
                                            onConfirm={() =>
                                                mutate("changes", {
                                                    target: x.id,
                                                    action: "remove",
                                                })
                                            }
                                        >
                                            <Button danger type="text" disabled={busy}>
                                                Remove
                                            </Button>
                                        </Popconfirm>
                                    )}
                                </div>
                            ))
                        ) : (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="Link scheduled changes"
                            />
                        )}
                    </Card>
                    <Card size="small" title="Deployment history">
                        <Alert
                            showIcon
                            type="info"
                            message="Manual release evidence"
                            description="Record the verified result of the actual pipeline. Production is available only after successful staging of this commit."
                        />
                        <div className="cr-deploy">
                            <div>
                                <b>Staging</b>
                                <Status
                                    value={
                                        r.deployments.find((x) => x.environment === "staging")
                                            ?.outcome ?? "pending"
                                    }
                                />
                                {r.canStage && (
                                    <Button
                                        type="primary"
                                        onClick={() => setAction("staging")}
                                        disabled={busy}
                                    >
                                        Record staging
                                    </Button>
                                )}
                            </div>
                            <div>
                                <b>Production</b>
                                <Status
                                    value={
                                        r.deployments.find((x) => x.environment === "production")
                                            ?.outcome ?? "pending"
                                    }
                                />
                                {r.canDeploy && (
                                    <Button
                                        type="primary"
                                        onClick={() => setAction("production")}
                                        disabled={busy}
                                    >
                                        Record production
                                    </Button>
                                )}
                                {r.canRollback && (
                                    <Button
                                        danger
                                        onClick={() => setAction("rollback")}
                                        disabled={busy}
                                    >
                                        Record rollback
                                    </Button>
                                )}
                            </div>
                        </div>
                        {r.deployments.map((x) => (
                            <article className="cr-attempt" key={x.id}>
                                <Space wrap>
                                    <b>{label(x.environment)}</b>
                                    <Status value={x.outcome} />
                                    <Typography.Text type="secondary">
                                        {x.actorName ?? "Former member"} ·{" "}
                                        {x.createdAt.replace("T", " ")}
                                    </Typography.Text>
                                    {x.runId && r.repository && (
                                        <a
                                            href={
                                                "https://github.com/" +
                                                r.repository +
                                                "/actions/runs/" +
                                                x.runId
                                            }
                                            target="_blank"
                                            rel="noreferrer"
                                        >
                                            Run #{x.runId}
                                        </a>
                                    )}
                                </Space>
                                <p className="inv-prose">{x.note}</p>
                            </article>
                        ))}
                    </Card>
                </>
            )}
            <Card size="small" title="Activity">
                <div className="inv-events">
                    {events.map((e) => (
                        <article key={e.id}>
                            <div>
                                <b>{label(e.event)}</b>
                                <Typography.Text type="secondary">
                                    {e.actorName ?? "Former member"} ·{" "}
                                    {e.createdAt.replace("T", " ")}
                                </Typography.Text>
                            </div>
                            <p>{e.note}</p>
                        </article>
                    ))}
                </div>
                {more && (
                    <Button loading={busy} onClick={() => void loadMore()}>
                        Load more
                    </Button>
                )}
            </Card>
            {edit && (
                <Editor
                    space={space}
                    kind={kind}
                    record={record}
                    user={user}
                    manager={manager}
                    members={members}
                    close={() => setEdit(false)}
                    saved={saveRecord}
                />
            )}
            {action && (
                <ConfirmAction
                    title={
                        deployment ? "Record " + deployment : (actionNames[action] ?? label(action))
                    }
                    environment={deployment}
                    release={r ?? undefined}
                    busy={busy}
                    close={() => setAction(null)}
                    save={(v) =>
                        void mutate(
                            deployment ? "deployments" : "status",
                            deployment
                                ? {
                                      ...v,
                                      environment:
                                          deployment === "rollback" ? "production" : deployment,
                                      outcome: deployment === "rollback" ? "rollback" : v.outcome,
                                  }
                                : { ...v, status: action },
                        )
                    }
                />
            )}
        </section>
    );
}
function WorkspaceView({
    space,
    user,
    manager,
    navigate,
    view,
    id,
    relatedType,
    relatedId,
}: Omit<Context, "members"> & {
    view: View;
    id: string | null;
    relatedType: string | null;
    relatedId: string | null;
}) {
    const [members, setMembers] = useState<CaseMember[]>([]),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        incidentApi
            .members(space, c.signal)
            .then((v) => {
                if (!c.signal.aborted) setMembers(v);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space]);
    const context = { space, user, manager, navigate, members };
    return (
        <>
            {error && (
                <Alert showIcon type="warning" message={"Could not load members: " + error} />
            )}
            {id && view !== "calendar" ? (
                <DetailView key={view + id} {...context} kind={view} id={id} />
            ) : (
                <ListView
                    key={view + relatedType + relatedId}
                    {...context}
                    view={view}
                    relatedType={relatedType}
                    relatedId={relatedId}
                />
            )}
        </>
    );
}
export default function ChangesPage() {
    const { workspaces, error, reload } = useWorkspaces(),
        { account } = useAuth(),
        [params, setParams] = useSearchParams();
    const space =
        workspaces?.find((w) => w.id === params.get("space")) ??
        (!params.get("space") ? workspaces?.[0] : undefined);
    const view: View =
            params.get("view") === "release"
                ? "release"
                : params.get("view") === "calendar"
                  ? "calendar"
                  : "change",
        id = params.get("id"),
        relatedType = params.get("relatedType"),
        relatedId = params.get("relatedId");
    function navigate(v: View, nextId?: string, nextSpace = space?.id, keep = true) {
        const p = new URLSearchParams({ view: v });
        if (nextSpace) p.set("space", nextSpace);
        if (nextId) p.set("id", nextId);
        if (keep && v !== "release" && relatedType && relatedId) {
            p.set("relatedType", relatedType);
            p.set("relatedId", relatedId);
        }
        setParams(p);
    }
    return (
        <main className="tm-feature-page inventory-page changes-page">
            <header className="tm-page-heading">
                <div>
                    <h1>Changes & releases</h1>
                    <p className="tm-page-subtitle">
                        Plan changes, review risk, coordinate releases and record deployment
                        evidence.
                    </p>
                </div>
                <Select
                    aria-label="Select Space"
                    className="inv-space"
                    value={space?.id}
                    placeholder="Select Space"
                    loading={!workspaces}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    onChange={(v) => navigate(view, undefined, v, false)}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    message={error}
                    action={<Button onClick={reload}>Retry</Button>}
                />
            )}
            {!workspaces && !error ? (
                <Skeleton active />
            ) : space && account ? (
                <>
                    <Space wrap className="inv-navigation">
                        <Segmented<View>
                            value={view}
                            onChange={(v) => navigate(v)}
                            options={[
                                { value: "change", label: "Changes" },
                                { value: "release", label: "Releases" },
                                { value: "calendar", label: "Change calendar" },
                            ]}
                        />
                        <Link to={"/inventory?space=" + space.id}>Inventory</Link>
                    </Space>
                    {relatedType && relatedId && view !== "release" && (
                        <Alert
                            className="cr-filter"
                            type="info"
                            message="Showing changes linked to the selected record."
                            action={
                                <Button onClick={() => navigate(view, undefined, space.id, false)}>
                                    Show all
                                </Button>
                            }
                        />
                    )}
                    <WorkspaceView
                        key={space.id}
                        space={space.id}
                        user={account.id}
                        manager={["owner", "admin"].includes(space.role)}
                        navigate={navigate}
                        view={view}
                        id={id}
                        relatedType={relatedType}
                        relatedId={relatedId}
                    />
                </>
            ) : (
                <Card>
                    <Empty description="Join or select a Space to manage changes">
                        <Link to="/spaces">
                            <Button>Manage Spaces</Button>
                        </Link>
                    </Empty>
                </Card>
            )}
        </main>
    );
}
