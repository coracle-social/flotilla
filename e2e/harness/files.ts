import type {Locator, Page} from "@playwright/test"
import {composerAddButton} from "./ui"

// A file as the browser's own chooser takes one.
export type TestFile = {
  name: string
  mimeType: string
  buffer: Buffer
}

// Gif rather than png, since compressFileForUpload passes it through instead of re-encoding it.
export const GIF_BASE64 = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

export const GIF = Buffer.from(GIF_BASE64, "base64")

// A 1x1 webp, which the compressor passes through for the same reason.
export const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64")

// A black vp8 webm, which every Chromium build decodes where an mp4 may need proprietary codecs.
export const WEBM = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIAEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggHq7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDBXQYxMYXZmNjEuNy4xMDBEiYhAaQAAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIRgdQeQH5sjCcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgaC6gVqagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjcuMTAwc3PWY8CLY8WIRgdQeQH5sjBnyKFFo4dFTkNPREVSRIeUTGF2YzYxLjE5LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjIwMDAwMDAwMAAfQ7Z1wueBAKO9gQAAgFAFAJ0BKqAAWgAARwiFhYiFhIgCAgAGKA8IdVSa7iHVUmu4h1VJruIdVSa7iHVUmu4hvAD+/6tQgBxTu2uRu4+zgQC3iveBAfGCAaPwgQM=",
  "base64",
)

export const gifFile = (name: string): TestFile => ({name, mimeType: "image/gif", buffer: GIF})

// A photo the browser has no decoder for, which is what an iPhone's heic is on a desktop.
export const heicFile = (name: string): TestFile => ({
  name,
  mimeType: "image/heic",
  buffer: Buffer.from("ftypheic"),
})

// Every picker opens the browser's own chooser, and the input behind it is never on screen.
export const chooseFile = async (page: Page, button: Locator, file: TestFile) => {
  const chooser = page.waitForEvent("filechooser")

  await button.click()
  await (await chooser).setFiles(file)
}

// The composer's picker sits behind the + button, and in a room behind the create menu under it.
export const attachFile = async (page: Page, file: TestFile) => {
  const add = composerAddButton(page)
  const inMenu = (await add.getAttribute("aria-label")) === "Attach or create"
  const chooser = page.waitForEvent("filechooser")

  await add.click()

  if (inMenu) {
    await page.getByRole("button", {name: "Photo or File"}).click()
  }

  await (await chooser).setFiles(file)
}
