'use client';

import { useState } from 'react';
import Link from 'next/link';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useModelSelector } from '@/hooks/use-model-selector';
import { CheckCircleFillIcon, ChevronDownIcon } from './icons';
import { useChatModels } from '@/hooks/use-models';

export function ModelSelector({
  className,
  disabled = false,
}: React.ComponentProps<typeof Button>) {
  const [open, setOpen] = useState(false);
  const { selectedModel, setSelectedModel } = useModelSelector();
  const { data: chatModels = [] } = useChatModels();

  const selectedChatModel = chatModels.find(
    (chatModel) => chatModel.id === selectedModel,
  );

  const handleModelSelect = (id: string) => {
    setOpen(false);
    setSelectedModel(id);
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        asChild
        disabled={disabled}
        className={cn(
          'w-fit data-[state=open]:bg-accent data-[state=open]:text-accent-foreground',
          className,
        )}
      >
        <Button
          variant="outline"
          disabled={disabled}
          className="md:h-[34px] md:px-2 bg-background dark:bg-muted/50 border-0 shadow-[0_2px_6px_rgba(0,0,0,0.05)] dark:shadow-[0_2px_6px_rgba(0,0,0,0.25)] dark:hover:bg-muted"
        >
          {/* "Model:" gives the button context beyond the bare model name. */}
          <span className="sr-only">Model: </span>
          {selectedChatModel?.name || 'Select model'}
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[300px] shadow-lg">
        {/* Radio items: screen readers hear which model is selected. */}
        <DropdownMenuRadioGroup
          value={selectedModel}
          onValueChange={handleModelSelect}
        >
          {chatModels.map((chatModel) => (
            <DropdownMenuPrimitive.RadioItem
              key={chatModel.id}
              value={chatModel.id}
              className="relative flex cursor-default select-none gap-4 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground group/item flex-row justify-between items-center"
            >
              <div className="flex flex-col gap-1 items-start">
                <div>{chatModel.name}</div>
                <div className="text-xs text-muted-foreground">
                  {chatModel.description}
                </div>
              </div>

              <DropdownMenuPrimitive.ItemIndicator className="text-foreground">
                <CheckCircleFillIcon />
              </DropdownMenuPrimitive.ItemIndicator>
            </DropdownMenuPrimitive.RadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="cursor-pointer font-medium">
          {/* Goes where it says: the request form. */}
          <Link href="/request-model" prefetch={false}>
            Request Model
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
