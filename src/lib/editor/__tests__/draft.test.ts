import {describe, expect, it} from "vitest"
import {hasFailedUpload, isUploading, type Attachment} from "../draft"
import {attachment} from "./fixtures"

const uploading: Attachment = {id: "1", name: "cat.png", mime: "image/png"}

const uploaded: Attachment = {...uploading, imeta: ["imeta", "url https://blossom.example/1.png"]}

const failed: Attachment = {...uploading, error: "cat.png was refused (HTTP 413)"}

describe("isUploading", () => {
  it("holds while a file in the text has no imeta tag", () => {
    expect(isUploading({entities: [attachment(0, 7, "1")], attachments: [uploading]})).toBe(true)
    expect(isUploading({entities: [attachment(0, 7, "1")], attachments: [uploaded]})).toBe(false)
    expect(isUploading({entities: [attachment(0, 7, "1")], attachments: [failed]})).toBe(false)
  })

  it("ignores a file that's no longer in the text", () => {
    expect(isUploading({entities: [], attachments: [uploading]})).toBe(false)
  })
})

describe("hasFailedUpload", () => {
  it("holds while a file in the text has an error, and not once its label is deleted", () => {
    expect(hasFailedUpload({entities: [attachment(0, 7, "1")], attachments: [failed]})).toBe(true)
    expect(hasFailedUpload({entities: [attachment(0, 7, "1")], attachments: [uploading]})).toBe(
      false,
    )
    expect(hasFailedUpload({entities: [], attachments: [failed]})).toBe(false)
  })
})
