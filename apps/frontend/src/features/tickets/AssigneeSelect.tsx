import { useLocale } from "../../i18n/LocaleContext";
import { UserAddOutlined, CheckOutlined, CloseOutlined } from "@ant-design/icons";
import { Avatar, Button, Input, Popover, Space, Tooltip } from "antd";
import { useId, useRef, useState } from "react";
import type { InputRef } from "antd";
import type { WorkspaceMember } from "@ticket/shared";

const avatarColors = [
    { background: "#e2e9ff", color: "#3457ba" },
    { background: "#dff0e9", color: "#267452" },
    { background: "#f3e7f8", color: "#744690" },
    { background: "#faecd7", color: "#94611d" },
    { background: "#fbe3e6", color: "#a64252" },
];

function memberInitials(name: string) {
    const words = name.trim().split(/\s+/);
    return words.length > 1
        ? (words[0][0] + words[words.length - 1][0]).toUpperCase()
        : name.slice(0, 2).toUpperCase();
}

function memberStyle(id: string) {
    const hash = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0);
    return { ...avatarColors[hash % avatarColors.length], fontWeight: 650 };
}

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
    const { t: tr } = useLocale();
    const [open, setOpen] = useState(false);
    const popoverId = useId();
    const trigger = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
    const searchInput = useRef<InputRef>(null);
    const close = () => {
        setOpen(false);
        setQuery("");
        trigger.current?.focus();
    };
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
        <div
            className="assignee-popover"
            id={popoverId}
            role="dialog"
            aria-label={tr("Choose assignees")}
            aria-modal={false}
            onKeyDown={(event) => {
                if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    close();
                }
            }}
        >
            <div className="assignee-heading">
                {tr("Assignees")} <span>{members.length}</span>
            </div>
            <Input
                ref={searchInput}
                size="small"
                aria-label={tr("Search members")}
                placeholder={tr("Search members")}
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
                        <Avatar
                            size={26}
                            src={member.avatarUrl || undefined}
                            style={memberStyle(member.id)}
                        >
                            {memberInitials(member.fullName)}
                        </Avatar>
                        <span>{member.fullName}</span>
                        {value.includes(member.id) && <CheckOutlined aria-hidden />}
                    </button>
                ))}
                {!visible.length && <span className="ticket-muted">{tr("No members found")}</span>}
            </div>
            <div className="assignee-actions">
                {!!value.length && (
                    <Button
                        type="link"
                        size="small"
                        onClick={() => onChange?.([])}
                        disabled={disabled}
                    >
                        {tr("Clear assignees")}
                    </Button>
                )}
                <Button size="small" icon={<CloseOutlined />} onClick={close}>
                    {tr("Close")}
                </Button>
            </div>
        </div>
    );
    return (
        <Popover
            trigger="click"
            placement="bottomLeft"
            open={open}
            afterOpenChange={(next) => {
                if (next) searchInput.current?.focus();
            }}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setQuery("");
            }}
            content={content}
        >
            <Button
                ref={trigger}
                type="text"
                size="small"
                disabled={disabled}
                className="assignee-trigger"
                aria-label={
                    "Assign members: " +
                    (selected.length
                        ? selected.map((member) => member.fullName).join(", ")
                        : "unassigned")
                }
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? popoverId : undefined}
            >
                {selected.length ? (
                    <Space size={2}>
                        {selected.slice(0, 3).map((member) => (
                            <Tooltip title={member.fullName} key={member.id}>
                                <Avatar
                                    size={24}
                                    src={member.avatarUrl || undefined}
                                    style={memberStyle(member.id)}
                                >
                                    {memberInitials(member.fullName)}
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
