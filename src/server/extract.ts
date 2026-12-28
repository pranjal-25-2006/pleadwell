import mammoth from 'mammoth'
import { extractText, getDocumentProxy } from 'unpdf'
import { HttpError } from './util.ts'

export async function extract(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    if (/\.docx$/i.test(file.name)) return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value
    const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: false })
    return text.join('\n\n')
  } catch {
    throw new HttpError(422, 'That file could not be read. It may be damaged or password-protected.')
  }
}
