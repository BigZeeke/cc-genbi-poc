import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CC GenBI — Contact Center Intelligence',
  description: 'Generative BI platform for global contact center analytics',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}