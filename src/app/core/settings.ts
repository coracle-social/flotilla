import {derived} from "svelte/store"
import {append, equals, int, pick, remove, MONTH} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {APP_DATA, matchFilter} from "@welshman/util"
import {projectFrom, withGetter} from "@welshman/store"
import type {Projection} from "@welshman/store"
import {makeAppData} from "@welshman/domain"
import type {AppDataReader} from "@welshman/domain"
import {DerivedPlugin, Domain, Edits, Network, User, publish} from "@welshman/app"
import type {IApp, Publication} from "@welshman/app"
import type {SpeechServer} from "@lib/speech/server"
import {app, fromApp} from "@app/core/app"
import {DUFFLEPUD_URL} from "@app/core/env"
import {usePlugin} from "@app/core/plugins"
import {registerRetention} from "@app/core/database"

export const SETTINGS = "flotilla/settings"

const settingsFilter = {kinds: [APP_DATA], "#d": [SETTINGS]}

export enum RelayAuthMode {
  Aggressive = "aggressive",
  Conservative = "conservative",
}

// How loud a space or room is, loudest first
export const NOTIFICATION_LEVELS = ["all", "mentions", "badges", "off"] as const

export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number]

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
  messages: {level: MessageNotificationLevel; muted?: string[]}
  spaces: Required<NotificationPreference> & {overrides: Record<string, SpaceNotificationOverride>}
}

// Which conversations reach the Conversations tab rather than Requests.
export type MessageAcceptRules = {
  replied: boolean
  follows: boolean
  wot: boolean
  pow: boolean
}

// Space notifications from before `notifications`, read only to carry them over. Older app versions still read it.
export type LegacySpaceAlerts = {
  url: string
  notify: boolean
  exceptions: string[]
  muted?: string[]
}

// Where Read Out Loud and dictation send requests, with the preset it was filled in from.
export type SpeechService = SpeechServer & {preset: string}

export type SettingsValues = {
  show_media: boolean
  hide_sensitive: boolean
  trusted_relays: string[]
  report_usage: boolean
  dufflepud_url: string
  relay_auth: RelayAuthMode
  send_delay: number
  font_size: number
  alerts: LegacySpaceAlerts[]
  notifications?: NotificationSettings
  zap_amounts: number[]
  // The key from before `voice_service`, which older app versions still read.
  openrouter_key: string
  voice_service?: SpeechService
  dm_accept_rules: MessageAcceptRules
  min_dm_pow: number
  min_dm_wot: number
}

export const defaultSettings: SettingsValues = {
  show_media: true,
  hide_sensitive: true,
  trusted_relays: [],
  report_usage: true,
  dufflepud_url: DUFFLEPUD_URL,
  relay_auth: RelayAuthMode.Conservative,
  send_delay: 0,
  font_size: 1.1,
  alerts: [],
  zap_amounts: [21, 210, 2100, 21000],
  openrouter_key: "",
  dm_accept_rules: {
    replied: true,
    follows: true,
    wot: true,
    pow: true,
  },
  min_dm_pow: 16,
  min_dm_wot: 3,
}

const SettingsData = makeAppData<Partial<SettingsValues>>()

// The values a settings event holds, over the defaults.
const readValues = (values: Maybe<Partial<SettingsValues>>): SettingsValues => ({
  ...defaultSettings,
  ...values,
})

// Describes a change to the latest values by the fields it sets.
export type SettingsChange = (values: SettingsValues) => Partial<SettingsValues>

const applyChanges = (values: SettingsValues, changes: SettingsChange[]) => {
  let changed = values

  for (const change of changes) {
    changed = {...changed, ...change(changed)}
  }

  return changed
}

export class Settings extends DerivedPlugin<AppDataReader<Partial<SettingsValues>>> {
  values: Projection<SettingsValues>

  private edits = new Edits(this.app, this, SettingsData)

  constructor(app: IApp) {
    super(app, {
      name: "settings",
      filters: [settingsFilter],
      getFilters: authors => [{...settingsFilter, authors}],
      eventToItem: app.use(Domain).reader(SettingsData),
      getKey: settings => settings.author(),
    })

    this.values = projectFrom(this.index, $settings =>
      readValues($settings.get(app.user?.pubkey ?? "")?.values()),
    )
  }

  fetch(pubkey: string, hints: string[] = [], onEose?: (url: string) => void) {
    return this.app.use(Network).loadUsingOutbox(pubkey, settingsFilter, hints, onEose)
  }

  // Applies the changes to the latest settings, and resolves once the repository holds them.
  async update(...changes: SettingsChange[]): Promise<Maybe<Publication>> {
    const {pubkey} = User.require(this.app)
    const current = this.values.get()

    // A change that leaves the settings as they are isn't published, unless an edit not yet sent could change them
    if (this.edits.isEditing(pubkey) || !equals(applyChanges(current, changes), current)) {
      // The writer holds what any edit rendered with this one has set
      const command = await this.edits.update(pubkey, writer =>
        writer
          .setIdentifier(SETTINGS)
          .setEncrypted(true)
          .setValues(applyChanges(readValues(writer.values), changes)),
      )
      const publication = publish(command)

      await publication.written()

      return publication
    }
  }
}

export const settings = usePlugin(Settings)

export const userSettingsValues = withGetter(fromApp($app => $app.use(Settings).values.$))

// Some of the user's settings, for a form that edits just those.
export const deriveSettings = <K extends keyof SettingsValues>(keys: K[]) =>
  withGetter(derived(userSettingsValues, ($values): Pick<SettingsValues, K> => pick(keys, $values)))

export const loadSendDelay = async () => {
  const $app = app.get()

  await $app.use(Settings).load(User.require($app).pubkey)

  return userSettingsValues.get().send_delay
}

export const zapAmounts = derived(userSettingsValues, $settings => $settings.zap_amounts)

export const getSetting = <K extends keyof SettingsValues>(key: K) => userSettingsValues.get()[key]

// Resolves once the repository holds the changes, or with nothing when they leave the settings as they were.
export const updateSettings = (...changes: SettingsChange[]) => settings.get().update(...changes)

export const addTrustedRelay =
  (url: string): SettingsChange =>
  values => ({trusted_relays: append(url, values.trusted_relays)})

export const removeTrustedRelay =
  (url: string): SettingsChange =>
  values => ({trusted_relays: remove(url, values.trusted_relays)})

export const registerSettings = () => {
  registerRetention({match: event => matchFilter(settingsFilter, event), ttl: int(1, MONTH)})
}
