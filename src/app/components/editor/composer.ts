import {randomId} from "@welshman/lib"
import {createComposer, type Attachment, type ComposerOptions} from "@lib/editor"
import {pushToast} from "@app/navigation/toast"
import {
  compressFileForUpload,
  makeImetaTag,
  uploadFile,
  type UploadFileOptions,
} from "@app/tools/uploads"
import {names} from "@app/components/editor/names"

// An upload lasts as long as an attachment waiting on it, so a draft saved mid-upload picks it back up.
const uploads = new WeakMap<Attachment, Promise<Attachment>>()

const previews = new Map<string, string>()

// A local copy of an image while it uploads, for its card.
export const getPreview = (id: string) => previews.get(id)

// A failed upload keeps its file in the text with the error, for its card to show.
const upload = async (
  file: File,
  attachment: Attachment,
  options: UploadFileOptions,
): Promise<Attachment> => {
  try {
    const compressed = await compressFileForUpload(file)
    const {error, result} = await uploadFile(compressed, options)

    if (result) {
      return {...attachment, imeta: makeImetaTag(compressed, result)}
    }

    if (error) {
      return {...attachment, error}
    }
  } catch (error) {
    console.error(error)
  } finally {
    const preview = previews.get(attachment.id)

    if (preview) {
      URL.revokeObjectURL(preview)
      previews.delete(attachment.id)
    }
  }

  return {...attachment, error: "Couldn't upload this file."}
}

// The library's composer, with names from the app's plugins and files uploaded to Blossom.
export const makeComposer = ({
  draft,
  embed,
  ...options
}: UploadFileOptions & Pick<ComposerOptions, "draft" | "embed">) => {
  const track = (attachment: Attachment) => uploads.get(attachment)?.then(composer.updateAttachment)

  const addFiles = (files: File[]) => {
    for (const file of files) {
      const attachment = {id: randomId(), name: file.name, mime: file.type}

      if (file.type.startsWith("image/")) {
        previews.set(attachment.id, URL.createObjectURL(file))
      }

      uploads.set(attachment, upload(file, attachment, options))
      composer.addAttachment(attachment)
      track(attachment)
    }
  }

  const composer = createComposer({
    draft,
    names,
    embed,
    onFiles: addFiles,
    onSecret: () =>
      pushToast({
        theme: "error",
        message: "A private key was left out of what you pasted. Never share your private key.",
      }),
  })

  for (const attachment of composer.getDraft().attachments) {
    if (!attachment.imeta) {
      track(attachment)
    }
  }

  return {...composer, addFiles}
}

export type AppComposer = ReturnType<typeof makeComposer>
