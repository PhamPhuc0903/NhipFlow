import { useLocale } from "../../i18n/LocaleContext";
import { BellOutlined, NotificationOutlined } from "@ant-design/icons";
import { Alert, Button, Tooltip } from "antd";
import { useState } from "react";
import type { Ticket } from "@ticket/shared";
import { personalApi } from "./PersonalApi";
import { ticketError } from "../tickets/TicketApi";

export function FollowButton({ ticket }: { ticket: Ticket }) {
    const { t: tr } = useLocale();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [source, setSource] = useState(ticket.following);
    const [following, setFollowing] = useState(ticket.following !== false);
    if (source !== ticket.following && !busy) {
        setSource(ticket.following);
        setFollowing(ticket.following !== false);
    }
    async function toggle() {
        setBusy(true);
        setError("");
        try {
            const result = await personalApi.follow(ticket.id, !following);
            setFollowing(result.following);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            <Tooltip
                title={
                    following
                        ? tr(
                              "Mute routine ticket updates and comments. Mentions and assignments stay enabled.",
                          )
                        : tr("Follow ticket updates and comments.")
                }
            >
                <Button
                    icon={following ? <BellOutlined /> : <NotificationOutlined />}
                    loading={busy}
                    onClick={() => void toggle()}
                >
                    {following ? tr("Following") : tr("Muted")}
                </Button>
            </Tooltip>
            {error && <Alert showIcon type="error" title={error} />}
        </>
    );
}
