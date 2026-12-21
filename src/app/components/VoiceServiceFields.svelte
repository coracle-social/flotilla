<script lang="ts">
  import Lock from "@assets/icons/lock-keyhole.svg?dataurl"
  import {hasVoiceModel} from "@lib/audio/providers/api"
  import type {VoiceTask} from "@lib/audio/voice"
  import Field from "@lib/components/Field.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import Link from "@app/components/Link.svelte"
  import {PLATFORM_NAME} from "@app/core/env"
  import type {VoiceService} from "@app/core/settings"
  import {
    CUSTOM_VOICE_SERVICE,
    NO_VOICE_SERVICE,
    getVoicePreset,
    makeVoiceService,
    voicePresets,
  } from "@app/tools/audio/service"

  type Props = {
    service: VoiceService
    task?: VoiceTask
  }

  let {service = $bindable(), task}: Props = $props()

  const presets = $derived(voicePresets.filter(({api}) => !task || hasVoiceModel(api, task)))
  const preset = $derived(getVoicePreset(service.preset))
  const isCustom = $derived(service.preset === CUSTOM_VOICE_SERVICE)

  // Starting over clears the key, so one service's key never goes to another.
  const onPresetChange = (event: Event & {currentTarget: HTMLSelectElement}) => {
    service = makeVoiceService(event.currentTarget.value)
  }

  const onUrlFocus = () => {
    focusedUrl = service.url
  }

  // A key typed for one server isn't sent to another.
  const onUrlChange = () => {
    if (focusedUrl) {
      service.key = ""
    }
  }

  let focusedUrl = ""
</script>

<Field>
  {#snippet label()}
    Speech Service
  {/snippet}
  {#snippet input()}
    <select
      class="select input w-full"
      name="voice-service"
      aria-label="Speech service"
      value={service.preset}
      onchange={onPresetChange}>
      <option value={NO_VOICE_SERVICE}>{task ? "Choose a service" : "None"}</option>
      {#each presets as { id, name } (id)}
        <option value={id}>{name}</option>
      {/each}
      <option value={CUSTOM_VOICE_SERVICE}>Custom</option>
    </select>
  {/snippet}
  {#snippet info()}
    {#if isCustom}
      Any server with OpenAI-compatible audio endpoints works, as long as it accepts requests from
      other origins. The mobile apps need an https URL.
    {:else if preset && !hasVoiceModel(preset.api, "tts")}
      {preset.name} transcribes dictation here, but doesn't read messages out loud. It charges your account
      for each use.
    {:else if preset}
      {preset.name} charges your account for each use.
    {:else if !task}
      Read out loud and dictation can use an online service of your choice.
    {/if}
  {/snippet}
</Field>
{#if isCustom}
  <Field>
    {#snippet label()}
      Server URL
    {/snippet}
    {#snippet input()}
      <input
        bind:value={service.url}
        onfocus={onUrlFocus}
        onchange={onUrlChange}
        aria-label="Server URL"
        autocomplete="off"
        name="voice-service-url"
        class="input w-full"
        inputmode="url"
        placeholder="https://speech.example.com/v1" />
    {/snippet}
  </Field>
{/if}
{#if isCustom || preset}
  <Field>
    {#snippet label()}
      {preset ? `${preset.name} API Key` : "API Key"}
    {/snippet}
    {#snippet input()}
      <label class="input flex w-full items-center gap-2">
        <Icon icon={Lock} />
        <input
          bind:value={service.key}
          aria-label="API key"
          autocomplete="off"
          name="voice-service-key"
          class="grow"
          type="password" />
      </label>
    {/snippet}
    {#snippet info()}
      {#if preset}
        <Link external href={preset.keyUrl} class="text-primary">Create a key</Link> with {preset.name}
        and paste it here.
      {:else}
        Leave this blank if your server doesn't need a key.
      {/if}
      It's stored in your {PLATFORM_NAME} settings, encrypted to your nostr identity.
    {/snippet}
  </Field>
{/if}
{#if isCustom && task !== "tts"}
  <Field>
    {#snippet label()}
      Transcription Model
    {/snippet}
    {#snippet input()}
      <input
        bind:value={service.transcriptionModel}
        aria-label="Transcription model"
        autocomplete="off"
        name="voice-service-transcription-model"
        class="input w-full" />
    {/snippet}
    {#snippet info()}
      Turns your recordings into text.
      {#if !task}
        Leave it blank if your server doesn't.
      {/if}
    {/snippet}
  </Field>
{/if}
{#if isCustom && task !== "stt"}
  <Field>
    {#snippet label()}
      Speech Model
    {/snippet}
    {#snippet input()}
      <input
        bind:value={service.speechModel}
        aria-label="Speech model"
        autocomplete="off"
        name="voice-service-speech-model"
        class="input w-full" />
    {/snippet}
    {#snippet info()}
      Reads messages out loud.
      {#if !task}
        Leave it blank if your server doesn't.
      {/if}
    {/snippet}
  </Field>
  <Field>
    {#snippet label()}
      Speech Voice
    {/snippet}
    {#snippet input()}
      <input
        bind:value={service.speechVoice}
        aria-label="Speech voice"
        autocomplete="off"
        name="voice-service-speech-voice"
        class="input w-full" />
    {/snippet}
    {#snippet info()}
      Most servers need the name of a voice.
    {/snippet}
  </Field>
{/if}
