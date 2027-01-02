import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Card, Empty, Spin, Tag } from "antd";
import {
    ClockCircleOutlined,
    FileTextOutlined,
    FolderOutlined,
    UnorderedListOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { useTicketTabs } from "../tickets/TicketTabContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { pageApi } from "../pages/PageApi";
type Item = { path: string; name: string; kind: "Ticket" | "Page" | "Space"; space: string };
export default function RecentsPage() {
    const { t: tr } = useLocale();
    const { recents } = useTicketTabs(),
        [rows, setRows] = useState<Item[] | null>(null),
        [error, setError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        Promise.all([
            ticketApi.list(undefined, c.signal),
            pageApi.list(undefined, c.signal),
            ticketApi.workspaces(c.signal),
        ])
            .then(([tickets, pages, spaces]) => {
                const found: Item[] = [];
                const seen = new Set<string>();
                for (const path of recents) {
                    const id = /^\/spaces\/[^/]+\/(pages|plan)$/.test(path)
                        ? path.split("/")[2]
                        : path.split("/").at(-1);
                    if (!id || seen.has(id)) continue;
                    const t = path.includes("/tickets/")
                        ? tickets.find((t) => t.id === id)
                        : undefined;
                    const p = path.startsWith("/pages/")
                        ? pages.find((p) => p.id === id)
                        : undefined;
                    const s =
                        path === "/spaces/" + id ||
                        path === "/spaces/" + id + "/pages" ||
                        path === "/spaces/" + id + "/plan"
                            ? spaces.find((w) => w.id === id)
                            : undefined;
                    if (t)
                        found.push({
                            path: "/tasks/tickets/" + id,
                            name: t.title,
                            kind: "Ticket",
                            space: t.workspaceName,
                        });
                    else if (p)
                        found.push({
                            path: "/pages/" + id,
                            name: p.title,
                            kind: "Page",
                            space: p.spaceName,
                        });
                    else if (s)
                        found.push({
                            path: "/spaces/" + id,
                            name: s.name,
                            kind: "Space",
                            space: s.role,
                        });
                    else continue;
                    seen.add(id);
                }
                if (!c.signal.aborted) setRows(found);
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [recents]);
    return (
        <section className="tm-feature-page">
            <h1>
                <ClockCircleOutlined /> {tr("Recents")}
            </h1>
            {error && <Alert type="error" title={error} />}
            {!rows && !error && <Spin />}
            {rows?.length === 0 && (
                <Empty
                    description={tr("Recently opened Spaces, tickets and pages will appear here.")}
                />
            )}
            <div className="tm-recents">
                {rows?.map((r) => (
                    <Link key={r.path} to={r.path}>
                        <Card size="small">
                            <div className="tm-member-row">
                                {r.kind === "Ticket" ? (
                                    <UnorderedListOutlined />
                                ) : r.kind === "Page" ? (
                                    <FileTextOutlined />
                                ) : (
                                    <FolderOutlined />
                                )}
                                <strong style={{ flex: 1 }}>{r.name}</strong>
                                <span>{r.space}</span>
                                <Tag>{r.kind}</Tag>
                            </div>
                        </Card>
                    </Link>
                ))}
            </div>
        </section>
    );
}
