import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useRef } from "react";
import { useAuth } from "../auth/AuthContext";
import { connectLive, useLive } from "./LiveStore";
import "./Live.css";
export function LiveConnection() {
    const { account, forgetSession } = useAuth();
    const expired = useRef(forgetSession);
    useEffect(() => {
        expired.current = forgetSession;
    }, [forgetSession]);
    useEffect(
        () => (account?.id ? connectLive(() => expired.current()) : undefined),
        [account?.id],
    );
    return null;
}
export function LiveStatus() {
    const { t: tr } = useLocale();
    const { connection } = useLive();
    const text =
        connection === "live"
            ? "Live"
            : connection === "connecting"
              ? "Connecting"
              : "Reconnecting";
    return (
        <span
            className={"tm-live-status " + connection}
            role="status"
            title={
                connection === "live"
                    ? tr("Changes sync automatically")
                    : tr("Trying to reconnect; manual refresh still works")
            }
        >
            <i />
            {tr(text)}
        </span>
    );
}
