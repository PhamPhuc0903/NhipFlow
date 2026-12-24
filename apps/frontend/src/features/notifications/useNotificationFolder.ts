import { NOTIFICATION_FOLDERS, type NotificationFolder } from "@ticket/shared";
import { useSearchParams } from "react-router-dom";

export function useNotificationFolder() {
    const [params, setParams] = useSearchParams();
    const active =
        NOTIFICATION_FOLDERS.find((name) => name.toLowerCase() === params.get("tab")) ?? "News";

    function select(folder: NotificationFolder) {
        const next = new URLSearchParams(params);
        if (folder === "News") next.delete("tab");
        else next.set("tab", folder.toLowerCase());
        setParams(next, { replace: true });
    }
    return { active, select };
}
