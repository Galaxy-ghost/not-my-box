import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths let the same build run at a domain root or under /not-my-box/.
  base: "./",
  build: { target: "es2024" },
});
