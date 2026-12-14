<script lang="ts">
  import {HOUR, now} from "@welshman/lib"
  import type {Maybe, MaybeAsync} from "@welshman/lib"
  import type {EventContent} from "@welshman/util"
  import {hasFailedUpload, isUploading, submitOnModEnter, toEvent, type Draft} from "@lib/editor"
  import {isMobile} from "@lib/html"
  import AltArrowLeft from "@assets/icons/alt-arrow-left.svg?dataurl"
  import Icon from "@lib/components/Icon.svelte"
  import Button from "@lib/components/Button.svelte"
  import Spinner from "@lib/components/Spinner.svelte"
  import Modal from "@lib/components/Modal.svelte"
  import ModalBody from "@lib/components/ModalBody.svelte"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalFooter from "@lib/components/ModalFooter.svelte"
  import DateTimeInput from "@lib/components/DateTimeInput.svelte"
  import Composer from "@app/components/editor/Composer.svelte"
  import {makeComposer} from "@app/components/editor/composer"
  import {resolveMentions} from "@app/components/editor/mentions"
  import {pushToast} from "@app/navigation/toast"
  import {trackSubmit} from "@app/components/flows/submit"

  type Props = {
    url: string
    draft: Draft
    onSchedule: (values: EventContent & {scheduleAt: number}) => MaybeAsync<void>
  }

  const {url, draft, onSchedule}: Props = $props()

  const composer = makeComposer({draft, url})

  const back = () => history.back()

  const {loading, submit} = trackSubmit(
    () => "Failed to schedule your message.",
    async () => {
      if (ready && scheduleAt) {
        await onSchedule({...toEvent(resolveMentions(composer.getDraft())), scheduleAt})

        back()
        pushToast({
          message: `Your message is scheduled for ${new Date(scheduleAt * 1000).toLocaleString([], {dateStyle: "medium", timeStyle: "short"})}.`,
        })
      }
    },
  )

  let scheduleAt: Maybe<number> = $state(Math.ceil(now() / HOUR + 1) * HOUR)

  const ready = $derived(
    scheduleAt &&
      scheduleAt > now() &&
      $composer.text.trim() &&
      !isUploading($composer) &&
      !hasFailedUpload($composer),
  )
</script>

<Modal>
  <ModalBody>
    <ModalHeader>
      <ModalTitle>Schedule a Message</ModalTitle>
    </ModalHeader>
    <div class="note-editor">
      <Composer
        {composer}
        {url}
        class="composer-note"
        placeholder="Message"
        autofocus={!isMobile}
        submitKeys={submitOnModEnter(submit)} />
    </div>
    <DateTimeInput bind:value={scheduleAt} disablePast />
  </ModalBody>
  <ModalFooter>
    <Button class="button button-link" onclick={back} disabled={$loading}>
      <Icon icon={AltArrowLeft} />
      Go back
    </Button>
    <Button class="button button-primary" onclick={submit} disabled={!ready || $loading}>
      <Spinner loading={$loading}>Schedule</Spinner>
    </Button>
  </ModalFooter>
</Modal>
