import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Empty,
    Input,
    Pagination,
    Segmented,
    Select,
    Skeleton,
    Space,
    Tag,
    Typography,
} from "antd";
import { BookOutlined, PlusOutlined, ReloadOutlined, StarFilled } from "@ant-design/icons";
import { Link, useSearchParams } from "react-router-dom";
import type { KnowledgeList, KnowledgeSummary, KnowledgeView } from "@ticket/shared";
import { KNOWLEDGE_VIEWS } from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { ticketError } from "../tickets/TicketApi";
import { knowledgeApi } from "./KnowledgeApi";
import { dateLabel, kindChoices, label, stateColor } from "./KnowledgeLabels";
import { KnowledgeEditor } from "./KnowledgeEditor";
import { KnowledgeDetail } from "./KnowledgeDetail";
import "../inventory/Inventory.css";
import "./Knowledge.css";

function ArticleCard({ article: a, open }: { article: KnowledgeSummary; open: () => void }) {
    const { t: tr } = useLocale();
    return (
        <Card size="small" className="kb-card" hoverable>
            <div className="kb-card-top">
                <Tag>{label(a.kind)}</Tag>
                <Typography.Text type="secondary">{a.category}</Typography.Text>
                {a.bookmarked && (
                    <StarFilled className="kb-saved" aria-label={tr("Saved article")} />
                )}
            </div>
            <button className="kb-title" onClick={open}>
                {a.title}
            </button>
            <p className="kb-excerpt">{a.summary || tr("No summary yet.")}</p>
            <div className="kb-card-tags">
                {a.tags.slice(0, 5).map((t) => (
                    <Tag key={t}>{t}</Tag>
                ))}
                {a.tags.length > 5 && <Tag>+{a.tags.length - 5}</Tag>}
            </div>
            <div className="kb-card-bottom">
                <Space size={4} wrap>
                    <Tag color={stateColor[a.state]}>{label(a.state)}</Tag>
                    {a.reviewDue && <Tag color="warning">{tr("Review due")}</Tag>}
                </Space>
                <Typography.Text type="secondary">{dateLabel(a.updatedAt)}</Typography.Text>
            </div>
        </Card>
    );
}
function ArticleList({
    space,
    view,
    open,
    create,
}: {
    space: string;
    view: KnowledgeView;
    open: (id: string, mode: "published" | "editorial") => void;
    create: (id: string) => void;
}) {
    const { t: tr } = useLocale();
    const [q, setQ] = useState(""),
        [kind, setKind] = useState("all"),
        [page, setPage] = useState(1),
        [reviewDue, setReviewDue] = useState(false),
        [tick, setTick] = useState(0),
        [data, setData] = useState<KnowledgeList | null>(null),
        [error, setError] = useState(""),
        [creating, setCreating] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        knowledgeApi
            .list(space, view, q, kind, page, reviewDue, c.signal)
            .then((d) => {
                if (!c.signal.aborted) {
                    setData(d);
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
    }, [space, view, q, kind, page, reviewDue, tick]);
    const reload = () => setTick((t) => t + 1);
    const editorial = view === "editorial" || view === "archived";
    return (
        <section className="inv-list">
            <Card size="small">
                <div className="inv-toolbar inv-list-toolbar kb-toolbar">
                    <Input.Search
                        aria-label={tr("Search articles")}
                        placeholder={tr("Search title, content, categories or tags")}
                        allowClear
                        maxLength={150}
                        onSearch={(v) => {
                            setPage(1);
                            setQ(v);
                        }}
                    />
                    <Select
                        aria-label={tr("Filter article type")}
                        value={kind}
                        options={[{ value: "all", label: tr("All article types") }, ...kindChoices]}
                        onChange={(v) => {
                            setPage(1);
                            setKind(v);
                        }}
                    />
                    <Checkbox
                        checked={reviewDue}
                        onChange={(e) => {
                            setPage(1);
                            setReviewDue(e.target.checked);
                        }}
                    >
                        {tr("Review due only")}
                    </Checkbox>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={reload}
                        aria-label={tr("Refresh articles")}
                    />
                    {data?.canCreate && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setCreating(true)}
                        >
                            {tr("New article")}
                        </Button>
                    )}
                </div>
            </Card>
            {error ? (
                <Alert
                    showIcon
                    type="error"
                    message={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            ) : !data ? (
                <Skeleton active />
            ) : (
                <>
                    <div className="inv-toolbar">
                        <Typography.Text type="secondary">
                            {data.total} {data.total === 1 ? tr("article") : tr("articles")}
                        </Typography.Text>
                        {editorial && (
                            <Typography.Text type="secondary">
                                {tr("Author and Space admin access")}
                            </Typography.Text>
                        )}
                    </div>
                    {data.items.length ? (
                        <div className="kb-grid">
                            {data.items.map((a) => (
                                <ArticleCard
                                    key={a.id}
                                    article={a}
                                    open={() => open(a.id, editorial ? "editorial" : "published")}
                                />
                            ))}
                        </div>
                    ) : (
                        <Card>
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    q
                                        ? tr("No articles match your search")
                                        : view === "saved"
                                          ? tr("No saved articles")
                                          : view === "archived"
                                            ? tr("No archived articles")
                                            : view === "editorial"
                                              ? tr("No articles you can edit")
                                              : tr("No published articles")
                                }
                            />
                        </Card>
                    )}
                    {data.total > 20 && (
                        <Pagination
                            current={page}
                            total={data.total}
                            pageSize={20}
                            showSizeChanger={false}
                            onChange={setPage}
                        />
                    )}
                </>
            )}
            {creating && (
                <KnowledgeEditor
                    close={() => setCreating(false)}
                    save={async (f) => {
                        const d = await knowledgeApi.create(space, f);
                        create(d.id);
                    }}
                />
            )}
        </section>
    );
}
export default function KnowledgePage() {
    const { t: tr } = useLocale();
    const { workspaces, error, reload } = useWorkspaces();
    const [params, setParams] = useSearchParams();
    const requested = params.get("space"),
        space =
            workspaces?.find((w) => w.id === requested) ??
            (!requested ? workspaces?.[0] : undefined);
    const viewParam = params.get("view"),
        view: KnowledgeView = KNOWLEDGE_VIEWS.includes(viewParam as KnowledgeView)
            ? (viewParam as KnowledgeView)
            : "published";
    const id = params.get("article"),
        mode = params.get("mode") === "editorial" ? "editorial" : "published";
    function navigate(
        s: string,
        v: KnowledgeView,
        article?: string,
        m?: "published" | "editorial",
    ) {
        const next = new URLSearchParams({ space: s, view: v });
        if (article) next.set("article", article);
        if (m) next.set("mode", m);
        setParams(next);
    }
    const options: { label: string; value: KnowledgeView }[] = [
        { label: tr("Published"), value: "published" },
        { label: tr("Saved"), value: "saved" },
    ];
    if (space && space.role !== "viewer") {
        options.push(
            { label: "Editorial", value: "editorial" },
            { label: "Archived", value: "archived" },
        );
    }
    return (
        <main className="tm-feature-page inventory-page kb-page">
            <header className="tm-page-heading">
                <div>
                    <h1>
                        <BookOutlined /> {tr("Knowledge base")}
                    </h1>
                    <p className="tm-page-subtitle">
                        {tr("Find trusted guides, runbooks and answers for your Space.")}
                    </p>
                </div>
                <Select
                    aria-label={tr("Select Space")}
                    className="inv-space"
                    value={space?.id}
                    showSearch
                    optionFilterProp="label"
                    placeholder={tr("Select Space")}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    loading={!workspaces}
                    onChange={(s) => navigate(s, "published")}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {!workspaces && !error ? (
                <Skeleton active />
            ) : space ? (
                <>
                    <div className="kb-navigation">
                        <Segmented<KnowledgeView>
                            value={view}
                            options={options}
                            onChange={(v) => navigate(space.id, v)}
                        />
                        {(space.role === "owner" || space.role === "admin") && (
                            <Link
                                to={
                                    "/service-desk?" +
                                    new URLSearchParams({ space: space.id, tab: "knowledge" })
                                }
                            >
                                {tr("Customer articles")}
                            </Link>
                        )}
                    </div>
                    {id ? (
                        <KnowledgeDetail
                            key={space.id + id + mode}
                            space={space.id}
                            id={id}
                            mode={mode}
                            back={() => navigate(space.id, view)}
                            switchMode={(m) => navigate(space.id, view, id, m)}
                        />
                    ) : (
                        <ArticleList
                            key={space.id + view}
                            space={space.id}
                            view={view}
                            open={(id, m) => navigate(space.id, view, id, m)}
                            create={(id) => navigate(space.id, "editorial", id, "editorial")}
                        />
                    )}
                </>
            ) : (
                workspaces && (
                    <Card>
                        <Empty
                            description={
                                requested
                                    ? tr("This Space is unavailable")
                                    : tr("Create or join a Space to open its knowledge base")
                            }
                        >
                            <Link to="/spaces">
                                <Button>{tr("Open Spaces")}</Button>
                            </Link>
                        </Empty>
                    </Card>
                )
            )}
        </main>
    );
}
