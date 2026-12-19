import type { Metadata } from 'next';
import { I18nProvider } from '@/components/i18n-provider';
import { trMessages } from '@/lib/i18n/tr';
import './globals.css';

export const metadata: Metadata = {
  title: trMessages.meta.title,
  description: trMessages.meta.description,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" data-scroll-behavior="smooth">
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
