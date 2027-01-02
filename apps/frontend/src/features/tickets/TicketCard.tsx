import { displayStage, displayPriority } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import {
    ExpandAltOutlined,
    FlagFilled,
    CalendarOutlined,
    ClockCircleOutlined,
    CheckSquareOutlined,
    LinkOutlined,
    RocketOutlined,
} from "@ant-design/icons";
import { Button, Checkbox, Tag, Tooltip } from "antd";
import type { SpaceWorkflow, Ticket, UpdateTicketInput, WorkspaceMember } from "@ticket/shared";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import { deadlineState } from "../tasks/WorkspaceView";
import { AssigneeSelect } from "./AssigneeSelect";
import { getStatusColor } from "./TicketStatuses";
import { StatusDot, WorkflowTicketStatus } from "./TicketStatus";
import "../agile/Agile.css";

export function TicketCard({
    ticket,
    members,
    busy,
    onUpdate,
    onDrag,
    showSpace,
    detailPath,
    selection,
    workflow,
}: {
    ticket: Ticket;
    workflow?: SpaceWorkflow;
    members: WorkspaceMember[];
    busy: boolean;
    showSpace: boolean;
    detailPath: string;
    selection?: { checked: boolean; disabled: boolean; toggle: (checked: boolean) => void };
    onUpdate: (ticket: Ticket, patch: UpdateTicketInput) => void;
    onDrag: (id: string | null) => void;
}) {
    const { t: tr } = useLocale();
    const deadline = deadlineState(ticket, dayjs().format("YYYY-MM-DD"));
    const overdue = deadline === "overdue";
    return (
        <article
            className={`ticket-card${selection?.checked ? " ticket-selected" : ""}`}
            draggable={ticket.canMove && !busy && !selection}
            onDragStart={(event) => {
                if (!ticket.canMove || busy || selection) {
                    event.preventDefault();
                    return;
                }
                event.dataTransfer.setData("application/x-tm-ticket", ticket.id);
                event.dataTransfer.effectAllowed = "move";
                onDrag(ticket.id);
            }}
            onDragEnd={() => onDrag(null)}
        >
            <div className="ticket-card-top">
                <div className="ticket-card-meta">
                    {selection && (
                        <Checkbox
                            aria-label={"Select " + ticket.title}
                            checked={selection.checked}
                            disabled={selection.disabled || busy}
                            onChange={(e) => selection.toggle(e.target.checked)}
                        />
                    )}
                    {ticket.workflowStage ? (
                        <span
                            className="ticket-status-dot"
                            style={{
                                background: getStatusColor(ticket.status, ticket.workflowStage),
                            }}
                            title={ticket.workflowStage.label}
                            aria-label={ticket.workflowStage.label}
                        />
                    ) : (
                        <StatusDot status={ticket.status} />
                    )}
                    {showSpace && (
                        <span className="ticket-space-label" title={ticket.workspaceName}>
                            {ticket.workspaceName}
                        </span>
                    )}
                </div>
                <Link
                    to={detailPath}
                    aria-label={`Expand ${ticket.title}`}
                    title={tr("Ticket detail")}
                >
                    <ExpandAltOutlined />
                </Link>
            </div>
            <Link className="ticket-title" to={detailPath}>
                {ticket.title}
            </Link>
            {ticket.description && <p className="ticket-description">{ticket.description}</p>}
            {!!ticket.tags.length && (
                <div className="tm-tag-list">
                    {ticket.tags.slice(0, 3).map((t) => (
                        <Tag key={t}>{t}</Tag>
                    ))}
                    {ticket.tags.length > 3 && (
                        <Tooltip title={ticket.tags.slice(3).join(", ")}>
                            <Tag>+{ticket.tags.length - 3}</Tag>
                        </Tooltip>
                    )}
                </div>
            )}
            {(ticket.sprintName ||
                ticket.checklistTotal > 0 ||
                ticket.loggedMinutes > 0 ||
                ticket.blocked) && (
                <div className="ticket-extra-metrics">
                    {ticket.sprintName && (
                        <span title={ticket.sprintName}>
                            <RocketOutlined />
                            {ticket.sprintName}
                        </span>
                    )}
                    {ticket.checklistTotal > 0 && (
                        <span title={tr("Checklist completion")}>
                            <CheckSquareOutlined />
                            {ticket.checklistDone}/{ticket.checklistTotal}
                        </span>
                    )}
                    {ticket.loggedMinutes > 0 && (
                        <span title={tr("Logged minutes")}>
                            <ClockCircleOutlined />
                            {Math.round((ticket.loggedMinutes / 60) * 100) / 100}
                            {tr("h logged")}
                        </span>
                    )}
                    {ticket.blocked && (
                        <span className="ticket-blocked">
                            <LinkOutlined />
                            {tr("Blocked")}
                        </span>
                    )}
                </div>
            )}
            <div className="ticket-card-footer">
                <AssigneeSelect
                    members={members}
                    value={ticket.assignees}
                    disabled={busy || !ticket.canEdit}
                    onChange={(assignees) => onUpdate(ticket, { assignees })}
                />
                <div className="ticket-metadata">
                    <Tooltip
                        title={tr("Priority: {name}", {
                            name: displayPriority(ticket.priority, tr),
                        })}
                    >
                        <span
                            className="ticket-priority"
                            data-priority={ticket.priority}
                            aria-label={tr("Priority: {name}", {
                                name: displayPriority(ticket.priority, tr),
                            })}
                        >
                            <FlagFilled /> <span>{displayPriority(ticket.priority, tr)}</span>
                        </span>
                    </Tooltip>
                    {ticket.estimate != null && (
                        <span className="ticket-muted">
                            <ClockCircleOutlined /> {ticket.estimate}
                            {tr("h")}
                        </span>
                    )}
                    {ticket.endDate && (
                        <Tooltip title={`Due ${ticket.endDate}${overdue ? " · Overdue" : ""}`}>
                            <span
                                className={`ticket-muted ticket-due ${deadline}`}
                                aria-label={`Due ${ticket.endDate}${overdue ? " · Overdue" : ""}`}
                            >
                                <CalendarOutlined />{" "}
                                {overdue
                                    ? tr("Overdue ·")
                                    : deadline === "today"
                                      ? tr("Today ·")
                                      : ""}
                                {dayjs(ticket.endDate).format(
                                    dayjs.locale() === "vi" ? "D MMM" : "MMM D",
                                )}
                            </span>
                        </Tooltip>
                    )}
                </div>
            </div>
            <div className="ticket-move">
                {ticket.canMove ? (
                    <WorkflowTicketStatus
                        ticket={ticket}
                        workflow={workflow}
                        disabled={busy || !workflow}
                        onChange={(stageId) => onUpdate(ticket, { stageId })}
                    />
                ) : (
                    <Button type="text" size="small" disabled>
                        {ticket.workflowStage
                            ? displayStage(ticket.workflowStage, tr)
                            : tr("Read only")}
                    </Button>
                )}
            </div>
        </article>
    );
}
