/** Blood Bank Administrator: minimum units per group; below it the group shows a shortage. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { Alert, Button, Card, TextField } from '../../components/ui';
import { fromApiError } from '../../lib/forms';
import type { StockRow } from './types';

export function MinStockLevels({ rows }: { rows: StockRow[] }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.bloodGroup, String(r.minStockLevel)])));
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string; fields?: Record<string, string> } | null>(null);
  const save = useMutation({
    mutationFn: () => api.put('/inventory/min-stock-levels', Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? NaN : Number(v)]))),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setMessage({ tone: 'success', text: 'Minimum stock levels saved.' });
    },
    onError: (err) => {
      const { fields, message: text } = fromApiError(err);
      setMessage({ tone: 'error', text, fields });
    },
  });
  return (
    <Card title="Minimum stock levels">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setMessage(null);
          save.mutate();
        }}
        className="space-y-3"
      >
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <div className="grid grid-cols-4 gap-3">
          {rows.map((r) => (
            <TextField
              key={r.bloodGroup}
              label={r.bloodGroup}
              type="number"
              min={0}
              max={1000}
              value={values[r.bloodGroup] ?? ''}
              onChange={(e) => setValues({ ...values, [r.bloodGroup]: e.target.value })}
              error={message?.fields?.[r.bloodGroup]}
            />
          ))}
        </div>
        <Button type="submit" variant="secondary" loading={save.isPending}>
          Save levels
        </Button>
      </form>
    </Card>
  );
}
