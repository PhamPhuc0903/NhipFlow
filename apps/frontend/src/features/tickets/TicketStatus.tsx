import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import {
    allowsMove,
    DEFAULT_SPACE_WORKFLOW,
    type Status,
    type Ticket,
    type SpaceWorkflow,
} from "@ticket/shared";
import { Select } from "antd";

import { stageRequirement } from "../tasks/WorkspaceView";
import { boardStatuses, getStatusColor } from "./TicketStatuses";

export function StatusDot({ status }: { status: Status }) {
    const { t: tr } = useLocale();
    const item = boardStatuses.find((s) => s.value === status)!;
    return (
        <span
            className="ticket-status-dot"
            style={{ background: item.color }}
            aria-label={tr(item.label)}
            title={tr(item.label)}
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
    const { t: tr } = useLocale();
    return (
        <Select<Status>
            aria-label={tr("Status")}
            size="small"
            value={value}
            onChange={onChange}
            disabled={disabled}
            options={boardStatuses.map((s) => ({
                value: s.value,
                label: (
                    <span className="ticket-status-option">
                        <StatusDot status={s.value} />
                        {tr(s.label)}
                    </span>
                ),
            }))}
        />
    );
}

export function WorkflowTicketStatus({
    ticket,
    workflow = DEFAULT_SPACE_WORKFLOW,
    disabled,
    onChange,
}: {
    ticket: Ticket;
    workflow?: SpaceWorkflow;
    disabled?: boolean;
    onChange: (stageId: string) => void;
}) {
    const { t: tr } = useLocale();
    const current =
        ticket.workflowStage ?? workflow.stages.find((s) => s.category === ticket.status);
    return (
        <Select<string>
            aria-label={tr("Status")}
            size="small"
            value={current?.id}
            disabled={disabled}
            onChange={onChange}
            options={workflow.stages.map((stage) => ({
                value: stage.id,
                disabled:
                    !!current &&
                    (!allowsMove(workflow, current.id, stage.id) ||
                        !!stageRequirement(ticket, stage)),
                title: stageRequirement(ticket, stage)
                    ? tr(stageRequirement(ticket, stage)!)
                    : undefined,
                label: (
                    <span className="ticket-status-option">
                        <span
                            className="ticket-status-dot"
                            style={{ background: getStatusColor(stage.category, stage) }}
                        />
                        {displayStage(stage, tr)}
                    </span>
                ),
            }))}
        />
    );
}
