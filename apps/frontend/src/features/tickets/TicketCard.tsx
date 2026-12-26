import { ExpandAltOutlined } from "@ant-design/icons";
import { Button, Tag } from "antd";
import type { Status, Ticket, UpdateTicketInput, WorkspaceMember } from "@ticket/shared";
import { Link } from "react-router-dom";
import { AssigneeSelect } from "./AssigneeSelect";
import { StatusDot, TicketStatus } from "./TicketStatus";

export function TicketCard({
    ticket,
    members,
    busy,
    onUpdate,
    onDrag,
    showSpace,
    detailPath,
}: {
    ticket: Ticket;
    members: WorkspaceMember[];
    busy: boolean;
    showSpace: boolean;
    detailPath: string;
    onUpdate: (ticket: Ticket, patch: UpdateTicketInput) => void;
    onDrag: (id: string | null) => void;
}) {
    return (
        <article
            className="ticket-card"
            draggable={ticket.canMove && !busy}
            onDragStart={(event) => {
                if (!ticket.canMove || busy) {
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
                <StatusDot status={ticket.status} />
                <Link to={detailPath} aria-label={`Expand ${ticket.title}`} title="Ticket detail">
                    <ExpandAltOutlined />
                </Link>
            </div>
            <Link className="ticket-title" to={detailPath}>
                {ticket.title}
            </Link>
            {ticket.description && <p className="ticket-description">{ticket.description}</p>}
            {!!ticket.tags.length && (
                <div className="tm-tag-list">
                    {ticket.tags.map((t) => (
                        <Tag key={t}>{t}</Tag>
                    ))}
                </div>
            )}
            <div className="ticket-card-footer">
                {showSpace && (
                    <span className="ticket-space-label" title={ticket.workspaceName}>
                        {ticket.workspaceName}
                    </span>
                )}
                <AssigneeSelect
                    members={members}
                    value={ticket.assignees}
                    disabled={busy || !ticket.canEdit}
                    onChange={(assignees) => onUpdate(ticket, { assignees })}
                />
                {ticket.estimate != null && (
                    <span className="ticket-muted">{ticket.estimate}h</span>
                )}
                {ticket.endDate && <span className="ticket-muted">{ticket.endDate}</span>}
            </div>
            <div className="ticket-move">
                {ticket.canMove ? (
                    <TicketStatus
                        value={ticket.status}
                        disabled={busy}
                        onChange={(status: Status) => onUpdate(ticket, { status })}
                    />
                ) : (
                    <Button type="text" size="small" disabled>
                        Read only
                    </Button>
                )}
            </div>
        </article>
    );
}
