import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// One self-contained index.html: open it from disk, AirDrop it to a phone, or host it anywhere static.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
});
