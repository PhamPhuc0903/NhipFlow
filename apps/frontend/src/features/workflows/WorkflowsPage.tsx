import { useLocale } from "../../i18n/LocaleContext";
import {
    ApartmentOutlined,
    ArrowRightOutlined,
    CopyOutlined,
    DeleteOutlined,
    EditOutlined,
    FileTextOutlined,
    PlusOutlined,
    ReloadOutlined,
    SyncOutlined,
    ThunderboltOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Card,
    Empty,
    Popconfirm,
    Select,
    Skeleton,
    Space,
    Tabs,
    Tag,
    Tooltip,
    message,
} from "antd";
import type {
    AutomationRule,
    RecurringTask,
    TaskWorkspace,
    TicketTemplate,
    WorkflowData,
    WorkspaceMember,
} from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { workflowApi, type WorkflowKind } from "./WorkflowApi";
import { WorkflowEditor, type EditorMode, type WorkflowRecord } from "./WorkflowEditor";
import { pretty } from "./WorkflowLabels";
import "./Workflows.css";

function RuleDescription({ rule }: { rule: AutomationRule }) {
    const { t: tr } = useLocale();
    return (
        <div className="workflow-flow">
            <span>
                <span className="workflow-flow-label">{tr("When")}</span>
                {rule.trigger === "created"
                    ? "Ticket created" +
                      (rule.targetStatus ? " · " + pretty(rule.targetStatus) : "")
                    : "Enters " + pretty(rule.targetStatus ?? "")}
            </span>
            {rule.conditionPriority && (
                <span>
                    <span className="workflow-flow-label">{tr("If")}</span>
                    {pretty(rule.conditionPriority)} {tr("priority")}
                </span>
            )}
            <ArrowRightOutlined className="workflow-arrow" />
            <span>
                <span className="workflow-flow-label">{tr("Then")}</span>
                {rule.action.kind === "priority"
                    ? "Set " + pretty(rule.action.priority) + " priority"
                    : "Set due in " + rule.action.days + " days (if missing)"}
            </span>
        </div>
    );
}

function SpaceWorkflows({
    space,
    tab,
    setTab,
}: {
    space: TaskWorkspace;
    tab: WorkflowKind;
    setTab: (tab: WorkflowKind) => void;
}) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<WorkflowData | null>(null);
    const [members, setMembers] = useState<WorkspaceMember[]>([]);
    const [error, setError] = useState("");
    const [revision, setRevision] = useState(0);
    const [editor, setEditor] = useState<{ mode: EditorMode; item?: WorkflowRecord } | null>(null);
    const [busy, setBusy] = useState(false);
    const nav = useNavigate();
    const [msg, holder] = message.useMessage();
    const manage = space.role === "owner" || space.role === "admin";
    const write = space.role !== "viewer";
    const active = tab === "rules" && !manage ? "templates" : tab;
    useEffect(() => {
        const c = new AbortController();
        async function load() {
            try {
                const [result, people] = await Promise.all([
                    workflowApi.list(space.id, c.signal),
                    ticketApi.members(space.id, c.signal),
                ]);
                if (!c.signal.aborted) {
                    setData(result);
                    setMembers(people);
                    setError("");
                }
            } catch (e) {
                if (!c.signal.aborted) setError(ticketError(e));
            }
        }
        void load();
        const timer = window.setInterval(() => void load(), 30000);
        return () => {
            c.abort();
            window.clearInterval(timer);
        };
    }, [space.id, revision]);
    const refresh = () => setRevision((n) => n + 1);
    async function mutate(action: () => Promise<unknown>, done: string) {
        if (busy) return;
        setBusy(true);
        try {
            await action();
            void msg.success(done);
            refresh();
        } catch (e) {
            void msg.error(ticketError(e));
            refresh();
        } finally {
            setBusy(false);
        }
    }
    const edit = (mode: EditorMode, item?: WorkflowRecord) => setEditor({ mode, item });
    const remove = (kind: WorkflowKind, id: string) => (
        <Popconfirm
            title={tr("Delete this configuration?")}
            description={tr("Previously created tickets are kept.")}
            okText={tr("Delete")}
            okButtonProps={{ danger: true }}
            onConfirm={() => mutate(() => workflowApi.remove(space.id, kind, id), "Deleted")}
            disabled={busy}
        >
            <Button
                type="text"
                danger
                size="small"
                icon={<DeleteOutlined />}
                aria-label={tr("Delete configuration")}
                disabled={busy}
            />
        </Popconfirm>
    );
    const editButton = (kind: EditorMode, item: WorkflowRecord) => (
        <Tooltip title={tr("Edit")}>
            <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                aria-label={"Edit " + item.name}
                onClick={() => edit(kind, item)}
                disabled={busy}
            />
        </Tooltip>
    );
    const toggle = (kind: "recurring" | "rules", item: RecurringTask | AutomationRule) => {
        const canToggle = kind === "rules" ? manage : item.enabled || write;
        return (
            <Popconfirm
                title={
                    item.enabled
                        ? tr("Pause this configuration?")
                        : tr("Enable this configuration?")
                }
                description={
                    kind === "recurring" && !item.enabled
                        ? "If the next date has passed, one ticket will be created on the next worker scan."
                        : undefined
                }
                onConfirm={() =>
                    mutate(
                        () =>
                            workflowApi.state(
                                space.id,
                                kind,
                                item.id,
                                !item.enabled,
                                "revision" in item ? item.revision : undefined,
                            ),
                        item.enabled ? "Paused" : "Enabled",
                    )
                }
                disabled={!canToggle || busy}
            >
                <Button size="small" disabled={!canToggle || busy}>
                    {item.enabled ? tr("Pause") : tr("Enable")}
                </Button>
            </Popconfirm>
        );
    };
    const chip = (enabled: boolean) => (
        <Tag color={enabled ? "green" : "default"}>{enabled ? tr("Active") : tr("Paused")}</Tag>
    );
    function templateCard(t: TicketTemplate) {
        const d = t.draft;
        return (
            <Card key={t.id} className="workflow-template">
                <div className="workflow-card-top">
                    <span className="workflow-symbol">
                        <FileTextOutlined />
                    </span>
                    {manage && (
                        <Space size={4}>
                            {editButton("templates", t)}
                            {remove("templates", t.id)}
                        </Space>
                    )}
                </div>
                <h3>{t.name}</h3>
                <strong className="workflow-ticket-title">{d.title}</strong>
                <p className="workflow-description">{d.description || tr("No description")}</p>
                <div className="workflow-meta">
                    <Tag>
                        {pretty(d.priority)} {tr("priority")}
                    </Tag>
                    {d.estimate !== null && (
                        <Tag>
                            {d.estimate}
                            {tr("h")}
                        </Tag>
                    )}
                    {!!d.assignees.length && (
                        <Tag>
                            {d.assignees.length} {tr("assigned")}
                        </Tag>
                    )}
                </div>
                <div className="workflow-tags">
                    {d.tags.slice(0, 4).map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                    ))}
                    {d.tags.length > 4 && <Tag>+{d.tags.length - 4}</Tag>}
                </div>
                {write && (
                    <Button
                        block
                        icon={<CopyOutlined />}
                        onClick={() => edit("use", t)}
                        disabled={busy}
                    >
                        {tr("Use template")}
                    </Button>
                )}
            </Card>
        );
    }
    function recurringRow(t: RecurringTask) {
        return (
            <Card key={t.id} className="workflow-row">
                <div className="workflow-row-header">
                    <span className="workflow-symbol">
                        <SyncOutlined />
                    </span>
                    <div className="workflow-row-info">
                        <h3>
                            {t.name} {chip(t.enabled)}
                        </h3>
                        <p>{t.draft.title}</p>
                    </div>
                    <Space size={4} wrap>
                        {toggle("recurring", t)}
                        {write && editButton("recurring", t)}
                        {remove("recurring", t.id)}
                    </Space>
                </div>
                <div className="workflow-details">
                    <div>
                        <small>{tr("Repeats")}</small>
                        <strong>{pretty(t.cadence)}</strong>
                    </div>
                    <div>
                        <small>{tr("Next occurrence")}</small>
                        <strong>{t.nextDate}</strong>
                    </div>
                    <div>
                        <small>{tr("Deadline")}</small>
                        <strong>
                            {t.dueDays === null
                                ? tr("None")
                                : t.dueDays === 0
                                  ? tr("Same day")
                                  : "+" + t.dueDays + " days"}
                        </strong>
                    </div>
                    <div>
                        <small>{tr("Tickets created")}</small>
                        <strong>{t.runCount}</strong>
                    </div>
                </div>
                {t.lastError && (
                    <Alert type="warning" showIcon message={"Paused: " + t.lastError} />
                )}
                {t.lastRunDate && (
                    <div className="workflow-last">
                        {tr("Last run:")} {t.lastRunDate}{" "}
                        {t.lastTicketId && (
                            <Link to={"/tasks/tickets/" + t.lastTicketId}>
                                {tr("Open ticket")} <ArrowRightOutlined />
                            </Link>
                        )}
                    </div>
                )}
            </Card>
        );
    }
    function ruleRow(r: AutomationRule) {
        return (
            <Card key={r.id} className="workflow-row">
                <div className="workflow-row-header">
                    <span className="workflow-symbol">
                        <ThunderboltOutlined />
                    </span>
                    <div className="workflow-row-info">
                        <h3>
                            {r.name} {chip(r.enabled)}
                        </h3>
                        <p>
                            {r.runCount} {r.runCount === 1 ? tr("change") : tr("changes")} applied
                            {r.lastRunAt ? " · Last run " + r.lastRunAt : " · Not run yet"}
                        </p>
                    </div>
                    <Space size={4} wrap>
                        {toggle("rules", r)}
                        {editButton("rules", r)}
                        {remove("rules", r.id)}
                    </Space>
                </div>
                <RuleDescription rule={r} />
            </Card>
        );
    }
    const section = {
        templates: {
            title: tr("Ticket templates"),
            description: "Reusable ticket drafts shared with this Space.",
            button: "New template",
            canAdd: manage,
        },
        recurring: {
            title: tr("Recurring tasks"),
            description: "Your personal schedules create tickets automatically in this Space.",
            button: "New recurring task",
            canAdd: write,
        },
        rules: {
            title: tr("Automation rules"),
            description:
                "When an authorized user creates or moves a ticket, apply a configured action. Oldest matching rule wins for each field.",
            button: "New rule",
            canAdd: manage,
        },
    }[active];
    const rows = data ? data[active] : [];
    return (
        <>
            {holder}
            <div className="workflow-tabs">
                <Tabs
                    activeKey={active}
                    onChange={(key) => setTab(key as WorkflowKind)}
                    items={[
                        {
                            key: "templates",
                            label: (
                                <span>
                                    <FileTextOutlined /> {tr("Templates")}
                                    {data ? " (" + data.templates.length + ")" : ""}
                                </span>
                            ),
                        },
                        {
                            key: "recurring",
                            label: (
                                <span>
                                    <SyncOutlined /> {tr("Recurring")}
                                    {data ? " (" + data.recurring.length + ")" : ""}
                                </span>
                            ),
                        },
                        ...(manage
                            ? [
                                  {
                                      key: "rules",
                                      label: (
                                          <span>
                                              <ThunderboltOutlined /> {tr("Rules")}
                                              {data ? " (" + data.rules.length + ")" : ""}
                                          </span>
                                      ),
                                  },
                              ]
                            : []),
                    ]}
                />
                <Tooltip title={tr("Refresh workflows")}>
                    <Button
                        icon={<ReloadOutlined />}
                        aria-label={tr("Refresh workflows")}
                        onClick={refresh}
                    />
                </Tooltip>
            </div>
            <div className="workflow-section-heading">
                <div>
                    <h2>{section.title}</h2>
                    <p>{section.description}</p>
                </div>
                {section.canAdd && (
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => edit(active)}
                        disabled={!data || !!error || busy}
                    >
                        {section.button}
                    </Button>
                )}
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={
                        <Button size="small" onClick={refresh}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {!data && !error && <Skeleton active />}
            {data &&
                !error &&
                (rows.length ? (
                    <div className={active === "templates" ? "workflow-grid" : "workflow-list"}>
                        {active === "templates"
                            ? data.templates.map(templateCard)
                            : active === "recurring"
                              ? data.recurring.map(recurringRow)
                              : data.rules.map(ruleRow)}
                    </div>
                ) : (
                    <Card>
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={"No " + section.title.toLowerCase() + " yet"}
                        >
                            {section.canAdd && (
                                <Button onClick={() => edit(active)}>{section.button}</Button>
                            )}
                        </Empty>
                    </Card>
                ))}
            {editor && data && (
                <WorkflowEditor
                    key={editor.mode + ":" + (editor.item?.id ?? "new")}
                    mode={editor.mode}
                    item={editor.item}
                    space={space.id}
                    today={data.today}
                    members={members}
                    templates={data.templates}
                    onClose={() => setEditor(null)}
                    onSaved={() => {
                        setEditor(null);
                        void msg.success("Configuration saved");
                        refresh();
                    }}
                    onTicket={(id) => nav("/tasks/tickets/" + id)}
                />
            )}
        </>
    );
}

export default function WorkflowsPage() {
    const { t: tr } = useLocale();
    const { workspaces, error } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const selected = params.get("space");
    const space = selected ? workspaces?.find((s) => s.id === selected) : workspaces?.[0];
    const rawTab = params.get("tab");
    const tab: WorkflowKind = rawTab === "recurring" || rawTab === "rules" ? rawTab : "templates";
    return (
        <div className="tm-feature-page workflows-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Workflows")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Standardize recurring work and automate routine ticket updates.")}
                    </p>
                </div>
                <div className="workflow-space-select">
                    <ApartmentOutlined />
                    <Select
                        aria-label={tr("Workflow space")}
                        value={space?.id}
                        options={(workspaces ?? []).map((s) => ({ value: s.id, label: s.name }))}
                        placeholder={tr("Choose a Space")}
                        onChange={(id) => setParams({ space: id, tab })}
                    />
                </div>
            </div>
            {error && <Alert type="error" showIcon message={error} />}
            {workspaces === null && !error && <Skeleton active />}
            {workspaces && space ? (
                <SpaceWorkflows
                    key={space.id}
                    space={space}
                    tab={tab}
                    setTab={(next) => setParams({ space: space.id, tab: next }, { replace: true })}
                />
            ) : (
                workspaces && (
                    <Card>
                        <Empty
                            description={
                                workspaces.length
                                    ? tr("This Space is unavailable. Choose another Space.")
                                    : tr("Create a Space to get started.")
                            }
                        >
                            <Link to="/spaces">{tr("Go to Spaces")}</Link>
                        </Empty>
                    </Card>
                )
            )}
        </div>
    );
}
