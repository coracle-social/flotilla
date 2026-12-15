import {goto} from "$app/navigation"
import {page} from "$app/state"
import {dropModals, historySettled} from "@app/navigation/dialogs"
import {getHomePath, getMessagesPath, makeSpaceEntryPath} from "@app/navigation/history"
import {encodeRelay} from "@app/navigation/pages"

export type NavigateOptions = Parameters<typeof goto>[1] & {keepModal?: boolean}

// A dialog owns a history entry, which a navigation gives back before pushing its own.
export const navigate = async (path: string, {keepModal, ...options}: NavigateOptions = {}) => {
  await historySettled()

  const ids = page.state.modals ?? []

  if (keepModal && ids.length > 0) {
    return goto(path, {...options, state: {modals: ids}, replaceState: true})
  }

  const dropped = await dropModals()

  // As with SvelteKit's own links, going to the page that's already open replaces its entry.
  const isCurrentUrl = new URL(path, location.href).href === location.href

  return goto(path, {...options, replaceState: isCurrentUrl || (options.replaceState && !dropped)})
}

export const goToSpace = (url: string, options: {replaceState?: boolean} = {}) =>
  navigate(makeSpaceEntryPath(url), options)

export const goToMovedSpace = (oldUrl: string, newUrl: string) =>
  navigate(page.url.pathname.replace(encodeRelay(oldUrl), encodeRelay(newUrl)))

export const goToHome = () => navigate(getHomePath(), {keepModal: true, replaceState: true})

export const goToMessages = (pubkeys: string[] = [], options: {replaceState?: boolean} = {}) =>
  navigate(getMessagesPath(pubkeys), options)
