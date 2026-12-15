<script lang="ts">
  import type {Maybe} from "@welshman/lib"
  import SmileCircle from "@assets/icons/smile-circle.svg?dataurl"
  import Button from "@lib/components/Button.svelte"
  import Icon from "@lib/components/Icon.svelte"
  import Tippy from "@lib/components/Tippy.svelte"
  import type {TippyController} from "@lib/components/Tippy.svelte"
  import CallReactionPicker from "@app/components/CallReactionPicker.svelte"
  import {trackSubmit} from "@app/components/flows/submit"
  import {sendCallReaction} from "@app/areas/spaces/calls"

  type Props = {
    class?: string
  }

  const {class: className}: Props = $props()

  const open = () => tippy?.show()

  const {submit: send} = trackSubmit(() => "Could not send your reaction", sendCallReaction)

  const onPick = (emoji: string) => {
    void send(emoji)
    tippy?.hide()
  }

  let tippy: Maybe<TippyController> = $state()
</script>

<Button data-tip="React" aria-label="Send a reaction" onclick={open} class={className}>
  <Tippy
    bind:controller={tippy}
    class="flex items-center gap-[inherit]"
    component={CallReactionPicker}
    props={{onPick}}
    params={{trigger: "manual", interactive: true, placement: "top"}}>
    <Icon icon={SmileCircle} size={4.5} />
  </Tippy>
</Button>
