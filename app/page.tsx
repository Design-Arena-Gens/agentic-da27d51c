'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';

type AccountStatus = 'idle' | 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled';

type TelegramAccount = {
  id: string;
  label: string;
  chatId: string;
  greeting: string;
  delayMinutes: number;
  status: AccountStatus;
  scheduledFor?: number;
  lastSentAt?: number;
  lastError?: string;
};

type HistoryEntry = {
  id: string;
  accountId: string;
  accountLabel: string;
  message: string;
  occurredAt: number;
  result: 'sent' | 'failed';
  detail?: string;
};

type StoredAccount = Pick<TelegramAccount, 'id' | 'label' | 'chatId' | 'greeting' | 'delayMinutes'>;
type StoredState = {
  botToken?: string;
  accounts?: StoredAccount[];
  history?: HistoryEntry[];
};

type TimerEntry = {
  timeoutId: ReturnType<typeof setTimeout>;
  scheduledFor: number;
};

const STORAGE_KEY = 'telegram-greeting-agent@1';
const HISTORY_MAX = 100;
const DEFAULT_DELAY_MINUTES = 10;

const statusClassMap: Record<AccountStatus, string> = {
  idle: 'status-idle',
  scheduled: 'status-scheduled',
  sending: 'status-sending',
  sent: 'status-sent',
  failed: 'status-failed',
  cancelled: 'status-cancelled'
};

function createId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return Math.random().toString(36).slice(2, 10);
}

function formatTimestamp(timestamp?: number) {
  if (!timestamp) {
    return 'Never';
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: 'short'
  }).format(new Date(timestamp));
}

function formatCountdown(target?: number) {
  if (!target) {
    return '--:--';
  }

  const diff = Math.max(0, target - Date.now());
  const totalSeconds = Math.floor(diff / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function sanitizeDelay(value: number) {
  if (Number.isNaN(value) || value <= 0) {
    return DEFAULT_DELAY_MINUTES;
  }

  return Math.min(1440, Math.round(value));
}

export default function HomePage() {
  const [hydrated, setHydrated] = useState(false);
  const [botToken, setBotToken] = useState('');
  const [accounts, setAccounts] = useState<TelegramAccount[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [labelInput, setLabelInput] = useState('');
  const [chatIdInput, setChatIdInput] = useState('');
  const [greetingInput, setGreetingInput] = useState('Hello and welcome!');
  const [delayInput, setDelayInput] = useState(DEFAULT_DELAY_MINUTES);
  const [showToken, setShowToken] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const accountRef = useRef<TelegramAccount[]>([]);
  const botTokenRef = useRef('');
  const timersRef = useRef<Map<string, TimerEntry>>(new Map());

  useEffect(() => {
    accountRef.current = accounts;
  }, [accounts]);

  useEffect(() => {
    botTokenRef.current = botToken;
  }, [botToken]);

  useEffect(() => {
    const intervalId = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(intervalId);
  }, []);

  useEffect(() => {
    const cleanupTimers = timersRef.current;
    return () => {
      cleanupTimers.forEach((entry) => clearTimeout(entry.timeoutId));
      cleanupTimers.clear();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setHydrated(true);
        return;
      }

      const stored = JSON.parse(raw) as StoredState;
      const storedAccounts = (stored.accounts ?? []).map<TelegramAccount>((account) => ({
        ...account,
        status: 'idle',
        scheduledFor: undefined,
        lastSentAt: undefined,
        lastError: undefined
      }));

      setBotToken(stored.botToken ?? '');
      setAccounts(storedAccounts);
      setHistory(stored.history ?? []);
    } catch (_error) {
      // ignore invalid persisted state
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') {
      return;
    }

    const payload: StoredState = {
      botToken,
      accounts: accounts.map<StoredAccount>(({ id, label, chatId, greeting, delayMinutes }) => ({
        id,
        label,
        chatId,
        greeting,
        delayMinutes
      })),
      history: history.slice(0, HISTORY_MAX)
    };

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [hydrated, botToken, accounts, history]);

  const canSchedule = useMemo(() => botToken.trim().length > 0, [botToken]);

  const upsertAccount = useCallback(() => {
    const label = labelInput.trim();
    const chatId = chatIdInput.trim();
    const greeting = greetingInput.trim();
    const delayMinutes = sanitizeDelay(delayInput);

    if (!label || !chatId || !greeting) {
      return;
    }

    setAccounts((prev) => [
      {
        id: createId(),
        label,
        chatId,
        greeting,
        delayMinutes,
        status: 'idle'
      },
      ...prev
    ]);

    setLabelInput('');
    setChatIdInput('');
    setGreetingInput('Hello and welcome!');
    setDelayInput(DEFAULT_DELAY_MINUTES);
  }, [labelInput, chatIdInput, greetingInput, delayInput]);

  const removeAccount = useCallback((accountId: string) => {
    const entry = timersRef.current.get(accountId);
    if (entry) {
      clearTimeout(entry.timeoutId);
      timersRef.current.delete(accountId);
    }

    setAccounts((prev) => prev.filter((account) => account.id !== accountId));
  }, []);

  const cancelSchedule = useCallback((accountId: string) => {
    const entry = timersRef.current.get(accountId);
    if (entry) {
      clearTimeout(entry.timeoutId);
      timersRef.current.delete(accountId);
    }

    setAccounts((prev) =>
      prev.map((account) =>
        account.id === accountId
          ? {
              ...account,
              status: 'cancelled',
              scheduledFor: undefined
            }
          : account
      )
    );
  }, []);

  const appendHistory = useCallback((record: HistoryEntry) => {
    setHistory((prev) => [record, ...prev].slice(0, HISTORY_MAX));
  }, []);

  const sendGreeting = useCallback(
    async (accountId: string, immediate = false) => {
      const account = accountRef.current.find((item) => item.id === accountId);
      const token = botTokenRef.current.trim();

      if (!account) {
        return;
      }

      if (!token) {
        setAccounts((prev) =>
          prev.map((item) =>
            item.id === accountId
              ? {
                  ...item,
                  status: 'failed',
                  scheduledFor: undefined,
                  lastError: 'Missing bot token'
                }
              : item
          )
        );

        appendHistory({
          id: createId(),
          accountId,
          accountLabel: account.label,
          message: account.greeting,
          occurredAt: Date.now(),
          result: 'failed',
          detail: 'Missing bot token'
        });
        return;
      }

      timersRef.current.delete(accountId);

      setAccounts((prev) =>
        prev.map((item) =>
          item.id === accountId
            ? {
                ...item,
                status: 'sending',
                scheduledFor: undefined,
                lastError: undefined
              }
            : item
        )
      );

      try {
        const response = await fetch('/api/telegram/send', {
          method: 'POST',
          headers: {
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            botToken: token,
            chatId: account.chatId,
            text: account.greeting
          })
        });

        const data = await response.json();

        if (!response.ok || !data?.ok) {
          const detailMessage =
            data?.error || data?.detail?.description || `Telegram API error (${response.status})`;
          throw new Error(detailMessage);
        }

        setAccounts((prev) =>
          prev.map((item) =>
            item.id === accountId
              ? {
                  ...item,
                  status: 'sent',
                  lastSentAt: Date.now(),
                  lastError: undefined
                }
              : item
          )
        );

        appendHistory({
          id: createId(),
          accountId,
          accountLabel: account.label,
          message: account.greeting,
          occurredAt: Date.now(),
          result: 'sent'
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        setAccounts((prev) =>
          prev.map((item) =>
            item.id === accountId
              ? {
                  ...item,
                  status: 'failed',
                  lastError: errorMessage,
                  scheduledFor: undefined
                }
              : item
          )
        );

        appendHistory({
          id: createId(),
          accountId,
          accountLabel: account.label,
          message: account.greeting,
          occurredAt: Date.now(),
          result: 'failed',
          detail: errorMessage
        });
      } finally {
        if (!immediate) {
          setAccounts((prev) =>
            prev.map((item) =>
              item.id === accountId && item.status === 'sent'
                ? {
                    ...item,
                    status: 'idle'
                  }
                : item
            )
          );
        }
      }
    },
    [appendHistory]
  );

  const scheduleAccount = useCallback(
    (accountId: string) => {
      const account = accountRef.current.find((item) => item.id === accountId);
      const token = botTokenRef.current.trim();

      if (!account || !token) {
        return;
      }

      if (timersRef.current.has(accountId)) {
        clearTimeout(timersRef.current.get(accountId)!.timeoutId);
      }

      const scheduledFor = Date.now() + account.delayMinutes * 60_000;
      const timeoutId = setTimeout(() => {
        sendGreeting(accountId);
      }, Math.max(0, scheduledFor - Date.now()));

      timersRef.current.set(accountId, { timeoutId, scheduledFor });

      setAccounts((prev) =>
        prev.map((item) =>
          item.id === accountId
            ? {
                ...item,
                status: 'scheduled',
                scheduledFor,
                lastError: undefined
              }
            : item
        )
      );
    },
    [sendGreeting]
  );

  const scheduleAll = useCallback(() => {
    if (!canSchedule) {
      return;
    }

    accountRef.current.forEach((account) => {
      if (account.status === 'scheduled' || account.status === 'sending') {
        return;
      }

      scheduleAccount(account.id);
    });
  }, [canSchedule, scheduleAccount]);

  const sendNow = useCallback(
    (accountId: string) => {
      cancelSchedule(accountId);
      void sendGreeting(accountId, true);
    },
    [cancelSchedule, sendGreeting]
  );

  const activeSchedules = useMemo(
    () => accounts.filter((account) => account.status === 'scheduled').length,
    [accounts]
  );

  const successfulSends = useMemo(
    () => accounts.filter((account) => account.status === 'sent').length,
    [accounts]
  );

  const latestHistory = history.slice(0, 10);

  return (
    <main className="app-container">
      <header className="app-header">
        <h1 className="app-title">Telegram Greeting Agent</h1>
        <p className="app-subtitle">
          Configure Telegram chat recipients, automatically schedule delayed greetings, and audit a
          complete delivery trail. Messages fire ten minutes after scheduling unless you trigger an
          immediate send.
        </p>
      </header>

      <section className="panel">
        <div>
          <h2>Telegram Bot Token</h2>
          <p className="panel-subtitle">
            Stored securely in your browser only. Required for authenticating Telegram Bot API
            calls.
          </p>
        </div>
        <div className="input-row">
          <input
            value={botToken}
            onChange={(event) => setBotToken(event.target.value)}
            placeholder="1234567890:ABCDEF..."
            type={showToken ? 'text' : 'password'}
          />
          <div className="token-actions">
            <button
              type="button"
              onClick={() => setShowToken((prev) => !prev)}
              className="btn btn-outline token-visibility"
            >
              {showToken ? 'Hide' : 'Show'}
            </button>
            <button
              type="button"
              onClick={scheduleAll}
              disabled={!canSchedule || accounts.length === 0}
              className="btn btn-primary"
            >
              Schedule All
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div>
          <h2>Add Telegram Destination</h2>
          <p className="panel-subtitle">
            Supply the chat identifier, customise the greeting copy, and define the delay in
            minutes.
          </p>
        </div>

        <div className="panel-grid two-col">
          <label className="labeled-input">
            <span>Account Label</span>
            <input
              value={labelInput}
              onChange={(event) => setLabelInput(event.target.value)}
              placeholder="VIP Client"
            />
          </label>

          <label className="labeled-input">
            <span>Chat ID / Username</span>
            <input
              value={chatIdInput}
              onChange={(event) => setChatIdInput(event.target.value)}
              placeholder="@username or numeric chat id"
            />
          </label>

          <label className="labeled-input" style={{ gridColumn: '1 / -1' }}>
            <span>Greeting Message</span>
            <textarea
              value={greetingInput}
              onChange={(event) => setGreetingInput(event.target.value)}
              rows={3}
            />
          </label>

          <label className="labeled-input">
            <span>Delay (minutes)</span>
            <input
              value={delayInput}
              min={1}
              max={1440}
              onChange={(event) => setDelayInput(Number(event.target.value))}
              type="number"
            />
          </label>
        </div>

        <div>
          <button type="button" onClick={upsertAccount} className="btn btn-success">
            Add Account
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="account-header">
          <div>
            <h2>Accounts</h2>
            <p className="panel-subtitle metrics">
              {accounts.length} configured · {activeSchedules} scheduled · {successfulSends} sent
              recently
            </p>
          </div>
        </div>

        {accounts.length === 0 ? (
          <div className="accounts-empty">
            No accounts added yet. Complete the form above and press “Add Account”.
          </div>
        ) : (
          <div className="account-list">
            {accounts.map((account) => (
              <article key={account.id} className="account-card">
                <div className="account-header">
                  <div>
                    <h3 className="account-title">{account.label}</h3>
                    <p className="account-subtitle">{account.chatId}</p>
                  </div>
                  <div className="status-row">
                    <span className={clsx('status-pill', statusClassMap[account.status])}>
                      {account.status.toUpperCase()}
                    </span>
                    {account.scheduledFor && (
                      <span className="countdown-tag">
                        Dispatch in {formatCountdown(account.scheduledFor)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="account-message">{account.greeting}</p>

                <div className="account-meta">
                  <span>Delay: {account.delayMinutes}m</span>
                  <span>Last sent: {formatTimestamp(account.lastSentAt)}</span>
                  {account.lastError ? <span className="error-text">Error: {account.lastError}</span> : null}
                </div>

                <div className="button-row">
                  <button
                    type="button"
                    onClick={() => scheduleAccount(account.id)}
                    disabled={!canSchedule}
                    className="btn btn-primary"
                  >
                    Schedule
                  </button>
                  <button
                    type="button"
                    onClick={() => sendNow(account.id)}
                    disabled={!canSchedule}
                    className="btn btn-success"
                  >
                    Send Now
                  </button>
                  <button type="button" onClick={() => cancelSchedule(account.id)} className="btn btn-outline">
                    Cancel
                  </button>
                  <button type="button" onClick={() => removeAccount(account.id)} className="btn btn-danger">
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel" style={{ marginBottom: '2rem' }}>
        <div className="account-header">
          <div>
            <h2>Delivery History</h2>
            <p className="panel-subtitle">Latest delivery attempts across all accounts.</p>
          </div>
          <div className="panel-subtitle">
            {new Intl.DateTimeFormat(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            }).format(nowTick)}
          </div>
        </div>

        {latestHistory.length === 0 ? (
          <div className="accounts-empty">Delivery history will appear once messages are sent.</div>
        ) : (
          <div className="history-list">
            {latestHistory.map((entry) => (
              <div key={entry.id} className="history-item">
                <div className="history-header">
                  <span className="history-title">{entry.accountLabel}</span>
                  <span
                    className={clsx('badge', entry.result === 'sent' ? 'badge-success' : 'badge-failed')}
                  >
                    {entry.result.toUpperCase()}
                  </span>
                </div>
                <div className="history-meta">
                  {formatTimestamp(entry.occurredAt)} · {entry.message}
                </div>
                {entry.detail ? <div className="history-detail">Detail: {entry.detail}</div> : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
