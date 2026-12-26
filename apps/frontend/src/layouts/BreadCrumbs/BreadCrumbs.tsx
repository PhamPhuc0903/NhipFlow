import { LeftOutlined } from "@ant-design/icons";
import { Breadcrumb, Button } from "antd";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { navigation } from "../../config/Navigation";
import "./BreadCrumbs.css";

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

export const BreadCrumbs = () => {
    const { pathname } = useLocation();
    const [history, setHistory] = useState(loadHistory);
    const navigate = useNavigate();
    if (pageNames.has(pathname) && history.at(-1) !== pathname) {
        setHistory([...history.filter((path) => path !== pathname), pathname]);
    }

    useEffect(() => {
        try {
            sessionStorage.setItem(storageKey, JSON.stringify(history));
        } catch {
            // Navigation still works in memory.
        }
    }, [history]);

    const previous = history.at(-1) === pathname ? history.at(-2) : history.at(-1);
    const items = history.map((path) => ({
        key: path,
        title: (
            <Link to={path} aria-current={path === pathname ? "page" : undefined}>
                {pageNames.get(path)}
            </Link>
        ),
    }));

    const taskPage = pathname === "/tasks" || pathname.startsWith("/tasks/");
    const taskDetail = pathname.startsWith("/tasks/tickets/");
    const visibleItems = taskPage
        ? [
              {
                  key: "/tasks",
                  title: taskDetail ? <Link to="/tasks">Tasks</Link> : <span>Tasks</span>,
              },
              {
                  key: pathname + "-current",
                  title: (
                      <span aria-current="page">{taskDetail ? "Ticket detail" : "My Tasks"}</span>
                  ),
              },
          ]
        : items;

    return (
        <div className="breadcrumb">
            <Button
                type="text"
                className="breadcrumb-back"
                icon={<LeftOutlined style={{ fontSize: 12 }} />}
                aria-label="Previous page"
                onClick={() => (taskDetail ? navigate("/tasks") : previous && navigate(previous))}
                disabled={!previous && !taskDetail}
            />
            <Breadcrumb separator={taskPage ? "/" : ""} items={visibleItems} />
            {pathname === "/notifications" && (
                <Suspense fallback={null}>
                    <NotificationMenu />
                </Suspense>
            )}
        </div>
    );
};
