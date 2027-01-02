import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Empty, Input, Rate, Select, Spin, Tag, message } from "antd";
import { useEffect, useState } from "react";
import type { PortalConversation as Conversation } from "@ticket/shared";
import { ticketError } from "../tickets/TicketApi";
import { communicationApi } from "./CommunicationApi";
import { PortalAttachments } from "./PortalAttachments";
import type { PortalTemplate } from "@ticket/shared";
import { portalApi, portalDate } from "./PortalApi";

export function PortalConversation({
    space,
    id,
    data,
    agent = false,
    reload,
}: {
    space: string;
    id: string;
    data: Conversation;
    agent?: boolean;
    reload: () => void;
}) {
    const { t: tr } = useLocale();
    const [body, setBody] = useState("");
    const [templates, setTemplates] = useState<PortalTemplate[]>([]);
    useEffect(() => {
        if (!agent || !data.canReply) return;
        const c = new AbortController();
        communicationApi
            .templates(space, c.signal, id)
            .then((r) => {
                if (!c.signal.aborted) setTemplates(r);
            })
            .catch(() => {});
        return () => c.abort();
    }, [space, id, agent, data.canReply]);
    const [rating, setRating] = useState(0);
    const [feedback, setFeedback] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function send() {
        if (!body.trim() || busy) return;
        setBusy(true);
        setError("");
        try {
            await portalApi.reply(space, id, body.trim(), agent);
            setBody("");
            reload();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function rate() {
        if (!rating || busy) return;
        setBusy(true);
        setError("");
        try {
            await portalApi.rate(space, id, rating, feedback);
            message.success("Thank you for your feedback");
            reload();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="portal-conversation">
            <h3>{agent ? tr("Customer conversation") : tr("Conversation")}</h3>
            {agent && (
                <Alert
                    type="info"
                    showIcon
                    message="Replies here are visible to the customer. Use ticket comments for internal notes."
                />
            )}
            {data.replies.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr("No replies yet")} />
            ) : (
                <div className="portal-thread">
                    {data.replies.map((r) => (
                        <div
                            className={
                                "portal-reply " + (r.author === "agent" ? "portal-reply-agent" : "")
                            }
                            key={r.id}
                        >
                            <div>
                                <Tag color={r.author === "agent" ? "blue" : "default"}>
                                    {r.author === "agent" ? tr("Support team") : tr("Customer")}
                                </Tag>
                                <span>{portalDate(r.createdAt)}</span>
                            </div>
                            <p>{r.body}</p>
                        </div>
                    ))}
                </div>
            )}
            {error && <Alert type="error" showIcon message={error} />}
            {data.canReply && (
                <div className="portal-reply-editor">
                    {agent && templates.length > 0 && (
                        <Select
                            aria-label={tr("Insert saved reply")}
                            placeholder={tr("Insert saved reply")}
                            value={null}
                            options={templates.map((t) => ({ label: t.title, value: t.id }))}
                            onChange={(value) => {
                                const t = templates.find((t) => t.id === value);
                                if (t) {
                                    const next = (body ? body + "\n\n" : "") + t.body;
                                    if (next.length > 4000) {
                                        message.warning(
                                            "Saved reply exceeds the remaining message length",
                                        );
                                        return;
                                    }
                                    setBody(next);
                                }
                            }}
                        />
                    )}
                    <Input.TextArea
                        aria-label={agent ? tr("Public reply") : tr("Your reply")}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        maxLength={4000}
                        rows={3}
                        placeholder={
                            agent
                                ? tr("Write a reply visible to the customer…")
                                : tr("Add information or ask a question…")
                        }
                    />
                    <Button
                        type="primary"
                        loading={busy}
                        disabled={!body.trim()}
                        onClick={() => void send()}
                    >
                        {agent ? tr("Send public reply") : tr("Send reply")}
                    </Button>
                </div>
            )}
            {data.rating !== null && (
                <div className="portal-rating">
                    <h3>{tr("Customer satisfaction")}</h3>
                    <Rate disabled value={data.rating} />
                    <p>{data.feedback || tr("No written feedback")}</p>
                </div>
            )}
            {!agent && data.canRate && (
                <div className="portal-rating">
                    <h3>{tr("How was our support?")}</h3>
                    <Rate value={rating} onChange={setRating} />
                    <Input.TextArea
                        aria-label={tr("Feedback")}
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        maxLength={1000}
                        placeholder={tr("Optional feedback")}
                        rows={3}
                    />
                    <Button
                        type="primary"
                        loading={busy}
                        disabled={!rating}
                        onClick={() => void rate()}
                    >
                        {tr("Submit rating")}
                    </Button>
                </div>
            )}
            <PortalAttachments
                key={space + id + String(agent)}
                space={space}
                id={id}
                agent={agent}
                editable={data.canAttach}
            />
        </section>
    );
}
export function AgentConversation({ space, id }: { space: string; id: string }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<Conversation | null>(null);
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        portalApi
            .conversation(space, id, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setData(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setData(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space, id, tick]);
    useEffect(() => {
        const timer = window.setInterval(() => setTick((n) => n + 1), 15000);
        return () => window.clearInterval(timer);
    }, []);
    if (error)
        return (
            <Alert
                type="error"
                message={error}
                action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>}
            />
        );
    if (!data) return <Spin />;
    return (
        <PortalConversation
            space={space}
            id={id}
            data={data}
            agent
            reload={() => setTick((n) => n + 1)}
        />
    );
}
