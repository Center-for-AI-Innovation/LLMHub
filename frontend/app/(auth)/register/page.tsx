import type { Metadata } from 'next';
import { AuthPage } from '@/components/auth-page';
import { isCilogonEnabled } from '@/lib/auth/config';
import { sanitizeRedirectPath } from '@/lib/auth/paths';
import { redirect } from 'next/navigation';

export const metadata: Metadata = { title: 'Create account' };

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

  return <AuthPage view="SIGN_UP" redirectTo={redirectTo} />;
}
