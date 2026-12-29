import { createContext, useContext } from "react";

export type Appearance = "light" | "dark" | "system";
export const AppearanceContext = createContext<{
    appearance: Appearance;
    setAppearance: (appearance: Appearance) => void;
    dark: boolean;
} | null>(null);
export function useAppearance() {
    const context = useContext(AppearanceContext);
    if (!context) throw new Error("AppearanceProvider is required");
    return context;
}
