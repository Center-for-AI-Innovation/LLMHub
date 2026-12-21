'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const noopSubscribe = () => () => {};

export function ThemeToggle() {
  // resolvedTheme is what is showing; theme itself may be "system".
  const { resolvedTheme, setTheme } = useTheme();
  // The theme is only known in the browser: until then use a neutral label,
  // so the server and first client render agree.
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
  const label =
    isClient && resolvedTheme ? `Switch to ${nextTheme} theme` : 'Switch theme';

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-full hover:bg-secondary/10 transition-colors"
          onClick={() => setTheme(nextTheme)}
          aria-label={label}
        >
          <Sun
            aria-hidden
            className="size-5 rotate-0 scale-100 transition-transform dark:-rotate-90 dark:scale-0 text-secondary"
          />
          <Moon
            aria-hidden
            className="absolute size-5 rotate-90 scale-0 transition-transform dark:rotate-0 dark:scale-100 text-secondary"
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
