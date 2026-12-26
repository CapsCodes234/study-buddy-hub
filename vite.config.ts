import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(() => ({
  server: {
    host: "127.0.0.1",
    port: 8080,
    // Private QA builds, fixtures and service credentials are never application assets.
    watch: { ignored: ["**/.qa/**", "**/supabase/.temp/**"] },
    fs: {
      deny: [
        ".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", ".yarnrc.yml", "**/.git/**",
        "**/.qa/**", "**/supabase/.temp/**", "**/.vercel/**",
      ],
    },
  },
  envPrefix: ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_AI_PROVIDER"],
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      // The app shows only this icon, in the tab and in reminders. An installation fetches the others.
      includeAssets: ["icons/icon-192.png"],
      includeManifestIcons: false,
      manifest: {
        name: "Study Buddy Hub",
        short_name: "StudyBuddy",
        description: "Personal study planner, syllabus tracker and exam practice",
        start_url: "/",
        display: "standalone",
        background_color: "#0f172a",
        theme_color: "#1765a3",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-310.png", sizes: "310x310", type: "image/png" },
          { src: "/favicon.png", sizes: "1024x1024", type: "image/png" }
        ]
      },
      workbox: {
        cleanupOutdatedCaches: true,
        importScripts: ['/reminders-sw.js'],
        globIgnores: ['**/pdf*.js', '**/pdf*.mjs', '**/csv.worker*.js'],
        navigateFallback: "/index.html",
      }
    })
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/ },
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
}));
