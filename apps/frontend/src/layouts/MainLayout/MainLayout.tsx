import { Drawer, Grid } from "antd";
import { useCallback, useState } from "react";
import { Outlet, useMatch } from "react-router-dom";
import { BreadCrumbs } from "../BreadCrumbs";
import { Header } from "../Header";
import { SideBar } from "../SideBar";
import { NavigationMenu } from "../SideBar/NavigationMenu";
import "./MainLayout.css";
import { WorkspaceProvider } from "../../features/spaces/WorkspaceProvider";
import { TicketTabContext } from "../../features/tickets/TicketTabContext";

export const MainLayout = () => {
    const [collapsed, setCollapsed] = useState(false);
    const [titles, setTitles] = useState<Record<string, string>>({});
    const remember = useCallback((path: string, title: string) => {
        setTitles((current) => (current[path] === title ? current : { ...current, [path]: title }));
    }, []);

    const [query, setQuery] = useState("");
    const isSchedule = useMatch("/schedule");
    const screens = Grid.useBreakpoint();
    const isMobile = screens.md === false;
    const [drawerOpen, setDrawerOpen] = useState(false);

    return (
        <WorkspaceProvider>
            <TicketTabContext.Provider value={{ titles, remember }}>
                <div className="main-layout">
                    {!isMobile && (
                        <SideBar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
                    )}

                    <div className="main-body">
                        <Header
                            onMenuClick={isMobile ? () => setDrawerOpen(true) : undefined}
                            search={isSchedule ? { query, onChange: setQuery } : undefined}
                        />
                        <BreadCrumbs />
                        <main className="main-content">
                            <Outlet context={{ query, setQuery }} />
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
        </WorkspaceProvider>
    );
};
