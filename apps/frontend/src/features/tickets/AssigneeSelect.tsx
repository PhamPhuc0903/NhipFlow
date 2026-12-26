import { UserAddOutlined, CheckOutlined } from "@ant-design/icons";
import { Avatar, Button, Input, Popover, Space, Tooltip } from "antd";
import { useState } from "react";
import type { WorkspaceMember } from "@ticket/shared";

export function AssigneeSelect({
    members,
    value = [],
    onChange,
    disabled,
    showSingleName = false,
}: {
    members: WorkspaceMember[];
    value?: string[];
    onChange?: (ids: string[]) => void;
    disabled?: boolean;
    showSingleName?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const selected = value.map(
        (id) =>
            members.find((member) => member.id === id) ?? {
                id,
                fullName: "Member",
                avatarUrl: null,
            },
    );
    const visible = members.filter((member) =>
        member.fullName.toLowerCase().includes(query.trim().toLowerCase()),
    );
    const content = (
        <div className="assignee-popover">
            <div className="assignee-heading">
                Assignees <span>{members.length}</span>
            </div>
            <Input
                size="small"
                aria-label="Search members"
                placeholder="Search members"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
            />
            <div className="assignee-options">
                {visible.map((member) => (
                    <button
                        type="button"
                        className="assignee-option"
                        key={member.id}
                        disabled={disabled}
                        aria-pressed={value.includes(member.id)}
                        onClick={() =>
                            onChange?.(
                                value.includes(member.id)
                                    ? value.filter((id) => id !== member.id)
                                    : [...value, member.id],
                            )
                        }
                    >
                        <Avatar size={26} src={member.avatarUrl || undefined}>
                            {member.fullName.slice(0, 2).toUpperCase()}
                        </Avatar>
                        <span>{member.fullName}</span>
                        {value.includes(member.id) && <CheckOutlined aria-hidden />}
                    </button>
                ))}
                {!visible.length && <span className="ticket-muted">No members found</span>}
            </div>
            {!!value.length && (
                <Button type="link" size="small" onClick={() => onChange?.([])} disabled={disabled}>
                    Clear assignees
                </Button>
            )}
        </div>
    );
    return (
        <Popover
            trigger="click"
            placement="bottomLeft"
            open={!disabled && open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setQuery("");
            }}
            content={content}
        >
            <Button
                type="text"
                size="small"
                disabled={disabled}
                className="assignee-trigger"
                aria-label="Assign members"
            >
                {selected.length ? (
                    <Space size={2}>
                        {selected.slice(0, 3).map((member) => (
                            <Tooltip title={member.fullName} key={member.id}>
                                <Avatar size={24} src={member.avatarUrl || undefined}>
                                    {member.fullName.slice(0, 2).toUpperCase()}
                                </Avatar>
                            </Tooltip>
                        ))}
                        {showSingleName && selected.length === 1 && (
                            <span className="detail-assignee-name">{selected[0].fullName}</span>
                        )}
                        {selected.length > 3 && <Avatar size={24}>+{selected.length - 3}</Avatar>}
                    </Space>
                ) : (
                    <UserAddOutlined />
                )}
            </Button>
        </Popover>
    );
}
