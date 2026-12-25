import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            "@ticket/shared": fileURLToPath(new URL("../shared/types/index.ts", import.meta.url)),
        },
    },
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        {
                            name: "react",
                            test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
                        },
                    ],
                },
            },
        },
    },
    server: {
        proxy: {
            "/api": { target: process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3000", xfwd: true },
        },
    },
});
