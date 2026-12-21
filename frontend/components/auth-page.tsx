import { AuthView } from '@daveyplate/better-auth-ui';
import Link from 'next/link';

const COPY = {
  SIGN_IN: {
    title: 'Sign in',
    description: 'Enter your email below to login to your account',
    prompt: 'Don\u2019t have an account?',
    linkText: 'Sign up',
    linkPath: '/register',
  },
  SIGN_UP: {
    title: 'Create account',
    description: 'Enter your information to create an account',
    prompt: 'Already have an account?',
    linkText: 'Sign in',
    linkPath: '/login',
  },
} as const;

/**
 * The sign-in and sign-up pages. Wraps better-auth-ui's AuthView with:
 * - a real <h1> as the card header (its own title is a <div>);
 * - one footer link, replacing its footer, which nests a <button> in the link
 *   and so gives two focus stops with the same name.
 */
export function AuthPage({
  view,
  redirectTo,
}: {
  view: keyof typeof COPY;
  redirectTo: string;
}) {
  const copy = COPY[view];
  const query =
    redirectTo && redirectTo !== '/'
      ? `?redirectTo=${encodeURIComponent(redirectTo)}`
      : '';

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-dvh flex-col items-center justify-start gap-4 bg-background px-4 pt-12 focus:outline-none md:justify-center md:pt-0"
    >
      <AuthView
        view={view}
        callbackURL={redirectTo}
        redirectTo={redirectTo}
        socialLayout="vertical"
        classNames={{ footer: 'hidden' }}
        cardHeader={
          <>
            <h1 className="text-lg font-semibold leading-none md:text-xl">
              {copy.title}
            </h1>
            <p className="text-xs text-muted-foreground md:text-sm">
              {copy.description}
            </p>
          </>
        }
      />
      <p className="text-sm text-muted-foreground">
        {copy.prompt}{' '}
        <Link
          href={`${copy.linkPath}${query}`}
          className="text-foreground underline underline-offset-2"
        >
          {copy.linkText}
        </Link>
      </p>
    </main>
  );
}
