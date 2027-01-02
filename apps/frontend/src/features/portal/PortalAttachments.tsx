import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Empty, Popconfirm, Skeleton, Space, Tag } from "antd";
import { DownloadOutlined, PaperClipOutlined } from "@ant-design/icons";
import { useEffect, useRef, useState } from "react";
import type { PortalFile } from "@ticket/shared";
import { communicationApi } from "./CommunicationApi";
import { portalDate } from "./PortalApi";
import { ticketError } from "../tickets/TicketApi";

export function PortalAttachments({
    space,
    id,
    agent,
    editable,
}: {
    space: string;
    id: string;
    agent: boolean;
    editable: boolean;
}) {
    const { t: tr } = useLocale();
    const [files, setFiles] = useState<PortalFile[] | null>(null),
        [tick, setTick] = useState(0),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        const c = new AbortController();
        const load = () =>
            communicationApi
                .files(space, id, agent, c.signal)
                .then((r) => {
                    if (!c.signal.aborted) {
                        setFiles(r);
                        setError("");
                    }
                })
                .catch((e) => {
                    if (!c.signal.aborted) setError(ticketError(e));
                });
        void load();
        const timer = window.setInterval(() => void load(), 15000);
        return () => {
            c.abort();
            clearInterval(timer);
        };
    }, [space, id, agent, tick]);
    async function run(fn: () => Promise<PortalFile[]>) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            setFiles(await fn());
            setTick((n) => n + 1);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="portal-file-panel">
            <div className="portal-admin-row">
                <div>
                    <h3>{tr("Shared attachments")}</h3>
                    <p>Visible to the customer and authorized support team.</p>
                </div>
                {editable && (
                    <>
                        <input
                            ref={input}
                            type="file"
                            hidden
                            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (file)
                                    void run(() => communicationApi.upload(space, id, agent, file));
                            }}
                        />
                        <Button
                            icon={<PaperClipOutlined />}
                            loading={busy}
                            disabled={(files?.length ?? 0) >= 10}
                            onClick={() => input.current?.click()}
                        >
                            {tr("Attach file")}
                        </Button>
                    </>
                )}
            </div>
            <p className="portal-muted">
                PDF, PNG, JPEG, WebP, TXT · 5 MB each · 10 files / 25 MB total
            </p>
            {error && (
                <Alert
                    type="error"
                    message={error}
                    action={<Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>}
                />
            )}
            {!files ? (
                <Skeleton active paragraph={{ rows: 1 }} />
            ) : files.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr("No shared files")} />
            ) : (
                files.map((f) => (
                    <div className="portal-admin-row" key={f.id}>
                        <div>
                            <strong>{f.name}</strong>
                            <p>
                                {Math.max(1, Math.ceil(f.size / 1024))} KB ·{" "}
                                {portalDate(f.createdAt)}
                            </p>
                        </div>
                        <Space wrap>
                            <Tag>{f.author === "agent" ? tr("Support team") : tr("Customer")}</Tag>
                            <Button
                                href={communicationApi.download(space, id, agent, f.id)}
                                icon={<DownloadOutlined />}
                            >
                                {tr("Download")}
                            </Button>
                            {f.canDelete && (
                                <Popconfirm
                                    title={tr("Remove this shared file?")}
                                    onConfirm={() =>
                                        run(() =>
                                            communicationApi.removeFile(space, id, agent, f.id),
                                        )
                                    }
                                >
                                    <Button danger disabled={busy}>
                                        {tr("Remove")}
                                    </Button>
                                </Popconfirm>
                            )}
                        </Space>
                    </div>
                ))
            )}
        </section>
    );
}
