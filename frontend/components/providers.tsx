'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { AuthUIProvider } from '@daveyplate/better-auth-ui';
import { ThemeProvider } from '@/components/theme-provider';
import { queryClient } from '@/lib/query-client';
import { authClient } from '@/lib/auth/client';
import { Toaster } from './ui/toaster';
import { Toaster as SonnerToaster } from 'sonner';
import { MotionConfig } from 'framer-motion';
// Imported here so it records the URL of the initial page load.
import '@/lib/initial-location';

interface ProvidersProps {
  children: ReactNode;
  isCilogonEnabled: boolean;
}

export function Providers({ children, isCilogonEnabled }: ProvidersProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
      >
        <AuthUIProvider
          authClient={authClient}
          Link={Link}
          basePath="/"
          redirectTo="/model-library"
          credentials={
            isCilogonEnabled ? false : { forgotPassword: false }
          }
          signUp={!isCilogonEnabled}
          nameRequired={!isCilogonEnabled}
          viewPaths={{
            CALLBACK: 'callback',
            SIGN_IN: 'login',
            SIGN_UP: 'register',
          }}
          genericOAuth={
            isCilogonEnabled
              ? {
                  signIn: authClient.signIn.oauth2,
                  providers: [
                    {
                      provider: 'cilogon',
                      name: 'CILogon',
                    },
                  ],
                }
              : undefined
          }
        >
          {children}
          <Toaster />
          <SonnerToaster
            richColors
            closeButton
            position="top-right"
            toastOptions={{ duration: 10000 }}
          />
        </AuthUIProvider>
      </ThemeProvider>
      </MotionConfig>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
