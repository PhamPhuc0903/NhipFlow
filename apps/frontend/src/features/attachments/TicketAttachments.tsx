import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    DeleteOutlined,
    DownloadOutlined,
    FileOutlined,
    PaperClipOutlined,
    PlusOutlined,
} from "@ant-design/icons";
import { Alert, Button, Empty, Popconfirm, Space, Spin, Tooltip } from "antd";
import {
    ATTACHMENT_EXTENSIONS,
    MAX_ATTACHMENT_BYTES,
    MAX_ATTACHMENT_COUNT,
    MAX_TICKET_ATTACHMENT_BYTES,
    type TicketAttachment,
} from "@ticket/shared";
import { useEffect, useRef, useState } from "react";
import { ticketError } from "../tickets/TicketApi";
import { attachmentApi } from "./AttachmentApi";
import "./Attachments.css";

function size(bytes: number) {
    return bytes < 1024
        ? bytes + " B"
        : bytes < 1024 * 1024
          ? (bytes / 1024).toFixed(1) + " KB"
          : (bytes / (1024 * 1024)).toFixed(2) + " MB";
}
export function TicketAttachments({ ticketId, canEdit }: { ticketId: string; canEdit: boolean }) {
    const { t: tr } = useLocale();
    const [rows, setRows] = useState<TicketAttachment[] | null>(null);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(""),
        [revision, setRevision] = useState(0);
    const fileInput = useRef<HTMLInputElement>(null);
    const live = useLiveRevision();
    useEffect(() => {
        if (busy) return;
        const c = new AbortController();
        attachmentApi
            .list(ticketId, c.signal)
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
    }, [ticketId, revision, live, busy]);
    const count = rows?.length ?? 0,
        total = (rows ?? []).reduce((n, a) => n + a.size, 0);
    async function run(task: () => Promise<void>) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await task();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function upload(file: File) {
        if (!canEdit) return;
        if (!file.size || file.size > MAX_ATTACHMENT_BYTES) {
            setError("Choose a non-empty file up to 5 MB.");
            return;
        }
        if (count >= MAX_ATTACHMENT_COUNT || total + file.size > MAX_TICKET_ATTACHMENT_BYTES) {
            setError("Ticket attachment limit reached.");
            return;
        }
        await run(async () => setRows(await attachmentApi.upload(ticketId, file)));
    }
    return (
        <section className="ticket-extra-panel attachment-panel" aria-label={tr("Attachments")}>
            <div className="extra-panel-heading">
                <div>
                    <h2>
                        <PaperClipOutlined /> {tr("Attachments")} {rows && <small>({count})</small>}
                    </h2>
                    <p>
                        {rows ? size(total) + " used · " : ""}5 MB per file · 10 files / 25 MB per
                        ticket
                    </p>
                </div>
                {canEdit && (
                    <>
                        <input
                            type="file"
                            ref={fileInput}
                            className="attachment-file-input"
                            aria-label={tr("Choose attachment file")}
                            accept={ATTACHMENT_EXTENSIONS.map((e) => "." + e).join(",")}
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (file) void upload(file);
                            }}
                        />
                        <Button
                            size="small"
                            icon={<PlusOutlined />}
                            loading={busy}
                            disabled={
                                !rows ||
                                count >= MAX_ATTACHMENT_COUNT ||
                                total >= MAX_TICKET_ATTACHMENT_BYTES
                            }
                            onClick={() => fileInput.current?.click()}
                        >
                            {tr("Add file")}
                        </Button>
                    </>
                )}
            </div>
            {error && (
                <Alert
                    showIcon
                    type="error"
                    title={error}
                    action={
                        <Button size="small" onClick={() => setRevision((n) => n + 1)}>
                            {tr("Refresh")}
                        </Button>
                    }
                />
            )}
            {!rows && !error && <Spin />}
            {rows &&
                (!rows.length ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={tr("No attachments yet")}
                    />
                ) : (
                    <div className="attachment-list">
                        {rows.map((a) => (
                            <div className="attachment-row" key={a.id}>
                                <span className="extra-file-icon">
                                    <FileOutlined />
                                </span>
                                <div className="attachment-name">
                                    <strong>{a.name}</strong>
                                    <span>
                                        {size(a.size)} · {a.uploadedBy} ·{" "}
                                        {a.uploadedAt.slice(0, 10)}
                                    </span>
                                </div>
                                <Space size={2}>
                                    <Tooltip title={tr("Download")}>
                                        <Button
                                            type="text"
                                            icon={<DownloadOutlined />}
                                            aria-label={"Download " + a.name}
                                            disabled={busy}
                                            onClick={() =>
                                                void run(() => attachmentApi.download(ticketId, a))
                                            }
                                        />
                                    </Tooltip>
                                    {canEdit && (
                                        <Popconfirm
                                            title={tr("Remove this attachment permanently?")}
                                            okText={tr("Remove")}
                                            okButtonProps={{ danger: true }}
                                            onConfirm={() =>
                                                run(async () =>
                                                    setRows(
                                                        await attachmentApi.remove(ticketId, a.id),
                                                    ),
                                                )
                                            }
                                            disabled={busy}
                                        >
                                            <Button
                                                type="text"
                                                danger
                                                icon={<DeleteOutlined />}
                                                aria-label={"Remove " + a.name}
                                                disabled={busy}
                                            />
                                        </Popconfirm>
                                    )}
                                </Space>
                            </div>
                        ))}
                    </div>
                ))}
        </section>
    );
}
