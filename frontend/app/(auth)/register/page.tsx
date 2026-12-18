import { AuthView } from '@daveyplate/better-auth-ui';
import { isCilogonEnabled } from '@/lib/auth/config';
import { sanitizeRedirectPath } from '@/lib/auth/paths';
import { redirect } from 'next/navigation';

export default async function RegisterPage({
  searchParams,
}: {
  searchParams?: Promise<{ redirectTo?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const redirectTo = sanitizeRedirectPath(params?.redirectTo);
  const cilogonEnabled = isCilogonEnabled();

  if (cilogonEnabled) {
    redirect(`/api/auth/cilogon?redirectTo=${encodeURIComponent(redirectTo)}`);
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-dvh items-start justify-center bg-background px-4 pt-12 focus:outline-none md:items-center md:pt-0"
    >
      <AuthView
        view="SIGN_UP"
        callbackURL={redirectTo}
        redirectTo={redirectTo}
        socialLayout="vertical"
      />
    </main>
  );
}
