import { createContext, useContext } from "react";

export const TicketTabContext = createContext<{
    titles: Record<string, string>;
    remember: (path: string, title: string) => void;
}>({ titles: {}, remember: () => {} });

export function useTicketTabs() {
    return useContext(TicketTabContext);
}
