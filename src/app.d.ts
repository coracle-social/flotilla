import "@poppanator/sveltekit-svg/dist/svg"
import "vite-plugin-pwa/pwa-assets"

// See https://kit.svelte.dev/docs/types#app
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    interface PageState {
      modals?: string[]
      // The note an entry opened in place, since shallow routing leaves page.url as it was.
      note?: string
      // The space the note was read from, encoded as a route encodes it.
      noteSpace?: string
      // The entry was pushed to open the note, so closing the note goes back over it.
      ownsNote?: boolean
      reply?: boolean
    }
    // interface Platform {}
  }

  // TypeScript's DOM types don't have the Navigation API yet, so this declares the part the app uses.
  interface NavigateEvent extends Event {
    readonly destination: {readonly url: string}
  }

  interface Navigation extends EventTarget {
    addEventListener(type: "navigate", listener: (event: NavigateEvent) => void): void
    removeEventListener(type: "navigate", listener: (event: NavigateEvent) => void): void
  }

  interface Window {
    CapacitorWebFetch?: typeof fetch
    navigation?: Navigation
  }
}

export {}
