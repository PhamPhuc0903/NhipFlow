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
                    title={stage.label}
                />
            ) : (
                <StatusDot status={status} />
            )}
            {!workspaceId && (
                <Select
                    size="small"
                    aria-label="Ticket space"
                    placeholder="Select space"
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
                    aria-label="Use ticket template"
                    placeholder="Use a template"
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
                aria-label="Ticket title"
                placeholder="Add ticket title"
                value={title}
                maxLength={450}
                required
                onChange={(event) => setTitle(event.target.value)}
            />
            <Input.TextArea
                size="small"
                aria-label="Ticket description"
                placeholder="Add ticket description..."
                autoSize={{ minRows: 2, maxRows: 5 }}
                value={description}
                maxLength={12000}
                onChange={(event) => setDescription(event.target.value)}
            />
            <Select
                mode="tags"
                size="small"
                aria-label="New ticket tags"
                placeholder="Tags"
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
                {details ? "Hide details" : "More details"}
            </Button>
            {details && (
                <div className="ticket-create-details">
                    <label>
                        Priority
                        <Select<Priority>
                            size="small"
                            aria-label="New ticket priority"
                            value={priority}
                            onChange={setPriority}
                            options={PRIORITIES.map((value) => ({
                                value,
                                label: value[0].toUpperCase() + value.slice(1),
                            }))}
                        />
                    </label>
                    <label>
                        Estimate (hours)
                        <InputNumber
                            size="small"
                            aria-label="New ticket estimate"
                            min={0}
                            max={9999}
                            precision={2}
                            value={estimate}
                            onChange={setEstimate}
                        />
                    </label>
                    <label>
                        Start date
                        <Input
                            type="date"
                            size="small"
                            aria-label="New ticket start"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                        />
                    </label>
                    <label>
                        Due date
                        <Input
                            type="date"
                            size="small"
                            aria-label="New ticket due"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                        />
                    </label>
                    {invalidDates && (
                        <span role="alert" style={{ color: "var(--tm-fg-b42318)" }}>
                            Due date must be on or after start.
                        </span>
                    )}
                </div>
            )}
            {cannotCreate && (
                <span role="alert" className="ticket-muted">
                    {stage?.requireChecklist
                        ? "Create in an earlier stage and complete the checklist before moving here."
                        : "Assign a member to enter this stage."}
                </span>
            )}
            {invalidAssignees && (
                <span role="alert" style={{ color: "var(--tm-fg-b42318)" }}>
                    Remove former members before creating this ticket.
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
                        Cancel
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
                        Add
                    </Button>
                </div>
            </div>
        </form>
    );
}
