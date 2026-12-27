import { createContext, useContext } from "react";

export const TicketTabContext = createContext<{
    titles: Record<string, string>;
    recents: string[];
    remember: (path: string, title: string) => void;
}>({ titles: {}, recents: [], remember: () => {} });

export function useTicketTabs() {
    return useContext(TicketTabContext);
}
