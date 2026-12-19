import { Drawer, Grid } from "antd";
import { useState } from "react";
import { Outlet, useMatch } from "react-router-dom";
import { BreadCrumbs } from "../BreadCrumbs";
import { Header } from "../Header";
import { SideBar } from "../SideBar";
import { NavigationMenu } from "../SideBar/NavigationMenu";
import "./MainLayout.css";

export const MainLayout = () => {
    const [collapsed, setCollapsed] = useState(false);

    const [query, setQuery] = useState("");
    const isSchedule = useMatch("/schedule");
    const screens = Grid.useBreakpoint();
    const isMobile = screens.md === false;
    const [drawerOpen, setDrawerOpen] = useState(false);

    return (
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
                    <Outlet context={{ query }} />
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
    );
};
