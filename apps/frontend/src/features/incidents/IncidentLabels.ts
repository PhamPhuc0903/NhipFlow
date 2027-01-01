export const statusText = (s: string) =>
    s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
