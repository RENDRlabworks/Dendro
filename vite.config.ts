import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { createBridge } from "./server/bridge.mjs";

// One self-contained index.html: open it from disk, AirDrop it to a phone, or host it anywhere static.
// In development the dev server also answers the local bridge (/api/*), so your sessions are listed on the start screen.
export default defineConfig({
  plugins: [
    react(),
    viteSingleFile(),
    {
      name: "dendro-bridge",
      configureServer(server) {
        const bridge = createBridge();
        server.middlewares.use((req, res, next) => void bridge.handle(req, res, next));
        server.httpServer?.on("close", bridge.close);
      },
    },
  ],
});
