import type { ReactNode } from 'react';
import './style.css';

export const metadata = { title: 'Onehaatbd Inbox' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className="bg-gray-100 max-h-[100vh]">{children}</body></html>;
}
