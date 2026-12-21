'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Copy, KeyRound } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PublicApiDialog } from '@/components/public-api-dialog';
import { useToast } from '@/components/ui/use-toast';
import { useGenerateApiKey } from '@/hooks/use-api-key';
import { useModelDeployments } from '@/hooks/use-models';

type ApiKeyPanelProps = {
  hasApiKey: boolean;
  expiresAt: string | null;
};

export function ApiKeyPanel({ hasApiKey, expiresAt }: ApiKeyPanelProps) {
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [currentExpiresAt, setCurrentExpiresAt] = useState<string | null>(
    expiresAt,
  );
  const [currentHasKey, setCurrentHasKey] = useState(hasApiKey);
  const { toast } = useToast();
  const keyInputId = useId();
  const keyNoteId = useId();
  const keyInputRef = useRef<HTMLInputElement>(null);

  // A new key appears below the button: move focus to it so keyboard and
  // screen reader users land on it (the toast also announces it).
  useEffect(() => {
    if (generatedKey) {
      keyInputRef.current?.focus();
      keyInputRef.current?.select();
    }
  }, [generatedKey]);

  const generateApiKey = useGenerateApiKey();
  const { data: deployments = [] } = useModelDeployments();
  const activeDeployments = deployments.filter((deployment) =>
    ['ready', 'running'].includes(deployment.status.toLowerCase()),
  );

  const formattedExpiry = currentExpiresAt
    ? new Date(currentExpiresAt).toLocaleString()
    : 'Not set';

  // Handle generating a new API key
  // A toast notification is shown to the user for succcess or failure
  const handleGenerate = async () => {
    try {
      const result = await generateApiKey.mutateAsync();
      setGeneratedKey(result.apiKey);
      setCurrentExpiresAt(result.expiresAt);
      setCurrentHasKey(true);
      toast({
        title: 'API key generated',
        description: 'Copy and store it securely. You will not see it again.',
      });
    } catch (error) {
      toast({
        title: 'Failed to generate API key',
        description:
          error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  // Handle copying the API key to the clipboard
  // A toast notification lets user know if the copy was successful or not
  const handleCopy = async () => {
    if (!generatedKey) return;

    try {
      await navigator.clipboard.writeText(generatedKey);
      toast({ title: 'API key copied to clipboard' });
    } catch (error) {
      toast({
        title: 'Copy failed',
        description: 'Please copy the key manually.',
        variant: 'destructive',
      });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <KeyRound className="size-5 text-primary" aria-hidden />
          API Key
        </CardTitle>
        <CardDescription>
          Generate an API key for model access. Generating will invalidate any
          previous keys.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
          <div className="font-medium">
            Status: {currentHasKey ? 'Active' : 'Not generated'}
          </div>
          <div className="text-muted-foreground">
            Expires: {formattedExpiry}
          </div>
        </div>

        {currentHasKey ? (
          // Replacing a key breaks anything still using the old one: confirm first.
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                disabled={generateApiKey.isPending}
                className="w-full sm:w-auto"
              >
                {generateApiKey.isPending
                  ? 'Generating...'
                  : 'Regenerate API Key'}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Replace your API key?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your current key stops working immediately. Anything using it
                  will need the new key.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep current key</AlertDialogCancel>
                <AlertDialogAction onClick={handleGenerate}>
                  Generate new key
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <Button
            type="button"
            onClick={handleGenerate}
            disabled={generateApiKey.isPending}
            className="w-full sm:w-auto"
          >
            {generateApiKey.isPending ? 'Generating...' : 'Generate API Key'}
          </Button>
        )}

        {generatedKey && (
          <div className="space-y-2">
            <label
              htmlFor={keyInputId}
              className="block text-sm font-medium text-primary"
            >
              Your new API key
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                ref={keyInputRef}
                id={keyInputId}
                readOnly
                value={generatedKey}
                aria-describedby={keyNoteId}
                className="font-mono"
              />
              <Button type="button" variant="secondary" onClick={handleCopy}>
                <Copy className="mr-2 size-4" aria-hidden />
                Copy
                <span className="sr-only"> API key</span>
              </Button>
            </div>
            <p id={keyNoteId} className="text-xs text-muted-foreground">
              Shown once. Copy it and store it securely.
            </p>
          </div>
        )}

        <div className="rounded-lg border bg-muted/40 px-4 py-3">
          <h3 className="mb-2 text-sm font-medium">API examples</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            Generate request snippets for your active deployments.
          </p>
          <PublicApiDialog
            deployments={activeDeployments}
            trigger={
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={activeDeployments.length === 0}
              >
                Open API Dialog
              </Button>
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}
