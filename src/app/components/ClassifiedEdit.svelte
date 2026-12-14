<script lang="ts">
  import {without} from "@welshman/lib"
  import {tagValues, topicTags} from "@welshman/util"
  import type {TrustedEvent} from "@welshman/util"
  import {Classified} from "@welshman/domain"
  import {fromEvent, toEvent} from "@lib/editor"
  import ModalHeader from "@lib/components/ModalHeader.svelte"
  import ModalTitle from "@lib/components/ModalTitle.svelte"
  import ModalSubtitle from "@lib/components/ModalSubtitle.svelte"
  import {reader} from "@app/core/domain"
  import ClassifiedForm from "@app/components/ClassifiedForm.svelte"

  type Props = {
    url: string
    event: TrustedEvent
  }

  const {url, event}: Props = $props()

  const classified = $derived(reader(Classified)(event))
  const content = $derived(fromEvent(event))
  const contentTopics = $derived(tagValues(topicTags("t"), toEvent(content).tags))

  const initialValues = $derived(
    classified && {
      d: classified.identifier() ?? "",
      title: classified.title() ?? "",
      status: classified.status() ?? "",
      content,
      price: classified.price()?.amount ?? 0,
      currency: classified.price()?.currency ?? "SAT",
      images: classified.images(),
      topics: without(contentTopics, classified.topics()),
    },
  )
</script>

{#if initialValues}
  <ClassifiedForm {url} h={classified.room()} {initialValues}>
    {#snippet header()}
      <ModalHeader>
        <ModalTitle>Edit this Listing</ModalTitle>
        <ModalSubtitle>Advertise a job, sale, or need.</ModalSubtitle>
      </ModalHeader>
    {/snippet}
  </ClassifiedForm>
{/if}
