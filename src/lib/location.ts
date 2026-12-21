import {removeUndefined, uniqBy} from "@welshman/lib"
import {tagSpec, tagValue} from "@welshman/util"
import type {ProfileReader} from "@welshman/domain"
import {encodeGeohash} from "@lib/geohash"

export type Place = {
  type: "city" | "state" | "country"
  name: string
  state?: string
  country?: string
  latitude: number
  longitude: number
}

export const displayPlace = (place: Place) =>
  removeUndefined([
    place.name,
    place.state,
    place.type === "country" ? undefined : place.country,
  ]).join(", ")

// Asks a dufflepud server for the cities, states and countries matching a term.
export const searchPlaces = async (dufflepudUrl: string, term: string) => {
  const response = await fetch(`${dufflepudUrl}/place/search`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({term}),
  })

  if (!response.ok) {
    throw new Error(`Place search failed with status ${response.status}`)
  }

  const {places}: {places: Place[]} = await response.json()

  return uniqBy(displayPlace, places)
}

// A pin is finer than a state or a country asked to be, so only a city publishes one.
export const placeGeohash = (place: Place) =>
  place.type === "city" ? encodeGeohash(place.latitude, place.longitude, 5) : undefined

export const getProfileLocation = (profile?: ProfileReader): string | undefined =>
  profile?.values.location

export const getProfileGeohash = (profile?: ProfileReader) =>
  profile ? tagValue(tagSpec("g"), profile.tags()) : undefined
