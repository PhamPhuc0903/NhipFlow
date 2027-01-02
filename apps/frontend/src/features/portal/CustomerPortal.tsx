import { useLocale } from "../../i18n/LocaleContext";
import {
    ArrowLeftOutlined,
    BookOutlined,
    FileTextOutlined,
    LogoutOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Card,
    Empty,
    Form,
    Input,
    Modal,
    Segmented,
    Select,
    Skeleton,
    Space,
    Tag,
    message,
} from "antd";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type {
    PortalArticle,
    PortalRequest,
    PortalRequestDetail,
    PortalService,
    PortalSpace,
} from "@ticket/shared";
import { useAuth } from "../auth/AuthContext";
import { requestId } from "../personal/PersonalApi";
import { ticketError } from "../tickets/TicketApi";
import { portalApi, portalDate } from "./PortalApi";
import { PortalConversation } from "./PortalConversation";
import { communicationApi } from "./CommunicationApi";
import { PortalInbox, PortalInboxBadge } from "./PortalInbox";
import "./Portal.css";

function Status({ value }: { value: PortalRequest["status"] }) {
    return (
        <Tag
            color={
                value === "Resolved"
                    ? "green"
                    : value === "Rejected"
                      ? "red"
                      : value === "Awaiting approval"
                        ? "gold"
                        : "blue"
            }
        >
            {value}
        </Tag>
    );
}
function SubmitService({
    space,
    service,
    close,
    done,
}: {
    space: string;
    service: PortalService;
    close: () => void;
    done: (id: string) => void;
}) {
    const { t: tr } = useLocale();
    const [key] = useState(requestId);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function submit(values: {
        title: string;
        description?: string;
        answers?: Record<string, string>;
    }) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            const r = await portalApi.submit(space, service.id, {
                requestKey: key,
                revision: service.revision,
                title: values.title,
                description: values.description ?? "",
                answers: Object.fromEntries(
                    Object.entries(values.answers ?? {}).map(([k, v]) => [k, v ?? ""]),
                ),
            });
            done(r.id);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Modal
            open
            title={service.name}
            footer={null}
            onCancel={busy ? undefined : close}
            closable={!busy}
            maskClosable={!busy}
        >
            <p>{service.description}</p>
            <Alert
                type="info"
                showIcon
                message="Your submission is shared with the service team. Do not send passwords or tokens."
            />
            {error && <Alert type="error" showIcon message={error} />}
            <Form layout="vertical" onFinish={submit} disabled={busy} className="portal-form">
                <Form.Item
                    name="title"
                    label={tr("Request title")}
                    rules={[{ required: true, whitespace: true }]}
                >
                    <Input maxLength={200} />
                </Form.Item>
                <Form.Item name="description" label={tr("Description")}>
                    <Input.TextArea rows={4} maxLength={4000} />
                </Form.Item>
                {service.fields.map((f) => (
                    <Form.Item
                        key={f.id}
                        name={["answers", f.id]}
                        label={f.label}
                        rules={f.required ? [{ required: true, whitespace: true }] : []}
                    >
                        {f.kind === "select" ? (
                            <Select
                                options={f.options.map((o) => ({ label: o, value: o }))}
                                allowClear
                            />
                        ) : f.kind === "textarea" ? (
                            <Input.TextArea rows={3} maxLength={1000} />
                        ) : (
                            <Input maxLength={1000} />
                        )}
                    </Form.Item>
                ))}
                <Button type="primary" htmlType="submit" loading={busy} block>
                    {tr("Submit request")}
                </Button>
            </Form>
        </Modal>
    );
}
function RequestDetail({ space, id, back }: { space: string; id: string; back: () => void }) {
    const { t: tr } = useLocale();
    const [data, setData] = useState<PortalRequestDetail | null>(null);
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        portalApi
            .detail(space, id, c.signal)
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
    return (
        <div className="portal-detail">
            <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
                {tr("My requests")}
            </Button>
            {error ? (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>}
                />
            ) : data ? (
                <>
                    <Card>
                        <Space wrap>
                            <Status value={data.status} />
                            <span className="portal-muted">{portalDate(data.createdAt)}</span>
                        </Space>
                        <h1>{data.title}</h1>
                        <p className="portal-muted">{data.service}</p>
                        <p className="portal-text">{data.description || tr("No description")}</p>
                        {data.answers.map((a) => (
                            <div className="portal-answer" key={a.label}>
                                <strong>{a.label}</strong>
                                <p>{a.value || "—"}</p>
                            </div>
                        ))}
                    </Card>
                    <Card>
                        <PortalConversation
                            space={space}
                            id={id}
                            data={data}
                            reload={() => setTick((n) => n + 1)}
                        />
                    </Card>
                </>
            ) : (
                <Skeleton active />
            )}
        </div>
    );
}
function WorkspacePortal({ space }: { space: PortalSpace }) {
    const { t: tr } = useLocale();
    const [tab, setTab] = useState("Services");
    const [search, setSearch] = useState("");
    const [catalog, setCatalog] = useState<{
        services: PortalService[];
        articles: PortalArticle[];
    } | null>(null);
    const [requests, setRequests] = useState<{
        items: PortalRequest[];
        page: number;
        hasMore: boolean;
    } | null>(null);
    const [page, setPage] = useState(1);
    const [tick, setTick] = useState(0);
    const [err, setErr] = useState("");
    const [service, setService] = useState<PortalService | null>(null);
    const [article, setArticle] = useState<PortalArticle | null>(null);
    const [params, setParams] = useSearchParams();
    const id = params.get("request");
    useEffect(() => {
        const c = new AbortController();
        Promise.all([
            portalApi.catalog(space.id, c.signal),
            portalApi.requests(space.id, page, c.signal),
        ])
            .then(([a, b]) => {
                if (!c.signal.aborted) {
                    setCatalog(a);
                    setRequests(b);
                    setErr("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) {
                    setCatalog(null);
                    setRequests(null);
                    setErr(ticketError(e));
                }
            });
        return () => c.abort();
    }, [space.id, page, tick]);
    function open(id: string | null) {
        setParams((p) => {
            const n = new URLSearchParams(p);
            if (id) n.set("request", id);
            else n.delete("request");
            return n;
        });
    }
    const matches = (s: string) => s.toLowerCase().includes(search.trim().toLowerCase());
    if (id)
        return (
            <RequestDetail
                key={id}
                space={space.id}
                id={id}
                back={() => {
                    open(null);
                    setTab("My requests");
                    setTick((n) => n + 1);
                }}
            />
        );
    return (
        <>
            <section className="portal-hero">
                <div>
                    <p className="portal-eyebrow">{tr("SERVICE DESK")}</p>
                    <h1>{tr("How can we help?")}</h1>
                    <p>Submit a request, track progress or find answers in {space.name}.</p>
                </div>
                <Input
                    prefix={<SearchOutlined />}
                    placeholder={tr("Search services or articles")}
                    value={search}
                    onChange={(e) => {
                        setSearch(e.target.value);
                        if (tab === "My requests" || tab === "Updates") setTab("Services");
                    }}
                    allowClear
                />
            </section>
            <div className="portal-toolbar">
                <Segmented
                    options={[
                        "Services",
                        "My requests",
                        "Knowledge base",
                        {
                            label: <PortalInboxBadge space={space.id} tick={tick} />,
                            value: "Updates",
                        },
                    ]}
                    value={tab}
                    onChange={setTab}
                />
                <Button icon={<ReloadOutlined />} onClick={() => setTick((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
            </div>
            {err ? (
                <Alert type="error" showIcon message={err} />
            ) : !catalog || !requests ? (
                <Skeleton active />
            ) : tab === "Updates" ? (
                <PortalInbox space={space.id} open={open} changed={() => setTick((n) => n + 1)} />
            ) : tab === "Services" ? (
                <>
                    <h2>{tr("Service catalog")}</h2>
                    <div className="portal-grid">
                        {catalog.services
                            .filter((f) => matches(f.name + " " + f.description))
                            .map((f) => (
                                <Card key={f.id} className="portal-service-card">
                                    <div className="portal-icon">
                                        <FileTextOutlined />
                                    </div>
                                    <h3>{f.name}</h3>
                                    <p>
                                        {f.description || tr("Send a request to the support team.")}
                                    </p>
                                    <Button
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={() => setService(f)}
                                    >
                                        {tr("Request service")}
                                    </Button>
                                </Card>
                            ))}
                    </div>
                    {!catalog.services.some((f) => matches(f.name + " " + f.description)) && (
                        <Empty description={tr("No matching services")} />
                    )}
                </>
            ) : tab === "Knowledge base" ? (
                <>
                    <h2>{tr("Knowledge base")}</h2>
                    <div className="portal-grid">
                        {catalog.articles
                            .filter((a) => matches(a.title + " " + a.category + " " + a.body))
                            .map((a) => (
                                <Card key={a.id}>
                                    <div className="portal-icon">
                                        <BookOutlined />
                                    </div>
                                    <Tag>{a.category}</Tag>
                                    <h3>{a.title}</h3>
                                    <Button onClick={() => setArticle(a)}>
                                        {tr("Read article")}
                                    </Button>
                                </Card>
                            ))}
                    </div>
                    {!catalog.articles.some((a) =>
                        matches(a.title + " " + a.category + " " + a.body),
                    ) && <Empty description={tr("No matching articles")} />}
                </>
            ) : (
                <>
                    <h2>{tr("My requests")}</h2>
                    <div className="portal-list">
                        {requests.items.map((r) => (
                            <button
                                key={r.id}
                                type="button"
                                className="portal-request-row"
                                onClick={() => open(r.id)}
                            >
                                <div>
                                    <strong>{r.title}</strong>
                                    <span>
                                        {r.service} · {portalDate(r.createdAt)}
                                    </span>
                                </div>
                                <Status value={r.status} />
                            </button>
                        ))}
                    </div>
                    {!requests.items.length && <Empty description={tr("No requests yet")} />}
                    <Space>
                        <Button disabled={page === 1} onClick={() => setPage((n) => n - 1)}>
                            {tr("Previous")}
                        </Button>
                        <span>
                            {tr("Page")} {page}
                        </span>
                        <Button disabled={!requests.hasMore} onClick={() => setPage((n) => n + 1)}>
                            {tr("Next")}
                        </Button>
                    </Space>
                </>
            )}
            {service && (
                <SubmitService
                    space={space.id}
                    service={service}
                    close={() => setService(null)}
                    done={(id) => {
                        setService(null);
                        open(id);
                    }}
                />
            )}
            {article && (
                <Modal
                    open
                    title={article.title}
                    footer={<Button onClick={() => setArticle(null)}>{tr("Close")}</Button>}
                    onCancel={() => setArticle(null)}
                >
                    <Tag>{article.category}</Tag>
                    <p className="portal-text">{article.body}</p>
                </Modal>
            )}
        </>
    );
}
export default function CustomerPortal() {
    const { t: tr } = useLocale();
    const { account, logout } = useAuth();
    const location = useLocation(),
        navigate = useNavigate();
    const invite = new URLSearchParams(location.hash.slice(1)).get("invite");
    const [inviteBusy, setInviteBusy] = useState(false),
        [inviteError, setInviteError] = useState("");
    async function acceptInvite() {
        if (!invite || inviteBusy) return;
        setInviteBusy(true);
        setInviteError("");
        try {
            const r = await communicationApi.accept(invite);
            navigate("/portal?space=" + r.spaceId, { replace: true });
            setTick((n) => n + 1);
            message.success("Invitation accepted");
        } catch (e) {
            setInviteError(ticketError(e));
        } finally {
            setInviteBusy(false);
        }
    }
    const [spaces, setSpaces] = useState<PortalSpace[] | null>(null);
    const [params, setParams] = useSearchParams();
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const c = new AbortController();
        portalApi
            .spaces(c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setSpaces(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [tick]);
    const space = spaces?.find((s) => s.id === params.get("space")) ?? spaces?.[0];
    return (
        <div className="portal-shell">
            <header className="portal-top">
                <Link to="/portal" className="portal-brand">
                    <img src="/favicon.png" alt="" />
                    <strong>NhipFlow</strong>
                    <span>{tr("Support")}</span>
                </Link>
                <div className="portal-top-actions">
                    {space && (
                        <Select
                            aria-label={tr("Service desk")}
                            value={space.id}
                            options={spaces?.map((s) => ({ label: s.name, value: s.id }))}
                            onChange={(id) => setParams({ space: id })}
                        />
                    )}
                    <span>{account?.fullName}</span>
                    <Link to="/dashboard">
                        <Button>{tr("Workspace")}</Button>
                    </Link>
                    <Button
                        aria-label={tr("Sign out")}
                        icon={<LogoutOutlined />}
                        onClick={() => void logout().catch((e) => setError(ticketError(e)))}
                    />
                </div>
            </header>
            <main className="portal-main">
                {invite && (
                    <Card className="portal-invite-card" title={tr("Service desk invitation")}>
                        <p>
                            Accept the invitation while signed in with the email that received it.
                            You are signed in as {account?.email}.
                        </p>
                        {inviteError && <Alert type="error" showIcon message={inviteError} />}
                        <Space wrap>
                            <Button
                                type="primary"
                                loading={inviteBusy}
                                onClick={() => void acceptInvite()}
                            >
                                {tr("Accept invitation")}
                            </Button>
                            <Button
                                disabled={inviteBusy}
                                onClick={() =>
                                    navigate(location.pathname + location.search, { replace: true })
                                }
                            >
                                {tr("Dismiss")}
                            </Button>
                        </Space>
                    </Card>
                )}
                {error ? (
                    <Alert
                        type="error"
                        message={error}
                        action={
                            <Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>
                        }
                    />
                ) : !spaces ? (
                    <Skeleton active />
                ) : space ? (
                    <WorkspacePortal key={space.id} space={space} />
                ) : (
                    <Card>
                        <Empty description="You have not been granted access to a service desk. Ask its administrator to add your registered account." />
                        <Button onClick={() => setTick((n) => n + 1)}>
                            {tr("Check access again")}
                        </Button>
                    </Card>
                )}
            </main>
        </div>
    );
}
