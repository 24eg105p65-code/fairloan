import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is missing in .env.local' },
        { status: 500 }
      );
    }

    const { imageBase64, mimeType } = await req.json();
    if (!imageBase64 || !mimeType) {
      return NextResponse.json(
        { error: 'Image data is required' },
        { status: 400 }
      );
    }

    const prompt = `You are a strict Indian UPI payment receipt OCR parser.
Extract the following fields from this UPI payment screenshot (PhonePe, GPay, Paytm, BHIM, etc.):
- amount: numeric value paid (number only, no currency symbol)
- utr_number: exact 12-digit UTR / UPI Transaction ID / Ref No (string of 12 digits, or null if not found)
- status: "SUCCESS", "PENDING", or "FAILED"

Return ONLY valid JSON with keys: amount, utr_number, status. No markdown, no extra text.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: 'application/json',
          },
        }),
      }
    );

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.error?.message || 'Gemini API request failed');
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);

    return NextResponse.json({
      amount: parsed.amount ?? '',
      utr_number: parsed.utr_number ? String(parsed.utr_number).replace(/\D/g, '').slice(0, 12) : '',
      status: parsed.status ?? 'UNKNOWN',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'OCR failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}