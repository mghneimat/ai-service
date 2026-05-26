# AI Parsing Service

Structured receipt data extraction from OCR text using DeepSeek (or OpenAI) LLM.

Part of the [GroceryApp](https://github.com/your-username/grocery-app) ecosystem.

## API

### `POST /parse-receipt` — Parse OCR text into structured data

**Request:**
```json
{
  "text": "Albert\nROHLÍK 5× 4,90\nMLÉKO 1× 25,90\nCELKEM 156,80 Kč"
}
```

**Response:**
```json
{
  "store_name": "Albert",
  "purchase_date": null,
  "total_amount": 156.80,
  "items": [
    {
      "product_name": "ROHLÍK",
      "price": 4.90,
      "quantity": 5,
      "unit": "ks",
      "category": "Pečivo",
      "discount": 0
    },
    {
      "product_name": "MLÉKO",
      "price": 25.90,
      "quantity": 1,
      "unit": "ks",
      "category": "Mléčné",
      "discount": 0
    }
  ]
}
```

### `GET /` — Health check

```json
{
  "status": "ok",
  "service": "AI Parsing Service",
  "provider": "deepseek",
  "model": "deepseek-chat"
}
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DEEPSEEK_API_KEY` | Yes (recommended) | DeepSeek API key (primary LLM) |
| `OPENAI_API_KEY` | Yes (fallback) | OpenAI API key (used if DeepSeek not set) |
| `LLM_MODEL` | No | Model name (default: `deepseek-chat` or `gpt-4o-mini`) |

## Deployment

Designed for [Railway](https://railway.app).

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new)

After deployment, set `DEEPSEEK_API_KEY` in Railway dashboard → Variables.

## Integration with GroceryApp

Update [`config.ts`](src/constants/config.ts) in the grocery app:

```ts
export const AI_API_URL = 'https://ai-service.up.railway.app';
```
