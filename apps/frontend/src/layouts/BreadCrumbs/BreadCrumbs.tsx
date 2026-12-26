import { LeftOutlined } from "@ant-design/icons";
import { Breadcrumb, Button } from "antd";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { navigation } from "../../config/Navigation";
import "./BreadCrumbs.css";
import { useTicketTabs } from "../../features/tickets/TicketTabContext";

const NotificationMenu = lazy(() => import("../../features/notifications/NotificationMenu"));
const pageNames = new Map(navigation.map(({ href, label }) => [href, label]));
pageNames.set("/profile", "Profile");
const storageKey = "visited-pages";

function loadHistory(): string[] {
    try {
        const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
        if (Array.isArray(saved)) return [...new Set(saved.filter((path) => pageNames.has(path)))];
    } catch {
        // Session storage can be unavailable in private browsing.
    }
    return [];
}

function isDetail(path: string) {
    return /^\/tasks\/tickets\/[^/]+$/.test(path);
}

function truncate(value: string, max: number) {
    const chars = Array.from(value);
    return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : value;
}

export const BreadCrumbs = () => {
    const { pathname } = useLocation();
    const [history, setHistory] = useState(loadHistory);
    const { titles } = useTicketTabs();
    const navigate = useNavigate();
    const container = useRef<HTMLDivElement>(null);
    if ((pageNames.has(pathname) || isDetail(pathname)) && history.at(-1) !== pathname) {
        const next = [...history.filter((path) => path !== pathname), pathname];
        if (isDetail(pathname) && !next.includes("/tasks"))
            next.splice(next.length - 1, 0, "/tasks");
        setHistory(next.slice(-12));
    }

    useEffect(() => {
        try {
            // Keep ticket titles and paths in memory only, not in browser storage.
            sessionStorage.setItem(
                storageKey,
                JSON.stringify(history.filter((path) => pageNames.has(path))),
            );
        } catch {
            // Navigation still works in memory.
        }
    }, [history]);

    useEffect(() => {
        const active = container.current?.querySelector<HTMLElement>('a[aria-current="page"]');
        const scroller = container.current?.querySelector<HTMLElement>(".ant-breadcrumb");
        if (!active || !scroller) return;
        const reveal = () => {
            const { left, right } = active.getBoundingClientRect();
            const bounds = scroller.getBoundingClientRect();
            if (right > bounds.right) scroller.scrollLeft += right - bounds.right;
            else if (left < bounds.left) scroller.scrollLeft -= bounds.left - left;
        };
        reveal();
        if (typeof ResizeObserver !== "undefined") {
            const observer = new ResizeObserver(reveal);
            observer.observe(scroller);
            return () => observer.disconnect();
        }
    }, [pathname, titles, history]);

    const previous = history.at(-1) === pathname ? history.at(-2) : history.at(-1);
    const items = history.map((path) => {
        const active = pathname === path;
        const detail = isDetail(path);
        const title = detail
            ? (titles[path] ?? "Ticket detail")
            : path === "/tasks"
              ? "Tasks / My Tasks"
              : pageNames.get(path);
        return {
            key: path,
            title: (
                <Link
                    to={path}
                    aria-current={active ? "page" : undefined}
                    title={detail ? title : undefined}
                    className={detail ? "ticket-tab" : undefined}
                >
                    {detail
                        ? "Tasks / " + truncate(title ?? "Ticket detail", active ? 100 : 10)
                        : title}
                </Link>
            ),
        };
    });

    return (
        <div className="breadcrumb" ref={container}>
            <Button
                type="text"
                className="breadcrumb-back"
                icon={<LeftOutlined style={{ fontSize: 12 }} />}
                aria-label="Previous page"
                onClick={() =>
                    isDetail(pathname) ? navigate("/tasks") : previous && navigate(previous)
                }
                disabled={!previous && !isDetail(pathname)}
            />
            <Breadcrumb separator="" items={items} />
            {pathname === "/notifications" && (
                <Suspense fallback={null}>
                    <NotificationMenu />
                </Suspense>
            )}
        </div>
    );
};
