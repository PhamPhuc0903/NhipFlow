import { theme, type ThemeConfig } from "antd";

export const getThemeConfig = (mode: "light" | "dark"): ThemeConfig => ({
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,

    token: {
        // Brand
        colorPrimary: "#91C9D7",

        fontSize: 14,

        // Border
        borderRadius: 8,

        // Layout
        controlHeight: 40,
    },

    components: {
        Button: {
            borderRadius: 8,
            controlHeight: 40,
            fontWeight: 500,
        },

        Card: {
            borderRadiusLG: 12,
        },

        Input: {
            borderRadius: 8,
            controlHeight: 40,
        },

        Table: {
            headerBg: mode === "dark" ? "#1e293b" : "#f8fafc",
        },
    },
});
