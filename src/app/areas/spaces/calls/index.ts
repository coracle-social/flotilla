import {pullAndListen, registerSync, syncEach} from "@app/core/sync"
import {servedSpaceUrls} from "@app/areas/spaces/sync"
import {LIVEKIT_PARTICIPANTS} from "@app/areas/spaces/calls/participants"

export * from "@app/areas/spaces/calls/controls"
export * from "@app/areas/spaces/calls/endpoint"
export * from "@app/areas/spaces/calls/errors"
export * from "@app/areas/spaces/calls/events"
export * from "@app/areas/spaces/calls/state"
export * from "@app/areas/spaces/calls/participants"
export * from "@app/areas/spaces/calls/layout"
export * from "@app/areas/spaces/calls/reactions"

export const registerCalls = () => {
  // Every space, not only the one on screen, since the home page lists the calls going on in each.
  registerSync(() =>
    syncEach(servedSpaceUrls, url => pullAndListen(url, [{kinds: [LIVEKIT_PARTICIPANTS]}])),
  )
}
