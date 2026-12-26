import type { Status } from "@ticket/shared";
import { Select } from "antd";

import { boardStatuses } from "./TicketStatuses";

export function StatusDot({ status }: { status: Status }) {
    const item = boardStatuses.find((s) => s.value === status)!;
    return (
        <span
            className="ticket-status-dot"
            style={{ background: item.color }}
            aria-label={item.label}
            title={item.label}
        />
    );
}

export function TicketStatus({
    value,
    onChange,
    disabled,
}: {
    value?: Status;
    onChange?: (status: Status) => void;
    disabled?: boolean;
}) {
    return (
        <Select<Status>
            aria-label="Status"
            size="small"
            value={value}
            onChange={onChange}
            disabled={disabled}
            options={boardStatuses.map((s) => ({
                value: s.value,
                label: (
                    <span className="ticket-status-option">
                        <StatusDot status={s.value} />
                        {s.label}
                    </span>
                ),
            }))}
        />
    );
}
