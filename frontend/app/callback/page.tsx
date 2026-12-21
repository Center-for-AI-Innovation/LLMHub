'use client';

import { AuthCallback } from '@daveyplate/better-auth-ui';

export default function AuthCallbackPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-dvh items-center justify-center bg-background px-4 focus:outline-none"
    >
      <div role="status" className="flex flex-col items-center gap-4">
        <h1 className="text-lg font-semibold">Signing you in…</h1>
        <AuthCallback />
      </div>
    </main>
  );
}
