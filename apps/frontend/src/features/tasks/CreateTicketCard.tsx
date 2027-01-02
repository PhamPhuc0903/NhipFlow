import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { Button, Input, InputNumber, Select } from "antd";
import {
    PRIORITIES,
    type Priority,
    type CreateTicketInput,
    type Status,
    type WorkflowStage,
    type TicketTemplate,
    type TaskWorkspace,
    type WorkspaceMember,
} from "@ticket/shared";
import { useEffect, useState } from "react";
import { AssigneeSelect } from "../tickets/AssigneeSelect";
import { workflowApi } from "../workflows/WorkflowApi";
import { getStatusColor } from "../tickets/TicketStatuses";
import { StatusDot } from "../tickets/TicketStatus";

export function CreateTicketCard({
    status,
    stage,
    workspaceId,
    preferredSpaceId,
    workspaces,
    membersBySpace,
    busy,
    onCreate,
    onCancel,
}: {
    status: Status;
    stage?: WorkflowStage;
    workspaceId?: string;
    preferredSpaceId?: string;
    workspaces: TaskWorkspace[];
    membersBySpace: Record<string, WorkspaceMember[]>;
    busy: boolean;
    onCreate: (input: CreateTicketInput) => Promise<void>;
    onCancel: () => void;
}) {
    const { t: tr } = useLocale();
    const [chosenSpace, setChosenSpace] = useState(
        workspaceId ??
            workspaces.find((space) => space.id === preferredSpaceId)?.id ??
            (workspaces.length === 1 ? workspaces[0].id : ""),
    );
    const selectedSpace = workspaces.find((space) => space.id === chosenSpace);
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [tags, setTags] = useState<string[]>([]);
    const [assignees, setAssignees] = useState<string[]>([]);
    const [details, setDetails] = useState(false);
    const [priority, setPriority] = useState<Priority>("normal");
    const [estimate, setEstimate] = useState<number | null>(null);
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [templateData, setTemplateData] = useState<{
        space: string;
        rows: TicketTemplate[];
    } | null>(null);
    useEffect(() => {
        if (!chosenSpace) return;
        const controller = new AbortController();
        workflowApi
            .templates(chosenSpace, controller.signal)
            .then((rows) => {
                if (!controller.signal.aborted) setTemplateData({ space: chosenSpace, rows });
            })
            .catch(() => {
                if (!controller.signal.aborted) setTemplateData({ space: chosenSpace, rows: [] });
            });
        return () => controller.abort();
    }, [chosenSpace]);
    const templates = templateData?.space === chosenSpace ? templateData.rows : [];
    const invalidAssignees = assignees.some(
        (id) => !(membersBySpace[chosenSpace] ?? []).some((m) => m.id === id),
    );
    const invalidDates = Boolean(startDate && endDate && startDate > endDate);
    const missingRequiredAssignee = Boolean(stage?.requireAssignee && !assignees.length);
    const cannotCreate = Boolean(stage?.requireChecklist || missingRequiredAssignee);
    return (
        <form
            className="ticket-card ticket-create"
            onSubmit={(event) => {
                event.preventDefault();
                if (
                    title.trim() &&
                    !busy &&
                    selectedSpace &&
                    !invalidDates &&
                    !invalidAssignees &&
                    !cannotCreate
                )
                    void onCreate({
                        workspaceId: selectedSpace.id,
                        title: title.trim(),
                        description: description.trim() || null,
                        ...(stage ? { stageId: stage.id } : { status }),
                        assignees,
                        tags,
                        priority,
                        estimate,
                        startDate: startDate || null,
                        endDate: endDate || null,
                    });
            }}
        >
            {stage ? (
                <span
                    className="ticket-status-dot"
                    style={{ background: getStatusColor(stage.category, stage) }}
                    title={displayStage(stage, tr)}
                />
            ) : (
                <StatusDot status={status} />
            )}
            {!workspaceId && (
                <Select
                    size="small"
                    aria-label={tr("Ticket space")}
                    placeholder={tr("Select space")}
                    value={selectedSpace?.id}
                    options={workspaces.map((space) => ({ value: space.id, label: space.name }))}
                    disabled={busy}
                    onChange={(id) => {
                        setChosenSpace(id);
                        setAssignees([]);
                    }}
                />
            )}
            {!!templates.length && (
                <Select
                    size="small"
                    key={chosenSpace}
                    aria-label={tr("Use ticket template")}
                    placeholder={tr("Use a template")}
                    options={templates.map((t) => ({ value: t.id, label: t.name }))}
                    disabled={busy}
                    onChange={(id) => {
                        const selected = templates.find((t) => t.id === id);
                        if (!selected) return;
                        const d = selected.draft;
                        setTitle(d.title);
                        setDescription(d.description ?? "");
                        setTags(d.tags);
                        setPriority(d.priority);
                        setEstimate(d.estimate);
                        setAssignees(d.assignees);
                        setDetails(true);
                    }}
                />
            )}
            <Input
                autoFocus
                size="small"
                aria-label={tr("Ticket title")}
                placeholder={tr("Add ticket title")}
                value={title}
                maxLength={450}
                required
                onChange={(event) => setTitle(event.target.value)}
            />
            <Input.TextArea
                size="small"
                aria-label={tr("Ticket description")}
                placeholder={tr("Add ticket description...")}
                autoSize={{ minRows: 2, maxRows: 5 }}
                value={description}
                maxLength={12000}
                onChange={(event) => setDescription(event.target.value)}
            />
            <Select
                mode="tags"
                size="small"
                aria-label={tr("New ticket tags")}
                placeholder={tr("Tags")}
                value={tags}
                onChange={setTags}
                maxCount={12}
                tokenSeparators={[","]}
            />
            <Button
                type="text"
                size="small"
                aria-expanded={details}
                onClick={() => setDetails(!details)}
            >
                {details ? tr("Hide details") : tr("More details")}
            </Button>
            {details && (
                <div className="ticket-create-details">
                    <label>
                        {tr("Priority")}
                        <Select<Priority>
                            size="small"
                            aria-label={tr("New ticket priority")}
                            value={priority}
                            onChange={setPriority}
                            options={PRIORITIES.map((value) => ({
                                value,
                                label: value[0].toUpperCase() + value.slice(1),
                            }))}
                        />
                    </label>
                    <label>
                        {tr("Estimate (hours)")}
                        <InputNumber
                            size="small"
                            aria-label={tr("New ticket estimate")}
                            min={0}
                            max={9999}
                            precision={2}
                            value={estimate}
                            onChange={setEstimate}
                        />
                    </label>
                    <label>
                        {tr("Start date")}
                        <Input
                            type="date"
                            size="small"
                            aria-label={tr("New ticket start")}
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                        />
                    </label>
                    <label>
                        {tr("Due date")}
                        <Input
                            type="date"
                            size="small"
                            aria-label={tr("New ticket due")}
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                        />
                    </label>
                    {invalidDates && (
                        <span role="alert" style={{ color: "var(--tm-fg-b42318)" }}>
                            {tr("Due date must be on or after start.")}
                        </span>
                    )}
                </div>
            )}
            {cannotCreate && (
                <span role="alert" className="ticket-muted">
                    {stage?.requireChecklist
                        ? tr(
                              "Create in an earlier stage and complete the checklist before moving here.",
                          )
                        : tr("Assign a member to enter this stage.")}
                </span>
            )}
            {invalidAssignees && (
                <span role="alert" style={{ color: "var(--tm-fg-b42318)" }}>
                    {tr("Remove former members before creating this ticket.")}
                </span>
            )}
            <div className="ticket-card-footer">
                <AssigneeSelect
                    members={membersBySpace[chosenSpace] ?? []}
                    value={assignees}
                    onChange={setAssignees}
                    disabled={busy || !selectedSpace}
                />
                <div className="ticket-create-actions">
                    <Button type="text" size="small" onClick={onCancel} disabled={busy}>
                        {tr("Cancel")}
                    </Button>
                    <Button
                        type="primary"
                        size="small"
                        htmlType="submit"
                        loading={busy}
                        disabled={
                            !title.trim() ||
                            !selectedSpace ||
                            invalidDates ||
                            invalidAssignees ||
                            cannotCreate
                        }
                    >
                        {tr("Add")}
                    </Button>
                </div>
            </div>
        </form>
    );
}
