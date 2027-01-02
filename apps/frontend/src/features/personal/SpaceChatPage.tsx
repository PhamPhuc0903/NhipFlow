import { useLocale } from "../../i18n/LocaleContext";
import {
    Alert,
    Avatar,
    Button,
    Empty,
    Input,
    Popconfirm,
    Select,
    Space,
    Spin,
    Typography,
} from "antd";
import {
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    MessageOutlined,
    SendOutlined,
} from "@ant-design/icons";
import type { SpaceMessagePage, TaskWorkspace } from "@ticket/shared";
import dayjs from "dayjs";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import { personalApi, requestId } from "./PersonalApi";
import "./Personal.css";

function Conversation({ space }: { space: TaskWorkspace }) {
    const { t: tr } = useLocale();
    const [cursors, setCursors] = useState<string[]>([]);
    const before = cursors.at(-1);
    const [content, setContent] = useState<SpaceMessagePage>();
    const [error, setError] = useState("");
    const [sendError, setSendError] = useState("");
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [removing, setRemoving] = useState<string | null>(null);
    const [reload, setReload] = useState(0);
    const list = useRef<HTMLDivElement>(null);
    const scrollTo = useRef<"bottom" | "top" | null>("bottom");
    const requestKey = useRef<{ body: string; id: string } | null>(null);
    const live = useLiveRevision();
    useEffect(() => {
        const c = new AbortController();
        personalApi
            .messages(space.id, before, c.signal)
            .then((data) => {
                if (c.signal.aborted) return;
                const box = list.current;
                if (!before && box && box.scrollHeight - box.scrollTop - box.clientHeight < 100)
                    scrollTo.current = "bottom";
                setContent(data);
                setError("");
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setContent(undefined);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space.id, before, live, reload]);
    useLayoutEffect(() => {
        if (content && list.current && scrollTo.current) {
            list.current.scrollTop = scrollTo.current === "bottom" ? list.current.scrollHeight : 0;
            scrollTo.current = null;
        }
    }, [content]);
    function go(next: string[]) {
        scrollTo.current = next.length ? "top" : "bottom";
        setContent(undefined);
        setCursors(next);
    }
    async function send() {
        const body = draft.trim();
        if (!body || sending || space.role === "viewer") return;
        setSending(true);
        setSendError("");
        if (requestKey.current?.body !== body) requestKey.current = { body, id: requestId() };
        try {
            await personalApi.send(space.id, body, requestKey.current.id);
            setDraft("");
            requestKey.current = null;
            scrollTo.current = "bottom";
            setCursors([]);
            setReload((n) => n + 1);
        } catch (e) {
            setSendError(ticketError(e));
        } finally {
            setSending(false);
        }
    }
    async function remove(id: string) {
        setRemoving(id);
        setSendError("");
        try {
            await personalApi.deleteMessage(space.id, id);
            setContent((current) =>
                current ? { ...current, items: current.items.filter((m) => m.id !== id) } : current,
            );
            setReload((n) => n + 1);
        } catch (e) {
            setSendError(ticketError(e));
        } finally {
            setRemoving(null);
        }
    }
    return (
        <section className="chat-conversation">
            <header className="chat-room-heading">
                <div className="chat-room-icon">
                    <MessageOutlined />
                </div>
                <div className="chat-room-name">
                    <h2>{space.name}</h2>
                    <span>{tr("Space conversation")}</span>
                </div>
                <Space wrap size={6}>
                    {before && (
                        <Button size="small" icon={<ArrowDownOutlined />} onClick={() => go([])}>
                            {tr("Latest")}
                        </Button>
                    )}
                    <Button
                        size="small"
                        icon={<ArrowUpOutlined />}
                        disabled={!content?.nextCursor}
                        onClick={() => {
                            if (content?.nextCursor) go([...cursors, content.nextCursor]);
                        }}
                    >
                        {tr("Earlier")}
                    </Button>
                    {before && (
                        <Button size="small" onClick={() => go(cursors.slice(0, -1))}>
                            {tr("Newer")}
                        </Button>
                    )}
                </Space>
            </header>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={() => setReload((n) => n + 1)}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            <div
                className="chat-message-list"
                ref={list}
                role="log"
                aria-label={tr("Space messages")}
                aria-live="polite"
            >
                {!content && !error ? (
                    <Spin />
                ) : content?.items.length === 0 ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={tr("No messages yet. Start the conversation.")}
                    />
                ) : (
                    content?.items.map((item, index) => {
                        const day = dayjs(item.createdAt);
                        const previous = content.items[index - 1];
                        const first = !previous || !day.isSame(dayjs(previous.createdAt), "day");
                        return (
                            <div key={item.id}>
                                {first && (
                                    <div className="chat-date">
                                        <span>
                                            {day.isSame(dayjs(), "day")
                                                ? tr("Today")
                                                : day.format(
                                                      dayjs.locale() === "vi"
                                                          ? "DD/MM/YYYY"
                                                          : "MMM D, YYYY",
                                                  )}
                                        </span>
                                    </div>
                                )}
                                <article className={"chat-message" + (item.own ? " is-own" : "")}>
                                    <Avatar size={34} src={item.avatarUrl || undefined}>
                                        {item.authorName.slice(0, 2).toUpperCase()}
                                    </Avatar>
                                    <div className="chat-message-content">
                                        <div className="chat-message-meta">
                                            <strong>
                                                {item.own ? tr("You") : item.authorName}
                                            </strong>
                                            <time>{day.format("HH:mm")}</time>
                                        </div>
                                        <div className="chat-message-text">{item.body}</div>
                                    </div>
                                    {item.own && space.role !== "viewer" && (
                                        <Popconfirm
                                            title={tr("Delete your message?")}
                                            onConfirm={() => remove(item.id)}
                                            okButtonProps={{ danger: true }}
                                        >
                                            <Button
                                                type="text"
                                                size="small"
                                                danger
                                                icon={<DeleteOutlined />}
                                                aria-label={tr("Delete message")}
                                                loading={removing === item.id}
                                            />
                                        </Popconfirm>
                                    )}
                                </article>
                            </div>
                        );
                    })
                )}
            </div>
            <div className="chat-compose">
                {sendError && <Alert type="error" showIcon title={sendError} />}
                {space.role === "viewer" ? (
                    <Typography.Text type="secondary">
                        {tr("Your Viewer role allows you to read the conversation.")}
                    </Typography.Text>
                ) : (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void send();
                        }}
                    >
                        <Input.TextArea
                            value={draft}
                            onChange={(e) => {
                                setDraft(e.target.value);
                                setSendError("");
                            }}
                            placeholder={"Message " + space.name + "…"}
                            aria-label={tr("Space message")}
                            autoSize={{ minRows: 2, maxRows: 5 }}
                            maxLength={2000}
                            disabled={sending}
                            onKeyDown={(e) => {
                                if (
                                    (e.ctrlKey || e.metaKey) &&
                                    e.key === "Enter" &&
                                    !e.nativeEvent.isComposing
                                ) {
                                    e.preventDefault();
                                    void send();
                                }
                            }}
                        />
                        <div className="chat-compose-actions">
                            <Typography.Text type="secondary">
                                {tr("Ctrl / ⌘ + Enter to send")}
                            </Typography.Text>
                            <Button
                                type="primary"
                                htmlType="submit"
                                icon={<SendOutlined />}
                                loading={sending}
                                disabled={!draft.trim()}
                            >
                                {tr("Send")}
                            </Button>
                        </div>
                    </form>
                )}
            </div>
        </section>
    );
}
export default function SpaceChatPage() {
    const { t: tr } = useLocale();
    const { workspaces, error } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const space = workspaces?.find((s) => s.id === params.get("space")) ?? workspaces?.[0];
    return (
        <section className="personal-page chat-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{tr("Space chat")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Keep project discussions in one place.")}
                    </p>
                </div>
                <Select
                    className="personal-space-select"
                    aria-label={tr("Chat Space")}
                    placeholder={tr("Choose a Space")}
                    value={space?.id}
                    options={workspaces?.map((s) => ({ value: s.id, label: s.name }))}
                    onChange={(id) => setParams({ space: id })}
                />
            </div>
            {error && <Alert type="error" showIcon title={error} />}
            {!workspaces && !error ? (
                <Spin />
            ) : space ? (
                <Conversation key={space.id} space={space} />
            ) : (
                <Empty description={tr("Join or create a Space to start chatting")}>
                    <Link to="/spaces">{tr("Open Spaces")}</Link>
                </Empty>
            )}
        </section>
    );
}
