import { useLocale } from "../../i18n/LocaleContext";
import { BookOutlined, DeleteOutlined, EditOutlined, SaveOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal, Popconfirm, Select, Space } from "antd";
import { normalizeViewQuery, type SavedTicketView } from "@ticket/shared";
import { useEffect, useState } from "react";
import { request, ticketError } from "../tickets/TicketApi";

export function SavedViews({
    workspaceId,
    query,
    onApply,
    disabled,
}: {
    workspaceId?: string;
    query: string;
    onApply: (query: string) => void;
    disabled: boolean;
}) {
    const { t: tr } = useLocale();
    const [views, setViews] = useState<SavedTicketView[]>([]);
    const [loading, setLoading] = useState(true);
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState("");
    const [activeId, setActiveId] = useState<string>();
    const [editing, setEditing] = useState<{ id?: string; name: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const currentQuery = normalizeViewQuery(query);
    const chosen =
        views.find((v) => v.id === activeId) ?? views.find((v) => v.query === currentQuery);
    const modified = !!chosen && chosen.query !== currentQuery;
    useEffect(() => {
        const c = new AbortController();
        const path = workspaceId
            ? "/views?workspaceId=" + encodeURIComponent(workspaceId)
            : "/views";
        request<{ data: SavedTicketView[] }>(path, "GET", undefined, c.signal)
            .then(({ data }) => {
                if (!c.signal.aborted) {
                    setViews(data);
                    setError("");
                    setLoading(false);
                }
            })
            .catch((err) => {
                if (!c.signal.aborted) {
                    setError(ticketError(err));
                    setLoading(false);
                }
            });
        return () => c.abort();
    }, [workspaceId, attempt]);
    async function save() {
        if (!editing?.name.trim() || busy) return;
        setBusy(true);
        setError("");
        try {
            const { data } = await request<{ data: SavedTicketView }>(
                editing.id ? "/views/" + editing.id : "/views",
                editing.id ? "PATCH" : "POST",
                { name: editing.name, query: currentQuery, workspaceId: workspaceId ?? null },
            );
            setViews((rows) =>
                [...rows.filter((v) => v.id !== data.id), data].sort((a, b) =>
                    a.name.localeCompare(b.name),
                ),
            );
            setActiveId(data.id);
            setEditing(null);
        } catch (err) {
            setError(ticketError(err));
        } finally {
            setBusy(false);
        }
    }
    async function remove(id: string) {
        setBusy(true);
        setError("");
        try {
            await request("/views/" + id, "DELETE");
            setViews((rows) => rows.filter((v) => v.id !== id));
            setActiveId(undefined);
        } catch (err) {
            setError(ticketError(err));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="saved-views">
            <Space wrap size={6}>
                <span className="saved-views-label">
                    <BookOutlined /> {tr("My views")}
                </span>
                <Select
                    aria-label={tr("Saved views")}
                    placeholder={views.length ? tr("Choose a view") : tr("No saved views")}
                    value={chosen?.id}
                    loading={loading}
                    disabled={disabled || busy || loading}
                    options={views.map((v) => ({ label: v.name, value: v.id }))}
                    onChange={(id) => {
                        const v = views.find((row) => row.id === id);
                        if (v) {
                            setActiveId(id);
                            onApply(v.query);
                        }
                    }}
                />
                <Button
                    icon={<SaveOutlined />}
                    disabled={disabled || busy || loading || views.length >= 30}
                    onClick={() => {
                        setError("");
                        setEditing({ name: "" });
                    }}
                >
                    {tr("Save view")}
                </Button>
                {chosen && (
                    <>
                        {modified && (
                            <Button
                                size="small"
                                disabled={disabled || busy}
                                onClick={() => onApply(chosen.query)}
                            >
                                {tr("Reset to saved")}
                            </Button>
                        )}
                        <Button
                            aria-label={tr("Update saved view")}
                            title={tr("Save current filters to selected view")}
                            icon={<EditOutlined />}
                            disabled={disabled || busy}
                            onClick={() => {
                                setError("");
                                setEditing({ id: chosen.id, name: chosen.name });
                            }}
                        />
                        <Popconfirm
                            title={'Delete "' + chosen.name + '"?'}
                            onConfirm={() => remove(chosen.id)}
                        >
                            <Button
                                danger
                                disabled={busy}
                                aria-label={tr("Delete saved view")}
                                icon={<DeleteOutlined />}
                            />
                        </Popconfirm>
                    </>
                )}
            </Space>
            {error && !editing && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button
                            size="small"
                            onClick={() => {
                                setLoading(true);
                                setAttempt((n) => n + 1);
                            }}
                        >
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            <Modal
                title={editing?.id ? tr("Update view") : tr("Save current view")}
                open={!!editing}
                onCancel={() => {
                    if (!busy) {
                        setEditing(null);
                        setError("");
                    }
                }}
                onOk={() => void save()}
                confirmLoading={busy}
                okText={tr("Save view")}
                okButtonProps={{ disabled: !editing?.name.trim() }}
            >
                <label className="saved-view-field">
                    {tr("View name")}
                    <Input
                        autoFocus
                        value={editing?.name ?? ""}
                        aria-label={tr("View name")}
                        maxLength={80}
                        disabled={busy}
                        placeholder={tr("e.g. My overdue tickets")}
                        onChange={(e) =>
                            setEditing((v) => (v ? { ...v, name: e.target.value } : null))
                        }
                        onPressEnter={() => void save()}
                    />
                </label>
                <p className="saved-view-help">
                    {tr(
                        "Filters, sorting and board/list mode are saved to your account, not shared with other members.",
                    )}
                </p>
                {error && <Alert type="error" showIcon title={error} />}
            </Modal>
        </div>
    );
}
