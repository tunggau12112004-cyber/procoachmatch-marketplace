export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

  const { action, payload } = req.body || {};
  const systemInstruction = "Bạn là trợ lý chuyên môn thể hình & dinh dưỡng thể thao của ProCoachMatch AI. Trả lời ngắn gọn, chính xác, không đưa lời khuyên y tế.";
  let parts = [];

  if (action === "parse_bundle" && Array.isArray(payload?.parts)) {
    parts = payload.parts;
  } else if (action === "draft_program") {
    parts = [{ text: `Dựa trên hồ sơ học viên: ${payload.habits} và mẫu giáo án của Coach: ${JSON.stringify(payload.template)}, hãy soạn nháp nhóm cơ ${payload.muscleGroup} dạng JSON array gồm các trường: name, session, set, rep, rpe, tempo, note.` }];
  } else if (action === "swap_meal") {
    parts = [{ text: `Đổi món "${payload.food}" (${payload.p}P/${payload.c}C/${payload.f}F) sang thực phẩm tương đương macro. Trả về JSON: { "food": "...", "p": 0, "c": 0, "f": 0 }.` }];
  } else {
    parts = [{ text: JSON.stringify(payload || {}) }];
  }

  const fallbackModels = ["gemini-2.5-flash", "gemini-3.8-flash", "gemini-2.5-flash-lite", "gemini-3-flash-preview"];
  const errors = [];

  for (const modelName of fallbackModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts }],
            generationConfig: { temperature: 0.15, responseMimeType: "application/json" }
          })
        });
        const data = await r.json();
        if (!data.error) {
          return res.status(200).json({ result: data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}" });
        }
        const msg = data.error.message || "Unknown error";
        if (msg.toLowerCase().includes("high demand") || r.status === 429 || r.status === 503) {
          await new Promise(ok => setTimeout(ok, 1200));
          errors.push(`${modelName}: ${msg}`);
          continue;
        }
        errors.push(`${modelName}: ${msg}`);
        break;
      } catch (e) {
        errors.push(`${modelName}: ${e.message}`);
        break;
      }
    }
  }

  return res.status(503).json({ error: errors.join(" | ") });
}
