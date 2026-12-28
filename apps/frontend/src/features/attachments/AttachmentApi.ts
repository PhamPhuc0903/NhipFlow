import type { TicketAttachment } from "@ticket/shared";
import { request } from "../tickets/TicketApi";
const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api";
const path = (ticket: string, attachment?: string) =>
    "/attachments/" + ticket + (attachment ? "/" + attachment : "");
export const attachmentApi = {
    list: (ticket: string, signal?: AbortSignal) =>
        request<{ data: TicketAttachment[] }>(path(ticket), "GET", undefined, signal).then(
            (r) => r.data,
        ),
    remove: (ticket: string, attachment: string) =>
        request<{ data: TicketAttachment[] }>(path(ticket, attachment), "DELETE").then(
            (r) => r.data,
        ),
    async upload(ticket: string, file: File) {
        const r = await fetch(base + path(ticket), {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/octet-stream",
                "X-TM-Request": "tickets",
                "X-TM-Filename": encodeURIComponent(file.name),
            },
            body: file,
        });
        const result = await r.json().catch(() => null);
        if (!r.ok) throw new Error(result?.message ?? "Unable to upload file");
        return result.data as TicketAttachment[];
    },
    async download(ticket: string, attachment: TicketAttachment) {
        const r = await fetch(base + path(ticket, attachment.id), { credentials: "include" });
        if (!r.ok) {
            const result = await r.json().catch(() => null);
            throw new Error(result?.message ?? "Unable to download file");
        }
        const link = document.createElement("a"),
            url = URL.createObjectURL(await r.blob());
        link.href = url;
        link.download = attachment.name;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
};
