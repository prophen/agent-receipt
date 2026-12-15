import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const { VITE_CONVEX_URL } = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react()],
    server: {
      // Only forward the realtime socket, not the Convex admin API.
      proxy: VITE_CONVEX_URL ? {
        "^/api/[^/]+/sync(?:\\?|$)": { target: VITE_CONVEX_URL, ws: true, changeOrigin: true },
      } : undefined,
    },
  };
});
