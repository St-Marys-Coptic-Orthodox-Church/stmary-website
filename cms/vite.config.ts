import { resolve } from "node:path";
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
    esbuild: {
        logOverride: { "this-is-undefined-in-esm": "silent" }
    },
    build: {
        outDir: "./build",
        target: "ESNEXT",
        sourcemap: true,
        rollupOptions: {
            // mcp-login.html: the sign-in page for the Claude and Grok connectors (see mcp/).
            input: { main: resolve(__dirname, "index.html"), mcpLogin: resolve(__dirname, "mcp-login.html") }
        }
    },
    optimizeDeps: { include: ["react/jsx-runtime"] },
    plugins: [
        react({}),
        tailwindcss()
    ]
})
