import { cn } from '@/lib/utils';
import {
  Brain,
  Cpu,
  Hash,
  Calendar,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import type { ModelInfo } from '@/hooks/use-models';
import {
  modelGpuCount,
  modelTypeLabel,
  modelTypeOf,
} from '@/lib/models/filters';

export type ScaleColor = {
  chipClass: string;
  iconClass: string;
};

export const SCALE_COLORS = {
  positive: {
    chipClass: 'bg-status-success/15 text-status-success',
    iconClass: 'text-status-success',
  },
  neutral: {
    chipClass: 'bg-status-neutral/15 text-status-neutral',
    iconClass: 'text-status-neutral',
  },
  heavy: {
    chipClass: 'bg-secondary/15 text-secondary-accessible',
    iconClass: 'text-secondary-accessible',
  },
} as const satisfies Record<string, ScaleColor>;

/**
 * How a model's type is labelled on chips. The backend defaults a missing
 * model_type to "LLM", so the same default is shown here.
 */
export function formatModelType(modelType: string | null | undefined): string {
  return modelTypeLabel(modelTypeOf({ modelType }));
}

export function getGpuColor(gpus: number): ScaleColor {
  if (gpus <= 2) return SCALE_COLORS.positive;
  if (gpus <= 4) return SCALE_COLORS.neutral;
  return SCALE_COLORS.heavy;
}

export function getContextColor(contextLength: number): ScaleColor {
  if (contextLength <= 16_000) return SCALE_COLORS.positive;
  if (contextLength <= 64_000) return SCALE_COLORS.neutral;
  return SCALE_COLORS.heavy;
}

export function formatContextTokens(contextLength: number): string {
  if (contextLength >= 1_000_000) {
    return `${parseFloat((contextLength / 1_000_000).toFixed(1))}M tokens`;
  }
  if (contextLength >= 1_000) {
    return `${parseFloat((contextLength / 1_000).toFixed(1))}K tokens`;
  }
  return contextLength.toLocaleString() + ' tokens';
}

export function ModelMetadataChip({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  color: ScaleColor;
}) {
  // Opaque backing: the tinted chip alone fails contrast on the card gradient.
  return (
    <span className="inline-flex rounded-full bg-background">
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
          color.chipClass,
        )}
      >
        <Icon className={cn('size-3 shrink-0', color.iconClass)} aria-hidden />
        <span className="opacity-100">{label}</span>
        <span className="font-bold">{value}</span>
      </span>
    </span>
  );
}

/**
 * What the Gated chip says for a model's Hugging Face gating status, or null
 * for a public model. The backend stores "auto"/"manual" for gated repos and
 * "unknown" when it couldn't check; "unknown" launches the same way (a token
 * is required), so it is labelled too.
 */
export function gatedChipInfo(
  gated: string | null | undefined,
): { label: string; description: string } | null {
  if (!gated) return null;
  const description =
    gated === 'unknown'
      ? "Hugging Face gating status couldn't be confirmed. Launching requires your own Hugging Face token."
      : 'Gated on Hugging Face. Launching requires your own Hugging Face token with access to this model.';
  return { label: 'Gated', description };
}

/** Chip marking a model whose weights are gated on Hugging Face. */
export function GatedChip({ gated }: { gated: string | null | undefined }) {
  const info = gatedChipInfo(gated);
  if (!info) return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium bg-destructive text-destructive-foreground"
      title={info.description}
    >
      <Lock
        className="size-3 shrink-0 text-destructive-foreground"
        aria-hidden
      />
      <span className="font-bold">{info.label}</span>
      <span className="sr-only">: {info.description}</span>
    </span>
  );
}

/** Renders the standard Type / GPUs / Context chips, plus Gated when it applies. */
export function ModelSpecChips({ model }: { model: ModelInfo }) {
  return (
    <>
      <GatedChip gated={model.gated} />
      <ModelMetadataChip
        icon={Brain}
        label="Type"
        value={formatModelType(model.modelType)}
        color={SCALE_COLORS.neutral}
      />
      <ModelMetadataChip
        icon={Cpu}
        label="GPUs"
        value={String(modelGpuCount(model))}
        color={getGpuColor(modelGpuCount(model))}
      />
      <ModelMetadataChip
        icon={Hash}
        label="Context"
        value={formatContextTokens(model.specs.contextLength)}
        color={getContextColor(model.specs.contextLength)}
      />
    </>
  );
}

/** Chip showing a deployment expiry date. */
export function ExpiresChip({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium bg-status-neutral/15 text-status-neutral">
      <Calendar className="size-3 shrink-0 text-status-neutral" aria-hidden />
      <span className="opacity-100">Expires</span>
      {/* suppressHydrationWarning because locale-formatted dates differ between server and client */}
      <span className="font-bold" suppressHydrationWarning>
        {value}
      </span>
    </span>
  );
}
