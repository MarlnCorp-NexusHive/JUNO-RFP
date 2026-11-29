import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    globals: true,
    // Frontend unit tests only. Backend tests use node:test and run in the backend CI job.
    include: ["src/**/*.{test,spec}.{js,jsx,ts,tsx}"],
  },
});
