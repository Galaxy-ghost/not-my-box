import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths let the same build run at a domain root or under /not-my-box/.
  base: "./",
  build: { target: "es2024" },
  plugins: [
    {
      name: "page-policy",
      apply: "build",
      transformIndexHtml() {
        return [
          {
            tag: "meta",
            injectTo: "head-prepend",
            attrs: {
              "http-equiv": "Content-Security-Policy",
              content: [
                "default-src 'none'",
                "script-src 'self'",
                "style-src 'self'",
                "font-src 'self'",
                "img-src 'self' blob: data:",
                "connect-src 'none'",
                "object-src 'none'",
                "frame-src 'none'",
                "form-action 'none'",
                "base-uri 'none'",
              ].join("; "),
            },
          },
        ];
      },
    },
  ],
});
