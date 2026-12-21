import type {VoiceProvider, VoiceTask} from "@lib/audio/voice"
import LocalSttEnable from "@app/components/LocalSttEnable.svelte"
import VoiceServiceEnable from "@app/components/VoiceServiceEnable.svelte"
import VoiceWarning from "@app/components/VoiceWarning.svelte"
import {pushModal} from "@app/navigation/dialogs"
import {getVoiceWarning} from "@app/tools/audio/warning"

// Opens the provider's setup prompt, and resolves true once a provider is ready.
export const setupVoice = (task: VoiceTask, provider: VoiceProvider, {nested = false} = {}) =>
  new Promise<boolean>(resolve => {
    const onReady = () => resolve(true)
    const onCancel = () => resolve(false)

    const enableService = () => {
      if (task === "stt") {
        pushModal(
          VoiceServiceEnable,
          {
            task,
            feature: "Voice input",
            subtitle: "Say what you want to write and have it typed for you.",
            onReady,
            onCancel,
          },
          {nested},
        )
      } else {
        pushModal(
          VoiceServiceEnable,
          {
            task,
            feature: "Read out loud",
            subtitle: "Have a message read to you instead of reading it yourself.",
            onReady,
            onCancel,
          },
          {nested},
        )
      }
    }

    if (provider.name === "local") {
      pushModal(LocalSttEnable, {onReady, onCancel, onUseService: enableService}, {nested})
    } else {
      enableService()
    }
  })

// Warns once per task and service, before the user's words first go off the device.
export const confirmVoiceWarning = async ({
  task,
  nested = false,
}: {
  task: VoiceTask
  nested?: boolean
}): Promise<boolean> => {
  const providers = await getVoiceWarning(task)

  if (providers) {
    return new Promise<boolean>(resolve => {
      const onContinue = () => resolve(true)
      const onCancel = () => resolve(false)

      pushModal(VoiceWarning, {task, providers, onContinue, onCancel}, {nested})
    })
  }

  return true
}
