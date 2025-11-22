import './globals.css';
import type { Metadata } from 'next';

const APP_TITLE = 'Telegram Greeting Agent';
const APP_DESCRIPTION =
  'Manage Telegram accounts and automatically send greeting messages after a delay.';

export const metadata: Metadata = {
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  openGraph: {
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    url: 'https://agentic-da27d51c.vercel.app',
    siteName: APP_TITLE,
    locale: 'en_US',
    type: 'website'
  },
  twitter: {
    card: 'summary',
    title: APP_TITLE,
    description: APP_DESCRIPTION
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-950 antialiased">{children}</body>
    </html>
  );
}
