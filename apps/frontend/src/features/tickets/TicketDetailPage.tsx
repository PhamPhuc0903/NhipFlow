import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { GithubTicketPanel } from "../integrations/GithubTicketPanel";
import { TicketTimerPanel } from "../personal/TimerControls";
import { FollowButton } from "../personal/FollowButton";
import { TicketHistoryPanel } from "./TicketHistoryPanel";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    ArrowRightOutlined,
    CalendarOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    FlagFilled,
    DeleteOutlined,
    TagsOutlined,
    FlagOutlined,
    FolderOutlined,
    HourglassOutlined,
    MessageOutlined,
    RightOutlined,
    UserOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Dropdown,
    Input,
    Modal,
    Popover,
    Select,
    Space,
    Spin,
    Tag,
    Tabs,
    Tooltip,
} from "antd";
import type {
    Priority,
    SpaceWorkflow,
    Ticket,
    UpdateTicketInput,
    WorkspaceMember,
} from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AssigneeSelect } from "./AssigneeSelect";
import { InlineTicketField } from "./InlineTicketField";
import { estimateText, parseEstimate } from "./TicketEstimate";
import { ticketApi, ticketError } from "./TicketApi";
import { TicketAttachments } from "../attachments/TicketAttachments";
import { TicketCustomFields } from "../fields/TicketCustomFields";
import { TicketExecutionPanel } from "../agile/TicketExecutionPanel";
import { TicketComments } from "./TicketComments";
import { priorities, getStatusAppearance } from "./TicketStatuses";
import { DEFAULT_SPACE_WORKFLOW, allowsMove } from "@ticket/shared";
import { spaceWorkflowApi } from "../spaceWorkflows/SpaceWorkflowApi";
import { ShareButton } from "../resources/ShareButton";
import { stageRequirement } from "../tasks/WorkspaceView";
import { useTicketTabs } from "./TicketTabContext";
import "../tasks/Tasks.css";
import "./TicketDetail.css";

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
    return (
        <div className="detail-field">
            <div className="detail-field-label">
                {icon}
                <span>{label}</span>
            </div>
            <div className="detail-field-value">{children}</div>
        </div>
    );
}

function DateEditor({
    ticket,
    disabled,
    onSave,
}: {
    ticket: Ticket;
    disabled: boolean;
    onSave: (patch: UpdateTicketInput) => Promise<boolean>;
}) {
    const { t: tr } = useLocale();
    const [open, setOpen] = useState(false);
    const [start, setStart] = useState(ticket.startDate ?? "");
    const [due, setDue] = useState(ticket.endDate ?? "");
    const [saving, setSaving] = useState(false);
    const invalid = Boolean(start && due && start > due);
    const display = (date: string | null | undefined, fallback: string) =>
        date
            ? dayjs(date).format(dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY")
            : fallback;
    const content = (
        <div className="detail-date-editor">
            <label>
                {tr("Start date")}
                <Input
                    aria-label={tr("Start date")}
                    type="date"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                    disabled={saving}
                />
            </label>
            <label>
                {tr("Due date")}
                <Input
                    aria-label={tr("Due date")}
                    type="date"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    disabled={saving}
                />
            </label>
            {invalid && <Alert type="error" title={tr("Start date cannot be after due date.")} />}
            <Button
                type="primary"
                size="small"
                loading={saving}
                disabled={invalid}
                onClick={async () => {
                    setSaving(true);
                    try {
                        if (await onSave({ startDate: start || null, endDate: due || null }))
                            setOpen(false);
                    } finally {
                        setSaving(false);
                    }
                }}
            >
                {tr("Apply")}
            </Button>
        </div>
    );
    return (
        <Popover
            open={open}
            trigger="click"
            placement="bottomLeft"
            onOpenChange={(next) => {
                if (!next && saving) return;
                if (next) {
                    setStart(ticket.startDate ?? "");
                    setDue(ticket.endDate ?? "");
                }
                setOpen(next);
            }}
            content={content}
        >
            <Button
                type="text"
                className="detail-dates-button"
                disabled={disabled}
                aria-label={tr("Edit dates")}
            >
                <span className="detail-date-part">
                    <CalendarOutlined />
                    {display(ticket.startDate, "Start")}
                </span>
                <ArrowRightOutlined />
                <span className="detail-date-part">
                    <CalendarOutlined />
                    {display(ticket.endDate, "Due")}
                </span>
            </Button>
        </Popover>
    );
}

function TicketEditor({ ticket, members }: { ticket: Ticket; members: WorkspaceMember[] }) {
    const { t: tr } = useLocale();
    const [current, setCurrent] = useState(ticket);
    const [source, setSource] = useState(ticket);
    const [commentsOpen, setCommentsOpen] = useState(
        () => !window.matchMedia("(max-width: 900px)").matches,
    );
    const [saved, setSaved] = useState(false);
    const [pending, setPending] = useState(0);
    if (source !== ticket && pending === 0) {
        setSource(ticket);
        setCurrent(ticket);
    }
    const [error, setError] = useState("");
    const [revision, setRevision] = useState(0);
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const { remember } = useTicketTabs();
    const { pathname: path, search } = useLocation();
    const navigate = useNavigate();
    const [modal, holder] = Modal.useModal();
    useEffect(() => remember(path, current.title), [remember, path, current.title]);

    function save(patch: UpdateTicketInput): Promise<boolean> {
        setError("");
        setSaved(false);
        setPending((n) => n + 1);
        const task = queue.current.then(async () => {
            try {
                const saved = await ticketApi.update(current.id, patch);
                setCurrent(saved);
                setSaved(true);
                setRevision((n) => n + 1);
                return true;
            } catch (err) {
                setError(ticketError(err));
                setSaved(false);
                return false;
            } finally {
                setPending((n) => n - 1);
            }
        });
        queue.current = task;
        return task;
    }
    const liveRevision = useLiveRevision();
    const [workflowData, setWorkflowData] = useState<{
        space: string;
        workflow: SpaceWorkflow;
    } | null>(null);
    useEffect(() => {
        if (!current.canMove) return;
        const ctl = new AbortController();
        spaceWorkflowApi
            .get(current.workspaceId, ctl.signal)
            .then((workflow) => {
                if (!ctl.signal.aborted) setWorkflowData({ space: current.workspaceId, workflow });
            })
            .catch((e) => {
                if (!ctl.signal.aborted) {
                    setWorkflowData(null);
                    setError(ticketError(e));
                }
            });
        return () => ctl.abort();
    }, [current.workspaceId, current.canMove, liveRevision]);
    const workflow =
        workflowData?.space === current.workspaceId ? workflowData.workflow : undefined;
    const stages = workflow?.stages ?? DEFAULT_SPACE_WORKFLOW.stages;
    const stage =
        current.workflowStage ??
        stages.find((s) => s.category === current.status) ??
        DEFAULT_SPACE_WORKFLOW.stages[0];
    const stageIndex = stages.findIndex((s) => s.id === stage.id);
    const approvalBlocked =
        current.requestApprovalState === "pending" || current.requestApprovalState === "rejected";
    const allowed = (id: string) =>
        (!approvalBlocked || stages.find((s) => s.id === id)?.category === "open") &&
        (!workflow || allowsMove(workflow, stage.id, id));
    const next = stages.slice(stageIndex + 1).find((s) => allowed(s.id));
    const complete = stages.find((s) => s.category === "completed" && allowed(s.id));
    const nextRequirement = next ? stageRequirement(current, next) : undefined;
    const completeRequirement = complete ? stageRequirement(current, complete) : undefined;
    const backPath = path.split("/tickets/")[0] + (path.startsWith("/schedule/") ? search : "");
    function openComments() {
        setCommentsOpen(true);
        requestAnimationFrame(() => {
            const panel = document.getElementById("ticket-comments");
            if (window.matchMedia("(max-width: 900px)").matches) {
                panel?.scrollIntoView({ block: "start", behavior: "auto" });
            }
            panel?.focus({ preventScroll: true });
        });
    }
    const priority = priorities.find((p) => p.value === current.priority)!;
    const disabled = !current.canMove || pending > 0;
    const statusDisabled = disabled || !workflow;
    const selectedMembers = [
        ...members,
        ...current.assigneeMembers.filter((m) => !members.some((member) => member.id === m.id)),
    ];
    return (
        <section className={`detail-layout ${commentsOpen ? "with-comments" : ""}`}>
            <div className="detail-main">
                {holder}
                <div className="detail-location">
                    <Link to={backPath || "/tasks"}>
                        {path.startsWith("/schedule/")
                            ? tr("Schedule")
                            : path.startsWith("/spaces/")
                              ? current.workspaceName
                              : tr("Tasks")}
                    </Link>
                    <span aria-hidden="true">/</span>
                    <span>
                        {path.startsWith("/spaces/") ? tr("Ticket details") : current.workspaceName}
                    </span>
                </div>
                <div className="detail-title-row">
                    <InlineTicketField
                        value={current.title}
                        label={tr("Ticket title")}
                        className="detail-title-input"
                        maxLength={450}
                        disabled={!current.canEdit}
                        onCommit={(value) => {
                            const title = value.trim();
                            if (!title) {
                                setError("Ticket title is required.");
                                return Promise.resolve(false);
                            }
                            return title === current.title
                                ? Promise.resolve(true)
                                : save({ title });
                        }}
                    />
                    <Button
                        icon={<MessageOutlined />}
                        aria-label={commentsOpen ? tr("Go to comments") : tr("Open comments")}
                        aria-expanded={commentsOpen}
                        aria-controls="ticket-comments"
                        id="ticket-comments-trigger"
                        onClick={openComments}
                    >
                        {tr("Comments")}
                    </Button>
                </div>
                {current.requestId && (
                    <Alert
                        type={approvalBlocked ? "warning" : "info"}
                        showIcon
                        title={
                            current.requestApprovalState === "pending"
                                ? tr("Awaiting request approval")
                                : current.requestApprovalState === "rejected"
                                  ? tr("Request rejected — work cannot proceed")
                                  : tr("Submitted through a request form")
                        }
                        action={
                            <Button
                                size="small"
                                onClick={() =>
                                    navigate(
                                        "/requests?" +
                                            new URLSearchParams({
                                                space: current.workspaceId,
                                                tab: "queue",
                                                request: current.requestId!,
                                            }),
                                    )
                                }
                            >
                                {tr("Request details")}
                            </Button>
                        }
                    />
                )}
                <div className="detail-actionbar">
                    <Space wrap className="tm-detail-actions">
                        <FollowButton key={current.id} ticket={current} />
                        {current.canDelete && (
                            <ShareButton
                                kind="tickets"
                                id={current.id}
                                spaceId={current.workspaceId}
                            />
                        )}
                        {current.canDelete && (
                            <Button
                                danger
                                icon={<DeleteOutlined />}
                                disabled={pending > 0}
                                onClick={() =>
                                    modal.confirm({
                                        title: tr("Move ticket to Trash?"),
                                        content:
                                            current.title +
                                            " — You can restore this ticket from Data management.",
                                        okButtonProps: { danger: true },
                                        okText: tr("Move to Trash"),
                                        onOk: async () => {
                                            try {
                                                await ticketApi.remove(current.id);
                                                navigate(
                                                    path.split("/tickets/")[0] +
                                                        (path.startsWith("/schedule/")
                                                            ? search
                                                            : ""),
                                                    { replace: true },
                                                );
                                            } catch (e) {
                                                setError(ticketError(e));
                                            }
                                        },
                                    })
                                }
                            >
                                {tr("Delete ticket")}
                            </Button>
                        )}
                    </Space>
                    <div className="detail-save-state" role="status">
                        {pending > 0 ? (
                            <>
                                <Spin size="small" /> {tr("Saving…")}
                            </>
                        ) : !current.canEdit && !current.canMove ? (
                            <Tag>{tr("Read only")}</Tag>
                        ) : saved && !error ? (
                            <span className="detail-saved">
                                <CheckOutlined /> {tr("Saved")}
                            </span>
                        ) : null}
                    </div>
                </div>
                {error && (
                    <Alert
                        type="error"
                        showIcon
                        title={error}
                        closable
                        onClose={() => setError("")}
                    />
                )}
                <section className="detail-properties" aria-label={tr("Ticket properties")}>
                    <h2>{tr("Properties")}</h2>
                    <div className="detail-fields">
                        <Field label={tr("Status")} icon={<ClockCircleOutlined />}>
                            <div className="detail-status-controls">
                                <div
                                    className="detail-stage"
                                    style={getStatusAppearance(stage.category, stage)}
                                >
                                    <Dropdown
                                        trigger={["click"]}
                                        disabled={statusDisabled}
                                        menu={{
                                            items: stages.map((s) => ({
                                                key: s.id,
                                                label: displayStage(s, tr),
                                                disabled:
                                                    !allowed(s.id) ||
                                                    !!stageRequirement(current, s),
                                            })),
                                            selectedKeys: [stage.id],
                                            selectable: true,
                                            onClick: ({ key }) => void save({ stageId: key }),
                                        }}
                                    >
                                        <button
                                            className="detail-stage-label"
                                            type="button"
                                            disabled={statusDisabled}
                                            aria-label={tr("Change status")}
                                            title={displayStage(stage, tr)}
                                        >
                                            {displayStage(stage, tr).toLocaleUpperCase()}
                                        </button>
                                    </Dropdown>
                                    <Tooltip
                                        title={
                                            nextRequirement ??
                                            (next
                                                ? `Move to next stage: ${next.label}`
                                                : tr("Final stage"))
                                        }
                                    >
                                        <button
                                            className="detail-next"
                                            type="button"
                                            disabled={statusDisabled || !next || !!nextRequirement}
                                            aria-label={tr("Move to next stage")}
                                            onClick={() => next && void save({ stageId: next.id })}
                                        >
                                            <RightOutlined />
                                        </button>
                                    </Tooltip>
                                </div>
                                <Tooltip title={completeRequirement ?? tr("Mark completed")}>
                                    <Button
                                        icon={<CheckOutlined />}
                                        size="small"
                                        aria-label={tr("Mark completed")}
                                        type={
                                            current.status === "completed" ? "primary" : "default"
                                        }
                                        disabled={
                                            statusDisabled ||
                                            current.status === "completed" ||
                                            !complete ||
                                            !!completeRequirement
                                        }
                                        onClick={() =>
                                            complete && void save({ stageId: complete.id })
                                        }
                                    />
                                </Tooltip>
                            </div>
                        </Field>
                        <Field label={tr("Assignees")} icon={<UserOutlined />}>
                            <AssigneeSelect
                                members={selectedMembers}
                                value={current.assignees}
                                showSingleName
                                disabled={!current.canEdit || pending > 0}
                                onChange={(assignees) => void save({ assignees })}
                            />
                        </Field>
                        <Field label={tr("Estimate")} icon={<HourglassOutlined />}>
                            <InlineTicketField
                                key={estimateText(current.estimate)}
                                label={tr("Estimate")}
                                value={estimateText(current.estimate)}
                                placeholder={tr("Set estimate")}
                                disabled={!current.canEdit}
                                maxLength={18}
                                onCommit={(value) => {
                                    try {
                                        return save({ estimate: parseEstimate(value) });
                                    } catch (err) {
                                        setError(ticketError(err));
                                        return Promise.resolve(false);
                                    }
                                }}
                            />
                        </Field>
                        <Field label={tr("Priority")} icon={<FlagOutlined />}>
                            <Dropdown
                                trigger={["click"]}
                                disabled={!current.canEdit || pending > 0}
                                menu={{
                                    items: priorities.map((p) => ({
                                        key: p.value,
                                        label: (
                                            <span className="detail-priority-item">
                                                <FlagFilled style={{ color: p.color }} />
                                                {tr(p.label)}
                                            </span>
                                        ),
                                    })),
                                    selectable: true,
                                    selectedKeys: [current.priority],
                                    onClick: ({ key }) => void save({ priority: key as Priority }),
                                }}
                            >
                                <Button
                                    type="text"
                                    aria-label={tr("Priority")}
                                    disabled={!current.canEdit || pending > 0}
                                >
                                    <FlagFilled style={{ color: priority.color }} />
                                    {tr(priority.label)}
                                </Button>
                            </Dropdown>
                        </Field>
                        <Field label={tr("Dates")} icon={<CalendarOutlined />}>
                            <DateEditor
                                ticket={current}
                                disabled={!current.canEdit || pending > 0}
                                onSave={save}
                            />
                        </Field>
                        <Field label={tr("Space")} icon={<FolderOutlined />}>
                            <span className="detail-space-name">{current.workspaceName}</span>
                        </Field>
                    </div>
                    <Field label={tr("Tags")} icon={<TagsOutlined />}>
                        {current.canEdit ? (
                            <Select
                                mode="tags"
                                aria-label={tr("Ticket tags")}
                                placeholder={tr("Add tags")}
                                value={current.tags}
                                tokenSeparators={[","]}
                                maxCount={12}
                                style={{ width: "100%" }}
                                disabled={pending > 0}
                                onChange={(tags) => void save({ tags })}
                            />
                        ) : (
                            <div className="tm-tag-list">
                                {current.tags.map((t) => (
                                    <Tag key={t}>{t}</Tag>
                                ))}
                            </div>
                        )}
                    </Field>
                </section>
                <div className="detail-description">
                    <h2>{tr("Description")}</h2>
                    <InlineTicketField
                        value={current.description ?? ""}
                        label={tr("Description")}
                        placeholder={tr("Add context, requirements or acceptance criteria…")}
                        multiline
                        maxLength={12000}
                        disabled={!current.canEdit}
                        onCommit={(value) => save({ description: value.trim() || null })}
                    />
                </div>
                <Tabs
                    className="ticket-detail-tabs"
                    defaultActiveKey="work"
                    destroyOnHidden={false}
                    items={[
                        {
                            key: "work",
                            label: tr("Work"),
                            children: (
                                <div className="detail-tab-content">
                                    <TicketTimerPanel
                                        key={"timer-" + current.id}
                                        ticket={current}
                                    />
                                    <TicketExecutionPanel key={current.id} ticket={current} />
                                </div>
                            ),
                        },
                        {
                            key: "fields",
                            label: tr("Custom fields"),
                            children: (
                                <TicketCustomFields key={"fields-" + current.id} ticket={current} />
                            ),
                        },
                        {
                            key: "files",
                            label: tr("Attachments"),
                            children: (
                                <TicketAttachments
                                    key={"attachments-" + current.id}
                                    ticketId={current.id}
                                    canEdit={current.canEdit}
                                />
                            ),
                        },
                        {
                            key: "development",
                            label: tr("Development & links"),
                            children: (
                                <div className="detail-tab-content">
                                    <GithubTicketPanel
                                        key={"github-" + current.id}
                                        ticket={current}
                                    />{" "}
                                    <div className="detail-related-links">
                                        <Link
                                            to={
                                                "/inventory?" +
                                                new URLSearchParams({
                                                    space: current.workspaceId,
                                                    relatedType: "ticket",
                                                    relatedId: current.id,
                                                })
                                            }
                                        >
                                            {tr("Related assets & services")}
                                        </Link>
                                        <Link
                                            to={
                                                "/changes?" +
                                                new URLSearchParams({
                                                    space: current.workspaceId,
                                                    relatedType: "ticket",
                                                    relatedId: current.id,
                                                })
                                            }
                                        >
                                            {tr("Related changes")}
                                        </Link>
                                        <Link to={"/knowledge?space=" + current.workspaceId}>
                                            {tr("Find knowledge")}
                                        </Link>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            key: "history",
                            label: tr("History"),
                            children: (
                                <TicketHistoryPanel
                                    key={"history-" + current.id}
                                    ticketId={current.id}
                                />
                            ),
                        },
                    ]}
                />
            </div>
            {commentsOpen && (
                <TicketComments
                    ticketId={current.id}
                    canComment={current.canComment}
                    revision={revision}
                    onClose={() => {
                        setCommentsOpen(false);
                        requestAnimationFrame(() =>
                            document.getElementById("ticket-comments-trigger")?.focus(),
                        );
                    }}
                />
            )}
        </section>
    );
}

export default function TicketDetailPage() {
    const { t: tr } = useLocale();
    const { id, spaceId } = useParams();
    const [data, setData] = useState<{ ticket: Ticket; members: WorkspaceMember[] } | null>(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const live = useLiveRevision();
    useEffect(() => {
        if (!id) return;
        const controller = new AbortController();
        ticketApi
            .get(id, controller.signal)
            .then(async (ticket) => {
                if (spaceId && ticket.workspaceId !== spaceId)
                    throw new Error("Ticket not found in this space");
                const members =
                    ticket.canEdit || ticket.canComment || ticket.canMove
                        ? await ticketApi.members(ticket.workspaceId, controller.signal)
                        : ticket.assigneeMembers;
                if (!controller.signal.aborted) {
                    setData({ ticket, members });
                    setError("");
                }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [id, spaceId, retry, live]);
    return error ? (
        <div className="tasks-page">
            <Alert
                type="error"
                showIcon
                title={error}
                action={<Button onClick={() => setRetry((n) => n + 1)}>{tr("Retry")}</Button>}
            />
        </div>
    ) : data && data.ticket.id === id && (!spaceId || data.ticket.workspaceId === spaceId) ? (
        <TicketEditor
            key={(spaceId ?? "tasks") + "/" + data.ticket.id}
            ticket={data.ticket}
            members={data.members}
        />
    ) : (
        <Spin className="tasks-loading" />
    );
}
