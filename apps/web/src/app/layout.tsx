import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AIEM — AI E-commerce Operations Assistant',
  description:
    'Platform-independent AI business operations assistant for e-commerce merchants.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
