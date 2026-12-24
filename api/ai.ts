import { GoogleGenAI, Type } from "@google/genai";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

type ApiRequest = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
};
type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

let limiter: Ratelimit | null = null;

const getRateLimiter = (): Ratelimit => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("RATE_LIMIT_NOT_CONFIGURED");
  if (!limiter) {
    limiter = new Ratelimit({
      redis: new Redis({ url, token }),
      limiter: Ratelimit.slidingWindow(20, "1 h"),
      analytics: false,
      prefix: "ramadan-companion:ai",
    });
  }
  return limiter;
};

const getClientIp = (req: ApiRequest): string => {
  const forwarded = req.headers?.["x-forwarded-for"];
  const realIp = req.headers?.["x-real-ip"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const fallback = Array.isArray(realIp) ? realIp[0] : realIp;
  // Vercel supplies x-forwarded-for. Never use request-body data as an identity.
  return (value || fallback || "unknown").split(",")[0].trim().slice(0, 80) || "unknown";
};

const ai = () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("المساعد الذكي غير مهيأ على الخادم.");
  return new GoogleGenAI({ apiKey: key });
};

const parseBody = (body: unknown): { action: string; input: Record<string, unknown> } => {
  const value = typeof body === "string" ? JSON.parse(body) : body;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("طلب غير صالح.");
  const action = (value as any).action;
  const input = (value as any).input;
  if (typeof action !== "string" || !input || typeof input !== "object" || Array.isArray(input)) {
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
      ? `قدّم تأملًا عامًا قصيرًا باللغة ${lang} حول المعنى العام للعبارة القرآنية المقدمة. لا تكرر نص الآية ولا تنشئ اقتباسات أو أحاديث أو مراجع أو أحكامًا شرعية. وضّح أن التأمل ليس تفسيرًا معتمدًا: ${ayahText} (سورة ${surahName}، الآية ${ayahNumber}).`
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
    const parsed: unknown = JSON.parse(response.text || "null");
    if (
      !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      typeof (parsed as any).arabicText !== "string" || !(parsed as any).arabicText.trim() ||
      typeof (parsed as any).englishText !== "string" || !(parsed as any).englishText.trim() ||
      typeof (parsed as any).poeticNote !== "string" || !(parsed as any).poeticNote.trim()
    ) {
      throw new Error("لم تُرجع خدمة التهنئة نصًا مكتملًا.");
    }
    return parsed;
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
    const parsed: unknown = JSON.parse(response.text || "null");
    if (
      !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      typeof (parsed as any).name !== "string" || !(parsed as any).name.trim() ||
      typeof (parsed as any).description !== "string" || !(parsed as any).description.trim() ||
      !Array.isArray((parsed as any).ingredients) || (parsed as any).ingredients.length === 0 ||
      !(parsed as any).ingredients.every((item: unknown) => typeof item === "string" && item.trim()) ||
      !Array.isArray((parsed as any).instructions) || (parsed as any).instructions.length === 0 ||
      !(parsed as any).instructions.every((item: unknown) => typeof item === "string" && item.trim()) ||
      typeof (parsed as any).nutritionTips !== "string" || !(parsed as any).nutritionTips.trim()
    ) {
      throw new Error("لم تُرجع خدمة الوصفات بيانات مكتملة.");
    }
    return parsed;
  }

  throw new Error("العملية المطلوبة غير مدعومة.");
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  const rawOrigin = req.headers?.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  const configuredOrigins = (process.env.APP_ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const developmentOrigins = process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:3000", "http://127.0.0.1:3000"];
  const allowedOrigins = new Set([
    ...developmentOrigins,
    "https://localhost",
    "capacitor://localhost",
    ...configuredOrigins,
  ]);

  // The browser and Capacitor clients always send Origin on these JSON POSTs.
  // Reject origin-less calls as well as unknown origins to reduce direct API abuse.
  if (!origin || !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: "مصدر الطلب غير مسموح." });
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).json({});
  if (req.method !== "POST") return res.status(405).json({ error: "الطريقة غير مسموحة." });

  const rawLength = req.headers?.["content-length"];
  const contentLength = Number(Array.isArray(rawLength) ? rawLength[0] : rawLength);
  if (Number.isFinite(contentLength) && contentLength > 16000) {
    return res.status(413).json({ error: "حجم الطلب أكبر من المسموح." });
  }

  // Fail closed: do not call the paid AI provider unless shared rate limiting is configured.
  try {
    const rateLimit = getRateLimiter();
    const result = await rateLimit.limit(getClientIp(req));
    if (!result.success) {
      const retryAfter = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "تم تجاوز الحد المسموح للطلبات. حاول لاحقًا." });
    }
  } catch (error) {
    if (error instanceof Error && error.message === "RATE_LIMIT_NOT_CONFIGURED") {
      return res.status(503).json({ error: "خدمة المساعد متوقفة مؤقتًا حتى تكتمل إعدادات الحماية." });
    }
    // Redis failures also fail closed so an outage cannot silently remove abuse protection.
    return res.status(503).json({ error: "تعذر التحقق من حد الاستخدام حاليًا. حاول لاحقًا." });
  }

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
