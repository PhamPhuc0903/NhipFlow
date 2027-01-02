import { useLocale } from "../../i18n/LocaleContext";
import { LinkOutlined, ShareAltOutlined, DeleteOutlined } from "@ant-design/icons";
import { Alert, Button, Modal, Select, Space, Tag, Typography } from "antd";
import type { ManagedMember, ResourceShare, SharePermission } from "@ticket/shared";
import { useEffect, useState } from "react";
import { request, ticketError } from "../tickets/TicketApi";
import { spaceApi } from "../spaces/SpaceApi";
import { useAuth } from "../auth/AuthContext";
type State = { visibility: "private" | "shared"; shares: ResourceShare[] };
export function ShareButton({
    kind,
    id,
    spaceId,
}: {
    kind: "tickets" | "pages";
    id: string;
    spaceId: string;
}) {
    const { t: tr } = useLocale();
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button icon={<ShareAltOutlined />} onClick={() => setOpen(true)}>
                {tr("Share")}
            </Button>
            {open && (
                <ShareDialog kind={kind} id={id} spaceId={spaceId} onClose={() => setOpen(false)} />
            )}
        </>
    );
}
function ShareDialog({
    kind,
    id,
    spaceId,
    onClose,
}: {
    kind: "tickets" | "pages";
    id: string;
    spaceId: string;
    onClose: () => void;
}) {
    const { t: tr } = useLocale();
    const base = "/resources/" + kind + "/" + id + "/shares",
        { account } = useAuth();
    const [state, setState] = useState<State | null>(null),
        [members, setMembers] = useState<ManagedMember[]>([]);
    const [target, setTarget] = useState<string>(),
        [permission, setPermission] = useState<SharePermission>("view");
    const [error, setError] = useState(""),
        [busy, setBusy] = useState(false),
        [copy, setCopy] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        Promise.all([
            request<{ data: State }>(base, "GET", undefined, c.signal),
            spaceApi.members(spaceId, c.signal),
        ])
            .then(([r, m]) => {
                setState(r.data);
                setMembers(m.filter((x) => x.id !== account?.id));
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [base, spaceId, account?.id]);
    async function run(path: string, method: string, body?: unknown) {
        setBusy(true);
        setError("");
        try {
            setState((await request<{ data: State }>(path, method, body)).data);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const role = members.find((m) => m.id === target)?.role;
    const perms = [
        { value: "view", label: "Can view" },
        ...(role === "viewer"
            ? []
            : [
                  ...(kind === "tickets" ? [{ value: "comment", label: "Can comment" }] : []),
                  { value: "edit", label: "Can edit" },
              ]),
    ];
    return (
        <Modal
            open
            title={tr("Share access")}
            onCancel={onClose}
            footer={<Button onClick={onClose}>{tr("Done")}</Button>}
            width={520}
        >
            {error && <Alert type="error" title={error} showIcon />}
            <Space direction="vertical" style={{ width: "100%" }} size="middle">
                <Typography.Text>
                    {tr("Access:")}{" "}
                    <Tag color={state?.visibility === "shared" ? "blue" : "default"}>
                        {state?.visibility ?? tr("Loading")}
                    </Tag>
                </Typography.Text>
                <Typography.Text type="secondary">
                    Only invited Space members can use the link. Ticket assignees retain their
                    assigned access.
                </Typography.Text>
                <Space.Compact style={{ display: "flex" }}>
                    <Select
                        aria-label={tr("Share with member")}
                        placeholder={tr("Choose member")}
                        value={target}
                        onChange={(v) => {
                            setTarget(v);
                            setPermission("view");
                        }}
                        showSearch
                        optionFilterProp="label"
                        style={{ flex: 1 }}
                        options={members.map((m) => ({ value: m.id, label: m.fullName }))}
                    />
                    <Select<SharePermission>
                        aria-label={tr("Share permission")}
                        value={permission}
                        onChange={setPermission}
                        options={perms}
                        style={{ width: 125 }}
                    />
                    <Button
                        type="primary"
                        loading={busy}
                        disabled={!target || !state}
                        onClick={() => void run(base, "POST", { userId: target, permission })}
                    >
                        {tr("Share")}
                    </Button>
                </Space.Compact>
                {state?.shares.map((s) => (
                    <div className="tm-member-row" key={s.id}>
                        <strong style={{ flex: 1 }}>{s.name}</strong>
                        <Tag>{s.permission}</Tag>
                        <Button
                            danger
                            aria-label={"Remove share " + s.name}
                            icon={<DeleteOutlined />}
                            disabled={busy}
                            onClick={() => void run(base + "/" + s.id, "DELETE")}
                        />
                    </div>
                ))}
                <Space wrap>
                    <Button
                        icon={<LinkOutlined />}
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(
                                    location.origin +
                                        (kind === "tickets" ? "/tasks/tickets/" : "/pages/") +
                                        id,
                                );
                                setCopy(true);
                            } catch {
                                setError("Copy failed. Copy the current page URL instead.");
                            }
                        }}
                    >
                        {copy ? tr("Link copied") : tr("Copy link")}
                    </Button>
                    <Button
                        danger
                        disabled={!state || state.visibility === "private" || busy}
                        onClick={() => void run(base, "DELETE")}
                    >
                        {tr("Make private")}
                    </Button>
                </Space>
            </Space>
        </Modal>
    );
}
