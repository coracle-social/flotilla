<script lang="ts">
  import {derived} from "svelte/store"
  import cx from "classnames"
  import {equals, removeAt, replaceAt, sleep} from "@welshman/lib"
  import {withGetter} from "@welshman/store"
  import {Capacitor} from "@capacitor/core"
  import Bell from "@assets/icons/bell.svg?dataurl"
  import AddCircle from "@assets/icons/add-circle.svg?dataurl"
  import TrashBin2 from "@assets/icons/trash-bin-2.svg?dataurl"
  import {preventDefault} from "@lib/html"
  import {createForm} from "@lib/form"
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import {getPermissionMessage, isGranted} from "@lib/push/permission"
  import NotificationLevelInput from "@app/components/NotificationLevelInput.svelte"
  import NotificationOverrides from "@app/components/NotificationOverrides.svelte"
  import SettingsFooter from "@app/components/SettingsFooter.svelte"
  import {pushToast} from "@app/navigation/toast"
  import {badgesSupported} from "@app/shell/badges"
  import {updateSettings} from "@app/core/settings"
  import {alertSettings} from "@app/tools/alerts/settings"
  import {
    getNotificationDefaults,
    hasReminders,
    setNotificationDefaults,
    userNotificationSettings,
    withNotificationDefaults,
  } from "@app/tools/alerts/preferences"
  import {saveAlertSettings} from "@app/tools/push/actions"
  import {trackSubmit} from "@app/components/flows/submit"

  const showSound = !Capacitor.isNativePlatform()

  const savedDefaults = withGetter(derived(userNotificationSettings, getNotificationDefaults))

  // The defaults arrive in an encrypted event, so the form takes them while it's untouched.
  const defaults = createForm(savedDefaults)

  const reset = () => {
    settings = {...alertSettings.get()}
    defaults.set({...savedDefaults.get()})
  }

  const getMessagesChecked = () => $defaults.messages === "all"

  const setMessagesChecked = (checked: boolean) => {
    $defaults.messages = checked ? "all" : "off"
  }

  const addReminder = () => {
    settings.reminder_minutes = [...settings.reminder_minutes, 60]
  }

  const removeReminder = (index: number) => () => {
    settings.reminder_minutes = removeAt(index, settings.reminder_minutes)
  }

  const onReminderInput = (index: number) => (e: Event & {currentTarget: HTMLInputElement}) => {
    const minutes = Number(e.currentTarget.value)

    settings.reminder_minutes = replaceAt(index, minutes, settings.reminder_minutes)
  }

  const {loading, submit: save} = trackSubmit(
    () => "Failed to save your alert settings.",
    async () => {
      if (isReminding && settings.reminder_minutes.some(minutes => minutes < 1)) {
        return pushToast({
          theme: "error",
          message: "A reminder must come at least a minute before the event starts.",
        })
      }

      // The defaults are synced, so saving them waits for a relay to take them.
      if (defaultsDirty) {
        const publication = await updateSettings(setNotificationDefaults($defaults))
        const error = await publication?.getFatalError()

        if (error) {
          return pushToast({theme: "error", message: `Your defaults weren't saved: ${error}`})
        }
      }

      const permission = await saveAlertSettings($state.snapshot(settings))

      if (settings.push && !isGranted(permission)) {
        await sleep(300)

        settings.push = false

        pushToast({theme: "error", message: getPermissionMessage(permission)})
      } else {
        pushToast({message: "Your settings have been saved!"})
      }
    },
  )

  const onsubmit = preventDefault(save)

  let settings = $state({...alertSettings.get()})

  const defaultsDirty = $derived(!equals($defaults, $savedDefaults))
  const draftSettings = $derived(withNotificationDefaults($userNotificationSettings, $defaults))
  const isReminding = $derived(hasReminders(draftSettings))
  const dirty = $derived(!equals($state.snapshot(settings), alertSettings.get()) || defaultsDirty)
  const anyChannelOn = $derived(
    ($badgesSupported && settings.badge) || (showSound && settings.sound) || settings.push,
  )
</script>

<form class="contents" {onsubmit}>
  <PageContent>
    <div class="card flex flex-col gap-4">
      <strong class="flex items-center gap-3 text-lg">
        <Icon icon={Bell} />
        Alert Settings
      </strong>
      {#if $badgesSupported}
        <FieldInline>
          {#snippet label()}
            <p>Show badge for unread alerts</p>
          {/snippet}
          {#snippet input()}
            <ToggleInput bind:checked={settings.badge} />
          {/snippet}
        </FieldInline>
      {/if}
      {#if showSound}
        <FieldInline>
          {#snippet label()}
            <p>Play notification sounds</p>
          {/snippet}
          {#snippet input()}
            <ToggleInput bind:checked={settings.sound} />
          {/snippet}
        </FieldInline>
      {/if}
      <FieldInline>
        {#snippet label()}
          <p>Enable push notifications</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={settings.push} />
        {/snippet}
      </FieldInline>
    </div>
    <div
      class={cx("card bg-surface flex flex-col gap-4", {
        "pointer-events-none opacity-50": !anyChannelOn,
      })}>
      <div class="flex flex-col gap-1">
        <strong class="text-lg">Defaults for all spaces</strong>
        <p class="text-sm text-content-muted">
          Unless specified otherwise, all of your spaces and rooms will use these settings.
        </p>
      </div>
      <Field>
        {#snippet label()}
          Messages in spaces
        {/snippet}
        {#snippet input()}
          <NotificationLevelInput bind:value={$defaults.level} />
        {/snippet}
      </Field>
      <FieldInline>
        {#snippet label()}
          <p>Remind me about events I'm going to</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={$defaults.reminders} />
        {/snippet}
      </FieldInline>
      {#if isReminding}
        <div class="flex flex-col gap-2">
          <!-- eslint-disable-next-line svelte/require-each-key -->
          {#each settings.reminder_minutes as minutes, index}
            <div class="flex items-center gap-2">
              <Button
                class="button button-ghost button-sm"
                type="button"
                onclick={removeReminder(index)}>
                <Icon icon={TrashBin2} />
              </Button>
              <label class="input flex grow items-center gap-2">
                <input
                  type="number"
                  class="w-16"
                  value={minutes}
                  oninput={onReminderInput(index)} />
                <span class="text-sm opacity-75">minutes before it starts</span>
              </label>
            </div>
          {/each}
          <Button class="button button-link w-fit px-0" type="button" onclick={addReminder}>
            <Icon icon={AddCircle} size={5} />
            Add reminder
          </Button>
        </div>
      {/if}
      <FieldInline>
        {#snippet label()}
          <p>Notify me about new direct messages</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={getMessagesChecked, setMessagesChecked} />
        {/snippet}
      </FieldInline>
    </div>
    <NotificationOverrides settings={draftSettings} />
    <SettingsFooter {dirty} loading={$loading} {reset} />
  </PageContent>
</form>
