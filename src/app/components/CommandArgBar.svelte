<script lang="ts">
  import cx from "classnames"
  import type {CommandArg, CommandScopeTarget} from "@welshman/util"
  import Button from "@lib/components/Button.svelte"
  import ComposeBar from "@app/components/ComposeBar.svelte"
  import ProfileName from "@app/components/ProfileName.svelte"
  import {deriveValidCommands, describeCommandDraft} from "@app/areas/spaces/rooms/commands"

  type Props = {
    target: CommandScopeTarget
    content: string
    insert: (token: string) => void
    qualify: (command: string, pubkey: string) => void
  }

  const {target, content, insert, qualify}: Props = $props()

  const available = deriveValidCommands(target)

  const draft = $derived(describeCommandDraft($available, content))

  // Without a qualifier an invocation reaches every executor whose trigger matches.
  const ambiguous = $derived((draft?.matches.length ?? 0) > 1 && !draft?.invocation.pubkey)

  const activeArg = $derived(draft?.args[draft.activeIndex])

  const choices = $derived.by(() => {
    if (activeArg?.type === "enum") {
      return activeArg.choices
    }
    if (activeArg?.type === "bool") {
      return ["true", "false"]
    }

    return []
  })

  // The argument being typed is legitimately incomplete, so flagging it would blink on every keystroke.
  const invalid = $derived(
    draft?.bindings.find((binding, i) => i < draft.activeIndex && !binding.value)?.arg,
  )

  const displayArg = (arg: CommandArg) => (arg.required ? `<${arg.name}>` : `[${arg.name}]`)

  const pick = (command: string, pubkey: string) => () => qualify(command, pubkey)

  const insertChoice = (choice: string) => () => insert(choice)
</script>

{#if draft}
  <ComposeBar class="border-t-line-less flex flex-col gap-1 border-t text-xs">
    <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span class="font-mono">
        <span class="text-primary">/{draft.command.command()}</span>
        {#each draft.args as arg, i (arg.name)}
          <span
            class={cx("ml-1", {
              "text-error": arg === invalid,
              "text-primary font-bold": arg !== invalid && i === draft.activeIndex,
              "opacity-50": arg !== invalid && i !== draft.activeIndex,
            })}>
            {displayArg(arg)}
          </span>
        {/each}
      </span>
      {#if invalid}
        <span class="text-error">That doesn't look like a {invalid.type}</span>
      {:else}
        <span class="opacity-75">{activeArg?.label || draft.command.description()}</span>
      {/if}
    </div>
    {#if ambiguous}
      <div class="flex flex-wrap items-center gap-2">
        <span class="opacity-75">Several bots answer this — pick one:</span>
        {#each draft.matches as match (match.address())}
          <Button
            class="button button-xs button-neutral"
            onclick={pick(draft.invocation.command, match.author())}>
            @<ProfileName pubkey={match.author()} />
          </Button>
        {/each}
      </div>
    {:else if choices.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        {#each choices as choice (choice)}
          <Button class="button button-xs button-neutral" onclick={insertChoice(choice)}>
            {choice}
          </Button>
        {/each}
      </div>
    {/if}
  </ComposeBar>
{/if}
