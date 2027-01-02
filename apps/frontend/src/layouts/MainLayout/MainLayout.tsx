import { useLocale } from "../../i18n/LocaleContext";
import { PageErrorBoundary } from "../../components/PageErrorBoundary";
import { TimerProvider } from "../../features/personal/TimerProvider";
import { TimerDialog } from "../../features/personal/TimerControls";
import { LiveConnection } from "../../features/realtime/LiveConnection";
import { Drawer } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useMatch } from "react-router-dom";
import { BreadCrumbs } from "../BreadCrumbs";
import { Header } from "../Header";
import { SideBar } from "../SideBar";
import { NavigationMenu } from "../SideBar/NavigationMenu";
import "./MainLayout.css";
import { WorkspaceProvider } from "../../features/spaces/WorkspaceProvider";
import { useAuth } from "../../features/auth/AuthContext";
import { TicketTabContext } from "../../features/tickets/TicketTabContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import {
    defaultNavigationPreferences,
    navigationStorageKey,
    parseNavigationPreferences,
    revealNavigation,
} from "../../config/NavigationPreferences";

export const MainLayout = () => {
    const { account } = useAuth();
    return <AccountLayout key={account?.id} accountId={account?.id ?? "anonymous"} />;
};

function AccountLayout({ accountId }: { accountId: string }) {
    const { t: tr } = useLocale();
    const { pathname } = useLocation();
    const mainRef = useRef<HTMLElement>(null);
    const focusedPath = useRef(pathname);
    useEffect(() => {
        if (focusedPath.current === pathname) return;
        focusedPath.current = pathname;
        // Leave query-only filter changes alone. On navigation, skip the persistent shell.
        const frame = requestAnimationFrame(() => {
            mainRef.current?.scrollTo({ top: 0, left: 0, behavior: "instant" });
            mainRef.current?.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [pathname]);
    const preferencesKey = navigationStorageKey(accountId);
    const [preferences, setPreferences] = useState(() => {
        try {
            return revealNavigation(
                parseNavigationPreferences(localStorage.getItem(preferencesKey)),
                pathname,
            );
        } catch {
            return revealNavigation(defaultNavigationPreferences(), pathname);
        }
    });
    const [previousPath, setPreviousPath] = useState(pathname);
    const isMobile = useMediaQuery("(max-width: 767px)");
    const [drawerOpen, setDrawerOpen] = useState(false);
    if (previousPath !== pathname) {
        setPreviousPath(pathname);
        setPreferences((old) => revealNavigation(old, pathname));
        setDrawerOpen(false);
    }
    if (!isMobile && drawerOpen) setDrawerOpen(false);
    useEffect(() => {
        try {
            localStorage.setItem(preferencesKey, JSON.stringify(preferences));
        } catch {
            // Navigation remains usable when browser storage is disabled.
        }
    }, [preferencesKey, preferences]);

    const recentKey = "tm-recents-" + accountId;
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

    return (
        <>
            <LiveConnection />
            <WorkspaceProvider>
                <TimerProvider>
                    <TimerDialog />
                    <TicketTabContext.Provider value={{ titles, remember, recents }}>
                        <div className="main-layout">
                            <a
                                className="workspace-skip-link"
                                href="#workspace-main"
                                onClick={(event) => {
                                    event.preventDefault();
                                    mainRef.current?.focus();
                                }}
                            >
                                {tr("Skip to main content")}
                            </a>
                            {!isMobile && (
                                <SideBar
                                    collapsed={preferences.collapsed}
                                    onToggle={() =>
                                        setPreferences((old) => ({
                                            ...old,
                                            collapsed: !old.collapsed,
                                        }))
                                    }
                                    preferences={preferences}
                                    onPreferencesChange={setPreferences}
                                />
                            )}

                            <div className="main-body">
                                <Header
                                    onMenuClick={isMobile ? () => setDrawerOpen(true) : undefined}
                                    search={isSchedule ? { query, onChange: setQuery } : undefined}
                                />
                                <BreadCrumbs />
                                <main
                                    className="main-content"
                                    id="workspace-main"
                                    tabIndex={-1}
                                    ref={mainRef}
                                >
                                    <PageErrorBoundary resetKey={pathname}>
                                        <Outlet context={{ query, setQuery }} />
                                    </PageErrorBoundary>
                                </main>
                            </div>

                            <Drawer
                                title={tr("Workspace")}
                                placement="left"
                                size="min(90vw, 300px)"
                                open={isMobile && drawerOpen}
                                onClose={() => setDrawerOpen(false)}
                                destroyOnHidden
                                className="navigation-drawer"
                                styles={{ body: { padding: 0, background: "var(--tm-rail)" } }}
                            >
                                <NavigationMenu
                                    preferences={preferences}
                                    onPreferencesChange={setPreferences}
                                    onNavigate={() => setDrawerOpen(false)}
                                />
                            </Drawer>
                        </div>
                    </TicketTabContext.Provider>
                </TimerProvider>
            </WorkspaceProvider>
        </>
    );
}
