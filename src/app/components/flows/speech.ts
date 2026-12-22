import {spec, without} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import type {TrustedEvent} from "@welshman/util"
import {KeyRejected, getReadyProviders, serves} from "@lib/speech/provider"
import type {SpeechProvider, SpeechProviderFor, SpeechTask} from "@lib/speech/provider"
import {UserError, errorMessage} from "@lib/util"
import Confirm from "@lib/components/Confirm.svelte"
import LocalSttEnable from "@app/components/LocalSttEnable.svelte"
import SpeechConsent from "@app/components/SpeechConsent.svelte"
import SpeechServiceSetup from "@app/components/SpeechServiceSetup.svelte"
import {profiles} from "@app/core/plugins"
import {popModal, pushModal} from "@app/navigation/dialogs"
import {pushToast} from "@app/navigation/toast"
import {endCalls, isInCall} from "@app/tools/calls"
import {renderEventAsText} from "@app/tools/render"
import {needsConsent} from "@app/tools/speech/consent"
import {speechProviders} from "@app/tools/speech/providers"
import {getSpeechServiceName, userSpeechService} from "@app/tools/speech/service"
import {startReading} from "@app/tools/speech/reading"

type Preparation = {
  task: SpeechTask
  exclude?: SpeechProvider[]
  notice?: string
  nested?: boolean
}

const setUp = (provider: SpeechProvider, {task, notice, nested}: Preparation) =>
  new Promise<boolean>(resolve => {
    const onReady = () => resolve(true)
    const onCancel = () => resolve(false)
    const onUseService = () =>
      pushModal(SpeechServiceSetup, {task, notice, onReady, onCancel}, {nested})

    if (provider.isRemote) {
      onUseService()
    } else {
      pushModal(LocalSttEnable, {onReady, onCancel, onUseService}, {nested})
    }
  })

const askConsent = (providers: SpeechProvider[], {task, nested}: Preparation) =>
  new Promise<boolean>(resolve => {
    const onContinue = () => resolve(true)
    const onCancel = () => resolve(false)

    pushModal(SpeechConsent, {task, providers, onContinue, onCancel}, {nested})
  })

// The providers ready for the task, once the user has set one up and agreed to where their words go.
export const prepareSpeech = async <T extends SpeechTask>(
  preparation: Preparation & {task: T},
): Promise<Maybe<SpeechProviderFor<T>[]>> => {
  const {task, exclude = [], notice} = preparation
  const candidates = without(exclude, speechProviders).filter(serves(task))
  const providers = await getReadyProviders(task, candidates)

  if (notice || providers.length === 0) {
    const provider = notice ? candidates.find(spec({isRemote: true})) : candidates[0]

    if (provider && (await setUp(provider, preparation))) {
      return prepareSpeech({...preparation, notice: undefined})
    }
  } else if (await needsConsent(task, providers)) {
    if (await askConsent(providers, preparation)) {
      return providers
    }
  } else {
    return providers
  }
}

const read = async (event: TrustedEvent, provider: SpeechProviderFor<"speak">) => {
  const title = profiles.get().display(event.pubkey).get()

  try {
    await startReading({id: event.id, title}, renderEventAsText(event), provider)
  } catch (error) {
    if (error instanceof KeyRejected) {
      const name = getSpeechServiceName(userSpeechService.get())

      await readOutLoud(event, `${name} turned down your key: ${error.message}`)
    } else if (error instanceof UserError) {
      pushToast({theme: "error", message: error.message})
    } else {
      console.error(error)
      pushToast({
        theme: "error",
        message: `Failed to read the message out loud: ${errorMessage(error)}`,
      })
    }
  }
}

// Reading a message out loud during a call would talk over it, so the user chooses which to keep.
export const readOutLoud = async (event: TrustedEvent, notice?: string) => {
  const providers = await prepareSpeech({task: "speak", notice})

  if (providers) {
    if (isInCall()) {
      const confirm = () =>
        endCalls().then(
          () => {
            popModal()

            return read(event, providers[0])
          },
          error => {
            console.error(error)
            pushToast({theme: "error", message: "Failed to leave the call."})
          },
        )

      pushModal(Confirm, {
        title: "Leave the call?",
        message: "Reading a message out loud would talk over the call you are in.",
        confirmLabel: "Leave and read",
        confirm,
      })
    } else {
      await read(event, providers[0])
    }
  }
}
