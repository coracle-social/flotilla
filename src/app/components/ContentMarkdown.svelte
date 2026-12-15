<script lang="ts">
  import type {TrustedEvent} from "@welshman/util"
  import {EventRef} from "@welshman/util"
  import {
    isCashu,
    isCode,
    isEmail,
    isEmoji,
    isInvoice,
    isLink,
    isNewline,
    isProfile,
    isText,
    isTopic,
  } from "@welshman/content"
  import {
    isMarkdownLeaf,
    isMarkdownNode,
    parseMarkdown,
    type MarkdownChild,
    type MarkdownLeaf,
    type MarkdownNode,
  } from "@welshman/content/markdown"
  import {getLinkEntity} from "@lib/editor"
  import Link from "@app/components/Link.svelte"
  import ContentEmail from "@app/components/ContentEmail.svelte"
  import ContentEmoji from "@app/components/ContentEmoji.svelte"
  import ContentLinkBlock from "@app/components/ContentLinkBlock.svelte"
  import ContentLinkInline from "@app/components/ContentLinkInline.svelte"
  import ContentMention from "@app/components/ContentMention.svelte"
  import ContentQuote from "@app/components/ContentQuote.svelte"
  import ContentToken from "@app/components/ContentToken.svelte"
  import ContentTopic from "@app/components/ContentTopic.svelte"
  import {isQuote} from "@app/tools/quotes"
  import {userSettingsValues} from "@app/core/settings"

  type Props = {
    event: TrustedEvent
    url?: string
    class?: string
  }

  const {event, url, class: className}: Props = $props()

  const tree = $derived(parseMarkdown(event))

  const isBlank = (child: MarkdownChild) =>
    isMarkdownLeaf(child) && isText(child) && !child.value.trim()

  // A link or quote alone in its paragraph is drawn as a block, as it is on a line of its own in a note.
  const getBlockLeaf = (paragraph: MarkdownNode) => {
    const [child, ...rest] = paragraph.children.filter(child => !isBlank(child))
    const isBlockLeaf =
      rest.length === 0 &&
      isMarkdownLeaf(child) &&
      ((isLink(child) && $userSettingsValues.show_media) || isQuote(child))

    return isBlockLeaf ? child : undefined
  }

  // The text a node reads as, which an image's alt and a fence's code are.
  const getText = (node: MarkdownNode): string =>
    node.children
      .map(child => {
        if (isMarkdownNode(child)) {
          return getText(child)
        }

        if (isMarkdownLeaf(child)) {
          return isText(child) || isCode(child) ? child.value : child.raw
        }

        return ""
      })
      .join("")

  const getEntityPath = (href: string) => {
    const entity = getLinkEntity(href)

    return entity ? "/" + entity : undefined
  }

  const onError = (error: unknown) => console.error(error)
</script>

{#snippet children(node: MarkdownNode, isInLink: boolean, isTight: boolean)}
  {#each node.children as child, i (i)}
    {#if isMarkdownNode(child)}
      {@render block(child, isInLink, isTight)}
    {:else if isMarkdownLeaf(child)}
      {@render leaf(child, isInLink)}
    {/if}
  {/each}
{/snippet}

{#snippet leaf(child: MarkdownLeaf, isInLink: boolean)}
  {#if isText(child)}
    {child.value}
  {:else if isNewline(child)}
    <br />
  {:else if isCode(child)}
    <code>{child.value}</code>
  {:else if isEmoji(child)}
    <ContentEmoji value={child.value} />
  {:else if isInLink}
    {child.raw}
  {:else if isTopic(child)}
    <ContentTopic value={child.value} />
  {:else if isEmail(child)}
    <ContentEmail value={child.value} />
  {:else if isCashu(child) || isInvoice(child)}
    <ContentToken value={child.value} />
  {:else if isLink(child)}
    <ContentLinkInline url={child.value.url.toString()} {event} />
  {:else if isProfile(child)}
    <ContentMention value={child.value} {url} />
  {:else if isQuote(child)}
    <ContentQuote {url} ref={EventRef.fromPointer(child.value)} raw={child.raw} {event} inline />
  {:else}
    {child.raw}
  {/if}
{/snippet}

{#snippet row(node: MarkdownNode, isHeader: boolean)}
  <tr>
    {#each node.children.filter(isMarkdownNode) as cell, i (i)}
      <svelte:element
        this={isHeader ? "th" : "td"}
        style={cell.align ? `text-align: ${cell.align}` : undefined}>
        {@render children(cell, false, false)}
      </svelte:element>
    {/each}
  </tr>
{/snippet}

{#snippet anchor(node: MarkdownNode)}
  {@const entityPath = node.href ? getEntityPath(node.href) : undefined}
  {#if entityPath}
    <Link href={entityPath}>{@render children(node, true, false)}</Link>
  {:else if node.href}
    <Link external href={node.href}>{@render children(node, true, false)}</Link>
  {:else}
    {@render children(node, true, false)}
  {/if}
{/snippet}

{#snippet block(node: MarkdownNode, isInLink: boolean, isTight: boolean)}
  {#if node.type === "heading"}
    <svelte:element this={`h${node.level}`}>{@render children(node, false, false)}</svelte:element>
  {:else if node.type === "paragraph"}
    {@const blockLeaf = getBlockLeaf(node)}
    {#if blockLeaf && isLink(blockLeaf)}
      <ContentLinkBlock url={blockLeaf.value.url.toString()} {event} />
    {:else if blockLeaf && isQuote(blockLeaf)}
      <ContentQuote {url} ref={EventRef.fromPointer(blockLeaf.value)} raw={blockLeaf.raw} {event} />
    {:else if isTight}
      {@render children(node, isInLink, false)}
    {:else}
      <p>{@render children(node, isInLink, false)}</p>
    {/if}
  {:else if node.type === "quote"}
    <blockquote>{@render children(node, false, false)}</blockquote>
  {:else if node.type === "list" && node.ordered}
    <ol start={node.start}>{@render children(node, false, Boolean(node.tight))}</ol>
  {:else if node.type === "list"}
    <ul>{@render children(node, false, Boolean(node.tight))}</ul>
  {:else if node.type === "item"}
    <li>
      {#if node.checked !== undefined}
        <input type="checkbox" disabled checked={node.checked} />
      {/if}
      {@render children(node, false, isTight)}
    </li>
  {:else if node.type === "fence"}
    <pre><code>{getText(node)}</code></pre>
  {:else if node.type === "rule"}
    <hr />
  {:else if node.type === "table"}
    {@const [head, ...body] = node.children.filter(isMarkdownNode)}
    <table>
      <thead>
        {#if head}
          {@render row(head, true)}
        {/if}
      </thead>
      <tbody>
        {#each body as bodyRow, i (i)}
          {@render row(bodyRow, false)}
        {/each}
      </tbody>
    </table>
  {:else if node.type === "strong"}
    <strong>{@render children(node, isInLink, false)}</strong>
  {:else if node.type === "em"}
    <em>{@render children(node, isInLink, false)}</em>
  {:else if node.type === "strike"}
    <del>{@render children(node, isInLink, false)}</del>
  {:else if node.type === "anchor"}
    {@render anchor(node)}
  {:else if node.type === "image" && node.href}
    <img src={node.href} alt={getText(node)} title={node.title} />
  {:else if node.type === "image"}
    {getText(node)}
  {:else if node.type === "html" && node.tag}
    <svelte:element this={node.tag}>{@render children(node, isInLink, false)}</svelte:element>
  {/if}
{/snippet}

<div class="content-markdown flex flex-col gap-4 overflow-hidden leading-6 {className}">
  <svelte:boundary onerror={onError}>
    {@render children(tree, false, false)}
    {#snippet failed()}
      <p class="whitespace-pre-wrap break-words">{event.content}</p>
    {/snippet}
  </svelte:boundary>
</div>
