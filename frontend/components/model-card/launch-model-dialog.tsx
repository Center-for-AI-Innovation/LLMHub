'use client';

import * as React from 'react';
import { Loader2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  SKIP_SLURM_ACCOUNT_PICKER,
  useSlurmAccounts,
} from '@/hooks/use-models';

interface LaunchModelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelName: string;
  isLaunching: boolean;
  onLaunch: (time: string, account?: string, hfToken?: string) => void;
  /** HF gating status: null/undefined means public, any other value is gated. */
  gated?: string | null;
  /** Gets focus back when the dialog closes (it is opened from state, not a trigger). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const skipAccountPicker = SKIP_SLURM_ACCOUNT_PICKER;

/**
 * Dialog for collecting job duration and Slurm account before launching a model.
 * Formats hours + minutes into HH:MM:00 for the backend.
 */
export function LaunchModelDialog({
  open,
  onOpenChange,
  modelName,
  isLaunching,
  onLaunch,
  gated,
  returnFocusRef,
}: LaunchModelDialogProps) {
  const errorId = React.useId();
  const accountHelpId = React.useId();
  const tokenHelpId = React.useId();
  const [hours, setHours] = React.useState<string>('0');
  const [minutes, setMinutes] = React.useState<string>('30');
  const [accountOverride, setAccountOverride] = React.useState<string | null>(
    null,
  );

  const {
    data: slurmAccounts,
    isLoading: isLoadingAccounts,
    isError: isAccountsError,
    error: accountsError,
    refetch: refetchAccounts,
    isFetching: isFetchingAccounts,
  } = useSlurmAccounts();

  const selectedAccount =
    accountOverride ?? slurmAccounts?.defaultAccount ?? '';
  // Deliberately component state only -- never sessionStorage/localStorage,
  // never sent anywhere except the one launch request below. Cleared
  // whenever the dialog closes so it doesn't linger even in memory.
  const [hfToken, setHfToken] = React.useState<string>('');
  const isGated = Boolean(gated);

  React.useEffect(() => {
    if (!open) {
      setHfToken('');
    }
  }, [open]);

  // Out-of-range values are kept and explained, rather than silently refused.
  function handleHoursChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    if (val === '' || /^\d+$/.test(val)) {
      setHours(val);
    }
  }

  function handleMinutesChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    if (val === '' || /^\d+$/.test(val)) {
      setMinutes(val);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (hours === '' || minutes === '') return;
    const h = parseInt(hours, 10);
    const m = parseInt(minutes, 10);
    if (h === 0 && m === 0) return;
    if (h > 23 || m > 59) return;
    if (!skipAccountPicker && !selectedAccount) return;
    if (isGated && hfToken.trim() === '') return;
    const formatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
    onLaunch(
      formatted,
      selectedAccount || undefined,
      isGated ? hfToken.trim() : undefined,
    );
  }

  const h = parseInt(hours || '0', 10);
  const m = parseInt(minutes || '0', 10);
  const isZeroDuration = h === 0 && m === 0;
  const hoursOutOfRange = h > 23;
  const minutesOutOfRange = m > 59;

  const validationErrorMessage =
    hours === ''
      ? 'Hours cannot be empty.'
      : minutes === ''
        ? 'Minutes cannot be empty.'
        : hoursOutOfRange
          ? 'Hours must be between 0 and 23.'
          : minutesOutOfRange
            ? 'Minutes must be between 0 and 59.'
            : isZeroDuration
              ? 'Duration must be at least 1 minute.'
              : !skipAccountPicker && isAccountsError
                ? accountsError instanceof Error
                  ? accountsError.message
                  : 'Could not load Slurm accounts.'
                : !skipAccountPicker &&
                    !isLoadingAccounts &&
                    (slurmAccounts?.accounts.length ?? 0) === 0
                  ? 'No Slurm accounts are associated with your cluster user.'
                  : !skipAccountPicker && !isLoadingAccounts && !selectedAccount
                    ? 'Select a Slurm account.'
                    : isGated && hfToken.trim() === ''
                      ? 'This model requires a Hugging Face access token.'
                      : null;

  const isInvalid = validationErrorMessage !== null;
  const isDurationInvalid =
    hours === '' ||
    minutes === '' ||
    hoursOutOfRange ||
    minutesOutOfRange ||
    isZeroDuration;
  const describedBy = (...ids: Array<string | false>) =>
    [...ids, isInvalid && errorId].filter(Boolean).join(' ') || undefined;

  const handleDialogOpenChange = (nextOpen: boolean) => {
    // Prevent closing the dialog while a launch is in progress
    if (isLaunching && !nextOpen) {
      return;
    }
    if (nextOpen) {
      setAccountOverride(null);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className="w-[calc(100%-2rem)] sm:max-w-md"
        onCloseAutoFocus={(event) => {
          if (returnFocusRef?.current) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="size-5 text-primary" aria-hidden />
            Set Model Lifetime
          </DialogTitle>
          <DialogDescription>
            Specify how long you need{' '}
            <span className="font-medium text-foreground">{modelName}</span> to
            run
            {skipAccountPicker ? '.' : ', and which Slurm account to charge.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <fieldset className="py-4">
            <legend className="mb-2 text-sm font-medium">Duration</legend>
            <div className="flex items-end gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="launch-hours">Hours</Label>
                <Input
                  id="launch-hours"
                  type="number"
                  min={0}
                  max={23}
                  value={hours}
                  onChange={handleHoursChange}
                  placeholder="0"
                  className="text-center tabular-nums"
                  aria-invalid={isDurationInvalid || undefined}
                  aria-describedby={describedBy()}
                />
              </div>
              <span
                aria-hidden="true"
                className="mb-2.5 text-xl font-semibold text-muted-foreground"
              >
                :
              </span>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="launch-minutes">Minutes</Label>
                <Input
                  id="launch-minutes"
                  type="number"
                  min={0}
                  max={59}
                  value={minutes}
                  onChange={handleMinutesChange}
                  placeholder="30"
                  className="text-center tabular-nums"
                  aria-invalid={isDurationInvalid || undefined}
                  aria-describedby={describedBy()}
                />
              </div>
            </div>
          </fieldset>

          {skipAccountPicker ? null : (
            <div className="space-y-1.5 pb-4">
              <Label htmlFor="launch-account">Slurm account</Label>
              <Select
                value={selectedAccount || undefined}
                onValueChange={setAccountOverride}
                disabled={
                  isLaunching ||
                  isLoadingAccounts ||
                  isAccountsError ||
                  (slurmAccounts?.accounts.length ?? 0) === 0
                }
              >
                <SelectTrigger
                  id="launch-account"
                  className="w-full"
                  aria-describedby={describedBy(accountHelpId)}
                >
                  <SelectValue
                    placeholder={
                      isLoadingAccounts
                        ? 'Loading accounts…'
                        : 'Select an account'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {(slurmAccounts?.accounts ?? []).map((account) => (
                    <SelectItem key={account} value={account}>
                      {account}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id={accountHelpId} className="text-xs text-muted-foreground">
                Jobs are charged to this allocation.
              </p>
              {isAccountsError ? (
                <button
                  type="button"
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    void refetchAccounts();
                  }}
                  disabled={isFetchingAccounts}
                >
                  {isFetchingAccounts ? 'Retrying…' : 'Retry loading accounts'}
                </button>
              ) : null}
            </div>
          )}

          {isGated && (
            <div className="space-y-1.5 pb-4">
              <Label htmlFor="launch-hf-token">Hugging Face access token</Label>
              <Input
                id="launch-hf-token"
                type="password"
                autoComplete="new-password"
                value={hfToken}
                onChange={(e) => setHfToken(e.target.value)}
                placeholder="hf_..."
                aria-describedby={describedBy(tokenHelpId)}
              />
              <p id={tokenHelpId} className="text-xs text-muted-foreground">
                This model is gated on Hugging Face. Your token is used only for
                this launch request and is never stored.
              </p>
            </div>
          )}

          {/* Always rendered, so changes to the message are announced politely. */}
          <p
            id={errorId}
            aria-live="polite"
            className={
              validationErrorMessage
                ? 'mb-3 text-xs text-destructive-accessible'
                : 'sr-only'
            }
          >
            {validationErrorMessage}
          </p>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLaunching}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                isInvalid ||
                isLaunching ||
                (!skipAccountPicker && isLoadingAccounts)
              }
            >
              {isLaunching ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                  Launching...
                </>
              ) : (
                'Launch'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
