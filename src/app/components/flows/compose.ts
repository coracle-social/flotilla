import {navigate} from "@app/navigation/navigate"
import {pendingShare} from "@app/tools/share"
import type {Share} from "@app/tools/share"

// Set pendingShare after navigating so the current view doesn't pop it
export const shareTo = async (path: string, share: Share) => {
  await navigate(path)

  pendingShare.set({path, share})
}
