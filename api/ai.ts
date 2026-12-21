import { GoogleGenAI, Type } from "@google/genai";

type ApiRequest = {
  method?: string;
  body?: unknown;
};
type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const ai = () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("المساعد الذكي غير مهيأ على الخادم.");
  return new GoogleGenAI({ apiKey: key });
};

const parseBody = (body: unknown): { action: string; input: Record<string, unknown> } => {
  const value = typeof body === "string" ? JSON.parse(body) : body;
  if (!value || typeof value !== "object") throw new Error("طلب غير صالح.");
  const action = (value as any).action;
  const input = (value as any).input;
  if (typeof action !== "string" || !input || typeof input !== "object") {
    throw new Error("بيانات الطلب غير مكتملة.");
  }
  if (JSON.stringify(input).length > 12000) throw new Error("حجم الطلب أكبر من المسموح.");
  return { action, input };
};

const text = (value: unknown, field: string, max = 2000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`قيمة ${field} غير صالحة.`);
  }
  return value.trim();
};

const jsonConfig = (properties: Record<string, unknown>, required: string[]) => ({
  responseMimeType: "application/json",
  responseSchema: { type: Type.OBJECT, properties, required },
});

async function execute(action: string, input: Record<string, unknown>): Promise<unknown> {
  const client = ai();

  if (action === "explainAyah") {
    const ayahText = text(input.ayahText, "ayahText", 3000);
    const surahName = text(input.surahName, "surahName", 100);
    const ayahNumber = Number(input.ayahNumber);
    if (!Number.isInteger(ayahNumber) || ayahNumber < 1 || ayahNumber > 286) {
      throw new Error("رقم الآية غير صالح.");
    }
    const lang = input.lang === "en" ? "English" : "Arabic";
    const prompt = input.reflectionOnly === true
      ? `قدّم تأملًا عامًا قصيرًا باللغة العربية حول المعنى العام للعبارة القرآنية المقدمة. لا تكرر نص الآية ولا تنشئ اقتباسات أو أحاديث أو مراجع أو أحكامًا شرعية. وضّح أن التأمل ليس تفسيرًا معتمدًا: ${ayahText} (سورة ${surahName}، الآية ${ayahNumber}).`
      : `قدّم شرحًا عامًا موجزًا باللغة ${lang} للآية المقدمة، دون اختلاق نصوص أو أحاديث أو مراجع. وضّح أن الإجابة مساعدة عامة وليست تفسيرًا معتمدًا أو فتوى، ووجّه إلى كتب التفسير الموثوقة: ${ayahText} (سورة ${surahName}، الآية ${ayahNumber}).`;
    const response = await client.models.generateContent({ model: "gemini-3-flash-preview", contents: prompt });
    return response.text || "";
  }

  if (action === "generateGreeting") {
    const name = text(input.name, "name", 80);
    const relation = text(input.relation, "relation", 80);
    const response = await client.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `اكتب تهنئة رمضانية ودودة ومخصصة إلى ${name}، وصف العلاقة: ${relation}. أخرج JSON يحتوي arabicText وenglishText وpoeticNote.`,
      config: jsonConfig({
        arabicText: { type: Type.STRING },
        englishText: { type: Type.STRING },
        poeticNote: { type: Type.STRING },
      }, ["arabicText", "englishText", "poeticNote"]),
    });
    return JSON.parse(response.text || "{}");
  }

  if (action === "generateGreetingImage") {
    const prompt = text(input.prompt, "prompt", 1000);
    const style = text(input.style ?? "Ethereal", "style", 80);
    const ratio = text(input.aspectRatio ?? "1:1", "aspectRatio", 10);
    if (!["1:1", "3:4", "4:3", "9:16", "16:9"].includes(ratio)) throw new Error("نسبة أبعاد الصورة غير مدعومة.");
    const response = await client.models.generateContent({
      model: "gemini-2.5-flash-image",
      contents: { parts: [{ text: `Create a Ramadan-themed illustration. Style: ${style}. ${prompt}. Crescent moon, lanterns, elegant geometric patterns, peaceful night sky. No text.` }] },
      config: { imageConfig: { aspectRatio: ratio as any } },
    });
    const part = response.candidates?.[0]?.content?.parts.find((item) => item.inlineData);
    return part?.inlineData ? `data:image/png;base64,${part.inlineData.data}` : "";
  }

  if (action === "getRecipeSuggestion") {
    const mealType = input.mealType;
    if (mealType !== "Iftar" && mealType !== "Suhoor") throw new Error("نوع الوجبة غير صالح.");
    const lang = input.lang === "ar" ? "Arabic" : "English";
    const response = await client.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Suggest a practical, balanced ${mealType} recipe for Ramadan in ${lang}. Return JSON only.`,
      config: jsonConfig({
        name: { type: Type.STRING },
        description: { type: Type.STRING },
        ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
        instructions: { type: Type.ARRAY, items: { type: Type.STRING } },
        nutritionTips: { type: Type.STRING },
      }, ["name", "description", "ingredients", "instructions", "nutritionTips"]),
    });
    return JSON.parse(response.text || "{}");
  }

  throw new Error("العملية المطلوبة غير مدعومة.");
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") return res.status(405).json({ error: "الطريقة غير مسموحة." });

  try {
    const { action, input } = parseBody(req.body);
    const result = await execute(action, input);
    return res.status(200).json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "حدث خطأ غير متوقع.";
    const status = /غير صالح|غير مكتملة|أكبر من المسموح|غير مدعومة/.test(message) ? 400 : 500;
    return res.status(status).json({ error: status === 500 ? "تعذر تنفيذ الطلب حاليًا." : message });
  }
}
