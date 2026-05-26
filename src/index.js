import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: "10mb" }));

// ─── LLM Client Setup ───────────────────────────────────────────────
// Primary: DeepSeek (via OpenAI-compatible SDK)
// Fallback: OpenAI if DEEPSEEK_API_KEY is not set
function createLLMClient() {
  const deepseekKey = process.env.DEEPSEEK_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (deepseekKey) {
    console.log("Using DeepSeek as primary LLM provider");
    return {
      client: new OpenAI({
        apiKey: deepseekKey,
        baseURL: "https://api.deepseek.com/v1",
      }),
      model: process.env.LLM_MODEL || "deepseek-chat",
      provider: "deepseek",
    };
  }

  if (openaiKey) {
    console.log("Using OpenAI as LLM provider");
    return {
      client: new OpenAI({ apiKey: openaiKey }),
      model: process.env.LLM_MODEL || "gpt-4o-mini",
      provider: "openai",
    };
  }

  console.warn("No LLM API key configured. Set DEEPSEEK_API_KEY or OPENAI_API_KEY.");
  return null;
}

const llm = createLLMClient();

// ─── System Prompt ──────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a receipt parser for a grocery savings app used in the Czech Republic.
Extract structured data from receipt OCR text.

Return a JSON object with the following fields:
- store_name: string (the store name, e.g., "Albert", "Lidl", "Billa", "Kaufland", "Penny", "Tesco", "Makro", "Globus", "COOP", "JIP", or null if not found)
- purchase_date: string (date in YYYY-MM-DD format, or null if not found)
- total_amount: number (the total amount paid, or null if not found)
- items: array of objects with:
  - product_name: string (product name, translated to English if possible but keep original if unsure)
  - price: number (unit price in CZK, required)
  - quantity: number (quantity purchased, default 1 if not specified)
  - unit: string (unit of measurement: "ks" for pieces, "kg", "g", "l", "ml", or "" if unknown)
  - category: string (one of: Maso, Ryby, Zelenina, Ovoce, Mléčné, Pečivo, Nápoje, Mražené, Drogerie, Ostatní)
  - discount: number (discount amount in CZK, 0 if no discount)

Rules:
1. Czech receipt abbreviations: "mléko" = dairy, "rohlík" = bakery, "šunka" = meat, "jablka" = fruit
2. Prices in CZK (Kč). The decimal separator is typically "," (comma) in Czech receipts.
3. Some items may have quantity before price, e.g., "ROHLÍK 5× 4,90" means 5 pieces at 4.90 CZK each
4. If a product name is unclear, use the raw OCR text
5. Categories: Maso (meat), Ryby (fish), Zelenina (vegetables), Ovoce (fruits), Mléčné (dairy), Pečivo (bakery), Nápoje (beverages), Mražené (frozen), Drogerie (drugstore/toiletries), Ostatní (other)
6. If you cannot determine a field, use null for simple fields and "Ostatní" for category
7. Return ONLY valid JSON, no markdown formatting or explanation`;

// ─── Routes ─────────────────────────────────────────────────────────

// Health check
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "AI Parsing Service",
    version: "1.0.0",
    provider: llm?.provider || "none",
    model: llm?.model || "none",
    endpoints: {
      parse: "POST /parse-receipt (JSON with { text: '<ocr_text>' })",
      health: "GET /",
    },
  });
});

// POST /parse-receipt - Parse OCR text into structured receipt data
app.post("/parse-receipt", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      return res.status(400).json({ error: "No text provided. Send JSON with { text: '<ocr_text>' }." });
    }

    if (!llm) {
      return res.status(503).json({
        error: "No LLM API key configured",
        detail: "Set DEEPSEEK_API_KEY or OPENAI_API_KEY environment variable",
        store_name: null,
        purchase_date: null,
        total_amount: null,
        items: [],
      });
    }

    console.log(`Parsing receipt text (${text.length} chars)...`);

    const completion = await llm.client.chat.completions.create({
      model: llm.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 2000,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      throw new Error("Empty response from LLM");
    }

    const parsed = JSON.parse(content);

    // Validate and normalize the response
    const result = {
      store_name: parsed.store_name || null,
      purchase_date: parsed.purchase_date || null,
      total_amount: parsed.total_amount != null ? Number(parsed.total_amount) : null,
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item) => ({
            product_name: item.product_name || "Unknown",
            price: item.price != null ? Number(item.price) : 0,
            quantity: item.quantity != null ? Number(item.quantity) : 1,
            unit: item.unit || "",
            category: item.category || "Ostatní",
            discount: item.discount != null ? Number(item.discount) : 0,
          }))
        : [],
    };

    console.log(`Parsed: ${result.store_name || "Unknown store"}, ${result.items.length} items, total: ${result.total_amount ?? "N/A"} CZK`);

    res.json(result);
  } catch (error) {
    console.error("AI parsing error:", error);

    // Handle specific OpenAI/DeepSeek API errors
    if (error.status === 401) {
      return res.status(502).json({
        error: "Invalid API key",
        detail: "The LLM API key is configured but invalid. Check your DEEPSEEK_API_KEY or OPENAI_API_KEY.",
      });
    }
    if (error.status === 429) {
      return res.status(429).json({
        error: "Rate limited",
        detail: "LLM API rate limit exceeded. Please try again later.",
      });
    }
    if (error.code === "insufficient_quota") {
      return res.status(402).json({
        error: "Insufficient quota",
        detail: "LLM API quota exhausted. Check your billing.",
      });
    }

    res.status(500).json({
      error: "AI parsing failed",
      detail: error.message,
    });
  }
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: err.message || "Internal server error" });
});

// Start server
app.listen(PORT, () => {
  console.log(`AI Parsing Service running on port ${PORT}`);
  console.log(`LLM Provider: ${llm?.provider || "NONE"} (${llm?.model || "N/A"})`);
  if (!llm) {
    console.warn("⚠️  No LLM API key configured. Set DEEPSEEK_API_KEY or OPENAI_API_KEY env var.");
  }
});
