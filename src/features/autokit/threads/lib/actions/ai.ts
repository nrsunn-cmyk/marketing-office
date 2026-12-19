"use server";

import { createClient } from "@/features/autokit/shared/supabase";
import {
  generatePostContent,
  generatePostImage,
  type GeneratePostInput,
  type NanoBananaModelType,
} from "@/features/autokit/threads/lib/ai/generator";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { registerThreadsImage } from "@/features/autokit/threads/lib/managedImages";

export interface GenerateContentState {
  content?: string;
  error?: string;
}

export interface GenerateImageState {
  imageUrl?: string;
  error?: string;
}

export async function generateContentAction(
  input: GeneratePostInput & { apiKey?: string },
): Promise<GenerateContentState> {
  const user = await requireProgramAccess();

  if (!input.topic.trim()) {
    return { error: "주제를 입력해주세요." };
  }

  try {
    const supabase = await createClient();
    const apiKey = input.apiKey?.trim() || (await getUserApiKey(user.id, "openai"));
    if (!apiKey) {
      return { error: "OpenAI API 키가 없습니다. 설정 페이지에서 관리자 공용 키를 등록해주세요." };
    }

    const result = await generatePostContent(input, apiKey);
    return { content: result.content };
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI 생성에 실패했습니다.";
    return { error: message };
  }
}

export async function generateImageAction(input: {
  prompt: string;
  apiKey?: string;
  model?: NanoBananaModelType;
}): Promise<GenerateImageState> {
  const user = await requireProgramAccess();

  if (!input.prompt.trim()) {
    return { error: "이미지 프롬프트를 입력해주세요." };
  }

  try {
    const supabase = await createClient();
    const apiKey = input.apiKey?.trim() || (await getUserApiKey(user.id, "gemini"));
    if (!apiKey) {
      return { error: "Gemini API 키가 없습니다. 설정 페이지에서 관리자 공용 키를 등록해주세요." };
    }

    const result = await generatePostImage({ prompt: input.prompt, model: input.model }, apiKey);
    if (result.mimeType !== "image/jpeg" && result.mimeType !== "image/png") {
      return { error: "Threads에는 JPG·PNG 이미지만 올릴 수 있습니다." };
    }
    const path = await registerThreadsImage(supabase, user.id, result.mimeType === "image/jpeg" ? "jpg" : "png");

    const { error: uploadError } = await supabase.storage
      .from("autokit-post-images")
      .upload(path, Buffer.from(result.base64, "base64"), {
        contentType: result.mimeType,
        upsert: false,
      });
    if (uploadError) {
      throw new Error(uploadError.message);
    }

    const { data } = supabase.storage.from("autokit-post-images").getPublicUrl(path);


    return { imageUrl: data.publicUrl };
  } catch (err) {
    const message = err instanceof Error ? err.message : "이미지 생성에 실패했습니다.";
    return { error: message };
  }
}
