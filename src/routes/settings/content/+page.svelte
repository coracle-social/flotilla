<script lang="ts">
  import cx from "classnames"
  import {difference, equals, removeUndefined, spec, uniq} from "@welshman/lib"
  import {BlossomServerLists, publish} from "@welshman/app"
  import NotesMinimalistic from "@assets/icons/notes-minimalistic.svg?dataurl"
  import Accessibility from "@assets/icons/accessibility.svg?dataurl"
  import AddCircle from "@assets/icons/add-circle.svg?dataurl"
  import Lock from "@assets/icons/lock-keyhole.svg?dataurl"
  import Monitor from "@assets/icons/monitor.svg?dataurl"
  import Moon from "@assets/icons/moon.svg?dataurl"
  import Palette from "@assets/icons/palette.svg?dataurl"
  import Sun from "@assets/icons/sun.svg?dataurl"
  import {preventDefault} from "@lib/html"
  import {createForm} from "@lib/form"
  import Field from "@lib/components/Field.svelte"
  import FieldInline from "@lib/components/FieldInline.svelte"
  import ToggleInput from "@lib/components/ToggleInput.svelte"
  import InputList from "@lib/components/InputList.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import PageContent from "@lib/components/PageContent.svelte"
  import Link from "@app/components/Link.svelte"
  import LocalSttSettings from "@app/components/LocalSttSettings.svelte"
  import SettingsFooter from "@app/components/SettingsFooter.svelte"
  import ProfileMultiSelect from "@app/components/ProfileMultiSelect.svelte"
  import WordListInput from "@app/components/WordListInput.svelte"
  import {deriveUserItem, userMuteList} from "@app/core/user"
  import {blossomServerLists, muteLists} from "@app/core/plugins"
  import {pushToast} from "@app/navigation/toast"
  import {PLATFORM_NAME, HIDE_NOSTR, ENABLE_LOCAL_STT} from "@app/core/env"
  import {flTheme, flThemes, theme} from "@app/tools/theme"
  import {deriveSettings, updateSettings, userSettingsValues} from "@app/core/settings"
  import {trackSubmit} from "@app/components/flows/submit"

  const userBlossomServerList = deriveUserItem(BlossomServerLists)

  const savedSettings = deriveSettings([
    "hide_sensitive",
    "show_media",
    "send_delay",
    "openrouter_key",
  ])

  const reset = () => {
    settings.set({...$savedSettings})
    mutedPubkeys = $userMuteList?.pubkeys() ?? []
    mutedWords = $userMuteList?.words() ?? []
    blossomServers = $userBlossomServerList?.urls() ?? []
  }

  const setTheme = (value: string) => () => theme.set(value)

  const onFontSizeInput = (event: Event & {currentTarget: HTMLInputElement}) => {
    requestedFontSize = Number(event.currentTarget.value)
  }

  // The slider holds the size asked for, with a spinner, until the settings hold it.
  const saveFontSize = async (event: Event & {currentTarget: HTMLInputElement}) => {
    const size = Number(event.currentTarget.value)

    savingFontSize = size

    try {
      const publication = await updateSettings(() => ({font_size: size}))

      publication?.settled().then(({state}) => {
        if (state.stage === "failed") {
          pushToast({theme: "error", message: "Failed to save your font size."})
        }
      })
    } catch (error) {
      console.error(error)
      pushToast({theme: "error", message: "Failed to save your font size."})
    } finally {
      if (savingFontSize === size) {
        savingFontSize = undefined
      }

      if (requestedFontSize === size) {
        requestedFontSize = undefined
      }
    }
  }

  const addServer = () => {
    blossomServers = [...blossomServers, ""]
  }

  const {loading, submit: save} = trackSubmit(
    () => "Failed to save your settings.",
    async () => {
      const values = $settings
      const publications = removeUndefined([await updateSettings(() => values)])

      const previousPubkeys = $userMuteList?.pubkeys() ?? []
      const addedPubkeys = difference(mutedPubkeys, previousPubkeys)
      const removedPubkeys = difference(previousPubkeys, mutedPubkeys)

      // NIP-51 keeps muted words lowercase.
      const words = uniq(mutedWords.map(word => word.toLowerCase().trim()).filter(Boolean))
      const previousWords = $userMuteList?.words() ?? []
      const addedWords = difference(words, previousWords)
      const removedWords = difference(previousWords, words)

      // The list holds mutes this page doesn't show, so only the pubkeys and words the user changed are touched.
      if (
        [addedPubkeys, removedPubkeys, addedWords, removedWords].some(changes => changes.length > 0)
      ) {
        publications.push(
          await $muteLists
            .update(writer => {
              addedPubkeys.forEach(pubkey => writer.mutePublicly(pubkey))
              removedPubkeys.forEach(pubkey => writer.unmute(pubkey))
              addedWords.forEach(word => writer.addPrivate(["word", word]))
              removedWords.forEach(word => writer.dropTags(spec(["word", word])))
            })
            .then(publish),
        )
      }

      publications.push(
        await $blossomServerLists.setUrls($state.snapshot(blossomServers)).then(publish),
      )

      const errors = await Promise.all(publications.map(publication => publication.getFatalError()))
      const error = errors.find(Boolean)

      if (error) {
        pushToast({theme: "error", message: error})
      } else {
        pushToast({message: "Your settings have been saved!"})
      }
    },
  )

  const onsubmit = preventDefault(save)

  const settings = createForm(savedSettings)
  let mutedPubkeys = $state($userMuteList?.pubkeys() ?? [])
  let mutedWords = $state($userMuteList?.words() ?? [])
  let blossomServers = $state($userBlossomServerList?.urls() ?? [])
  let loadedMutes = Boolean($userMuteList)
  let loadedServers = Boolean($userBlossomServerList)
  let requestedFontSize = $state<number>()
  let savingFontSize = $state<number>()

  const fontSize = $derived(requestedFontSize ?? $userSettingsValues.font_size)

  const dirty = $derived(
    !equals($settings, $savedSettings) ||
      !equals(mutedPubkeys, $userMuteList?.pubkeys() ?? []) ||
      !equals(mutedWords, $userMuteList?.words() ?? []) ||
      !equals(blossomServers, $userBlossomServerList?.urls() ?? []),
  )

  // Both lists land after this page mounts, and a field that never saw one would publish over it.
  $effect(() => {
    if (!loadedMutes && $userMuteList) {
      loadedMutes = true
      mutedPubkeys = $userMuteList.pubkeys()
      mutedWords = $userMuteList.words()
    }
  })

  $effect(() => {
    if (!loadedServers && $userBlossomServerList) {
      loadedServers = true
      blossomServers = $userBlossomServerList.urls()
    }
  })
</script>

{#snippet colorScheme(value: string, label: string, icon: string)}
  <Button
    type="button"
    class={cx("join-item button button-xs", $theme === value ? "button-primary" : "button-neutral")}
    onclick={setTheme(value)}>
    <Icon {icon} size={4} />
    {label}
  </Button>
{/snippet}

<form class="contents" {onsubmit}>
  <PageContent>
    <div class="card flex flex-col gap-4">
      <strong class="flex items-center gap-3 text-lg">
        <Icon icon={NotesMinimalistic} />
        Content Settings
      </strong>
      <FieldInline>
        {#snippet label()}
          <p>Hide sensitive content?</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={$settings.hide_sensitive} />
        {/snippet}
        {#snippet info()}
          <p>
            If content is marked by the author as sensitive, {PLATFORM_NAME} will hide it by default.
          </p>
        {/snippet}
      </FieldInline>
      <FieldInline>
        {#snippet label()}
          <p>Show media?</p>
        {/snippet}
        {#snippet input()}
          <ToggleInput bind:checked={$settings.show_media} />
        {/snippet}
        {#snippet info()}
          <p>Use this to disable link previews and image rendering.</p>
        {/snippet}
      </FieldInline>
      <Field>
        {#snippet label()}
          <p>Muted Accounts</p>
        {/snippet}
        {#snippet input()}
          <div>
            <ProfileMultiSelect bind:value={mutedPubkeys} />
          </div>
        {/snippet}
      </Field>
      <Field>
        {#snippet label()}
          <p>Muted Words</p>
        {/snippet}
        {#snippet input()}
          <div>
            <WordListInput bind:value={mutedWords} placeholder="Add a word or phrase to mute..." />
          </div>
        {/snippet}
        {#snippet info()}
          <p>
            Hides public notes and comments that contain these, but nothing posted in a space. Only
            you can see this list.
          </p>
        {/snippet}
      </Field>
    </div>
    <div class="card flex flex-col gap-4">
      <strong class="flex items-center gap-3 text-lg">
        <Icon icon={Palette} />
        Theme Settings
      </strong>
      <FieldInline>
        {#snippet label()}
          <p>Color scheme</p>
        {/snippet}
        {#snippet input()}
          <div class="join">
            {@render colorScheme("system", "System", Monitor)}
            {@render colorScheme("light", "Light", Sun)}
            {@render colorScheme("dark", "Dark", Moon)}
          </div>
        {/snippet}
        {#snippet info()}
          <p>System follows whatever your device is set to.</p>
        {/snippet}
      </FieldInline>
      <FieldInline>
        {#snippet label()}
          <p>App theme</p>
        {/snippet}
        {#snippet input()}
          <select class="select input capitalize" bind:value={$flTheme} aria-label="Style">
            {#each flThemes as option (option)}
              <option value={option}>{option}</option>
            {/each}
          </select>
        {/snippet}
        {#snippet info()}
          <p>Changes the shape and texture of everything, not just its colors.</p>
        {/snippet}
      </FieldInline>
    </div>
    <div class="card flex flex-col gap-4">
      <strong class="flex items-center gap-3 text-lg">
        <Icon icon={Accessibility} />
        Accessibility
      </strong>
      <Field>
        {#snippet label()}
          <p>Font size</p>
        {/snippet}
        {#snippet secondary()}
          <Spinner size="xs" loading={Boolean(savingFontSize)}>
            <p>{Math.round(fontSize * 100)}%</p>
          </Spinner>
        {/snippet}
        {#snippet input()}
          <input
            class="range w-full"
            type="range"
            min="0.8"
            max="1.3"
            step="0.05"
            aria-label="Font size"
            value={fontSize}
            oninput={onFontSizeInput}
            onchange={saveFontSize} />
        {/snippet}
      </Field>
    </div>
    <div class="card flex flex-col gap-4">
      <strong class="text-lg">Editor Settings</strong>
      <Field>
        {#snippet label()}
          <p>Send Delay</p>
        {/snippet}
        {#snippet input()}
          <input
            class="range w-full"
            type="range"
            min="0"
            max="10000"
            step="1000"
            aria-label="Send delay"
            bind:value={$settings.send_delay} />
        {/snippet}
        {#snippet info()}
          <p>
            Delay sending messages and comments for {$settings.send_delay / 1000}
            {$settings.send_delay === 1000 ? "second" : "seconds"}.
          </p>
        {/snippet}
      </Field>
      {#if !HIDE_NOSTR}
        <Field>
          {#snippet label()}
            <p>Media Server</p>
          {/snippet}
          {#snippet secondary()}
            <Button class="link text-sm underline flex items-center gap-1" onclick={addServer}>
              <Icon icon={AddCircle} size={4} />
              Add Server
            </Button>
          {/snippet}
          {#snippet input()}
            <InputList allowAdd={false} bind:value={blossomServers} />
          {/snippet}
          {#snippet info()}
            <p>Choose a media server type and url for files you upload to {PLATFORM_NAME}.</p>
          {/snippet}
        </Field>
      {/if}
    </div>
    <div class="card flex flex-col gap-4">
      <strong class="text-lg">Model Settings</strong>
      <Field>
        {#snippet label()}
          <p>OpenRouter API Key</p>
        {/snippet}
        {#snippet input()}
          <label class="input flex w-full items-center gap-2">
            <Icon icon={Lock} />
            <input
              bind:value={$settings.openrouter_key}
              autocomplete="off"
              name="flotilla-openrouter-key"
              class="grow"
              type="password" />
          </label>
        {/snippet}
        {#snippet info()}
          <p>
            Read out loud and dictation go through <Link
              external
              href="https://openrouter.ai"
              class="text-primary">OpenRouter</Link
            >, which charges a fraction of a cent for each use.
          </p>
        {/snippet}
      </Field>
      {#if ENABLE_LOCAL_STT}
        <LocalSttSettings />
      {/if}
    </div>
    <SettingsFooter {dirty} loading={$loading} {reset} />
  </PageContent>
</form>
