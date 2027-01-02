import { displayStatus } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import { CloseOutlined, SendOutlined, CheckOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { Alert, Button, Dropdown, Mentions, Spin, Avatar } from "antd";
import type { TicketThread, TicketComment, MentionCandidate } from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useRef, useState } from "react";
import { ticketApi, ticketError } from "./TicketApi";
import { personalApi } from "../personal/PersonalApi";

export function TicketComments({
    ticketId,
    canComment,
    revision,
    onClose,
}: {
    ticketId: string;
    canComment: boolean;
    revision: number;
    onClose: () => void;
}) {
    const { t: tr } = useLocale();
    const [thread, setThread] = useState<TicketThread | null>(null);
    const [draft, setDraft] = useState("");
    const [reply, setReply] = useState<TicketComment | null>(null);
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);
    const [reload, setReload] = useState(0);
    const [mentionQuery, setMentionQuery] = useState("");
    const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
    const live = useLiveRevision();
    const [mentionBusy, setMentionBusy] = useState(false);
    useEffect(() => {
        if (!canComment) return;
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            setMentionBusy(true);
            personalApi
                .mentions(ticketId, mentionQuery, controller.signal)
                .then((rows) => {
                    if (!controller.signal.aborted) setCandidates(rows);
                })
                .catch(() => {
                    if (!controller.signal.aborted) setCandidates([]);
                })
                .finally(() => {
                    if (!controller.signal.aborted) setMentionBusy(false);
                });
        }, 180);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [ticketId, canComment, mentionQuery, live]);

    const listRef = useRef<HTMLDivElement>(null);
    const scrollNext = useRef(false);

    useEffect(() => {
        if (sending) return;
        const controller = new AbortController();
        ticketApi
            .thread(ticketId, controller.signal)
            .then((data) => {
                if (!controller.signal.aborted) {
                    setThread(data);
                    setError("");
                }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [ticketId, revision, reload, live, sending]);

    useEffect(() => {
        if (thread && scrollNext.current && listRef.current) {
            scrollNext.current = false;
            listRef.current.scrollTop = listRef.current.scrollHeight;
        }
    }, [thread]);

    async function send() {
        if (!draft.trim() || sending || !canComment) return;
        setSending(true);
        setError("");
        try {
            await ticketApi.comment(ticketId, draft.trim(), reply?.id ?? null);
            setDraft("");
            setReply(null);
            scrollNext.current = true;
            setReload((n) => n + 1);
        } catch (err) {
            setError(ticketError(err));
        } finally {
            setSending(false);
        }
    }
    const entries = [
        ...(thread?.comments ?? []).map((comment) => ({
            type: "comment" as const,
            time: comment.createdAt,
            id: comment.id,
            comment,
        })),
        ...(thread?.workflowActivities ?? []).map((workflow) => ({
            type: "workflow" as const,
            time: workflow.createdAt,
            id: workflow.id,
            workflow,
        })),
        ...(thread?.activities ?? []).map((activity) => ({
            type: "activity" as const,
            time: activity.createdAt,
            id: activity.id,
            activity,
        })),
    ].sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
    return (
        <aside
            id="ticket-comments"
            className="detail-comments"
            aria-label={tr("Comments")}
            tabIndex={-1}
        >
            <header className="detail-comments-header">
                <strong>{tr("Comments")}</strong>
                <span className="detail-count">{thread?.comments.length ?? 0}</span>
                <Button
                    type="text"
                    size="small"
                    icon={<CloseOutlined />}
                    aria-label={tr("Close comments")}
                    onClick={onClose}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    title={error}
                    action={
                        <Button size="small" onClick={() => setReload((n) => n + 1)}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            <div className="detail-thread" ref={listRef}>
                {!thread && !error && <Spin />}
                {thread && !entries.length && (
                    <div className="detail-no-comments">{tr("No comments yet.")}</div>
                )}
                {entries.map((entry, index) => {
                    const date = dayjs(entry.time);
                    const first =
                        index === 0 ||
                        dayjs(entries[index - 1].time).format("YYYY-MM-DD") !==
                            date.format("YYYY-MM-DD");
                    return (
                        <div key={entry.type + entry.id} className="detail-thread-entry">
                            {first && (
                                <div className="detail-day">
                                    {date.isSame(dayjs(), "day") ? tr("Today,") : ""}
                                    {date.format(
                                        dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY",
                                    )}
                                </div>
                            )}
                            {entry.type === "activity" ? (
                                <div className="detail-activity">
                                    <CheckOutlined /> {entry.activity.actorName}{" "}
                                    {tr("changed status to")}{" "}
                                    {displayStatus(entry.activity.status, tr)}
                                </div>
                            ) : entry.type === "workflow" ? (
                                <div className="detail-activity">
                                    <ThunderboltOutlined />{" "}
                                    {entry.workflow.kind === "recurring"
                                        ? tr("Created by recurring schedule")
                                        : entry.workflow.kind === "priority"
                                          ? tr("Automation updated priority")
                                          : tr("Automation assigned a deadline")}
                                </div>
                            ) : (
                                <div className="detail-comment">
                                    <div className="detail-comment-author">
                                        <strong>{entry.comment.authorName}</strong>
                                        <time>{date.format("HH:mm")}</time>
                                    </div>
                                    {entry.comment.parentId && (
                                        <div className="detail-reply-context">
                                            {tr("Reply to")}{" "}
                                            {thread?.comments.find(
                                                (c) => c.id === entry.comment.parentId,
                                            )?.authorName ?? tr("comment")}
                                        </div>
                                    )}
                                    <div className="detail-comment-body">
                                        {entry.comment.body
                                            .split(/(@[a-zA-Z0-9_.-]{3,32})/g)
                                            .map((part, i) =>
                                                part.startsWith("@") ? (
                                                    <span key={i} className="comment-mention">
                                                        {part}
                                                    </span>
                                                ) : (
                                                    part
                                                ),
                                            )}
                                    </div>
                                    {canComment && (
                                        <Button
                                            type="link"
                                            size="small"
                                            onClick={() => setReply(entry.comment)}
                                        >
                                            {tr("Reply")}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
            {canComment ? (
                <form
                    className="detail-compose"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void send();
                    }}
                >
                    {reply && (
                        <div className="detail-reply-context">
                            {tr("Replying to")} {reply.authorName}
                            <Button
                                size="small"
                                type="text"
                                icon={<CloseOutlined />}
                                aria-label={tr("Cancel reply")}
                                onClick={() => setReply(null)}
                            />
                        </div>
                    )}
                    <Mentions
                        aria-label={tr("Write a comment")}
                        placeholder={tr("Write a comment… type @ to mention")}
                        value={draft}
                        onChange={setDraft}
                        onSearch={setMentionQuery}
                        filterOption={false}
                        loading={mentionBusy}
                        options={candidates.map((p) => ({
                            value: p.username,
                            label: p.fullName + " (@" + p.username + ")",
                        }))}
                        autoSize={{ minRows: 2, maxRows: 5 }}
                        maxLength={4000}
                        disabled={sending}
                    />
                    <div className="detail-compose-actions">
                        <Dropdown
                            trigger={["click"]}
                            menu={{
                                items: candidates.map((p) => ({
                                    key: p.id,
                                    label: (
                                        <span>
                                            <Avatar size={22} src={p.avatarUrl || undefined}>
                                                {p.fullName.slice(0, 2)}
                                            </Avatar>{" "}
                                            {p.fullName} <small>@{p.username}</small>
                                        </span>
                                    ),
                                })),
                                onClick: ({ key }) => {
                                    const person = candidates.find((p) => p.id === key);
                                    if (person)
                                        setDraft((current) =>
                                            (current + " @" + person.username + " ").slice(0, 4000),
                                        );
                                },
                            }}
                        >
                            <Button
                                type="text"
                                size="small"
                                disabled={!candidates.length || sending}
                                aria-label={tr("Mention a participant")}
                            >
                                @
                            </Button>
                        </Dropdown>
                        <Button
                            type="primary"
                            size="small"
                            htmlType="submit"
                            aria-label={tr("Send comment")}
                            loading={sending}
                            disabled={!draft.trim()}
                            icon={<SendOutlined />}
                        >
                            {tr("Send")}
                        </Button>
                    </div>
                </form>
            ) : (
                <div className="detail-no-comment-permission">{tr("You can view comments.")}</div>
            )}
        </aside>
    );
}
