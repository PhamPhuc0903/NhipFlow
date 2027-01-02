import { useLocale } from "../../i18n/LocaleContext";
import { GoogleOutlined } from "@ant-design/icons";
import { Alert, Button, Modal, Tooltip } from "antd";
import { useState } from "react";
import dayjs from "dayjs";
import { openGoogle, useGoogleEnabled } from "../google/GoogleApi";

export function GoogleImportButton({ month }: { month: string }) {
    const { t: tr } = useLocale();
    const enabled = useGoogleEnabled();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function start() {
        setBusy(true);
        setError("");
        try {
            await openGoogle("calendar", month);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Unable to open Google.");
            setBusy(false);
        }
    }
    return (
        <>
            <Tooltip
                title={
                    enabled === false
                        ? tr("Google Calendar integration is not configured")
                        : undefined
                }
            >
                <span>
                    <Button
                        icon={<GoogleOutlined />}
                        disabled={!enabled}
                        loading={enabled === null}
                        onClick={() => {
                            setError("");
                            setOpen(true);
                        }}
                    >
                        {tr("Import Google Calendar")}
                    </Button>
                </span>
            </Tooltip>
            <Modal
                title={tr("Import {month}", { month: dayjs(month + "-01").format("MMMM YYYY") })}
                open={open}
                onCancel={() => setOpen(false)}
                onOk={() => void start()}
                confirmLoading={busy}
                cancelButtonProps={{ disabled: busy }}
                closable={!busy}
                okText={tr("Continue with Google")}
            >
                <p>
                    {tr(
                        "Copy events from your Google primary calendar into your personal schedule. Existing imports will not be duplicated or overwritten. Changes made here do not change your Google calendar.",
                    )}
                </p>
                {error && <Alert type="error" showIcon title={error} />}
            </Modal>
        </>
    );
}
