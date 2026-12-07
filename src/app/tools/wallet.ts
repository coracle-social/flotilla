import {nwc} from "@getalby/sdk"
import {bech32ToHex, displayUrl, tryCatch} from "@welshman/lib"
import type {Maybe} from "@welshman/lib"
import {isNWCWallet, isWebLNWallet, toMsats} from "@welshman/util"
import type {Wallet} from "@welshman/util"
import {synced, withGetter} from "@welshman/store"
import {ss} from "@app/core/storage"
import {registerLogoutHandler} from "@app/core/session"

/** Both lud06 and lud16 normalize into the bech32 lnurl zapping needs, so decode it before display. */
export const displayLnurl = (lnurl: string) => {
  const url = tryCatch(() => bech32ToHex(lnurl))
  const address = url?.match(/^https?:\/\/([^/]+)\/\.well-known\/lnurlp\/(.+)$/)

  if (address) {
    const [, domain, name] = address

    return `${name}@${domain}`
  }

  return url ? displayUrl(url) : lnurl
}

export const wallet = withGetter(
  synced<Maybe<Wallet>>({
    key: "wallet",
    storage: ss,
    defaultValue: undefined,
  }),
)

export const getWebLn = () => (window as any).webln

export const getNwcClient = () => {
  const $wallet = wallet.get()

  if (!$wallet || !isNWCWallet($wallet)) {
    throw new Error("No NWC wallet is connected")
  }

  const {info} = $wallet

  if (info.nostrWalletConnectUrl) {
    return new nwc.NWCClient({nostrWalletConnectUrl: info.nostrWalletConnectUrl})
  }

  return new nwc.NWCClient(info)
}

// NIP-47 logout revokes the connection on the wallet service's side. The SDK has no method for it yet,
// and a wallet that doesn't support it or doesn't answer mustn't hold up logging out.
export const logoutNwc = async () => {
  const $wallet = wallet.get()

  if (!$wallet || !isNWCWallet($wallet)) {
    return
  }

  const client = getNwcClient() as any

  try {
    await client.executeNip47Request("logout", {}, () => true, {replyTimeout: 3000})
  } catch (e) {
    console.warn("Failed to log out of NWC wallet", e)
  } finally {
    client.close()
  }
}

export const registerWallet = () => {
  registerLogoutHandler(logoutNwc)
}

export type PayInvoiceParams = {
  invoice: string
  msats?: number
  metadata?: nwc.Nip47TransactionMetadata
}

export const payInvoice = async ({invoice, msats, metadata}: PayInvoiceParams) => {
  const $wallet = wallet.get()

  if (!$wallet) {
    throw new Error("No wallet is connected")
  }

  if (isNWCWallet($wallet)) {
    const params: nwc.Nip47PayInvoiceRequest = {invoice}
    if (msats) {
      params.amount = msats
    }
    // Some wallets fail a payment whose metadata is over 4096 characters rather than drop it
    if (metadata && new TextEncoder().encode(JSON.stringify(metadata)).length <= 4096) {
      params.metadata = metadata
    }
    return getNwcClient().payInvoice(params)
  } else if (isWebLNWallet($wallet)) {
    if (msats) {
      throw new Error("Unable to pay zero invoices with webln")
    }
    return getWebLn()
      .enable()
      .then(() => getWebLn().sendPayment(invoice))
  }
}

export type CreateInvoiceParams = {
  sats: number
  description?: string
}

export const createInvoice = async ({
  sats,
  description = "Receive via lightning",
}: CreateInvoiceParams) => {
  const $wallet = wallet.get()

  if (!$wallet) {
    throw new Error("No wallet is connected")
  }

  const satAmount = Math.floor(sats)

  if (!Number.isFinite(satAmount) || satAmount <= 0) {
    throw new Error("Invalid satoshi amount")
  }

  if (isNWCWallet($wallet)) {
    const createdInvoice = await getNwcClient().makeInvoice({
      amount: toMsats(satAmount),
      description,
    })

    if (!createdInvoice.invoice) {
      throw new Error("NWC wallet failed to return an invoice")
    }

    return createdInvoice.invoice
  }

  if (isWebLNWallet($wallet)) {
    const webLn = getWebLn()

    if (!webLn) {
      throw new Error("WebLN not available")
    }

    await webLn.enable()

    const response = await webLn.makeInvoice({
      amount: satAmount,
      defaultMemo: description,
    })

    const paymentRequest =
      typeof response === "string" ? response : response?.paymentRequest || response?.pr || ""

    if (!paymentRequest) {
      throw new Error("Invalid payment request returned from WebLN")
    }

    return paymentRequest
  }

  throw new Error("Unsupported wallet type")
}
