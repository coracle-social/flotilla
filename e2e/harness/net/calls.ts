import type {Page, WebSocketRoute} from "@playwright/test"
import {parseJson} from "@welshman/lib"
import {matchFilters, normalizeRelayUrl} from "@welshman/util"
import type {Filter} from "@welshman/util"
import {RelayMessageType, isClientClose, isClientEvent, isClientReq} from "@welshman/net"
import type {ClientMessage, RelayMessage} from "@welshman/net"

// caravel takes an event only from the identity its connection signed in as, and a call's ephemeral wrap is
// signed by a throwaway key, so call signals pass between the users' browsers through this relay instead.
export const CALL_RELAY_URL = "wss://calls.test/"

type Subscription = {
  route: WebSocketRoute
  id: string
  filters: Filter[]
}

// A relay that keeps nothing and hands each event to every subscription it matches, in any user's context.
export const makeCallRelay = () => {
  let subscriptions: Subscription[] = []

  const send = (route: WebSocketRoute, message: RelayMessage) => route.send(JSON.stringify(message))

  const serve = (route: WebSocketRoute) => {
    route.onMessage(frame => {
      const message = parseJson<ClientMessage>(frame.toString())

      if (message && isClientReq(message)) {
        const [, id, ...filters] = message

        subscriptions.push({route, id, filters})
        send(route, [RelayMessageType.Eose, id])
      } else if (message && isClientEvent(message)) {
        const [, event] = message

        send(route, [RelayMessageType.Ok, event.id, true, ""])

        for (const subscription of subscriptions) {
          if (matchFilters(subscription.filters, event)) {
            send(subscription.route, [RelayMessageType.Event, subscription.id, event])
          }
        }
      } else if (message && isClientClose(message)) {
        subscriptions = subscriptions.filter(s => s.route !== route || s.id !== message[1])
      }
    })

    route.onClose(() => {
      subscriptions = subscriptions.filter(s => s.route !== route)
    })
  }

  // Playwright tries the newest route first, so this one wins over the context's own, from the next socket on.
  const install = async (page: Page, path: string) => {
    await page
      .context()
      .routeWebSocket(url => normalizeRelayUrl(url.toString()) === CALL_RELAY_URL, serve)
    await page.goto(path)
    await page.locator(".primary-nav").waitFor({state: "attached"})
  }

  return {install}
}

export type CallRelay = ReturnType<typeof makeCallRelay>
