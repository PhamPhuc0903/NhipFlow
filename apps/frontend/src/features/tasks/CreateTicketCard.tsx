import { Button, Input } from "antd";
import type { CreateTicketInput, Status, WorkspaceMember } from "@ticket/shared";
import { useState } from "react";
import { AssigneeSelect } from "../tickets/AssigneeSelect";
import { StatusDot } from "../tickets/TicketStatus";

export function CreateTicketCard({
    status,
    workspaceId,
    members,
    busy,
    onCreate,
    onCancel,
}: {
    status: Status;
    workspaceId: string;
    members: WorkspaceMember[];
    busy: boolean;
    onCreate: (input: CreateTicketInput) => Promise<void>;
    onCancel: () => void;
}) {
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [assignees, setAssignees] = useState<string[]>([]);
    return (
        <form
            className="ticket-card ticket-create"
            onSubmit={(event) => {
                event.preventDefault();
                if (title.trim() && !busy)
                    void onCreate({
                        workspaceId,
                        title: title.trim(),
                        description: description.trim() || null,
                        status,
                        assignees,
                    });
            }}
        >
            <StatusDot status={status} />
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
            <div className="ticket-card-footer">
                <AssigneeSelect
                    members={members}
                    value={assignees}
                    onChange={setAssignees}
                    disabled={busy}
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
                        disabled={!title.trim()}
                    >
                        Add
                    </Button>
                </div>
            </div>
        </form>
    );
}
