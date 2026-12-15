import {config} from "dotenv"
import {defineConfig} from "vite"
import browserslistToEsbuild from "browserslist-to-esbuild"
import {SvelteKitPWA} from "@vite-pwa/sveltekit"
import {sveltekit} from "@sveltejs/kit/vite"
import svg from "@poppanator/sveltekit-svg"

config({path: ".env.local"})
config({path: ".env"})

export default defineConfig({
  resolve: {
    // sqlite-wasm fetches its .wasm by url, which the dev server refuses from outside this project
    dedupe: ["@sqlite.org/sqlite-wasm"],
  },
  server: {
    port: 1847,
    // host: "0.0.0.0",
    // strictPort: true,
    // allowedHosts: ["coracle-client.ngrok.io"],
    // hmr: {
    //   protocol: "wss",
    //   host: "coracle-client.ngrok.io",
    //   clientPort: 443,
    // },
    // cors: true,
  },
  // sqlite-wasm finds its .wasm beside its own module, which pre-bundling would move.
  optimizeDeps: {
    exclude: ["@sqlite.org/sqlite-wasm"],
  },
  build: {
    target: browserslistToEsbuild(),
    sourcemap: false,
  },
  worker: {format: "es"},
  plugins: [
    sveltekit(),
    process.env.FLOTILLA_DESKTOP !== "1" &&
      SvelteKitPWA({
        registerType: "autoUpdate",
        injectRegister: "auto",
        // adapter-static writes the fallback shell after the service worker is generated, so the
        // plugin can't glob it — this precaches "/" explicitly, giving workbox's navigation
        // fallback something to bind to.
        kit: {
          spa: true,
          adapterFallback: "/",
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 ** 2,
          // The service worker is generated before SvelteKit prerenders anything, so the
          // "prerendered/**" glob @vite-pwa/sveltekit forces in never matches. It only forces it
          // when modifyURLPrefix is unset, and an empty one is a no-op.
          modifyURLPrefix: {},
          globPatterns: ["client/**/*.{js,css,ico,png,svg,webp,webmanifest,wasm}"],
        },
        manifest: {
          name: process.env.VITE_PLATFORM_NAME,
          short_name: process.env.VITE_PLATFORM_NAME,
          theme_color: process.env.VITE_PLATFORM_ACCENT,
          description: process.env.VITE_PLATFORM_DESCRIPTION,
          // @ts-ignore
          permissions: ["clipboardRead", "clipboardWrite", "unlimitedStorage"],
          icons: [
            {src: "pwa-64x64.png", sizes: "64x64", type: "image/png"},
            {src: "pwa-192x192.png", sizes: "192x192", type: "image/png"},
            {src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any"},
            {
              src: "maskable-icon-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
      }),
    svg({
      svgoOptions: {
        multipass: true,
        plugins: ["preset-default", "removeDimensions"],
      },
    }),
  ],
})
