import {call} from "@welshman/lib"
import {makeRoomKey} from "@welshman/app"
import type {Composer, Names} from "@lib/editor"
import {profiles, rooms} from "@app/core/plugins"

// Labels name what's loaded, so a mention of someone who isn't shows a short npub until they are.
export const names: Names = {
  profile: pubkey => profiles.get().get(pubkey)?.display(),
  room: ({url, room}) => rooms.get().get(makeRoomKey(url, room))?.meta?.name(),
}

// Relabelling ends the current typing step, so it happens only when a profile a mention was missing arrives.
export const loadProfiles = (composer: Pick<Composer, "subscribe" | "relabel">) => {
  const unsubscribers = new Map<string, () => void>()

  const watch = (pubkey: string, relays: string[] = []) => {
    let isLoaded = false

    const unsubscribe = profiles
      .get()
      .one(pubkey, relays)
      .subscribe(profile => {
        if (profile && !isLoaded) {
          isLoaded = true
          composer.relabel()
        }
      })

    unsubscribers.set(pubkey, unsubscribe)
  }

  const unsubscribe = composer.subscribe(({entities}) => {
    for (const entity of entities) {
      if (entity.type === "profile") {
        const {pubkey, relays} = entity.value

        if (!unsubscribers.has(pubkey) && !names.profile(pubkey)) {
          watch(pubkey, relays)
        }
      }
    }
  })

  return () => {
    unsubscribe()
    unsubscribers.forEach(call)
  }
}
