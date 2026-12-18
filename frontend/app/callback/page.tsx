'use client';

import { AuthCallback } from '@daveyplate/better-auth-ui';

export default function AuthCallbackPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-dvh items-center justify-center bg-background px-4 focus:outline-none"
    >
      <AuthCallback />
    </main>
  );
}
