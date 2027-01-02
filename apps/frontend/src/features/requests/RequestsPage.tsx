import {
    ArrowRightOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    EditOutlined,
    FileTextOutlined,
    InboxOutlined,
    LinkOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Card,
    Drawer,
    Empty,
    Input,
    Pagination,
    Segmented,
    Select,
    Skeleton,
    Space,
    Tag,
    message,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type {
    RequestDetail,
    RequestEntry,
    RequestForm,
    RequestQueue,
    TaskWorkspace,
} from "@ticket/shared";
import { useLiveRevision } from "../realtime/LiveStore";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import { RequestFormEditor } from "./RequestFormEditor";
import { RequestSubmit } from "./RequestSubmit";
import { GovernanceBadges, RequestGovernancePanel } from "./RequestGovernancePanel";
import { requestApi } from "./RequestApi";
import "./Requests.css";
import "../portal/Portal.css";
import { AgentConversation } from "../portal/PortalConversation";

import { getPriorityAppearance } from "../tickets/TicketStatuses";

const niceDate = (value: string) =>
    new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function QueueDetail({
    space,
    id,
    close,
    changed,
}: {
    space: string;
    id: string;
    close: () => void;
    changed: () => void;
}) {
    const [data, setData] = useState<RequestDetail | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const live = useLiveRevision();
    const [clockTick, setClockTick] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setClockTick((n) => n + 1), 30000);
        return () => window.clearInterval(timer);
    }, []);
    useEffect(() => {
        const c = new AbortController();
        requestApi
            .detail(space, id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) setData(r);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, id, live, clockTick]);
    async function mark() {
        if (!data || busy) return;
        setBusy(true);
        setError("");
        try {
            setData(await requestApi.review(space, id, !data.reviewedAt));
            changed();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Drawer open title="Request details" size={520} onClose={close}>
            {error && <Alert type="error" showIcon className="request-alert" message={error} />}
            {data ? (
                <div className="request-detail">
                    <Tag color={data.reviewedAt ? "green" : "orange"}>
                        {data.reviewedAt ? "Reviewed" : "New"}
                    </Tag>
                    <h2>{data.title}</h2>
                    <p>
                        {data.formName} · {niceDate(data.createdAt)}
                    </p>
                    <div className="request-detail-meta">
                        <span>Requested by</span>
                        <strong>{data.requesterName}</strong>
                        <span>Initial reviewer</span>
                        <strong>{data.reviewerName}</strong>
                        <span>Ticket stage</span>
                        <strong>{data.stageLabel}</strong>
                        <span>Priority</span>
                        <Tag style={getPriorityAppearance(data.priority)}>{data.priority}</Tag>
                    </div>
                    <RequestGovernancePanel
                        space={space}
                        data={data}
                        changed={(r) => {
                            setData(r);
                            changed();
                        }}
                    />
                    {data.portal && <AgentConversation key={data.id} space={space} id={data.id} />}
                    <h3>Original submission</h3>
                    <div className="request-answer">
                        <strong>Title</strong>
                        <p>{data.submittedTitle}</p>
                    </div>
                    <div className="request-answer">
                        <strong>Description</strong>
                        <p>{data.description || "—"}</p>
                    </div>
                    {data.answers.map((a) => (
                        <div key={a.label} className="request-answer">
                            <strong>{a.label}</strong>
                            <p>{a.value || "—"}</p>
                        </div>
                    ))}
                    {data.reviewedAt && (
                        <p>
                            Reviewed by {data.reviewedBy || "Former member"} ·{" "}
                            {niceDate(data.reviewedAt)}
                        </p>
                    )}
                    <Space wrap>
                        <Link to={"/spaces/" + space + "/tickets/" + data.ticketId}>
                            <Button type="primary" icon={<ArrowRightOutlined />}>
                                Open ticket
                            </Button>
                        </Link>
                        {data.canReview && (
                            <Button
                                icon={
                                    data.reviewedAt ? (
                                        <ClockCircleOutlined />
                                    ) : (
                                        <CheckCircleOutlined />
                                    )
                                }
                                loading={busy}
                                onClick={mark}
                            >
                                {data.reviewedAt ? "Mark as new" : "Mark reviewed"}
                            </Button>
                        )}
                    </Space>
                </div>
            ) : !error ? (
                <Skeleton active />
            ) : null}
        </Drawer>
    );
}
function QueueRow({ item, open, space }: { item: RequestEntry; open: () => void; space: string }) {
    return (
        <div className="request-queue-row">
            <button className="request-queue-title" onClick={open}>
                <span className="request-icon">
                    <FileTextOutlined />
                </span>
                <span>
                    <strong>{item.title}</strong>
                    <small>
                        {item.formName} · {item.requesterName}
                    </small>
                </span>
            </button>
            <div className="request-queue-reviewer">
                <span>Reviewer</span>
                <strong>{item.reviewerName}</strong>
            </div>
            <div className="request-queue-stage">
                <Tag>{item.stageLabel}</Tag>
                <Tag style={getPriorityAppearance(item.priority)}>{item.priority}</Tag>
            </div>
            <div className="request-queue-state">
                <Tag color={item.reviewedAt ? "green" : "orange"}>
                    {item.reviewedAt ? "Reviewed" : "New"}
                </Tag>
                <GovernanceBadges value={item.governance} />
                <small>{niceDate(item.createdAt)}</small>
            </div>
            <Link
                to={"/spaces/" + space + "/tickets/" + item.ticketId}
                aria-label={"Open ticket " + item.title}
            >
                <Button type="text" icon={<ArrowRightOutlined />} />
            </Link>
        </div>
    );
}
function SpaceRequests({
    space,
    formId,
    requestId,
    onRequest,
    onForm,
    tab,
    onTab,
}: {
    space: TaskWorkspace;
    formId: string | null;
    requestId: string | null;
    onRequest: (id: string | null) => void;
    onForm: (id: string | null) => void;
    tab: string;
    onTab: (tab: string) => void;
}) {
    const { account } = useAuth(),
        navigate = useNavigate();
    const [forms, setForms] = useState<RequestForm[] | null>(null);
    const [queue, setQueue] = useState<RequestQueue | null>(null);
    const [error, setError] = useState("");
    const [queueError, setQueueError] = useState("");
    const [reload, setReload] = useState(0);
    const live = useLiveRevision();
    useEffect(() => {
        if (tab !== "queue") return;
        const timer = window.setInterval(() => setReload((n) => n + 1), 30000);
        return () => window.clearInterval(timer);
    }, [tab]);
    const [editor, setEditor] = useState<{ initial?: RequestForm } | null>(null);
    const detail = requestId;
    const [scope, setScope] = useState("all"),
        [state, setState] = useState("all"),
        [q, setQ] = useState(""),
        [page, setPage] = useState(1);
    const [msg, holder] = message.useMessage();
    const manage = space.role === "owner" || space.role === "admin";
    const refresh = () => setReload((n) => n + 1);
    useEffect(() => {
        const c = new AbortController();
        requestApi
            .forms(space.id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setForms(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space.id, reload]);
    useEffect(() => {
        if (tab !== "queue") return;
        const c = new AbortController(),
            timer = window.setTimeout(() => {
                requestApi
                    .queue(space.id, { scope, state, q, page }, c.signal)
                    .then((r) => {
                        if (!c.signal.aborted) {
                            setQueue(r);
                            setQueueError("");
                        }
                    })
                    .catch((e) => {
                        if (!c.signal.aborted) setQueueError(ticketError(e));
                    });
            }, 150);
        return () => {
            c.abort();
            window.clearTimeout(timer);
        };
    }, [space.id, scope, state, q, page, reload, tab, live]);
    const selected = forms?.find((f) => f.id === formId);
    async function copy(form: RequestForm) {
        try {
            const url = new URL("/requests", window.location.origin);
            url.searchParams.set("space", space.id);
            url.searchParams.set("form", form.id);
            await navigator.clipboard.writeText(url.toString());
            void msg.success("Form link copied");
        } catch {
            void msg.error("Unable to copy link. Open the form and copy the address bar instead.");
        }
    }
    return (
        <>
            {holder}
            <div className="request-tabs">
                <Segmented
                    value={tab}
                    options={[
                        { value: "forms", label: "Forms", icon: <FileTextOutlined /> },
                        { value: "queue", label: "Request queue", icon: <InboxOutlined /> },
                    ]}
                    onChange={(v) => onTab(String(v))}
                />
                <Space wrap>
                    <Button icon={<ReloadOutlined />} onClick={refresh}>
                        Refresh
                    </Button>
                    {manage && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setEditor({})}
                        >
                            New form
                        </Button>
                    )}
                </Space>
            </div>
            {tab === "forms" && (
                <>
                    <div className="request-section-head">
                        <div>
                            <h2>Available forms</h2>
                            <p>Submit structured requests directly to the team handling them.</p>
                        </div>
                        <span className="request-muted">{forms?.length ?? 0} forms</span>
                    </div>
                    {error && (
                        <Alert
                            type="error"
                            showIcon
                            message={error}
                            action={
                                <Button size="small" onClick={refresh}>
                                    Retry
                                </Button>
                            }
                        />
                    )}
                    {!forms && !error ? (
                        <Skeleton active />
                    ) : forms?.length ? (
                        <div className="request-grid">
                            {forms.map((f) => (
                                <Card className="request-card" key={f.id}>
                                    <div className="request-card-top">
                                        <span className="request-icon">
                                            <FileTextOutlined />
                                        </span>
                                        <Tag color={f.enabled ? "green" : "default"}>
                                            {f.enabled ? "Accepting" : "Closed"}
                                        </Tag>
                                    </div>
                                    <h3>{f.name}</h3>
                                    <p>{f.description || "No additional instructions."}</p>
                                    <div className="request-form-meta">
                                        <span>Reviewer</span>
                                        <strong>{f.reviewerName}</strong>
                                        <span>Priority</span>
                                        <Tag style={getPriorityAppearance(f.priority)}>
                                            {f.priority}
                                        </Tag>
                                        <span>Questions</span>
                                        <strong>{f.fields.length + 2}</strong>
                                        {f.governance?.approverIds.length ? (
                                            <>
                                                <span>Approvals</span>
                                                <strong>
                                                    {f.governance.approverIds.length} steps
                                                </strong>
                                            </>
                                        ) : null}
                                        {f.governance?.sla && (
                                            <>
                                                <span>SLA</span>
                                                <Tag color="blue">Enabled</Tag>
                                            </>
                                        )}
                                    </div>
                                    <div className="request-card-actions">
                                        <Button
                                            type="primary"
                                            disabled={!f.enabled || space.role === "viewer"}
                                            onClick={() => onForm(f.id)}
                                        >
                                            Open form
                                        </Button>
                                        <Button
                                            icon={<LinkOutlined />}
                                            aria-label={"Copy link for " + f.name}
                                            onClick={() => void copy(f)}
                                            disabled={!f.enabled}
                                        />
                                        {manage && (
                                            <Button
                                                icon={<EditOutlined />}
                                                aria-label={"Edit " + f.name}
                                                onClick={() => setEditor({ initial: f })}
                                            />
                                        )}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    ) : (
                        !error && (
                            <Card>
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={
                                        manage
                                            ? "Create a form to start accepting requests."
                                            : "No forms are accepting requests in this Space."
                                    }
                                >
                                    {manage && (
                                        <Button
                                            type="primary"
                                            icon={<PlusOutlined />}
                                            onClick={() => setEditor({})}
                                        >
                                            Create form
                                        </Button>
                                    )}
                                </Empty>
                            </Card>
                        )
                    )}
                </>
            )}
            {tab === "queue" && (
                <>
                    <div className="request-section-head">
                        <div>
                            <h2>Intake queue</h2>
                            <p>Review incoming requests and follow their linked tickets.</p>
                        </div>
                        <span className="request-muted">{queue?.total ?? 0} requests</span>
                    </div>
                    {queue && (
                        <div className="request-metrics" aria-label="Queue metrics">
                            {[
                                ["Awaiting approval", queue.governanceStats.pending, "gold"],
                                ["Rejected", queue.governanceStats.rejected, "default"],
                                ["SLA at risk", queue.governanceStats.atRisk, "gold"],
                                ["SLA overdue", queue.governanceStats.overdue, "red"],
                                ["Resolved on time", queue.governanceStats.met, "green"],
                                ["Resolved late", queue.governanceStats.missed, "red"],
                            ].map(([label, count, color]) => (
                                <Card key={String(label)} size="small">
                                    <span>{label}</span>
                                    <strong>
                                        <Tag color={String(color)}>{count}</Tag>
                                    </strong>
                                </Card>
                            ))}
                        </div>
                    )}
                    <Card className="request-queue">
                        <div className="request-filters">
                            <Input
                                allowClear
                                prefix={<SearchOutlined />}
                                placeholder="Search title or form"
                                aria-label="Search requests"
                                value={q}
                                maxLength={120}
                                onChange={(e) => {
                                    setQ(e.target.value);
                                    setPage(1);
                                    setQueue(null);
                                }}
                            />
                            <Select
                                aria-label="Request scope"
                                value={scope}
                                options={[
                                    { value: "all", label: "All I can access" },
                                    { value: "mine", label: "My requests" },
                                    { value: "assigned", label: "Assigned to me" },
                                    { value: "approvals", label: "My approvals" },
                                ]}
                                onChange={(v) => {
                                    setScope(v);
                                    setPage(1);
                                    setQueue(null);
                                }}
                            />
                            <Select
                                aria-label="Review state"
                                value={state}
                                options={[
                                    { value: "all", label: "All review states" },
                                    { value: "new", label: "New" },
                                    { value: "reviewed", label: "Reviewed" },
                                ]}
                                onChange={(v) => {
                                    setState(v);
                                    setPage(1);
                                    setQueue(null);
                                }}
                            />
                        </div>
                        {queueError && (
                            <Alert
                                type="error"
                                showIcon
                                message={queueError}
                                className="request-alert"
                                action={
                                    <Button size="small" onClick={refresh}>
                                        Retry
                                    </Button>
                                }
                            />
                        )}
                        {queue ? (
                            <>
                                {queue.items.length ? (
                                    queue.items.map((item) => (
                                        <QueueRow
                                            item={item}
                                            key={item.id}
                                            open={() => onRequest(item.id)}
                                            space={space.id}
                                        />
                                    ))
                                ) : (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description="No requests match these filters"
                                    />
                                )}
                                {(queue.total > 30 || page > 1) && (
                                    <Pagination
                                        className="request-pagination"
                                        current={page}
                                        total={queue.total}
                                        pageSize={30}
                                        showSizeChanger={false}
                                        onChange={(p) => {
                                            setPage(p);
                                            setQueue(null);
                                        }}
                                    />
                                )}
                            </>
                        ) : !queueError ? (
                            <Skeleton active />
                        ) : null}
                    </Card>
                </>
            )}
            {editor && account?.id && (
                <RequestFormEditor
                    space={space.id}
                    initial={editor.initial}
                    currentUser={account.id}
                    close={() => setEditor(null)}
                    saved={() => {
                        setEditor(null);
                        refresh();
                        void msg.success("Form saved");
                    }}
                />
            )}
            {selected && (
                <RequestSubmit
                    key={selected.id + ":" + selected.revision}
                    space={space.id}
                    form={selected}
                    canSubmit={space.role !== "viewer"}
                    close={() => onForm(null)}
                    done={(ticket) => {
                        onForm(null);
                        refresh();
                        void msg.success("Request submitted");
                        navigate("/spaces/" + space.id + "/tickets/" + ticket);
                    }}
                />
            )}
            {formId && forms && !selected && (
                <Drawer open title="Form unavailable" onClose={() => onForm(null)}>
                    <Empty description="This form is closed, missing, or unavailable to your account." />
                </Drawer>
            )}
            {detail && (
                <QueueDetail
                    key={detail}
                    space={space.id}
                    id={detail}
                    close={() => onRequest(null)}
                    changed={refresh}
                />
            )}
        </>
    );
}
export default function RequestsPage() {
    const { workspaces, error, reload } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const requestedSpace = params.get("space");
    const space =
        workspaces?.find((w) => w.id === requestedSpace) ??
        (!requestedSpace ? workspaces?.[0] : undefined);
    const tab = params.get("tab") === "queue" ? "queue" : "forms";
    function update(next: Record<string, string | null>) {
        const p = new URLSearchParams(params);
        for (const [k, v] of Object.entries(next)) {
            if (v === null) p.delete(k);
            else p.set(k, v);
        }
        setParams(p);
    }
    return (
        <main className="tm-feature-page requests-page">
            <header className="tm-page-heading request-header">
                <div>
                    <h1>Requests</h1>
                    <p className="tm-page-subtitle">
                        Turn incoming work into organized, trackable tickets.
                    </p>
                </div>
                <Select
                    aria-label="Select Space"
                    className="request-space-select"
                    placeholder="Select Space"
                    value={space?.id}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    loading={!workspaces}
                    onChange={(id) => update({ space: id, form: null, request: null })}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={
                        <Button size="small" onClick={reload}>
                            Retry
                        </Button>
                    }
                />
            )}
            {!workspaces && !error ? (
                <Skeleton active />
            ) : space ? (
                <SpaceRequests
                    key={space.id}
                    space={space}
                    formId={params.get("form")}
                    requestId={params.get("request")}
                    onRequest={(id) =>
                        update({ space: space.id, tab: "queue", request: id, form: null })
                    }
                    onForm={(id) => update({ space: space.id, form: id })}
                    tab={tab}
                    onTab={(t) => update({ tab: t, form: null, request: null, space: space.id })}
                />
            ) : (
                workspaces && (
                    <Card>
                        <Empty
                            description={
                                requestedSpace
                                    ? "This Space is unavailable to your account. Select another Space."
                                    : "Join or create a Space to manage requests."
                            }
                        >
                            <Link to="/spaces">
                                <Button>Manage Spaces</Button>
                            </Link>
                        </Empty>
                    </Card>
                )
            )}
        </main>
    );
}
