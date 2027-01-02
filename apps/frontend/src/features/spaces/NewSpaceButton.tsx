import { useLocale } from "../../i18n/LocaleContext";
import { PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal } from "antd";
import type { TaskWorkspace } from "@ticket/shared";
import { useRef, useState } from "react";
import { ticketError } from "../tickets/TicketApi";
import { useWorkspaces } from "./WorkspaceContext";

export function NewSpaceButton({
    label = "New space",
    type = "default",
    onCreated,
    disabled,
    organizationId,
    organizationName,
}: {
    label?: string;
    type?: "default" | "primary";
    disabled?: boolean;
    organizationId?: string;
    organizationName?: string;
    onCreated?: (space: TaskWorkspace) => void;
}) {
    const { t: tr } = useLocale();
    const { createSpace } = useWorkspaces();
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const pending = useRef(false);

    async function submit() {
        if (!name.trim() || pending.current) return;
        pending.current = true;
        setSaving(true);
        setError("");
        try {
            const space = await createSpace(name.trim(), organizationId);
            setOpen(false);
            setName("");
            onCreated?.(space);
        } catch (err) {
            setError(ticketError(err));
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    return (
        <>
            <Button
                type={type}
                icon={<PlusOutlined />}
                aria-label={label}
                disabled={disabled}
                onClick={() => {
                    setError("");
                    setOpen(true);
                }}
            >
                {label}
            </Button>
            <Modal
                title={
                    organizationName
                        ? "Create a space in " + organizationName
                        : tr("Create an independent space")
                }
                open={open}
                onCancel={() => {
                    if (!saving) setOpen(false);
                }}
                onOk={() => void submit()}
                okText={tr("Create")}
                confirmLoading={saving}
                okButtonProps={{ disabled: !name.trim() }}
                cancelButtonProps={{ disabled: saving }}
            >
                {error && <Alert type="error" title={error} />}
                <Input
                    aria-label={tr("Space name")}
                    placeholder={tr("Space name")}
                    maxLength={255}
                    value={name}
                    disabled={saving}
                    onChange={(event) => setName(event.target.value)}
                    onPressEnter={() => void submit()}
                />
            </Modal>
        </>
    );
}
