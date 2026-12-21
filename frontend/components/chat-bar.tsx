'use client';

import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';

export function ChatBar() {
  const router = useRouter();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const query = formData.get('query') as string;
    
    if (!query?.trim()) {
      router.push('/chat');
    } else {
      router.push(`/chat?query=${encodeURIComponent(query)}`);
    }
  };

  return (
    <div className="relative w-full max-w-3xl mx-auto">
      <form
        onSubmit={handleSubmit}
        className="relative flex flex-col sm:flex-row sm:items-center gap-2 p-2 rounded-3xl sm:rounded-full bg-background/80 backdrop-blur-xl border border-input shadow-xl focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 sm:py-0">
          <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="search"
            name="query"
            aria-label="Ask a question"
            placeholder="Start chatting with our supercomputer-powered AI..."
            className="w-full min-w-0 flex-1 bg-transparent border-none outline-none text-lg placeholder:text-muted-foreground"
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          size="lg"
          className="rounded-full h-12 px-6 w-full sm:w-auto"
        >
          Start Chatting
        </Button>
      </form>
      {/* Foreground: muted text fell below 4.5:1 over the landing page's gradient. */}
      <p className="mt-4 text-sm text-center text-foreground">
        Powered by NCSA&apos;s supercomputers for lightning-fast responses
      </p>
    </div>
  );
} 
