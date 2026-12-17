import {sync} from "@app/core/plugins"
import {registerSync, syncEach} from "@app/core/sync"
import {registerCall} from "@app/tools/calls"
import {servedSpaceUrls} from "@app/areas/spaces/sync"
import {voiceRoomCall} from "@app/areas/spaces/calls/controls"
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
  registerCall(voiceRoomCall)

  // Every space, not only the one on screen, since the home page lists the calls going on in each.
  registerSync(() =>
    syncEach(servedSpaceUrls, url =>
      sync.get().pullAndListen({relays: [url], filters: [{kinds: [LIVEKIT_PARTICIPANTS]}]}),
    ),
  )
}
