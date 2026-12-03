import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/tmc-demo/",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/tmc-demo/api": {
        target: "http://127.0.0.1:4174",
        rewrite: (path) => path.replace(/^\/tmc-demo/, ""),
      },
    },
  },
});
