import { theme, type ThemeConfig } from "antd";
import designTokens from "./designTokens.json";
import type { Density } from "./DisplayPreferences";

export const getThemeConfig = (
    mode: "light" | "dark",
    density: Density = "comfortable",
): ThemeConfig => {
    const compact = density === "compact";
    const c = designTokens[mode];
    const s = designTokens.shared;
    const baseAlgorithm = mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm;
    return {
        // Ant Design's dark algorithm transforms seed colors; retain its generated
        // neutral/derived tokens, but explicitly preserve the actual semantic colors
        // so the CSS and runtime theme use the same palette in both modes.
        algorithm: (seed, map) => ({
            ...baseAlgorithm(seed, map),
            colorPrimary: c.brand,
            colorLink: c.brand,
            colorSuccess: c.success,
            colorWarning: c.warning,
            colorError: c.danger,
            colorInfo: c.info,
        }),
        token: {
            colorPrimary: c.brand,
            colorPrimaryHover: c.brandHover,
            colorPrimaryActive: c.brandPressed,
            colorPrimaryBg: c.accent,
            colorPrimaryText: c.brand,
            colorPrimaryTextHover: c.brandHover,
            colorPrimaryTextActive: c.brandPressed,
            colorLink: c.brand,
            colorLinkHover: c.brandHover,
            colorLinkActive: c.brandPressed,
            colorText: c.ink,
            colorTextSecondary: c.muted,
            colorTextTertiary: c.muted,
            colorTextPlaceholder: c.muted,
            colorTextLightSolid: c.onBrand,
            colorBorder: c.controlBorder,
            colorBorderSecondary: c.border,
            colorBgContainer: c.surface,
            colorBgElevated: c.raised,
            colorBgLayout: c.canvas,
            colorFillQuaternary: c.fill,
            colorSuccess: c.success,
            colorSuccessBg: c.successSubtle,
            colorWarning: c.warning,
            colorWarningBg: c.warningSubtle,
            colorError: c.danger,
            colorErrorBg: c.dangerSubtle,
            colorErrorHover: c.dangerHover,
            colorErrorActive: c.dangerPressed,
            colorInfo: c.info,
            colorInfoBg: c.infoSubtle,
            fontFamily: s.fontFamily,
            fontSize: s.fontSize,
            fontSizeSM: s.fontSizeSmall,
            borderRadius: s.radius,
            controlHeight: compact ? 32 : s.controlHeight,
            controlHeightLG: compact ? 40 : s.controlHeightLarge,
            controlHeightSM: s.controlHeightSmall,
            wireframe: false,
        },
        components: {
            Button: {
                fontWeight: 550,
                primaryShadow: "none",
                defaultShadow: "none",
                primaryColor: c.onBrand,
                dangerColor: c.onBrand,
            },
            Card: { borderRadiusLG: s.cardRadius, headerFontSize: 16 },
            Input: { activeShadow: "0 0 0 2px " + c.focus + "38" },
            Select: { optionSelectedBg: c.accent, optionSelectedColor: c.brand },
            Segmented: {
                trackBg: c.fill,
                itemSelectedColor: c.brand,
                itemSelectedBg: c.surface,
            },
            Tabs: {
                itemSelectedColor: c.brand,
                itemHoverColor: c.brandHover,
                inkBarColor: c.brand,
            },
            Table: {
                headerBg: c.canvas,
                rowHoverBg: c.fill,
                ...(compact
                    ? {
                          cellPaddingBlock: 8,
                          cellPaddingInline: 12,
                          cellPaddingBlockMD: 6,
                          cellPaddingBlockSM: 5,
                      }
                    : {}),
            },
            Tooltip: { colorTextLightSolid: mode === "dark" ? c.ink : c.onBrand },
        },
    };
};
