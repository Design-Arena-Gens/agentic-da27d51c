import { NextResponse } from 'next/server';

const TELEGRAM_API_BASE = 'https://api.telegram.org';

type TelegramSendPayload = {
  botToken?: string;
  chatId?: string;
  text?: string;
  parseMode?: string;
};

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as TelegramSendPayload;
    const botToken = payload.botToken?.trim();
    const chatId = payload.chatId?.trim();
    const text = payload.text?.trim();
    const parseMode = payload.parseMode?.trim();

    if (!botToken) {
      return NextResponse.json({ ok: false, error: 'Missing bot token' }, { status: 400 });
    }

    if (!chatId) {
      return NextResponse.json({ ok: false, error: 'Missing chat id' }, { status: 400 });
    }

    if (!text) {
      return NextResponse.json({ ok: false, error: 'Missing message text' }, { status: 400 });
    }

    const response = await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        ...(parseMode ? { parse_mode: parseMode } : {})
      })
    });

    const data = await response.json();

    if (!response.ok || !data?.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: data?.description ?? `Telegram API responded with ${response.status}`,
          detail: data
        },
        { status: response.status || 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      result: data.result,
      messageId: data.result?.message_id,
      chat: data.result?.chat
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
