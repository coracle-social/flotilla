import type {TrustedEvent} from "@welshman/util"
import {UserError} from "@lib/util"
import {pushToast} from "@app/navigation/toast"
import {toggleRoomPin} from "@app/areas/spaces/rooms/pins"

export const toggleMessagePin = async (url: string, h: string, event: TrustedEvent) => {
  try {
    const isPinned = await toggleRoomPin(url, h, event)

    pushToast({message: isPinned ? "Message pinned" : "Message unpinned"})
  } catch (error) {
    if (error instanceof UserError) {
      pushToast({theme: "error", message: error.message})
    } else {
      console.error(error)
      pushToast({theme: "error", message: "Failed to update the pinned messages."})
    }
  }
}
