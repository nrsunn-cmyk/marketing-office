import 'server-only'
import sharp from 'sharp'
import { createClient } from '@/features/autokit/shared/supabase'

/** AI 이미지를 본인 폴더에 올리고 공개 주소를 돌려준다. 저장소는 JPG·PNG 만 받으므로 다른 형식은 JPG로 바꾼다. */
export async function uploadBase64Image(userId: string, base64: string, mimeType = 'image/png'): Promise<string> {
  let body: Buffer = Buffer.from(base64.replace(/\s+/g, ''), 'base64')
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
    body = await sharp(body).jpeg({ quality: 90 }).toBuffer()
    mimeType = 'image/jpeg'
  }
  // 하위 폴더에 둔다(쓰레드의 30일 이미지 정리가 건드리지 않게)
  const path = `${userId}/tistory/${crypto.randomUUID()}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
  const bucket = (await createClient()).storage.from('autokit-post-images')
  const { error } = await bucket.upload(path, body, { contentType: mimeType })
  if (error) throw new Error(`이미지 저장(Storage) 실패: ${error.message}`)
  return bucket.getPublicUrl(path).data.publicUrl
}

export async function uploadDataUriImage(userId: string, dataUri: string): Promise<string> {
  const match = dataUri.match(/^data:([^;]+);base64,([\s\S]+)$/)
  if (!match) throw new Error('이미지 데이터 형식이 올바르지 않습니다.')
  return uploadBase64Image(userId, match[2], match[1])
}
