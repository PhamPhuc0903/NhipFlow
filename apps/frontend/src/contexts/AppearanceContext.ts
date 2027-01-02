import { createContext, useContext } from "react";
import type { Density } from "../config/DisplayPreferences";

export type Appearance = "light" | "dark" | "system";
export const AppearanceContext = createContext<{
    appearance: Appearance;
    setAppearance: (appearance: Appearance) => void;
    dark: boolean;
    density: Density;
    setDensity: (density: Density) => void;
    singleKeyShortcuts: boolean;
    setSingleKeyShortcuts: (enabled: boolean) => void;
} | null>(null);
export function useAppearance() {
    const context = useContext(AppearanceContext);
    if (!context) throw new Error("AppearanceProvider is required");
    return context;
}
