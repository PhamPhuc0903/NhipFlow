import dayjs from "dayjs";
import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Popconfirm,
    Segmented,
    Skeleton,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from "antd";
import {
    ArrowLeftOutlined,
    EditOutlined,
    PlusOutlined,
    ReloadOutlined,
    LinkOutlined,
    CopyOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { CaseDetail, CaseEvent, CaseMember, CasePostmortem, CaseTicket } from "@ticket/shared";
import { incidentApi } from "./IncidentApi";
import {
    CaseEditor,
    FollowupDialog,
    LinkPicker,
    SeverityTag,
    StateTag,
    TransitionDialog,
} from "./IncidentControls";
import { statusText } from "./IncidentLabels";
import { ticketError } from "../tickets/TicketApi";

const date = (s: string | null) =>
    s ? new Date(s).toLocaleString(dayjs.locale() === "vi" ? "vi-VN" : "en-US") : "—";
const blank = { impact: "", rootCause: "", resolution: "", lessons: "", prevention: "" };
const postFields: [keyof CasePostmortem, string][] = [
    ["impact", "Customer / business impact"],
    ["rootCause", "Root cause"],
    ["resolution", "Resolution and recovery"],
    ["lessons", "Lessons learned"],
    ["prevention", "Preventive actions"],
];
function Postmortem({
    record,
    save,
    busy,
}: {
    record: CaseDetail;
    save: (v: CasePostmortem, publish: boolean) => Promise<void>;
    busy: boolean;
}) {
    const { t: tr } = useLocale();
    const [form] = Form.useForm<CasePostmortem>();
    const writable = record.canWrite && !record.publishedAt;
    async function copy() {
        const p = record.postmortem;
        if (!p) return;
        try {
            await navigator.clipboard.writeText(
                [
                    "# Post-mortem: " + record.title,
                    "Status: " + (record.publishedAt ? "Published" : "Draft"),
                    "Severity: " + record.severity,
                    "Resolved: " + date(record.resolvedAt),
                    ...postFields.map(([key, label]) => "## " + label + "\n" + p[key]),
                ].join("\n\n"),
            );
            message.success("Report copied");
        } catch {
            message.error("Clipboard unavailable");
        }
    }
    return (
        <Card
            title={tr("Post-mortem")}
            extra={
                <Space wrap>
                    <Tag color={record.publishedAt ? "green" : "default"}>
                        {record.publishedAt ? tr("Published") : tr("Draft")}
                    </Tag>
                    {record.postmortem && (
                        <Button icon={<CopyOutlined />} onClick={() => void copy()}>
                            {tr("Copy report")}
                        </Button>
                    )}
                </Space>
            }
        >
            {record.publishedAt ? (
                <Alert
                    type="success"
                    showIcon
                    message={
                        "Published " +
                        date(record.publishedAt) +
                        ". Read-only until this incident is reopened."
                    }
                />
            ) : (
                <Alert
                    type="info"
                    showIcon
                    message="Draft the report during investigation. Resolve the incident and complete all five sections to publish."
                />
            )}
            <Form
                form={form}
                layout="vertical"
                className="inc-form"
                initialValues={record.postmortem ?? blank}
                disabled={busy}
            >
                {postFields.map(([key, label]) => (
                    <Form.Item key={key} name={key} label={label}>
                        <Input.TextArea
                            rows={4}
                            maxLength={4000}
                            showCount={writable}
                            readOnly={!writable}
                        />
                    </Form.Item>
                ))}
                {writable && (
                    <div className="inc-actions">
                        <Button
                            loading={busy}
                            onClick={() => void save(form.getFieldsValue(), false)}
                        >
                            {tr("Save draft")}
                        </Button>
                        <Popconfirm
                            title={tr("Publish this post-mortem?")}
                            description="The report will be read-only until the incident is reopened."
                            onConfirm={() => save(form.getFieldsValue(), true)}
                            disabled={record.status !== "resolved" || busy}
                        >
                            <Button
                                type="primary"
                                disabled={record.status !== "resolved"}
                                loading={busy}
                            >
                                {tr("Publish report")}
                            </Button>
                        </Popconfirm>
                    </div>
                )}
            </Form>
        </Card>
    );
}
export function IncidentDetail({
    space,
    id,
    members,
    user,
    manager,
    back,
    open,
}: {
    space: string;
    id: string;
    members: CaseMember[];
    user: string;
    manager: boolean;
    back: () => void;
    open: (id: string, kind: "incident" | "problem") => void;
}) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<CaseDetail | null>(null),
        [error, setError] = useState(""),
        [tick, setTick] = useState(0);
    const [busy, setBusy] = useState(false),
        [tab, setTab] = useState("Overview"),
        [dialog, setDialog] = useState<"edit" | "status" | "followup" | null>(null);
    const [note, setNote] = useState(""),
        [relation, setRelation] = useState<"related" | "follow_up">("related");
    const [history, setHistory] = useState<CaseEvent[]>([]),
        [historyPage, setHistoryPage] = useState(1),
        [more, setMore] = useState(false),
        [loadingHistory, setLoadingHistory] = useState(false);
    function apply(r: CaseDetail) {
        setData(r);
        setHistory(r.events);
        setHistoryPage(1);
        setMore(r.eventsMore);
    }
    useEffect(() => {
        const c = new AbortController();
        incidentApi
            .detail(space, id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    apply(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, id, tick]);
    async function run(fn: () => Promise<CaseDetail>) {
        setBusy(true);
        setError("");
        try {
            apply(await fn());
            message.success(tr("Saved"));
            return true;
        } catch (e) {
            setError(ticketError(e));
            return false;
        } finally {
            setBusy(false);
        }
    }
    async function older() {
        setLoadingHistory(true);
        try {
            const r = await incidentApi.events(space, id, historyPage + 1);
            setHistory((old) => [
                ...old,
                ...r.items.filter((item) => !old.some((e) => e.id === item.id)),
            ]);
            setHistoryPage((n) => n + 1);
            setMore(r.hasMore);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setLoadingHistory(false);
        }
    }
    function reload() {
        setError("");
        setTick((t) => t + 1);
    }
    if (!data)
        return (
            <>
                <Button icon={<ArrowLeftOutlined />} onClick={back}>
                    {tr("Back to records")}
                </Button>
                {error ? (
                    <Alert
                        type="error"
                        showIcon
                        message={error}
                        action={<Button onClick={reload}>{tr("Retry")}</Button>}
                    />
                ) : (
                    <Skeleton active />
                )}
            </>
        );
    const record = data;
    const close = () => setDialog(null);
    const saved = (r: CaseDetail) => {
        apply(r);
        close();
        setError("");
        message.success(tr("Saved"));
    };
    return (
        <section className="inc-detail">
            <div className="inc-detail-bar">
                <Button icon={<ArrowLeftOutlined />} onClick={back}>
                    {tr("All")} {record.kind}s
                </Button>
                <Button icon={<ReloadOutlined />} onClick={reload}>
                    {tr("Reload")}
                </Button>
            </div>
            <Card className="inc-hero">
                <div className="inc-detail-bar">
                    <Space wrap>
                        <Typography.Text type="secondary">
                            {record.kind === "incident" ? "INC" : "PRB"}-
                            {record.id.slice(0, 8).toUpperCase()}
                        </Typography.Text>
                        <SeverityTag value={record.severity} />
                        <StateTag value={record.status} />
                    </Space>
                    {record.canWrite && (
                        <Space wrap>
                            <Button icon={<EditOutlined />} onClick={() => setDialog("edit")}>
                                {tr("Edit")}
                            </Button>
                            <Button type="primary" onClick={() => setDialog("status")}>
                                {record.status === "resolved" ? tr("Reopen") : tr("Change status")}
                            </Button>
                        </Space>
                    )}
                </div>
                <h2>{record.title}</h2>
                <Link
                    to={
                        "/inventory?" +
                        new URLSearchParams({ space, relatedType: "case", relatedId: record.id })
                    }
                >
                    {tr("Related assets & services")}
                </Link>
                <span> · </span>
                <Link
                    to={
                        "/changes?" +
                        new URLSearchParams({ space, relatedType: "case", relatedId: record.id })
                    }
                >
                    {tr("Related changes")}
                </Link>
                <div className="inc-meta">
                    <div>
                        <span>{record.kind === "incident" ? tr("Commander") : tr("Owner")}</span>
                        <b>{record.ownerName ?? tr("Unassigned")}</b>
                    </div>
                    <div>
                        <span>{tr("Recorded")}</span>
                        <b>{date(record.createdAt)}</b>
                    </div>
                    <div>
                        <span>{tr("Resolved")}</span>
                        <b>{date(record.resolvedAt)}</b>
                    </div>
                </div>
            </Card>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={reload}>{tr("Reload")}</Button>}
                />
            )}
            <Segmented
                value={tab}
                options={[
                    "Overview",
                    "Timeline",
                    "Linked work",
                    ...(record.kind === "incident" ? ["Post-mortem"] : []),
                ]}
                onChange={setTab}
            />
            {tab === "Overview" && (
                <>
                    <div className="inc-columns">
                        <Card
                            title={
                                record.kind === "incident"
                                    ? tr("Impact / summary")
                                    : tr("Description")
                            }
                        >
                            <div className="inc-prose">
                                {record.summary || tr("No description recorded.")}
                            </div>
                        </Card>
                        {record.kind === "incident" ? (
                            <Card
                                title={tr("Related problem")}
                                extra={
                                    record.problem && (
                                        <Button
                                            type="link"
                                            onClick={() => open(record.problem!.id, "problem")}
                                        >
                                            {tr("Open problem")}
                                        </Button>
                                    )
                                }
                            >
                                {record.problem ? (
                                    <div>
                                        <b>{record.problem.title}</b>
                                        {record.canWrite && (
                                            <Popconfirm
                                                title={tr("Remove problem link?")}
                                                onConfirm={() =>
                                                    run(() =>
                                                        incidentApi.problem(
                                                            space,
                                                            id,
                                                            null,
                                                            record.revision,
                                                        ),
                                                    )
                                                }
                                            >
                                                <Button type="link" danger>
                                                    {tr("Remove link")}
                                                </Button>
                                            </Popconfirm>
                                        )}
                                    </div>
                                ) : (
                                    <Typography.Text type="secondary">
                                        {tr("No underlying problem linked.")}
                                    </Typography.Text>
                                )}
                                {record.canWrite && (
                                    <div className="inc-form">
                                        <LinkPicker
                                            space={space}
                                            type="problems"
                                            disabled={busy}
                                            onPick={(p) =>
                                                void run(() =>
                                                    incidentApi.problem(
                                                        space,
                                                        id,
                                                        p,
                                                        record.revision,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                )}
                            </Card>
                        ) : (
                            <Card title={tr("Root cause & workaround")}>
                                <Typography.Text type="secondary">
                                    {tr("Root cause")}
                                </Typography.Text>
                                <div className="inc-prose">
                                    {record.rootCause || tr("Not identified yet.")}
                                </div>
                                <Typography.Text type="secondary">
                                    {tr("Workaround")}
                                </Typography.Text>
                                <div className="inc-prose">
                                    {record.workaround || tr("No workaround recorded.")}
                                </div>
                            </Card>
                        )}
                    </div>
                    {record.kind === "problem" && (
                        <Card title={tr("Related incidents")}>
                            {record.relatedIncidents.length ? (
                                <Table
                                    size="small"
                                    rowKey="id"
                                    dataSource={record.relatedIncidents}
                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                    scroll={{ x: 450 }}
                                    columns={[
                                        {
                                            title: tr("Incident"),
                                            dataIndex: "title",
                                            render: (t: string, r) => (
                                                <Button
                                                    type="link"
                                                    className="inc-title-link"
                                                    onClick={() => open(r.id, "incident")}
                                                >
                                                    {t}
                                                </Button>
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
                                    ]}
                                />
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No incidents linked to this problem")}
                                />
                            )}
                            {record.relatedIncidentsMore && (
                                <Typography.Text type="secondary">
                                    Showing the 100 most recently updated linked incidents.
                                </Typography.Text>
                            )}
                        </Card>
                    )}
                </>
            )}
            {tab === "Timeline" && (
                <Card title={tr("Activity timeline")}>
                    {record.canWrite && (
                        <div className="inc-note">
                            <Input.TextArea
                                aria-label={tr("Timeline update")}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                rows={3}
                                maxLength={4000}
                                placeholder={tr("Add an investigation or recovery update…")}
                            />
                            <Button
                                type="primary"
                                disabled={!note.trim()}
                                loading={busy}
                                onClick={async () => {
                                    if (await run(() => incidentApi.note(space, id, note)))
                                        setNote("");
                                }}
                            >
                                {tr("Add update")}
                            </Button>
                        </div>
                    )}
                    <div className="inc-timeline">
                        {history.map((e) => (
                            <div key={e.id} className="inc-event">
                                <div className="inc-event-dot" />
                                <div>
                                    <Space wrap>
                                        <b>{e.actorName ?? tr("Former member")}</b>
                                        <Tag>{statusText(e.kind)}</Tag>
                                        <Typography.Text type="secondary">
                                            {date(e.createdAt)}
                                        </Typography.Text>
                                    </Space>
                                    <p>{e.body}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                    {more && (
                        <Button loading={loadingHistory} onClick={() => void older()}>
                            {tr("Load older updates")}
                        </Button>
                    )}
                </Card>
            )}
            {tab === "Linked work" && (
                <Card
                    title={tr("Linked tickets")}
                    extra={
                        record.canWrite && (
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => setDialog("followup")}
                            >
                                {tr("New follow-up")}
                            </Button>
                        )
                    }
                >
                    <Alert
                        type="info"
                        showIcon
                        message="Only tickets you can currently access are listed. Linking does not grant access, change ticket status or automatically close the record."
                    />
                    {record.canWrite && (
                        <div className="inc-link-row">
                            <Segmented
                                value={relation}
                                options={[
                                    { label: tr("Related"), value: "related" },
                                    { label: tr("Follow-up"), value: "follow_up" },
                                ]}
                                onChange={setRelation}
                            />
                            <LinkPicker
                                space={space}
                                type="tickets"
                                disabled={busy}
                                onPick={(ticket) =>
                                    void run(() => incidentApi.link(space, id, ticket, relation))
                                }
                            />
                        </div>
                    )}
                    <Table
                        size="small"
                        rowKey="id"
                        dataSource={record.tickets}
                        pagination={{ pageSize: 8, hideOnSinglePage: true }}
                        scroll={{ x: 470 }}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("No visible linked tickets")}
                                />
                            ),
                        }}
                        columns={[
                            {
                                title: tr("Ticket"),
                                dataIndex: "title",
                                render: (title: string, r: CaseTicket) => (
                                    <Link to={"/tasks/tickets/" + r.id}>{title}</Link>
                                ),
                            },
                            {
                                title: tr("Relationship"),
                                dataIndex: "relation",
                                render: (v: string) => (
                                    <Tag color={v === "follow_up" ? "blue" : "default"}>
                                        {v === "follow_up" ? tr("Follow-up") : tr("Related")}
                                    </Tag>
                                ),
                            },
                            {
                                title: tr("Status"),
                                dataIndex: "status",
                                render: (v: string) => <StateTag value={v} />,
                            },
                            ...(record.canWrite
                                ? [
                                      {
                                          title: "",
                                          key: "action",
                                          render: (_: unknown, r: CaseTicket) => (
                                              <Popconfirm
                                                  title={tr("Unlink ticket?")}
                                                  description="The original ticket will not be deleted."
                                                  onConfirm={() =>
                                                      run(() => incidentApi.unlink(space, id, r.id))
                                                  }
                                              >
                                                  <Button
                                                      size="small"
                                                      type="text"
                                                      danger
                                                      icon={<LinkOutlined />}
                                                  >
                                                      {tr("Unlink")}
                                                  </Button>
                                              </Popconfirm>
                                          ),
                                      },
                                  ]
                                : []),
                        ]}
                    />
                </Card>
            )}
            {tab === "Post-mortem" && record.kind === "incident" && (
                <Postmortem
                    key={record.revision}
                    record={record}
                    busy={busy}
                    save={async (p, publish) => {
                        await run(() =>
                            incidentApi.postmortem(space, id, p, publish, record.revision),
                        );
                    }}
                />
            )}
            {dialog === "edit" && (
                <CaseEditor
                    space={space}
                    kind={record.kind}
                    record={record}
                    members={members}
                    user={user}
                    manager={manager}
                    close={close}
                    saved={saved}
                />
            )}
            {dialog === "status" && (
                <TransitionDialog space={space} record={record} close={close} saved={saved} />
            )}
            {dialog === "followup" && (
                <FollowupDialog
                    space={space}
                    record={record}
                    members={members}
                    user={user}
                    close={close}
                    saved={() => {
                        close();
                        reload();
                        message.success("Follow-up ticket created");
                    }}
                />
            )}
        </section>
    );
}
