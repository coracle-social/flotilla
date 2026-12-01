import {derived} from "svelte/store"
import {append, int, poll, remove, MONTH} from "@welshman/lib"
import {APP_DATA, matchFilter} from "@welshman/util"
import {projectFrom, withGetter} from "@welshman/store"
import type {Projection} from "@welshman/store"
import {AppData} from "@welshman/domain"
import type {AppDataReader} from "@welshman/domain"
import {DerivedPlugin, Domain, Network, User} from "@welshman/app"
import type {IApp} from "@welshman/app"
import {createForm} from "@lib/form"
import {app, fromApp} from "@app/core/app"
import {usePlugin} from "@app/core/plugins"
import {registerRetention} from "@app/core/database"

export const SETTINGS = "flotilla/settings"

const settingsFilter = {kinds: [APP_DATA], "#d": [SETTINGS]}

export enum RelayAuthMode {
  Aggressive = "aggressive",
  Conservative = "conservative",
}

// How loud a space or room is: All and Mentions notify, Badges only keeps unread dots, and Off hides them too
export type NotificationLevel = "all" | "mentions" | "badges" | "off"

// What a space or room sets for itself; a missing key follows the space, then the defaults
export type NotificationPreference = {
  level?: NotificationLevel
  reminders?: boolean
}

export type SpaceNotificationOverride = NotificationPreference & {
  rooms?: Record<string, NotificationPreference>
}

export type MessageNotificationLevel = "all" | "off"

export type NotificationSettings = {
  messages: {level: MessageNotificationLevel}
  spaces: Required<NotificationPreference> & {overrides: Record<string, SpaceNotificationOverride>}
}

// Space notifications from before `notifications`, read only to carry them over. Older app versions still read it.
export type LegacySpaceAlerts = {
  url: string
  notify: boolean
  exceptions: string[]
  muted?: string[]
}

export type SettingsValues = {
  show_media: boolean
  hide_sensitive: boolean
  trusted_relays: string[]
  report_usage: boolean
  relay_auth: RelayAuthMode
  send_delay: number
  font_size: number
  alerts: LegacySpaceAlerts[]
  notifications?: NotificationSettings
  zap_amounts: number[]
  openrouter_key: string
  min_dm_pow: number
  min_dm_wot: number
}

export const defaultSettings: SettingsValues = {
  show_media: true,
  hide_sensitive: true,
  trusted_relays: [],
  report_usage: true,
  relay_auth: RelayAuthMode.Conservative,
  send_delay: 0,
  font_size: 1.1,
  alerts: [],
  zap_amounts: [21, 210, 2100, 21000],
  openrouter_key: "",
  min_dm_pow: 16,
  min_dm_wot: 3,
}

export class Settings extends DerivedPlugin<AppDataReader> {
  values: Projection<SettingsValues>

  constructor(app: IApp) {
    super(app, {
      name: "settings",
      filters: [settingsFilter],
      getFilters: authors => [{...settingsFilter, authors}],
      eventToItem: app.use(Domain).reader(AppData),
      getKey: settings => settings.author(),
    })

    this.values = projectFrom(this.index, $settings => ({
      ...defaultSettings,
      ...$settings.get(app.user?.pubkey ?? "")?.values<Partial<SettingsValues>>(),
    }))
  }

  fetch(pubkey: string) {
    return this.app.use(Network).loadUsingOutbox(pubkey, settingsFilter)
  }
}

export const settings = usePlugin(Settings)

export const userSettingsValues = withGetter(fromApp($app => $app.use(Settings).values.$))

// Settings arrive from an encrypted APP_DATA event, so the form adopts them while it is still pristine.
export const createSettingsForm = () => createForm(userSettingsValues)

// A send reads the delay when it is clicked, and the settings event is readable only once it decrypts.
export const loadSendDelay = async () => {
  const $app = app.get()
  const {pubkey} = User.require($app)
  const decrypted = () => Boolean($app.use(Settings).get(pubkey))

  if (!decrypted()) {
    await $app.use(Settings).load(pubkey)

    const stored = await $app.repository.count([{...settingsFilter, authors: [pubkey]}])

    if (stored > 0) {
      await poll({interval: 30, condition: decrypted, signal: AbortSignal.timeout(3000)})
    }
  }

  return userSettingsValues.get().send_delay
}

export const zapAmounts = derived(userSettingsValues, $settings => $settings.zap_amounts)

export const getSetting = <K extends keyof SettingsValues>(key: K) => userSettingsValues.get()[key]

export const publishSettings = async (params: Partial<SettingsValues>) => {
  const $app = app.get()
  const reader = await settings.get().forceLoad(User.require($app).pubkey)
  const writer = $app
    .use(Domain)
    .writer(AppData, reader)
    .setIdentifier(SETTINGS)
    .setEncrypted(true)
    .setValues({...userSettingsValues.get(), ...params})

  const command = await $app.use(Domain).command(writer)

  return command.publish()
}

export const addTrustedRelay = (url: string) =>
  publishSettings({trusted_relays: append(url, getSetting("trusted_relays"))})

export const removeTrustedRelay = (url: string) =>
  publishSettings({trusted_relays: remove(url, getSetting("trusted_relays"))})

export const registerSettings = () => {
  registerRetention({match: event => matchFilter(settingsFilter, event), ttl: int(1, MONTH)})
}
