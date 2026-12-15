import {EventRef} from "@welshman/util"
import type {IEventRef} from "@welshman/util"
import {app} from "@app/core/app"
import {sourceEvent} from "@app/core/sources"
import type {Sourced} from "@app/core/sources"
import {pushModal} from "@app/navigation/dialogs"
import {goToEvent} from "@app/navigation/locations"
import {makeQuoteContent} from "@app/tools/quotes"
import NoteCreate from "@app/components/NoteCreate.svelte"
import QuoteLoading from "@app/components/QuoteLoading.svelte"

// A quote names an event that may not have arrived, so a modal loads it before going anywhere.
export const goToQuote = async (ref: IEventRef, {event, url}: Sourced) => {
  const idOrAddress = new EventRef(ref).getIdOrAddress()
  const loaded = idOrAddress ? await app.get().repository.getEvent(idOrAddress) : undefined

  if (loaded) {
    goToEvent(sourceEvent(loaded, url))
  } else {
    pushModal(QuoteLoading, {ref, event, url})
  }
}

export const quoteEvent = async (sourced: Sourced) => {
  const content = await makeQuoteContent(sourced)

  pushModal(NoteCreate, {initialValues: {content}})
}
