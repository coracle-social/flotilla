import {int, spec, MONTH, WEEK} from "@welshman/lib"
import {
  COMMENT,
  DELETE,
  MESSAGE,
  POLL_RESPONSE,
  RELAY_DISCOVERY,
  REPORT,
  ROOMS,
} from "@welshman/util"
import {syncUserList} from "@app/core/user"
import {roomLists} from "@app/core/plugins"
import {registerRetention} from "@app/core/database"
import {CONTENT_KINDS, isNetworkEvent} from "@app/core/sources"
import {registerSync, syncEach} from "@app/core/sync"
import {registerActivity} from "@app/tools/activity"
import {registerReminders} from "@app/tools/reminders"
import {
  servedCurrentSpaceUrls,
  servedSpaceUrls,
  syncCurrentSpaceContent,
  syncSpaceContent,
  syncSpaceRelays,
} from "@app/areas/spaces/sync"
import {spaceActivity} from "@app/areas/spaces/activity"
import {calendarReminders} from "@app/areas/spaces/reminders"
import {namesSpace} from "@app/areas/spaces/discovery"

export * from "@app/areas/spaces/reactions"
export {syncCurrentSpace} from "@app/areas/spaces/sync"

export const registerSpaces = () => {
  registerActivity(spaceActivity)
  registerReminders(calendarReminders)
  registerSync(syncSpaceRelays)
  registerSync(() => syncUserList(pubkey => roomLists.get().load(pubkey)))
  registerSync(() => syncEach(servedSpaceUrls, syncSpaceContent))
  registerSync(() => syncEach(servedCurrentSpaceUrls, syncCurrentSpaceContent))

  registerRetention({
    match: (event, pubkey) =>
      event.kind === ROOMS && (event.pubkey === pubkey || namesSpace(event)),
    ttl: int(1, MONTH),
  })

  registerRetention({match: spec({kind: RELAY_DISCOVERY}), maxAge: int(1, WEEK)})

  // A space is asked for its own content on every load, so a month of it bounds the read at startup.
  registerRetention({
    match: event =>
      // Messages belong only to spaces, and a space chat's have no h
      event.kind === MESSAGE ||
      ([COMMENT, DELETE, REPORT, POLL_RESPONSE, ...CONTENT_KINDS].includes(event.kind) &&
        !isNetworkEvent(event)),
    maxAge: int(1, MONTH),
    provenance: true,
  })
}
