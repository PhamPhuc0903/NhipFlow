import { Button, Input, Select } from "antd";
import type { CreateTicketInput, Status, TaskWorkspace, WorkspaceMember } from "@ticket/shared";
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
    return (
        <form
            className="ticket-card ticket-create"
            onSubmit={(event) => {
                event.preventDefault();
                if (title.trim() && !busy && selectedSpace)
                    void onCreate({
                        workspaceId: selectedSpace.id,
                        title: title.trim(),
                        description: description.trim() || null,
                        status,
                        assignees,
                        tags,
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
                        disabled={!title.trim() || !selectedSpace}
                    >
                        Add
                    </Button>
                </div>
            </div>
        </form>
    );
}
