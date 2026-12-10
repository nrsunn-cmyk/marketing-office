import { NANO_BANANA_MODEL_CONFIGS, type NanoBananaModelType } from "./nanoBananaModels";

export interface ImageModelOption {
  value: string;
  label: string;
  /** Gemini API 모델 ID */
  model: string;
  size: "1K" | "2K" | "4K";
  temperature: number;
}

// 이 프로그램은 화면에 보일 등급과 이름·순서만 정한다.
const OPTIONS: { value: NanoBananaModelType; label: string }[] = [
  { value: "nanobanana-2-2k", label: "Nano Banana 2 · 2K (기본 추천)" },
  { value: "nanobanana", label: "Nano Banana · 1K (경량)" },
];

export const IMAGE_MODELS: ImageModelOption[] = OPTIONS.map(({ value, label }) => {
  const c = NANO_BANANA_MODEL_CONFIGS[value];
  return { value, label, model: c.modelName, size: c.imageSize, temperature: c.temperature };
});

export const DEFAULT_IMAGE_MODEL = IMAGE_MODELS[0].value;

export function findImageModel(value: string): ImageModelOption | undefined {
  return IMAGE_MODELS.find((m) => m.value === value);
}
