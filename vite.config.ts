import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { proxy: { "/__huiyin_profile": { target: "http://127.0.0.1:4186", changeOrigin: true, rewrite: () => "/profile" } } },
});
