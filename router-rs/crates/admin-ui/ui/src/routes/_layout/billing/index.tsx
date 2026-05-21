import { createFileRoute } from '@tanstack/react-router';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import type { BillingTransaction } from '@/lib/api/types';
import { useBillingLedger } from '@/lib/queries/billing';

export const Route = createFileRoute('/_layout/billing/')({
  component: BillingPage,
});

const col = createColumnHelper<BillingTransaction>();

const KIND_LABEL_KEYS: Record<string, string> = {
  top_up: 'billing.kinds.topUp',
  voucher: 'billing.kinds.voucher',
  llm_call: 'billing.kinds.llmCall',
  refund: 'billing.kinds.refund',
  adjustment: 'billing.kinds.adjustment',
  promotional: 'billing.kinds.promotional',
};

const KIND_VARIANTS: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  top_up: 'default',
  voucher: 'secondary',
  llm_call: 'outline',
  refund: 'destructive',
  adjustment: 'secondary',
  promotional: 'default',
};

function microToDollars(micro: number): string {
  return (micro / 1_000_000).toFixed(6);
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

function BillingPage() {
  const { t } = useTranslation();
  const [agent, setAgent] = useState('');
  const [searchAgent, setSearchAgent] = useState('');
  const { data, isLoading, isError, error } = useBillingLedger(searchAgent);

  function handleSearch() {
    setSearchAgent(agent.trim());
  }

  const transactions = data?.transactions ?? [];

  const columns = [
    col.accessor('created_at_ms', {
      header: () => t('billing.columns.time'),
      size: 180,
      cell: (info) => (
        <span className="text-xs text-muted-foreground">
          {formatTimestamp(info.getValue())}
        </span>
      ),
    }),
    col.accessor('kind', {
      header: () => t('billing.columns.kind'),
      size: 120,
      cell: (info) => {
        const k = info.getValue();
        return (
          <Badge variant={KIND_VARIANTS[k] ?? 'outline'}>
            {t(KIND_LABEL_KEYS[k] ?? 'billing.kinds.unknown')}
          </Badge>
        );
      },
    }),
    col.accessor('description', {
      header: () => t('billing.columns.description'),
      size: 300,
      cell: (info) => (
        <span className="text-sm">{info.getValue()}</span>
      ),
    }),
    col.accessor('amount', {
      header: () => t('billing.columns.amount'),
      size: 140,
      cell: (info) => {
        const v = info.getValue();
        const prefix = v > 0 ? '+' : '';
        return (
          <span
            className={`font-mono text-sm tabular-nums ${v >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
          >
            {prefix}${microToDollars(v)}
          </span>
        );
      },
    }),
    col.accessor('balance_after', {
      header: () => t('billing.columns.balanceAfter'),
      size: 140,
      cell: (info) => (
        <span className="font-mono text-sm tabular-nums">
          ${microToDollars(info.getValue())}
        </span>
      ),
    }),
    col.accessor('trace_id', {
      header: () => t('billing.columns.traceId'),
      size: 200,
      cell: (info) => {
        const v = info.getValue();
        return v ? (
          <span className="font-mono text-xs text-muted-foreground">{v}</span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        );
      },
    }),
  ];

  return (
    <div className="flex h-full flex-col">
      <PageHeader>
        <h1 className="flex-1 text-xl font-semibold">{t('billing.title')}</h1>
      </PageHeader>

      <div className="flex-1 overflow-auto p-5">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Input
              className="w-80"
              placeholder={t('billing.agentPlaceholder')}
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
            />
            <Button onClick={handleSearch} disabled={!agent.trim()}>
              <Search className="mr-1.5 h-4 w-4" />
              {t('billing.lookup')}
            </Button>
          </div>
        </div>

        {searchAgent && data && (
          <div className="mb-4 flex items-center gap-4 rounded-lg border bg-muted/30 px-4 py-3">
            <div>
              <span className="text-xs text-muted-foreground">{t('billing.agent')}</span>
              <p className="font-mono text-sm">{data.agent_pubkey}</p>
            </div>
            <div className="ml-auto">
              <span className="text-xs text-muted-foreground">{t('billing.balance')}</span>
              <p className="text-right font-mono text-lg font-semibold tabular-nums">
                ${microToDollars(data.balance)}
              </p>
            </div>
          </div>
        )}

        {!searchAgent && (
          <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
            {t('billing.enterAgent')}
          </div>
        )}

        {searchAgent && (
          <DataTable
            columns={columns as ColumnDef<BillingTransaction>[]}
            data={transactions}
            isLoading={isLoading}
            isError={isError}
            errorMessage={
              error instanceof Error ? error.message : t('billing.errorLoad')
            }
            emptyMessage={t('billing.empty')}
          />
        )}
      </div>
    </div>
  );
}
