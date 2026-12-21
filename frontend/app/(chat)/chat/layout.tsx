import type { Metadata } from 'next';

// The page is a client component, so its title is set here.
// /chat/[id] replaces it with the chat's own title once that loads.
export const metadata: Metadata = { title: 'Chat' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
