import { ConfigProvider } from "antd";
import { useState, type ReactNode } from "react";
import { getThemeConfig } from "../../config/theme";
import { ThemeContext, type ThemeMode } from "./ThemeContext";

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
    const [mode, setMode] = useState<ThemeMode>(() => {
        return localStorage.getItem("theme") === "dark" ? "dark" : "light";
    });

    const toggleTheme = () => {
        setMode((prev) => {
            const next = prev === "light" ? "dark" : "light";
            localStorage.setItem("theme", next);
            return next;
        });
    };

    return (
        <ThemeContext.Provider value={{ mode, toggleTheme }}>
            <ConfigProvider
                theme={{
                    ...getThemeConfig(mode),
                    cssVar: {
                        key: "ticket-management",
                    },
                }}
            >
                {children}
            </ConfigProvider>
        </ThemeContext.Provider>
    );
};
