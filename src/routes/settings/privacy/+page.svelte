<script lang="ts">
  import {equals} from "@welshman/lib"
  import {publish} from "@welshman/app"
  import ShieldMinimalistic from "@assets/icons/shield-minimalistic.svg?dataurl"
  import ForbiddenCircle from "@assets/icons/forbidden-circle.svg?dataurl"
  import {preventDefault} from "@lib/html"
  import {createForm} from "@lib/form"
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import RelayList from "@app/components/RelayList.svelte"
  import SettingsFooter from "@app/components/SettingsFooter.svelte"
  import {user} from "@app/core/user"
  import {blockedRelayLists} from "@app/core/plugins"
  import {pushModal} from "@app/navigation/dialogs"
  import {pushToast} from "@app/navigation/toast"
  import {normalizeDufflepudUrl} from "@app/core/dufflepud"
  import {DUFFLEPUD_URL, PLATFORM_NAME, HIDE_NOSTR} from "@app/core/env"
  import {analyticsAvailable} from "@app/shell/analytics"
  import {sendLogs} from "@app/core/logger"
  import {RelayAuthMode, deriveSettings, updateSettings} from "@app/core/settings"
  import {trackSubmit} from "@app/components/flows/submit"

  const savedSettings = deriveSettings(["relay_auth", "report_usage", "dufflepud_url"])

  const reset = () => {
    settings.set({...$savedSettings})
  }

  const {loading: sendingLogs, submit: send} = trackSubmit(
    () => "Failed to send your logs.",
    async () => {
      const publication = await sendLogs()
      const error = await publication.getFatalError()

      if (error) {
        pushToast({theme: "error", message: error})
      } else {
        pushToast({message: "Your logs have been sent. Thank you!"})
      }
    },
  )

  const onAuthModeChange = (checked: boolean) => {
    $settings.relay_auth = checked ? RelayAuthMode.Aggressive : RelayAuthMode.Conservative
  }

  const useDefaultDufflepud = () => {
    $settings.dufflepud_url = DUFFLEPUD_URL
  }

  const showBlockedRelays = () =>
    pushModal(RelayList, {
      title: "Blocked Relays",
      subtitle: "These relays won't be used unless explicitly requested.",
      relays: blockedRelayUrls,
      addRelay: (url: string) => $blockedRelayLists.addUrl(url).then(publish),
      removeRelay: (url: string) => $blockedRelayLists.removeUrl(url).then(publish),
    })

  const {loading, submit: save} = trackSubmit(
    () => "Failed to save your settings.",
    async () => {
      const values = {...$settings, dufflepud_url: normalizeDufflepudUrl($settings.dufflepud_url)}

      $settings = values

      const publication = await updateSettings(() => values)
      const error = await publication?.getFatalError()

      if (error) {
        pushToast({theme: "error", message: error})
      } else {
        pushToast({message: "Your settings have been saved!"})
      }
    },
  )

  const onsubmit = preventDefault(save)

  const settings = createForm(savedSettings)

  const dirty = $derived(!equals($settings, $savedSettings))
  const blockedRelayUrls = $blockedRelayLists.urls($user.pubkey).$
</script>

<form class="contents" {onsubmit}>
  <PageContent>
    <div class="card flex flex-col gap-4">
      <strong class="flex items-center gap-3 text-lg">
        <Icon icon={ShieldMinimalistic} />
        Privacy Settings
      </strong>
      {#if !HIDE_NOSTR}
        <FieldInline>
          {#snippet label()}
            <p>Authenticate with unknown relays?</p>
          {/snippet}
          {#snippet input()}
            <ToggleInput
              checked={$settings.relay_auth === RelayAuthMode.Aggressive}
              onchange={onAuthModeChange} />
          {/snippet}
          {#snippet info()}
            <p>Controls whether {PLATFORM_NAME} will identify you to relays not in your lists.</p>
          {/snippet}
        </FieldInline>
        <FieldInline>
          {#snippet label()}
            <p>Blocked relays</p>
          {/snippet}
          {#snippet input()}
            <Button class="button button-neutral" onclick={showBlockedRelays}>
              <Icon icon={ForbiddenCircle} />
              {$blockedRelayUrls.length} Blocked
            </Button>
          {/snippet}
          {#snippet info()}
            <p>These relays won't be used unless explicitly requested.</p>
          {/snippet}
        </FieldInline>
      {/if}
      {#if analyticsAvailable}
        <FieldInline>
          {#snippet label()}
            <p>Report usage?</p>
          {/snippet}
          {#snippet input()}
            <ToggleInput bind:checked={$settings.report_usage} />
          {/snippet}
          {#snippet info()}
            <p>Allow {PLATFORM_NAME} to collect anonymous usage data.</p>
          {/snippet}
        </FieldInline>
      {/if}
      <Field>
        {#snippet label()}
          <p>Dufflepud server</p>
        {/snippet}
        {#snippet secondary()}
          {#if $settings.dufflepud_url !== DUFFLEPUD_URL}
            <Button class="button button-neutral button-xs" onclick={useDefaultDufflepud}>
              Use default
            </Button>
          {/if}
        {/snippet}
        {#snippet input()}
          <input
            bind:value={$settings.dufflepud_url}
            class="input w-full"
            type="text"
            inputmode="url"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            aria-label="Dufflepud server"
            placeholder="https://" />
        {/snippet}
        {#snippet info()}
          {PLATFORM_NAME} uses this server for link previews, map tiles, location search, syncing what
          you've read between your devices, and looking up Nostr and lightning addresses. Leave it blank
          to turn these off. Addresses are then looked up directly from each site.
        {/snippet}
      </Field>
      <FieldInline>
        {#snippet label()}
          <p>Something went wrong?</p>
        {/snippet}
        {#snippet input()}
          <Button class="button button-neutral" onclick={send} disabled={$sendingLogs}>
            <Spinner loading={$sendingLogs}>Send Logs</Spinner>
          </Button>
        {/snippet}
        {#snippet info()}
          <p>
            Send a record of recent app activity to the {PLATFORM_NAME} team as a direct message.
          </p>
        {/snippet}
      </FieldInline>
    </div>
    <SettingsFooter {dirty} loading={$loading} {reset} />
  </PageContent>
</form>
