import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Input, Modal, Spin } from "antd";
import type { InputRef } from "antd";
import {
    ArrowRightOutlined,
    FileTextOutlined,
    FolderOutlined,
    SearchOutlined,
    UnorderedListOutlined,
} from "@ant-design/icons";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { SearchHit } from "@ticket/shared";
import { navigation } from "../../config/Navigation";
import { useLiveRevision } from "../realtime/LiveStore";
import { request, ticketError } from "../tickets/TicketApi";
import "./CommandPalette.css";

type Command = {
    id: string;
    title: string;
    subtitle: string;
    path: string;
    group: string;
    kind: SearchHit["kind"] | "navigation";
};
const shortcuts: Command[] = [
    ...navigation.map((item) => ({
        id: item.href,
        title: item.label,
        subtitle: "Open " + item.label,
        path: item.href,
        group: "Navigation",
        kind: "navigation" as const,
    })),
    {
        id: "my-tasks",
        title: "My assigned tasks",
        subtitle: "Tickets assigned to you",
        path: "/my-work",
        group: "Navigation",
        kind: "navigation",
    },
    {
        id: "profile",
        title: "Account settings",
        subtitle: "Manage your profile",
        path: "/profile",
        group: "Navigation",
        kind: "navigation",
    },
];
const hitCommand = (hit: SearchHit): Command => ({
    id: hit.kind + ":" + hit.id,
    title: hit.title,
    subtitle: hit.spaceName,
    path:
        (hit.kind === "ticket" ? "/tasks/tickets/" : hit.kind === "page" ? "/pages/" : "/spaces/") +
        hit.id,
    group: hit.kind === "ticket" ? "Tickets" : hit.kind === "page" ? "Pages" : "Spaces",
    kind: hit.kind,
});

export function CommandPalette({ onClose }: { onClose: () => void }) {
    const { t: tr } = useLocale();
    const navigate = useNavigate();
    const input = useRef<InputRef>(null);
    const list = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState("");
    const search = query.trim();
    const live = useLiveRevision();
    const [retry, setRetry] = useState(0);
    const [result, setResult] = useState<{ key: string; hits: SearchHit[]; error?: string } | null>(
        null,
    );
    const key = search + ":" + live + ":" + retry;
    const loading = Boolean(search && result?.key !== key);
    const hits = result?.key === key ? result.hits : [];
    const error = result?.key === key ? result.error : undefined;
    const commands = [
        ...shortcuts
            .map((c) => ({
                ...c,
                title: tr(c.title),
                subtitle: c.subtitle.startsWith("Open ")
                    ? tr("Open {name}", { name: tr(c.title) })
                    : tr(c.subtitle),
                group: tr(c.group),
                englishTitle: c.title,
            }))
            .filter(
                (c) =>
                    !search ||
                    (c.title + " " + c.subtitle + " " + c.englishTitle)
                        .toLocaleLowerCase()
                        .includes(search.toLocaleLowerCase()),
            ),
        ...hits.map((hit) => {
            const command = hitCommand(hit);
            return { ...command, group: tr(command.group) };
        }),
        ...(search && !loading
            ? [
                  {
                      id: "ticket-content",
                      title: tr("Search all ticket content"),
                      subtitle: search,
                      path: "/tasks?" + new URLSearchParams({ q: search }),
                      group: tr("More"),
                      kind: "navigation" as const,
                  },
              ]
            : []),
    ];
    const [selection, setSelection] = useState(0);
    const selected = Math.min(selection, Math.max(0, commands.length - 1));
    useEffect(() => {
        if (!search) return;
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            request<{ data: SearchHit[] }>(
                "/experience/search?q=" + encodeURIComponent(search),
                "GET",
                undefined,
                controller.signal,
            )
                .then(({ data }) => {
                    if (!controller.signal.aborted) setResult({ key, hits: data });
                })
                .catch((e) => {
                    if (!controller.signal.aborted)
                        setResult({ key, hits: [], error: ticketError(e) });
                });
        }, 240);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [search, key]);
    useEffect(() => {
        list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    }, [selected, key, commands.length]);
    function activate(command: Command) {
        onClose();
        navigate(command.path);
    }
    return (
        <Modal
            open
            title={tr("Search workspace")}
            footer={null}
            onCancel={onClose}
            closable={false}
            width={590}
            className="command-palette"
            afterOpenChange={(open) => {
                if (open) input.current?.focus();
            }}
        >
            <div className="command-input">
                <Input
                    ref={input}
                    size="large"
                    prefix={<SearchOutlined />}
                    value={query}
                    maxLength={120}
                    placeholder={tr("Search tickets, pages, spaces or commands...")}
                    aria-label={tr("Search workspace")}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={true}
                    aria-controls="tm-command-results"
                    aria-activedescendant={commands.length ? "tm-command-" + selected : undefined}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setSelection(0);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                            e.preventDefault();
                            if (commands.length)
                                setSelection(
                                    (selected +
                                        (e.key === "ArrowDown" ? 1 : -1) +
                                        commands.length) %
                                        commands.length,
                                );
                        }
                        if (e.key === "Enter" && !e.nativeEvent.isComposing && commands[selected]) {
                            e.preventDefault();
                            activate(commands[selected]);
                        }
                    }}
                />
                <button
                    type="button"
                    className="command-escape"
                    onClick={onClose}
                    aria-label={tr("Close search")}
                >
                    Esc
                </button>
            </div>
            <div
                className="command-results"
                ref={list}
                id="tm-command-results"
                role="listbox"
                aria-label={tr("Search results")}
                aria-busy={loading}
            >
                {commands.map((c, i) => (
                    <div key={c.id}>
                        {(i === 0 || commands[i - 1].group !== c.group) && (
                            <div className="command-group">{c.group}</div>
                        )}
                        <button
                            type="button"
                            role="option"
                            aria-label={c.title + ", " + c.subtitle}
                            id={"tm-command-" + i}
                            aria-selected={selected === i}
                            tabIndex={-1}
                            className={"command-result" + (selected === i ? " selected" : "")}
                            onMouseEnter={() => setSelection(i)}
                            onClick={() => activate(c)}
                        >
                            <span className="command-kind" aria-hidden="true">
                                {c.kind === "ticket" ? (
                                    <UnorderedListOutlined />
                                ) : c.kind === "page" ? (
                                    <FileTextOutlined />
                                ) : c.kind === "space" ? (
                                    <FolderOutlined />
                                ) : (
                                    <ArrowRightOutlined />
                                )}
                            </span>
                            <span className="command-result-title">
                                <strong>{c.title}</strong>
                                <small>{c.subtitle}</small>
                            </span>
                            {selected === i && (
                                <span className="command-enter" aria-hidden="true">
                                    Enter ↵
                                </span>
                            )}
                        </button>
                    </div>
                ))}
                {loading && (
                    <div className="command-status" role="status">
                        <Spin size="small" /> {tr("Searching…")}
                    </div>
                )}
                {error && (
                    <Alert
                        type="error"
                        title={error}
                        action={
                            <button type="button" onClick={() => setRetry((n) => n + 1)}>
                                {tr("Retry")}
                            </button>
                        }
                    />
                )}
                {!loading && !error && search && commands.length === 1 && (
                    <div className="command-status" role="status">
                        {tr("No matching titles. Try the full ticket search.")}
                    </div>
                )}
            </div>
            <div className="command-footer">
                <span>
                    <kbd>↑</kbd>
                    <kbd>↓</kbd> {tr("Navigate")} <kbd>{tr("Enter")}</kbd> {tr("Open")}
                </span>
                <span>
                    {search ? tr("Up to 12 results per type") : tr("Search or jump to a feature")}
                </span>
            </div>
        </Modal>
    );
}
