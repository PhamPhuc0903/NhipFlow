import { Alert, Button, Modal, Popconfirm, Space, Tag, Tooltip, Typography } from "antd";
import {
    ClockCircleOutlined,
    PauseOutlined,
    PlayCircleOutlined,
    SaveOutlined,
    DeleteOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import type { Ticket } from "@ticket/shared";
import { clockText, maxTimerMs, useElapsed, useTimer } from "./TimerContext";
import "./Personal.css";

function CurrentTimer() {
    const ctx = useTimer();
    const ms = useElapsed(ctx.timer, ctx.received);
    const timer = ctx.timer;
    if (!timer) return null;
    const running = timer.running && ms < maxTimerMs;
    return (
        <div className="personal-timer-body">
            <div className="personal-timer-heading">
                <div>
                    {timer.ticketTitle ? (
                        <Link
                            to={"/tasks/tickets/" + timer.ticketId}
                            onClick={() => ctx.setOpen(false)}
                        >
                            {timer.ticketTitle}
                        </Link>
                    ) : (
                        <strong>Ticket unavailable</strong>
                    )}
                    <div className="personal-muted">
                        {timer.workspaceName ?? "No current ticket access"}
                    </div>
                </div>
                <Tag color={running ? "green" : undefined}>
                    {ms >= maxTimerMs ? "Limit reached" : running ? "Running" : "Paused"}
                </Tag>
            </div>
            <div className="personal-clock" aria-label="Elapsed time">
                {clockText(ms)}
            </div>
            {!timer.canWork && (
                <Alert
                    showIcon
                    type="warning"
                    title="Ticket work access is no longer available"
                    description="You can pause or discard this timer, but cannot save a worklog without access."
                />
            )}
            <Space wrap>
                {running ? (
                    <Button
                        icon={<PauseOutlined />}
                        onClick={() => void ctx.act("pause")}
                        disabled={ctx.busy}
                    >
                        Pause
                    </Button>
                ) : (
                    <Button
                        icon={<PlayCircleOutlined />}
                        onClick={() => void ctx.act("resume")}
                        disabled={ctx.busy || !timer.canWork || ms >= maxTimerMs}
                    >
                        Resume
                    </Button>
                )}
                <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    disabled={ctx.busy || !timer.canWork}
                    onClick={() => void ctx.act("stop")}
                >
                    Stop & save
                </Button>
                <Popconfirm
                    title="Discard this timer?"
                    description="Tracked time will not be logged."
                    okText="Discard"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => ctx.act("discard")}
                >
                    <Button
                        danger
                        icon={<DeleteOutlined />}
                        disabled={ctx.busy}
                        aria-label="Discard timer"
                    >
                        Discard
                    </Button>
                </Popconfirm>
            </Space>
            <Typography.Text type="secondary">
                Saved time is rounded up to whole minutes, up to 24 hours.
            </Typography.Text>
        </div>
    );
}
function TimerFeedback() {
    const ctx = useTimer();
    return (
        <>
            {ctx.error && (
                <Alert
                    type="error"
                    showIcon
                    title={ctx.error}
                    action={
                        <Button size="small" onClick={ctx.reload}>
                            Refresh
                        </Button>
                    }
                />
            )}
            {ctx.notice && <Alert type="success" showIcon title={ctx.notice} />}
        </>
    );
}
export function TimerHeaderButton() {
    const ctx = useTimer();
    const ms = useElapsed(ctx.timer, ctx.received);
    return (
        <Tooltip title="Time tracker">
            <Button
                type="text"
                aria-label={ctx.timer ? "Open time tracker (timer running)" : "Open time tracker"}
                className={ctx.timer ? "personal-header-timer is-active" : "personal-header-timer"}
                icon={<ClockCircleOutlined />}
                onClick={() => ctx.setOpen(true)}
            >
                {ctx.timer && <span className="personal-header-clock">{clockText(ms)}</span>}
            </Button>
        </Tooltip>
    );
}
export function TimerDialog() {
    const ctx = useTimer();
    return (
        <Modal
            open={ctx.open}
            title="Time tracker"
            footer={<Button onClick={() => ctx.setOpen(false)}>Close</Button>}
            onCancel={() => ctx.setOpen(false)}
            width={450}
        >
            <div className="personal-timer-body">
                <TimerFeedback />
                {ctx.timer ? (
                    <CurrentTimer />
                ) : (
                    <Typography.Paragraph type="secondary">
                        {ctx.loaded
                            ? "No active timer. Open a ticket you can work on to start tracking time."
                            : "Loading timer…"}
                    </Typography.Paragraph>
                )}
                {!ctx.timer && (
                    <Link to="/my-work" onClick={() => ctx.setOpen(false)}>
                        Open My Work
                    </Link>
                )}
            </div>
        </Modal>
    );
}
export function TicketTimerPanel({ ticket }: { ticket: Ticket }) {
    const ctx = useTimer();
    return (
        <section className="ticket-extra-panel" aria-label="Time tracker">
            <div className="extra-panel-heading">
                <h2>
                    <ClockCircleOutlined /> Time tracker
                </h2>
                {!ctx.timer && (
                    <Button
                        type="primary"
                        size="small"
                        icon={<PlayCircleOutlined />}
                        disabled={!ctx.loaded || ctx.busy || !ticket.canMove}
                        onClick={() => void ctx.start(ticket.id)}
                    >
                        Start timer
                    </Button>
                )}
                {ctx.timer && ctx.timer.ticketId !== ticket.id && (
                    <Button size="small" onClick={() => ctx.setOpen(true)}>
                        Open active timer
                    </Button>
                )}
            </div>
            <TimerFeedback />
            {ctx.timer?.ticketId === ticket.id ? (
                <CurrentTimer />
            ) : (
                <Typography.Text type="secondary">
                    {ctx.timer
                        ? "Another ticket is being tracked. Save or discard it before starting here."
                        : ticket.canMove
                          ? "Track time while you work. The timer keeps running when you leave this page."
                          : "You have read-only access to the timer for this ticket."}
                </Typography.Text>
            )}
        </section>
    );
}
