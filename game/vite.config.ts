import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { createApi } from "../server/api.ts";

// "npm run dev" serves the game and the lost-bag server together.
export default defineConfig({
  server: { fs: { allow: [".."] } }, // deploy.html reads the compiled contracts
  plugins: [{
    name: "deepshaft-api",
    configureServer(server) {
      server.middlewares.use(createApi(fileURLToPath(new URL("../server/data.json", import.meta.url))));
    },
  }],
});
