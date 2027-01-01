import { PageErrorBoundary } from "../../components/PageErrorBoundary";
import { TimerProvider } from "../../features/personal/TimerProvider";
import { TimerDialog } from "../../features/personal/TimerControls";
import { LiveConnection } from "../../features/realtime/LiveConnection";
import { Drawer, Grid } from "antd";
import { useCallback, useEffect, useState } from "react";
import { Outlet, useLocation, useMatch } from "react-router-dom";
import { BreadCrumbs } from "../BreadCrumbs";
import { Header } from "../Header";
import { SideBar } from "../SideBar";
import { NavigationMenu } from "../SideBar/NavigationMenu";
import "./MainLayout.css";
import { WorkspaceProvider } from "../../features/spaces/WorkspaceProvider";
import { useAuth } from "../../features/auth/AuthContext";
import { TicketTabContext } from "../../features/tickets/TicketTabContext";

export const MainLayout = () => {
    const [collapsed, setCollapsed] = useState(false);
    const { account } = useAuth();
    const { pathname } = useLocation();
    const recentKey = "tm-recents-" + account?.id;
    const [recents, setRecents] = useState<string[]>(() => {
        try {
            const saved: unknown = JSON.parse(sessionStorage.getItem(recentKey) ?? "[]");
            return Array.isArray(saved)
                ? saved
                      .filter(
                          (p): p is string =>
                              typeof p === "string" && p.startsWith("/") && p.length < 180,
                      )
                      .slice(0, 20)
                : [];
        } catch {
            return [];
        }
    });
    const markRecent = useCallback(
        (path: string) =>
            setRecents((old) =>
                old[0] === path ? old : [path, ...old.filter((p) => p !== path)].slice(0, 20),
            ),
        [],
    );
    if (
        /^\/spaces\/[^/]+(?:\/(?:pages|plan|analytics))?$/.test(pathname) &&
        recents[0] !== pathname
    ) {
        setRecents([pathname, ...recents.filter((p) => p !== pathname)].slice(0, 20));
    }
    useEffect(() => {
        try {
            sessionStorage.setItem(recentKey, JSON.stringify(recents));
        } catch {
            /* Storage unavailable */
        }
    }, [recentKey, recents]);
    const [titles, setTitles] = useState<Record<string, string>>({});
    const remember = useCallback(
        (path: string, title: string) => {
            markRecent(path);
            setTitles((current) =>
                current[path] === title ? current : { ...current, [path]: title },
            );
        },
        [markRecent],
    );

    const [query, setQuery] = useState("");
    const isSchedule = useMatch("/schedule");
    const screens = Grid.useBreakpoint();
    const isMobile = screens.md === false;
    const [drawerOpen, setDrawerOpen] = useState(false);

    return (
        <>
            <LiveConnection />
            <WorkspaceProvider>
                <TimerProvider>
                    <TimerDialog />
                    <TicketTabContext.Provider value={{ titles, remember, recents }}>
                        <div className="main-layout">
                            {!isMobile && (
                                <SideBar
                                    collapsed={collapsed}
                                    onToggle={() => setCollapsed(!collapsed)}
                                />
                            )}

                            <div className="main-body">
                                <Header
                                    onMenuClick={isMobile ? () => setDrawerOpen(true) : undefined}
                                    search={isSchedule ? { query, onChange: setQuery } : undefined}
                                />
                                <BreadCrumbs />
                                <main className="main-content">
                                    <PageErrorBoundary resetKey={pathname}>
                                        <Outlet context={{ query, setQuery }} />
                                    </PageErrorBoundary>
                                </main>
                            </div>

                            <Drawer
                                title="Workspace"
                                placement="left"
                                size={260}
                                open={isMobile && drawerOpen}
                                onClose={() => setDrawerOpen(false)}
                            >
                                <NavigationMenu onNavigate={() => setDrawerOpen(false)} />
                            </Drawer>
                        </div>
                    </TicketTabContext.Provider>
                </TimerProvider>
            </WorkspaceProvider>
        </>
    );
};
