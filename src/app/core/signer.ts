import {now} from "@welshman/lib"
import {makeHttpAuth, makeHttpAuthHeader} from "@welshman/util"
import {SignerRequests} from "@welshman/app"
import {fromApp} from "@app/core/app"
import {user} from "@app/core/user"

export const signerRequests = fromApp($app => $app.use(SignerRequests).all.$)

export const signerHealth = fromApp($app => $app.use(SignerRequests).health.$)

const httpAuthByUrl = new Map<
  string,
  {pubkey: string; expiresAt: number; header: Promise<string>}
>()

// A NIP-98 GET token for url, reused for maxAge seconds by the same pubkey where the server allows it.
export const getHttpAuthHeader = (url: string, maxAge = 0) => {
  const {pubkey, signer} = user.get()
  const cached = httpAuthByUrl.get(url)

  if (cached?.pubkey === pubkey && cached.expiresAt > now()) {
    return cached.header
  }

  const header = makeHttpAuth(url, "GET")
    .then(template => signer.sign(template))
    .then(makeHttpAuthHeader)

  // A declined signature shouldn't be cached, or the user can't retry.
  header.catch(() => {
    if (httpAuthByUrl.get(url)?.header === header) {
      httpAuthByUrl.delete(url)
    }
  })

  httpAuthByUrl.set(url, {pubkey, expiresAt: now() + maxAge, header})

  return header
}
