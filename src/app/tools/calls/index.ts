import {CALL_HISTORY_KINDS} from "@lib/calls"
import {registerRetention} from "@app/core/database"
import {registerLogoutHandler} from "@app/core/session"
import {registerSync} from "@app/core/sync"
import {directCall, hangupDirectCall, syncDirectCalls} from "@app/tools/calls/direct"
import {registerCall} from "@app/tools/calls/exclusive"

export * from "@app/tools/calls/direct"
export * from "@app/tools/calls/exclusive"
export * from "@app/tools/calls/history"
export * from "@app/tools/calls/signals"

export const registerDirectCalls = () => {
  registerSync(syncDirectCalls)
  registerCall(directCall)
  // The other side would otherwise wait for the connection to time out, and a hangup that fails can't keep the user logged in
  registerLogoutHandler(() => hangupDirectCall().catch(console.error))
  registerRetention({match: event => CALL_HISTORY_KINDS.includes(event.kind)})
}
