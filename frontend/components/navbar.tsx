'use client';

import { Suspense } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession, useSignOut } from '@/hooks/use-auth';
import { BrandMark } from '@/components/brand-mark';
import { getLoginPath } from '@/lib/auth/paths';
import { navigateToLogin } from '@/lib/auth/navigation';
import Link from 'next/link';
import {
  UserInitialsAvatar,
  getUserInitials,
} from '@/components/user-initials-avatar';

function NavbarInner() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const signOut = useSignOut();
  const isChatPage = pathname.startsWith('/chat');
  const router = useRouter();
  return (
    <header className="relative z-50 border-b border-primary/10 bg-background/50 backdrop-blur-xl">
      <div className="container mx-auto flex h-16 items-center px-6">
        <div className="flex items-center gap-2">
          <BrandMark />
        </div>

        <div className="ml-auto flex items-center gap-3">
          <TooltipProvider>
            <ThemeToggle />
            {!isChatPage ? (
              session?.user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={session.user.email ?? undefined}
                      // Starts with the visible initials, so voice users can say them.
                      aria-label={`${getUserInitials(session.user.name, session.user.email)}, account menu${
                        session.user.email
                          ? `, signed in as ${session.user.email}`
                          : ''
                      }`}
                      className="flex items-center rounded-full transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <UserInitialsAvatar
                        name={session.user.name}
                        email={session.user.email}
                        className="size-8 text-sm"
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem asChild>
                      <Link href="/profile" className="cursor-pointer">
                        Profile
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <button
                        type="button"
                        className="w-full cursor-pointer"
                        onClick={async () => {
                          await signOut.mutateAsync();
                          router.push('/');
                        }}
                      >
                        Logout
                      </button>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigateToLogin(getLoginPath(pathname))}
                >
                  Login
                </Button>
              )
            ) : null}
          </TooltipProvider>
        </div>
      </div>
    </header>
  );
}

export function Navbar() {
  return (
    <Suspense
      fallback={
        <header className="relative z-50 border-b border-primary/10 bg-background/50 backdrop-blur-xl">
          <div className="container mx-auto flex h-16 items-center px-6" />
        </header>
      }
    >
      <NavbarInner />
    </Suspense>
  );
}
