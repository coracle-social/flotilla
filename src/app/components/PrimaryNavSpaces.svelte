<script lang="ts">
  import cx from "classnames"
  import {page} from "$app/state"
  import {identity} from "@welshman/lib"
  import Compass from "@assets/icons/nav/compass.png"
  import Icon from "@lib/components/Icon.svelte"
  import ImageIcon from "@lib/components/ImageIcon.svelte"
  import Divider from "@lib/components/Divider.svelte"
  import DragList from "@lib/components/DragList.svelte"
  import PrimaryNavItem from "@app/components/PrimaryNavItem.svelte"
  import PrimaryNavItemSpace from "@app/components/PrimaryNavItemSpace.svelte"
  import {activityUnread} from "@app/areas/home/activity/stream"
  import {reorderSpaceUrls} from "@app/areas/spaces/rooms"
  import {userSpaceUrls} from "@app/core/user"
  import {PLATFORM_RELAYS, PLATFORM_LOGO} from "@app/core/env"
  import {navigate} from "@app/navigation/navigate"
  import {reselect} from "@app/navigation/reselect"

  const fadeSize = 24

  const goHome = () => {
    if (page.url.pathname === "/home") {
      reselect()
    }

    navigate("/home")
  }

  let element: HTMLElement | undefined = $state()
  let hiddenAbove = $state(0)
  let hiddenBelow = $state(0)

  const measure = () => {
    if (element) {
      hiddenAbove = element.scrollTop
      hiddenBelow = element.scrollHeight - element.clientHeight - element.scrollTop
    }
  }

  // Nothing fires on a change of scroll height, which joining or leaving a space causes.
  $effect(() => {
    const observer = new ResizeObserver(measure)

    if (element) {
      observer.observe(element)

      for (const child of element.children) {
        observer.observe(child)
      }
    }

    return () => observer.disconnect()
  })
</script>

<div class={cx("flex min-h-0 flex-col items-center", {"flex-1": PLATFORM_RELAYS.length === 0})}>
  <PrimaryNavItem title="Home" href="/home" onclick={goHome} notification={$activityUnread}>
    <ImageIcon alt="Home" src={PLATFORM_LOGO} class="rounded-full" size={10} />
  </PrimaryNavItem>
  <Divider class="w-full" />
  {#each PLATFORM_RELAYS as url (url)}
    <PrimaryNavItemSpace {url} />
  {:else}
    <div
      bind:this={element}
      onscroll={measure}
      class="primary-nav__spaces mb-2"
      style:--fade-top="{Math.min(hiddenAbove, fadeSize)}px"
      style:--fade-bottom="{Math.min(hiddenBelow, fadeSize)}px">
      <DragList
        class="flex flex-col items-center"
        items={$userSpaceUrls}
        getKey={identity}
        onReorder={reorderSpaceUrls}>
        {#snippet item(url)}
          <PrimaryNavItemSpace {url} />
        {/snippet}
      </DragList>
      <PrimaryNavItem
        href="/spaces"
        title="All Spaces"
        prefix="no-highlight"
        aria-label="All Spaces">
        <Icon icon={Compass} size={10} />
      </PrimaryNavItem>
    </div>
  {/each}
</div>
