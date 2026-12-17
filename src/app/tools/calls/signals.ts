import {LRUCache, uniq} from "@welshman/lib"
import {InvalidWrapError, Nip01Signer, unwrapEphemeral, wrapEphemeral} from "@welshman/signer"
import {isSignedEvent} from "@welshman/util"
import type {SignedEvent, TrustedEvent} from "@welshman/util"
import {MessagingRelayLists, Network, Plaintext, User} from "@welshman/app"
import type {IApp} from "@welshman/app"
import {app} from "@app/core/app"

// Wraps a call's signal for each recipient and sends it to their messaging relays, which pass it on without keeping it.
export const sendCallSignal = async ($app: IApp, event: SignedEvent, recipients: string[]) => {
  // The call history reads the user's own signals as well as the ones they receive
  $app.repository.publish(event).catch(console.error)

  await Promise.all(
    uniq(recipients).map(async recipient => {
      const list = await $app.use(MessagingRelayLists).load(recipient)
      const wrap = await wrapEphemeral(Nip01Signer.ephemeral(), recipient, event)

      $app.use(Network).publish({relays: list?.urls() ?? [], event: wrap})
    }),
  )
}

const unwrap = async ($app: IApp, wrap: SignedEvent) => {
  try {
    const event = await unwrapEphemeral(User.require($app).signer, wrap, {priority: Infinity})

    await $app.repository.publish(event)
  } catch (error) {
    if (!(error instanceof InvalidWrapError)) {
      console.error(error)
    }
  } finally {
    // A call's signals hold the addresses it connects through, so their plaintext isn't kept
    $app.use(Plaintext).delete(wrap.content)
  }
}

const seenWrapIds = new LRUCache<string, boolean>(1000)

// Unwraps a call's signal into the repository, where the call engine hears it, once however many relays send it.
export const receiveCallWrap = (wrap: TrustedEvent) => {
  if (isSignedEvent(wrap) && !seenWrapIds.has(wrap.id)) {
    seenWrapIds.set(wrap.id, true)
    unwrap(app.get(), wrap)
  }
}
