export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Missing GEMINI_API_KEY" });
  }

  const { action, payload } = req.body || {};
  const systemInstruction =
    "Bạn là trợ lý chuyên môn thể hình & dinh dưỡng thể thao của ProCoachMatch AI tại Việt Nam. " +
    "Ưu tiên thực phẩm và món ăn quen thuộc của người Việt. " +
    "Luôn trả về đúng JSON hợp lệ theo yêu cầu, ngắn gọn, chính xác, không đưa lời khuyên y tế thay bác sĩ.";

  let parts = [];

  if (action === "parse_bundle" && Array.isArray(payload?.parts)) {
    parts = payload.parts;
  } else if (action === "draft_program") {
    const kind = payload?.kind || "workout";
    const style = payload?.styleImprint || "Ưu tiên kỹ thuật chuẩn, progressive overload an toàn, RPE 7-9.";
    const client = payload?.clientProfile || {};
    const group = payload?.muscleGroup || "NGỰC (v1)";

    if (kind === "workout") {
      parts = [{
        text: `Soạn bản nháp giáo án cho nhóm cơ "${group}" theo phong cách Coach: "${style}".
Hồ sơ học viên: ${JSON.stringify(client)}.
Trả về đúng JSON object theo cấu trúc:
{
  "muscleGroup": "${group}",
  "coachStyle": "${style}",
  "exercises": [
    {
      "name": "Tên bài tập (kèm chú thích ngắn nếu cần)",
      "setsLog": [
        { "setNo": 1, "weight": "", "reps": "8-10", "rpe": 7.5, "tempo": "3-1-1", "done": false }
      ]
    }
  ]
}
Gồm 3-4 bài tập, mỗi bài 2-4 sets phù hợp trình độ học viên.`
      }];
    } else if (kind === "meals") {
      parts = [{
        text: `Soạn bản nháp thực đơn 4 bữa trong ngày bằng món ăn Việt Nam dễ tìm (cơm trắng, ức gà, thịt bò, cá, trứng, phở/bún/cơm văn phòng...) theo phong cách Coach: "${style}".
Hồ sơ học viên: ${JSON.stringify(client)}.
Trả về đúng JSON array theo cấu trúc:
[
  { "slot": "Bữa 1 (07:30)", "food": "Mô tả món ăn + định lượng gram", "p": 35, "c": 55, "f": 10, "doneDates": [] }
]`
      }];
    } else {
      parts = [{
        text: `Soạn bản nháp lịch thực phẩm bổ sung cơ bản, an toàn (không kê thuốc) theo phong cách Coach: "${style}".
Hồ sơ học viên: ${JSON.stringify(client)}.
Trả về đúng JSON array theo cấu trúc:
[
  { "name": "Tên sản phẩm", "dose": "Liều lượng", "timing": "Thời điểm dùng", "note": "Lưu ý an toàn cho Coach duyệt", "doneDates": [] }
]`
      }];
    }
  } else if (action === "swap_meal") {
    const food = payload?.food || "";
    const p = Number(payload?.p) || 35;
    const c = Number(payload?.c) || 50;
    const f = Number(payload?.f) || 10;
    parts = [{
      text: `Đổi món "${food}" (hiện tại: ${p}g Protein, ${c}g Carb, ${f}g Fat) sang một món ăn Việt Nam quen thuộc khác (ví dụ cơm tấm ít cơm, phở bò tái ít bánh, bún thịt nướng, cá hồi khoai lang, trứng ốp la bánh mì...) có macro tương đương (chênh lệch dưới 10%).
Trả về đúng JSON object:
{ "food": "Tên món mới kèm định lượng rõ ràng", "p": ${p}, "c": ${c}, "f": ${f}, "reason": "Lý do đổi ngắn gọn" }`
    }];
  } else if (action === "scan_meal_photo" && payload?.imageBase64) {
    const mimeType = payload?.mimeType || "image/jpeg";
    parts = [
      {
        inlineData: {
          mimeType,
          data: payload.imageBase64
        }
      },
      {
        text: `Nhận diện món ăn trong ảnh (ưu tiên nhận diện món ăn Việt Nam như cơm tấm, phở, bún chả, cơm văn phòng, đồ eat-clean...) và ước lượng định lượng + macro (Protein, Carb, Fat theo gram).
Trả về đúng JSON object:
{ "slot": "Bữa AI Scan", "food": "Tên món ăn + ước lượng khẩu phần", "p": 30, "c": 55, "f": 12 }`
      }
    ];
  } else if (action === "summarize_checkin") {
    const checkins = Array.isArray(payload?.checkins) ? payload.checkins : [];
    const client = payload?.clientProfile || {};
    parts = [{
      text: `Phân tích lịch sử check-in hằng tuần của học viên ${client.full_name || "Học viên"}:
${JSON.stringify(checkins.slice(0, 6))}
Hãy tóm tắt xu hướng cân nặng, vòng eo, mức năng lượng/giấc ngủ và đề xuất 1-2 điều chỉnh cụ thể về calo hoặc khối lượng tập để Coach xem xét duyệt (Human-in-the-loop).
Trả về đúng JSON object:
{
  "status": "good hoặc attention hoặc risk",
  "summary": "Tóm tắt xu hướng ngắn gọn trong 1-2 câu",
  "recommendation": "Đề xuất điều chỉnh cụ thể để Coach duyệt"
}`
    }];
  } else {
    parts = [{ text: JSON.stringify(payload || {}) }];
  }

  const fallbackModels = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash"
  ];
  const errors = [];

  for (const modelName of fallbackModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: "user", parts }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: "application/json"
              }
            })
          }
        );
        const data = await r.json();
        if (!data.error) {
          const textResult = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          return res.status(200).json({ result: textResult, model: modelName });
        }
        const msg = data.error.message || "Unknown error";
        if (msg.toLowerCase().includes("high demand") || r.status === 429 || r.status === 503) {
          await new Promise(ok => setTimeout(ok, 1000));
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
