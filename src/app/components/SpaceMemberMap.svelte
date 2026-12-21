<script module lang="ts">
  export type MemberPin = {
    pubkey: string
    display: string
    latitude: number
    longitude: number
  }
</script>

<script lang="ts">
  import "leaflet/dist/leaflet.css"

  import {mount, onMount, unmount, untrack} from "svelte"
  import type {Map as LeafletMap, Marker, TileLayer} from "leaflet"
  import type {Maybe} from "@welshman/lib"
  import ProfileCircle from "@app/components/ProfileCircle.svelte"
  import ProfileDetail from "@app/components/ProfileDetail.svelte"
  import {dufflepudUrl} from "@app/core/dufflepud"
  import {pushModal} from "@app/navigation/dialogs"
  import {activeTheme} from "@app/tools/theme"

  type Props = {
    url: string
    pins: MemberPin[]
  }

  const {url, pins}: Props = $props()

  const basemap = $derived($activeTheme === "dark" ? "dark_all" : "light_all")

  // Any profile loading re-emits the pins, so markers are redrawn only when a pin actually changes.
  const pinsKey = $derived(
    pins.map(pin => [pin.pubkey, pin.latitude, pin.longitude].join()).join(";"),
  )

  const openProfile = (pubkey: string) => pushModal(ProfileDetail, {pubkey, url})

  let element: HTMLElement
  let leaflet: Maybe<typeof import("leaflet")> = $state()
  let map: Maybe<LeafletMap> = $state()

  $effect(() => {
    if (leaflet) {
      const created = leaflet
        // Leaflet focuses the container on mousedown for keyboard panning, which scrolls a tall map out from under the click.
        .map(element, {worldCopyJump: true, zoomControl: false, keyboard: false})
        .setView([25, 0], 2)

      leaflet.control.zoom({position: "bottomright"}).addTo(created)
      map = created

      return () => created.remove()
    }
  })

  $effect(() => {
    let tile: Maybe<TileLayer>

    if (leaflet && map && $dufflepudUrl) {
      tile = leaflet
        .tileLayer(`${$dufflepudUrl}/basemap/${basemap}/{z}/{x}/{y}.png`, {
          maxZoom: 12,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attribution/">CARTO</a>',
        })
        .addTo(map)
    }

    return () => tile?.remove()
  })

  $effect(() => {
    const markers: Marker[] = []
    const avatars: Record<string, unknown>[] = []

    if (leaflet && map && pinsKey) {
      for (const pin of untrack(() => pins)) {
        const target = document.createElement("div")

        target.className =
          "flex size-11 items-center justify-center rounded-full border border-line bg-surface"

        avatars.push(
          mount(ProfileCircle, {
            target,
            props: {pubkey: pin.pubkey, size: 9},
          }),
        )

        markers.push(
          leaflet
            .marker([pin.latitude, pin.longitude], {
              title: pin.display,
              // An empty className replaces the white box leaflet gives a div icon.
              icon: leaflet.divIcon({html: target, className: "", iconSize: [44, 44]}),
            })
            .on("click", () => openProfile(pin.pubkey))
            .addTo(map),
        )
      }

      if (markers.length > 0) {
        map.fitBounds(leaflet.featureGroup(markers).getBounds(), {maxZoom: 8, padding: [40, 40]})
      }
    }

    return () => {
      markers.forEach(marker => marker.remove())
      avatars.forEach(avatar => unmount(avatar))
    }
  })

  onMount(async () => {
    leaflet = await import("leaflet")
  })
</script>

{#if !$dufflepudUrl}
  <p class="border-b border-line p-4 text-sm opacity-75">
    The map background is off. To show it, add a Dufflepud server in your privacy settings.
  </p>
{/if}
<!-- Leaflet's panes sit at z-index 400, which covers a modal without a stacking context here. -->
<div bind:this={element} class="isolate min-h-96 flex-1 overflow-hidden"></div>
