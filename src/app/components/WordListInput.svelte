<script lang="ts">
  import {remove, uniq} from "@welshman/lib"
  import Magnifier from "@assets/icons/magnifier.svg?dataurl"
  import CloseCircle from "@assets/icons/close-circle.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"

  type Props = {
    value: string[]
    placeholder?: string
  }

  let {value = $bindable(), placeholder = "Add a word..."}: Props = $props()

  const addWord = () => {
    const word = text.toLowerCase().trim()

    if (word) {
      value = uniq([...value, word])
    }

    text = ""
  }

  const removeWord = (word: string) => () => {
    value = remove(word, value)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault()
      addWord()
    }
  }

  let text = $state("")
</script>

<div class="flex flex-col gap-2">
  <div>
    {#each value as word (word)}
      <div class="flex-inline badge badge-neutral mr-1 gap-1">
        <Button class="flex items-center" onclick={removeWord(word)}>
          <Icon icon={CloseCircle} size={4} class="mt-px" />
        </Button>
        <span>{word}</span>
      </div>
    {/each}
  </div>
  <label class="input flex w-full items-center gap-2">
    <Icon icon={Magnifier} />
    <input bind:value={text} class="grow" type="text" {placeholder} onkeydown={onKeyDown} />
  </label>
</div>
