import { useLocale } from "../../i18n/LocaleContext";
import { FileTextOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Input, Modal, Select, Space, Spin, Tag } from "antd";
import type { NotePage } from "@ticket/shared";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { ticketError } from "../tickets/TicketApi";
import { EmptyState } from "../../components/EmptyState";
import { pageApi } from "./PageApi";
export default function PagesPage() {
    const { t: tr } = useLocale();
    const { spaceId } = useParams(),
        { workspaces, error: spacesError } = useWorkspaces(),
        navigate = useNavigate();
    const workspace = workspaces?.find((s) => s.id === spaceId);
    const [rows, setRows] = useState<NotePage[] | null>(null),
        [error, setError] = useState(""),
        [query, setQuery] = useState(""),
        [open, setOpen] = useState(false),
        [title, setTitle] = useState(""),
        [chosen, setChosen] = useState<string>(),
        [busy, setBusy] = useState(false);
    const writable = (workspaces ?? []).filter(
        (w) => w.role !== "viewer" && (!spaceId || w.id === spaceId),
    );
    useEffect(() => {
        const c = new AbortController();
        pageApi
            .list(spaceId, c.signal)
            .then((data) => {
                if (!c.signal.aborted) {
                    setRows(data);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [spaceId]);
    function openCreate() {
        setTitle("");
        setChosen(writable.length === 1 ? writable[0].id : undefined);
        setOpen(true);
    }
    const filtered = rows?.filter((p) =>
        (p.title + " " + p.spaceName).toLowerCase().includes(query.toLowerCase().trim()),
    );
    return (
        <section className="tm-feature-page">
            <h1>{workspace?.name ?? tr("Pages")}</h1>
            {workspace && <SpaceNavigation space={workspace} active="pages" />}
            <div className="tm-page-toolbar">
                <Input
                    aria-label={tr("Search pages")}
                    placeholder={tr("Search pages")}
                    prefix={<SearchOutlined />}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    allowClear
                />
                <Button
                    icon={<PlusOutlined />}
                    type="primary"
                    disabled={!writable.length}
                    onClick={openCreate}
                >
                    {tr("New page")}
                </Button>
            </div>
            {error && <Alert type="error" showIcon title={error} />}
            {!rows && !error && <Spin />}
            {spacesError && <Alert type="error" showIcon title={spacesError} />}
            {!error && !spacesError && workspaces && filtered && !filtered.length && (
                <EmptyState
                    icon={query.trim() ? <SearchOutlined /> : <FileTextOutlined />}
                    title={query.trim() ? tr("No matching pages") : tr("No pages yet")}
                    description={
                        query.trim()
                            ? tr("Try a different page title or clear your search.")
                            : writable.length
                              ? tr(
                                    "Keep meeting notes, decisions and project documentation in one place.",
                                )
                              : "You need write access to a Space to create a note page."
                    }
                    actions={
                        query.trim() ? (
                            <Button onClick={() => setQuery("")}>{tr("Clear search")}</Button>
                        ) : writable.length ? (
                            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                                {tr("Create a page")}
                            </Button>
                        ) : (
                            <Link to="/spaces">{tr("Browse spaces")}</Link>
                        )
                    }
                />
            )}
            <div className="tm-page-grid">
                {filtered?.map((p) => (
                    <Link to={"/pages/" + p.id} key={p.id}>
                        <Card hoverable className="tm-note-card">
                            <FileTextOutlined style={{ fontSize: 24, color: "#507b96" }} />
                            <strong>{p.title}</strong>
                            <div>{p.spaceName}</div>
                            <Tag>{p.visibility}</Tag>
                        </Card>
                    </Link>
                ))}
            </div>
            <Modal
                open={open}
                title={tr("Create note page")}
                okText={tr("Create")}
                confirmLoading={busy}
                okButtonProps={{ disabled: !title.trim() || !chosen }}
                onCancel={() => setOpen(false)}
                onOk={async () => {
                    if (!chosen) return;
                    setBusy(true);
                    setError("");
                    try {
                        const p = await pageApi.create(chosen, title);
                        navigate("/pages/" + p.id);
                    } catch (e) {
                        setError(ticketError(e));
                    } finally {
                        setBusy(false);
                    }
                }}
            >
                <Space direction="vertical" style={{ width: "100%" }}>
                    {error && <Alert type="error" title={error} />}
                    <label>{tr("Space")}</label>
                    <Select
                        aria-label={tr("Page space")}
                        value={chosen}
                        options={writable.map((s) => ({ value: s.id, label: s.name }))}
                        onChange={setChosen}
                        style={{ width: "100%" }}
                    />
                    <label>{tr("Title")}</label>
                    <Input
                        aria-label={tr("Page title")}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={500}
                    />
                </Space>
            </Modal>
        </section>
    );
}
