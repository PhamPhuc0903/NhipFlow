import { Button, Input, InputNumber, Select } from "antd";
import {
    PRIORITIES,
    type Priority,
    type CreateTicketInput,
    type Status,
    type TaskWorkspace,
    type WorkspaceMember,
} from "@ticket/shared";
import { useState } from "react";
import { AssigneeSelect } from "../tickets/AssigneeSelect";
import { StatusDot } from "../tickets/TicketStatus";

export function CreateTicketCard({
    status,
    workspaceId,
    workspaces,
    membersBySpace,
    busy,
    onCreate,
    onCancel,
}: {
    status: Status;
    workspaceId?: string;
    workspaces: TaskWorkspace[];
    membersBySpace: Record<string, WorkspaceMember[]>;
    busy: boolean;
    onCreate: (input: CreateTicketInput) => Promise<void>;
    onCancel: () => void;
}) {
    const [chosenSpace, setChosenSpace] = useState(
        workspaceId ?? (workspaces.length === 1 ? workspaces[0].id : ""),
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
    const invalidDates = Boolean(startDate && endDate && startDate > endDate);
    return (
        <form
            className="ticket-card ticket-create"
            onSubmit={(event) => {
                event.preventDefault();
                if (title.trim() && !busy && selectedSpace && !invalidDates)
                    void onCreate({
                        workspaceId: selectedSpace.id,
                        title: title.trim(),
                        description: description.trim() || null,
                        status,
                        assignees,
                        tags,
                        priority,
                        estimate,
                        startDate: startDate || null,
                        endDate: endDate || null,
                    });
            }}
        >
            <StatusDot status={status} />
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
                        <span role="alert" style={{ color: "#b91c1c" }}>
                            Due date must be on or after start.
                        </span>
                    )}
                </div>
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
                        disabled={!title.trim() || !selectedSpace || invalidDates}
                    >
                        Add
                    </Button>
                </div>
            </div>
        </form>
    );
}
