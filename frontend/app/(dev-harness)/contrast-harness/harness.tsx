'use client';

import { Brain, Check } from 'lucide-react';
import { CodeBlock, InlineCode } from '@/components/code-block';
import { consoleStatusClass } from '@/components/console';
import { DIFF_MARK_CLASS } from '@/components/diffview';
import { Markdown } from '@/components/markdown';
import { EXPIRY_TEXT_CLASS } from '@/components/model-card/active-model-card';
import { API_KEY_NOTE_CLASS } from '@/components/public-api-dialog';
import { SIDEBAR_GROUP_HEADING_CLASS } from '@/components/sidebar-history';
import { SidebarGroupLabel } from '@/components/ui/sidebar';
import {
  COPY_SUCCESS_ICON_CLASS,
  LOG_VIEWPORT_BG_CLASS,
  LogLine,
  StatusBadge,
  type DeploymentStatus,
} from '@/components/deployment-logs-panel';
import {
  ExpiresChip,
  ModelMetadataChip,
  SCALE_COLORS,
} from '@/components/model-card/model-metadata-chips';
import { CountryOfConcernNotice } from '@/components/model-card/country-of-concern-notice';
import type { ModelInfo } from '@/hooks/use-models';
import { Button } from '@/components/ui/button';
import {
  SHARE_STATUS_LABEL as STATUS_LABEL,
  SHARE_STATUS_TONE as STATUS_TONE,
} from '@/lib/models/deployment-sharing';
import { getDeploymentStatusInfo } from '@/lib/models/deployment-status';
import { modelCardGradient } from '@/lib/models/utils';

const DEPLOYMENT_STATUSES = [
  'downloading',
  'pending',
  'launching',
  'running',
  'failed',
  'shutdown',
  'completed',
] as const;

const LOGS_PANEL_STATUSES: DeploymentStatus[] = [
  'downloading',
  'pending',
  'launching',
  'ready',
  'running',
  'failed',
  'shutdown',
  'completed',
];

const SAMPLE_LOG_LINES = [
  'Server started successfully',
  'WARNING: disk space is low',
  'ERROR: failed to connect to backend',
  'Loaded model weights',
];

const SCALE_BUCKETS = Object.keys(SCALE_COLORS) as Array<
  keyof typeof SCALE_COLORS
>;

const BUTTON_VARIANTS = [
  'default',
  'secondary',
  'destructive',
  'outline',
  'ghost',
  'link',
] as const;

const SHARE_STATUSES = Object.keys(STATUS_LABEL) as Array<
  keyof typeof STATUS_LABEL
>;

const CONSOLE_LINE_STATUSES = ['in_progress', 'completed', 'failed'] as const;

const DEEPSEEK_SAMPLE_MODEL: ModelInfo = {
  id: 'DeepSeek-R1-Distill-Llama-70B',
  modelName: 'Deepseek R1 Distill Llama 70b',
  description: 'Sample DeepSeek model for contrast checking.',
  status: 'cold',
  size: 'Large',
  family: 'DeepSeek-AI',
  variant: '',
  specs: { gpus: 4, nodes: 1, contextLength: 131072, parallelism: false },
  huggingfaceId: 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B',
};

/**
 * Rendered by page.tsx, which 404s outside development.
 *
 * Every class here comes from the real component, either by rendering it or by
 * importing the constant it uses, so the harness can't drift from the app.
 *
 * Dev-only harness that renders every status/chip color variant with no
 * network or auth dependency, so contrast can be checked against the
 * tokens directly. Not linked from the app nav; 404s outside development.
 *
 * Each section mirrors the REAL background it sits on in the actual
 * component (not just the page background) — a text color can pass
 * contrast against a plain background but fail once composited against
 * the tinted/gradient background it's actually rendered on.
 */
export function ContrastHarness() {
  return (
    <main className="p-8 space-y-8 bg-background text-foreground">
      <section data-testid="deployment-status-badges" className="space-y-2">
        <h2 className="text-lg font-semibold">Deployment statuses</h2>
        <div className="flex flex-wrap gap-3">
          {DEPLOYMENT_STATUSES.map((status) => {
            const info = getDeploymentStatusInfo(status);
            const Icon = info.icon;
            return (
              <span
                key={status}
                data-testid={`status-${status}`}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${info.colorClass}`}
              >
                <Icon
                  className={`size-3 shrink-0 ${info.iconClassName ?? ''}`}
                />
                {info.label}
              </span>
            );
          })}
        </div>
      </section>

      <section data-testid="model-metadata-chips" className="space-y-2">
        <h2 className="text-lg font-semibold">Model metadata chips</h2>
        <div className="flex flex-wrap gap-3">
          {SCALE_BUCKETS.map((bucket) => (
            <ModelMetadataChip
              key={bucket}
              icon={Brain}
              label={bucket}
              value="42"
              color={SCALE_COLORS[bucket]}
            />
          ))}
          <ExpiresChip value="2026-08-01" />
        </div>
      </section>

      <section data-testid="deployment-logs-panel-badges" className="space-y-2">
        <h2 className="text-lg font-semibold">
          Deployment logs panel — status badges
        </h2>
        <div className="flex flex-wrap gap-3">
          {LOGS_PANEL_STATUSES.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </div>
      </section>

      <section data-testid="deployment-logs-panel-lines" className="space-y-2">
        <h2 className="text-lg font-semibold">
          Deployment logs panel — log lines
        </h2>
        <div className={LOG_VIEWPORT_BG_CLASS}>
          {SAMPLE_LOG_LINES.map((line, index) => (
            <LogLine key={line} line={line} index={index} />
          ))}
        </div>
      </section>

      <section data-testid="buttons" className="space-y-2">
        <h2 className="text-lg font-semibold">Buttons</h2>
        <div className="flex flex-wrap items-center gap-3">
          {BUTTON_VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant}
            </Button>
          ))}
        </div>
      </section>

      <section
        data-testid="share-deployment-status-tones"
        className="space-y-2"
      >
        <h2 className="text-lg font-semibold">
          Share deployment — status tones
        </h2>
        {/* Real usage renders this list inside DialogContent, which uses bg-background */}
        <div className="bg-background p-4 rounded-lg border border-border space-y-1">
          {SHARE_STATUSES.map((status) => (
            <p key={status} className={`text-sm ${STATUS_TONE[status]}`}>
              {STATUS_LABEL[status]}
            </p>
          ))}
        </div>
      </section>

      <section data-testid="destructive-banners" className="space-y-2">
        <h2 className="text-lg font-semibold">Destructive banners</h2>
        {/* Mirrors public-api-dialog.tsx's just-generated-key warning */}
        <div className="bg-background p-4 rounded-lg border border-border">
          <p className={API_KEY_NOTE_CLASS}>
            Your API key will disappear after closing this dialog.
          </p>
        </div>
      </section>

      <section data-testid="diff-view-marks" className="space-y-2">
        <h2 className="text-lg font-semibold">Diff view marks</h2>
        <p className="text-sm font-mono">
          <span className={DIFF_MARK_CLASS.inserted}>inserted text</span>{' '}
          <span className={DIFF_MARK_CLASS.deleted}>deleted text</span>
        </p>
      </section>

      <section data-testid="code-blocks" className="space-y-2">
        <h2 className="text-lg font-semibold">Code blocks</h2>
        <p className="text-sm">
          Inline code: <InlineCode>const x = 1;</InlineCode>
        </p>
        <CodeBlock code={'function hello() {\n  return "world";\n}'} />
      </section>

      <section data-testid="markdown-link" className="space-y-2">
        <h2 className="text-lg font-semibold">Markdown link</h2>
        <div className="text-sm">
          <Markdown>
            {'[Read the documentation](https://example.com/docs)'}
          </Markdown>
        </div>
      </section>

      <section data-testid="active-model-card-expiry" className="space-y-2">
        <h2 className="text-lg font-semibold">
          Active model card — expiry text
        </h2>
        {/* Mirrors the card's own gradient background, not the page background */}
        <div
          className={`relative p-6 rounded-2xl bg-gradient-to-br ${modelCardGradient}`}
        >
          <p className={EXPIRY_TEXT_CLASS}>
            <span>Expires 2026-08-01</span>
          </p>
        </div>
      </section>

      <section data-testid="country-of-concern-notice" className="space-y-2">
        <h2 className="text-lg font-semibold">
          Model card — Country of Concern notice
        </h2>
        {/* Mirrors the card's own gradient background, not the page background */}
        <div
          className={`relative p-6 rounded-2xl bg-gradient-to-br ${modelCardGradient}`}
        >
          <CountryOfConcernNotice model={DEEPSEEK_SAMPLE_MODEL} />
        </div>
      </section>

      <section data-testid="sidebar-muted-label" className="space-y-2">
        <h2 className="text-lg font-semibold">Sidebar date-group label</h2>
        {/* sidebar-history.tsx's date-group heading, on bg-sidebar */}
        <div className="bg-sidebar p-4 rounded-lg">
          <SidebarGroupLabel asChild>
            <h3 className={SIDEBAR_GROUP_HEADING_CLASS}>Today</h3>
          </SidebarGroupLabel>
        </div>
      </section>

      <section data-testid="console-status-lines" className="space-y-2">
        <h2 className="text-lg font-semibold">Console status lines</h2>
        <div className="bg-background border border-border rounded-lg">
          {CONSOLE_LINE_STATUSES.map((status) => (
            <div
              key={status}
              className="px-4 py-2 flex flex-row gap-2 text-sm border-b last:border-b-0 border-border font-mono"
            >
              <div className={consoleStatusClass(status)}>[{status}]</div>
              <div className="text-foreground">Package installation step</div>
            </div>
          ))}
        </div>
      </section>

      <section data-testid="copy-success-icon" className="space-y-2">
        <h2 className="text-lg font-semibold">Copy success icon</h2>
        <div className="bg-background p-4 rounded-lg border border-border">
          <Check className={COPY_SUCCESS_ICON_CLASS} aria-hidden />
        </div>
      </section>
    </main>
  );
}
