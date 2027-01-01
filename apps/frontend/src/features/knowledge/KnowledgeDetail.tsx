import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Modal,
    Popconfirm,
    Skeleton,
    Space,
    Tag,
    Typography,
} from "antd";
import {
    ArrowLeftOutlined,
    BookOutlined,
    DislikeOutlined,
    LikeOutlined,
    ReloadOutlined,
    StarFilled,
    StarOutlined,
} from "@ant-design/icons";
import type {
    KnowledgeAction,
    KnowledgeDetail as Detail,
    KnowledgeFields,
    KnowledgeVersion,
} from "@ticket/shared";
import { Link } from "react-router-dom";
import { knowledgeApi } from "./KnowledgeApi";
import { dateLabel, label, stateColor } from "./KnowledgeLabels";
import { ActionDialog, KnowledgeEditor } from "./KnowledgeEditor";
import { ticketError } from "../tickets/TicketApi";

type Action = { action: KnowledgeAction; version?: number };
function DocBody({ doc }: { doc: KnowledgeFields }) {
    return (
        <div className="kb-document">
            {doc.summary && <p className="kb-summary">{doc.summary}</p>}
            <div className="kb-body">{doc.body || "No content yet."}</div>
        </div>
    );
}
function VersionPreview({
    space,
    id,
    number,
    close,
}: {
    space: string;
    id: string;
    number: number;
    close: () => void;
}) {
    const [doc, setDoc] = useState<(KnowledgeFields & KnowledgeVersion) | null>(null),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        knowledgeApi
            .version(space, id, number, c.signal)
            .then((d) => {
                if (!c.signal.aborted) setDoc(d);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, id, number]);
    return (
        <Modal
            open
            title={"Published version " + number}
            width={760}
            onCancel={close}
            footer={<Button onClick={close}>Close</Button>}
        >
            {error ? (
                <Alert type="error" showIcon message={error} />
            ) : doc ? (
                <>
                    <h3>{doc.title}</h3>
                    <Typography.Text type="secondary">
                        {doc.publishedBy ?? "Former member"} · {dateLabel(doc.publishedAt)}
                    </Typography.Text>
                    <DocBody doc={doc} />
                </>
            ) : (
                <Skeleton active />
            )}
        </Modal>
    );
}
export function KnowledgeDetail({
    space,
    id,
    mode,
    back,
    switchMode,
}: {
    space: string;
    id: string;
    mode: "published" | "editorial";
    back: () => void;
    switchMode: (mode: "published" | "editorial") => void;
}) {
    const [doc, setDoc] = useState<Detail | null>(null),
        [error, setError] = useState(""),
        [tick, setTick] = useState(0),
        [busy, setBusy] = useState(false),
        [edit, setEdit] = useState(false),
        [action, setAction] = useState<Action | null>(null),
        [preview, setPreview] = useState<number | null>(null);
    useEffect(() => {
        const c = new AbortController();
        knowledgeApi
            .detail(space, id, mode, c.signal)
            .then((d) => {
                if (!c.signal.aborted) {
                    setDoc(d);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setDoc(null);
                    setError(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space, id, mode, tick]);
    const refresh = () => setTick((t) => t + 1);
    async function update(fn: () => Promise<Detail>) {
        setBusy(true);
        setError("");
        try {
            setDoc(await fn());
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const header = (
        <div className="inv-toolbar">
            <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
                Back to articles
            </Button>
            <Button icon={<ReloadOutlined />} onClick={refresh}>
                Refresh
            </Button>
        </div>
    );
    if (!doc)
        return (
            <section className="inv-detail">
                {header}
                {error ? (
                    <Alert
                        type="error"
                        showIcon
                        message={error}
                        action={<Button onClick={refresh}>Retry</Button>}
                    />
                ) : (
                    <Skeleton active />
                )}
            </section>
        );
    const d = doc,
        editorial = mode === "editorial",
        desk = "/service-desk?" + new URLSearchParams({ space, tab: "knowledge" });
    const menu: { action: KnowledgeAction; label: string; primary?: boolean; danger?: boolean }[] =
        [];
    if (editorial) {
        if (d.state === "draft")
            menu.push({ action: "submit", label: "Submit for review", primary: true });
        if (d.state === "in_review") {
            menu.push({ action: "withdraw", label: "Withdraw review" });
            if (d.canManage)
                menu.push(
                    { action: "return", label: "Return to author" },
                    { action: "publish", label: "Publish article", primary: true },
                );
        }
        if (d.state === "published")
            menu.push({ action: "revise", label: "New revision", primary: true });
        if (d.canManage && d.state !== "archived")
            menu.push({ action: "archive", label: "Archive", danger: true });
        if (d.canManage && d.state === "archived")
            menu.push({ action: "restore", label: "Restore as draft", primary: true });
    }
    return (
        <section className="inv-detail">
            {header}
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={refresh}>Reload</Button>}
                />
            )}
            <Card className="inv-hero kb-article">
                <div className="inv-toolbar">
                    <Space wrap>
                        <Tag color={stateColor[d.state]}>{label(d.state)}</Tag>
                        <Tag>{label(d.kind)}</Tag>
                        <Tag>{d.category}</Tag>
                        {d.reviewDue && <Tag color="warning">Review due</Tag>}
                        {d.version !== null && <Tag>Published v{d.version}</Tag>}
                    </Space>
                    {editorial && d.version !== null && (
                        <Button icon={<BookOutlined />} onClick={() => switchMode("published")}>
                            Reader view
                        </Button>
                    )}
                    {!editorial && d.canEdit && (
                        <Button onClick={() => switchMode("editorial")}>Editorial version</Button>
                    )}
                </div>
                <h2>{d.title}</h2>
                <div className="kb-byline">
                    <span>Author: {d.authorName ?? "Former member"}</span>
                    <span>
                        {editorial ? "Updated" : "Published"} {dateLabel(d.updatedAt)}
                    </span>
                    <span>Review: {dateLabel(d.reviewDate)}</span>
                </div>
                <Space wrap className="kb-tags">
                    {d.tags.map((t) => (
                        <Tag key={t}>{t}</Tag>
                    ))}
                </Space>
                {editorial && (
                    <div className="kb-controls">
                        {d.state === "draft" && (
                            <Button onClick={() => setEdit(true)}>Edit draft</Button>
                        )}
                        {menu.map((m) => (
                            <Button
                                key={m.action}
                                type={m.primary ? "primary" : "default"}
                                danger={m.danger}
                                onClick={() => setAction({ action: m.action })}
                            >
                                {m.label}
                            </Button>
                        ))}
                    </div>
                )}
                {editorial && d.state !== "published" && (
                    <Alert
                        className="kb-notice"
                        type="info"
                        showIcon
                        message={
                            d.version !== null
                                ? "The published version stays visible while this draft is under development."
                                : "This article is not visible in the reader knowledge base."
                        }
                    />
                )}
                <DocBody doc={d} />
                {!editorial && (
                    <div className="kb-feedback">
                        <div>
                            <Typography.Text strong>Was this article helpful?</Typography.Text>
                            <div className="kb-feedback-actions">
                                <Button
                                    icon={<LikeOutlined />}
                                    type={d.vote === true ? "primary" : "default"}
                                    disabled={busy}
                                    onClick={() => {
                                        if (d.version)
                                            void update(() =>
                                                knowledgeApi.feedback(
                                                    space,
                                                    id,
                                                    d.version!,
                                                    d.vote === true ? null : true,
                                                ),
                                            );
                                    }}
                                >
                                    Helpful ({d.helpful})
                                </Button>
                                <Button
                                    icon={<DislikeOutlined />}
                                    type={d.vote === false ? "primary" : "default"}
                                    disabled={busy}
                                    onClick={() => {
                                        if (d.version)
                                            void update(() =>
                                                knowledgeApi.feedback(
                                                    space,
                                                    id,
                                                    d.version!,
                                                    d.vote === false ? null : false,
                                                ),
                                            );
                                    }}
                                >
                                    Not helpful ({d.notHelpful})
                                </Button>
                            </div>
                        </div>
                        <Button
                            icon={d.bookmarked ? <StarFilled /> : <StarOutlined />}
                            disabled={busy}
                            onClick={() =>
                                void update(() => knowledgeApi.bookmark(space, id, !d.bookmarked))
                            }
                        >
                            {d.bookmarked ? "Saved" : "Save article"}
                        </Button>
                    </div>
                )}
            </Card>
            {!editorial && d.canManage && (
                <Card size="small" title="Customer portal">
                    <div className="inv-toolbar">
                        <Typography.Text type="secondary">
                            Create a separate, unpublished customer help article from this version.
                            Review and redact it before publishing in Service desk. Later revisions
                            do not synchronize.
                        </Typography.Text>
                        {d.portalDraftId ? (
                            <Link to={desk}>
                                <Button>Open Service desk</Button>
                            </Link>
                        ) : (
                            <Popconfirm
                                title="Copy this published version into a portal draft?"
                                description="The copy is not visible to customers until separately published."
                                okText="Create draft"
                                onConfirm={() =>
                                    update(async () => {
                                        await knowledgeApi.portalDraft(space, id, d.version!);
                                        return knowledgeApi.detail(space, id, "published");
                                    })
                                }
                            >
                                <Button disabled={busy}>Create portal draft</Button>
                            </Popconfirm>
                        )}
                    </div>
                </Card>
            )}
            {editorial && (
                <div className="kb-editorial-grid">
                    <Card
                        title="Published versions"
                        size="small"
                        extra={
                            <Typography.Text type="secondary">
                                {d.versions.length} versions
                            </Typography.Text>
                        }
                    >
                        {!d.versions.length && (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="No published versions yet"
                            />
                        )}
                        {d.versions.map((v) => (
                            <div className="kb-history-row" key={v.version}>
                                <div>
                                    <strong>
                                        v{v.version} · {v.title}
                                    </strong>
                                    <Typography.Text type="secondary">
                                        {v.publishedBy ?? "Former member"} ·{" "}
                                        {dateLabel(v.publishedAt)}
                                    </Typography.Text>
                                </div>
                                <Space wrap>
                                    <Button size="small" onClick={() => setPreview(v.version)}>
                                        View
                                    </Button>
                                    {d.state === "draft" && (
                                        <Button
                                            size="small"
                                            onClick={() =>
                                                setAction({
                                                    action: "restore_version",
                                                    version: v.version,
                                                })
                                            }
                                        >
                                            Use as draft
                                        </Button>
                                    )}
                                </Space>
                            </div>
                        ))}
                    </Card>
                    <Card
                        title="Editorial activity"
                        size="small"
                        extra={<Typography.Text type="secondary">Latest 50</Typography.Text>}
                    >
                        {d.events.map((e) => (
                            <div className="kb-event" key={e.id}>
                                <strong>{label(e.action)}</strong>
                                <Typography.Text type="secondary">
                                    {e.actorName ?? "Former member"} ·{" "}
                                    {new Date(e.createdAt).toLocaleString()}
                                </Typography.Text>
                                {e.reason && <p>{e.reason}</p>}
                            </div>
                        ))}
                    </Card>
                </div>
            )}
            {edit && d.revision !== null && (
                <KnowledgeEditor
                    record={d}
                    close={() => setEdit(false)}
                    save={async (f) => {
                        setDoc(await knowledgeApi.edit(space, id, f, d.revision!));
                    }}
                />
            )}
            {action && d.revision !== null && (
                <ActionDialog
                    action={action.action}
                    version={action.version}
                    close={() => setAction(null)}
                    save={async (reason) => {
                        setDoc(
                            await knowledgeApi.action(
                                space,
                                id,
                                d.revision!,
                                action.action,
                                reason,
                                action.version,
                            ),
                        );
                    }}
                />
            )}
            {preview !== null && (
                <VersionPreview
                    space={space}
                    id={id}
                    number={preview}
                    close={() => setPreview(null)}
                />
            )}
        </section>
    );
}
