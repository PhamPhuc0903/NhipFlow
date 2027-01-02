import { useLocale } from "../../i18n/LocaleContext";
import { DeleteOutlined, UndoOutlined } from "@ant-design/icons";
import type { NotificationAction, NotificationFolder, NotificationItem } from "@ticket/shared";

// The team's icon represents the current state. Closed = read, open = unread.
function Envelope({ isRead }: { isRead: boolean }) {
    return (
        <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {isRead ? (
                <>
                    <rect x="2.5" y="5" width="19" height="14" rx="2" />
                    <path d="m3.5 6.5 8.5 6 8.5-6" />
                </>
            ) : (
                <>
                    <path d="m2.5 9 8.3-6.2a2 2 0 0 1 2.4 0L21.5 9v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z" />
                    <path d="m3 9 9 6 9-6M3.5 20.5l6.8-6.6m3.4 0 6.8 6.6" />
                </>
            )}
        </svg>
    );
}

type RowProps = {
    item: NotificationItem;
    folder: NotificationFolder;
    busy: boolean;
    onOpen: () => void;
    onChange: (action: NotificationAction) => void;
};

export function NotificationRow({ item, folder, busy, onOpen, onChange }: RowProps) {
    const { t: tr, locale } = useLocale();
    const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
    const toggle = item.isRead ? tr("Mark as unread") : tr("Mark as read");
    return (
        <li className="notice-row" data-read={item.isRead} data-folder={folder}>
            <span className="notice-dot" aria-hidden="true" />
            <button type="button" className="notice-open" onClick={onOpen} disabled={busy}>
                <span className="notice-title">{item.title}</span>
                <span className="notice-message">{item.message}</span>
            </button>
            <div className="notice-actions">
                <button
                    type="button"
                    title={toggle}
                    aria-label={toggle + " — " + item.title}
                    disabled={busy}
                    onClick={() => onChange(item.isRead ? "unread" : "read")}
                >
                    <Envelope isRead={item.isRead} />
                </button>
                {folder !== "News" && (
                    <button
                        type="button"
                        title={tr("Restore")}
                        aria-label={tr("Restore") + " — " + item.title}
                        disabled={busy}
                        onClick={() => onChange(folder === "Deleted" ? "restore" : "unclear")}
                    >
                        <UndoOutlined />
                    </button>
                )}
                {folder !== "Deleted" && (
                    <button
                        type="button"
                        className="notice-trash"
                        title={tr("Delete")}
                        aria-label={tr("Delete") + " — " + item.title}
                        disabled={busy}
                        onClick={() => onChange("trash")}
                    >
                        <DeleteOutlined />
                    </button>
                )}
            </div>
            <time dateTime={item.createdAt}>{timeFormat.format(new Date(item.createdAt))}</time>
        </li>
    );
}
