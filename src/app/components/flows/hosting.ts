import {goToMovedSpace} from "@app/navigation/navigate"
import {followHostedRelay, getHostedRelayUrl} from "@app/areas/hosting"
import type {HostedRelay} from "@app/areas/hosting"

// An update that moved the relay takes the page with it.
export const followRelayUpdate = async (previous: HostedRelay, next: HostedRelay) => {
  const movedUrl = await followHostedRelay(previous, next)

  if (movedUrl) {
    await goToMovedSpace(getHostedRelayUrl(previous), movedUrl)
  }
}
