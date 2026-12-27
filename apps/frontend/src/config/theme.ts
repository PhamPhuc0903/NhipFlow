import { theme, type ThemeConfig } from "antd";

export const getThemeConfig = (mode: "light" | "dark"): ThemeConfig => ({
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
        colorPrimary: "#3457ba",
        colorLink: "#3457ba",
        colorText: mode === "dark" ? "#e5eaf4" : "#202b3d",
        colorTextSecondary: mode === "dark" ? "#a7b3c8" : "#64748b",
        colorBorder: mode === "dark" ? "#3f4a5d" : "#d8e0ea",
        colorBorderSecondary: mode === "dark" ? "#354154" : "#e1e6ee",
        colorBgLayout: mode === "dark" ? "#1c2534" : "#f7f8fb",
        colorFillQuaternary: mode === "dark" ? "#293245" : "#f3f5f8",
        fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
        fontSize: 14,
        borderRadius: 7,
        controlHeight: 36,
        controlHeightLG: 42,
        controlHeightSM: 28,
        wireframe: false,
    },
    components: {
        Button: { fontWeight: 550, primaryShadow: "none", defaultShadow: "none" },
        Card: { borderRadiusLG: 10, headerFontSize: 15 },
        Input: { activeShadow: "0 0 0 2px #3457ba18" },
        Select: { optionSelectedBg: mode === "dark" ? "#263d76" : "#edf2ff" },
        Segmented: {
            trackBg: mode === "dark" ? "#293245" : "#edf0f5",
            itemSelectedColor: mode === "dark" ? "#e5eaf4" : "#3457ba",
        },
        Table: { headerBg: mode === "dark" ? "#1e293b" : "#f8fafc" },
    },
});
