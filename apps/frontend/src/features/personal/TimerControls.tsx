import { useLocale } from "../../i18n/LocaleContext";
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
    const { t: tr } = useLocale();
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
                        <strong>{tr("Ticket unavailable")}</strong>
                    )}
                    <div className="personal-muted">
                        {timer.workspaceName ?? tr("No current ticket access")}
                    </div>
                </div>
                <Tag color={running ? "green" : undefined}>
                    {ms >= maxTimerMs
                        ? tr("Limit reached")
                        : running
                          ? tr("Running")
                          : tr("Paused")}
                </Tag>
            </div>
            <div className="personal-clock" aria-label={tr("Elapsed time")}>
                {clockText(ms)}
            </div>
            {!timer.canWork && (
                <Alert
                    showIcon
                    type="warning"
                    title={tr("Ticket work access is no longer available")}
                    description={tr(
                        "You can pause or discard this timer, but cannot save a worklog without access.",
                    )}
                />
            )}
            <Space wrap>
                {running ? (
                    <Button
                        icon={<PauseOutlined />}
                        onClick={() => void ctx.act("pause")}
                        disabled={ctx.busy}
                    >
                        {tr("Pause")}
                    </Button>
                ) : (
                    <Button
                        icon={<PlayCircleOutlined />}
                        onClick={() => void ctx.act("resume")}
                        disabled={ctx.busy || !timer.canWork || ms >= maxTimerMs}
                    >
                        {tr("Resume")}
                    </Button>
                )}
                <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    disabled={ctx.busy || !timer.canWork}
                    onClick={() => void ctx.act("stop")}
                >
                    {tr("Stop & save")}
                </Button>
                <Popconfirm
                    title={tr("Discard this timer?")}
                    description={tr("Tracked time will not be logged.")}
                    okText={tr("Discard")}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => ctx.act("discard")}
                >
                    <Button
                        danger
                        icon={<DeleteOutlined />}
                        disabled={ctx.busy}
                        aria-label={tr("Discard timer")}
                    >
                        {tr("Discard")}
                    </Button>
                </Popconfirm>
            </Space>
            <Typography.Text type="secondary">
                {tr("Saved time is rounded up to whole minutes, up to 24 hours.")}
            </Typography.Text>
        </div>
    );
}
function TimerFeedback() {
    const { t: tr } = useLocale();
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
                            {tr("Refresh")}
                        </Button>
                    }
                />
            )}
            {ctx.notice && <Alert type="success" showIcon title={ctx.notice} />}
        </>
    );
}
export function TimerHeaderButton() {
    const { t: tr } = useLocale();
    const ctx = useTimer();
    const ms = useElapsed(ctx.timer, ctx.received);
    return (
        <Tooltip title={tr("Time tracker")}>
            <Button
                type="text"
                aria-label={
                    ctx.timer ? tr("Open time tracker (timer running)") : tr("Open time tracker")
                }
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
    const { t: tr } = useLocale();
    const ctx = useTimer();
    return (
        <Modal
            open={ctx.open}
            title={tr("Time tracker")}
            footer={<Button onClick={() => ctx.setOpen(false)}>{tr("Close")}</Button>}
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
                            ? tr(
                                  "No active timer. Open a ticket you can work on to start tracking time.",
                              )
                            : tr("Loading timer…")}
                    </Typography.Paragraph>
                )}
                {!ctx.timer && (
                    <Link to="/my-work" onClick={() => ctx.setOpen(false)}>
                        {tr("Open My Work")}
                    </Link>
                )}
            </div>
        </Modal>
    );
}
export function TicketTimerPanel({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const ctx = useTimer();
    return (
        <section className="ticket-extra-panel" aria-label={tr("Time tracker")}>
            <div className="extra-panel-heading">
                <h2>
                    <ClockCircleOutlined /> {tr("Time tracker")}
                </h2>
                {!ctx.timer && (
                    <Button
                        type="primary"
                        size="small"
                        icon={<PlayCircleOutlined />}
                        disabled={!ctx.loaded || ctx.busy || !ticket.canMove}
                        onClick={() => void ctx.start(ticket.id)}
                    >
                        {tr("Start timer")}
                    </Button>
                )}
                {ctx.timer && ctx.timer.ticketId !== ticket.id && (
                    <Button size="small" onClick={() => ctx.setOpen(true)}>
                        {tr("Open active timer")}
                    </Button>
                )}
            </div>
            <TimerFeedback />
            {ctx.timer?.ticketId === ticket.id ? (
                <CurrentTimer />
            ) : (
                <Typography.Text type="secondary">
                    {ctx.timer
                        ? tr(
                              "Another ticket is being tracked. Save or discard it before starting here.",
                          )
                        : ticket.canMove
                          ? tr(
                                "Track time while you work. The timer keeps running when you leave this page.",
                            )
                          : tr("You have read-only access to the timer for this ticket.")}
                </Typography.Text>
            )}
        </section>
    );
}
