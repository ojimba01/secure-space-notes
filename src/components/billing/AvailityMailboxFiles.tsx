// Payments → Availity mailbox: the files Availity leaves in ReceiveFiles.
// A payment file (835) opens in the payment review below, one payment at a
// time; a batch report or acknowledgement opens as text. Nothing is saved.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { listReplyFiles, mailboxStatus, mailboxWarning, readReplyFile, replyFileKind, type MailboxFile, type MailboxStatus } from '@/lib/availityMailbox';
import { readPaymentFile, isPaymentFile } from '@/lib/remittance/x12';
import type { Remittance } from '@/lib/remittance/read';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const size = (n: number) => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`);

export function AvailityMailboxFiles({ onLoad }: { onLoad: (r: Remittance) => void }) {
  const [status, setStatus] = useState<MailboxStatus | null>(null);
  const [files, setFiles] = useState<MailboxFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ name: string; text: string } | null>(null);
  const [payments, setPayments] = useState<Remittance[]>([]);

  useEffect(() => { mailboxStatus().then(setStatus); }, []);
  const warning = mailboxWarning(status);
  if (!status || status.mode === 'off') return null;
  if (!status.ready) return <p role="alert" className="border-t pt-3 text-sm text-amber-900">{warning}</p>;

  const fail = (err: unknown) => toast.error('Could not open the Availity mailbox', { description: err instanceof Error ? err.message : String(err) });

  const list = async () => {
    setBusy(true);
    try { setFiles((await listReplyFiles()).files); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const openFile = async (name: string) => {
    setBusy(true);
    try {
      const f = await readReplyFile(name);
      if (isPaymentFile(f.text)) {
        const read = readPaymentFile(f.text);
        if (read.length === 1) onLoad(read[0]);
        else setPayments(read);
      } else setOpen(f);
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 border-t pt-3">
      {warning && <p role="alert" className="text-sm text-amber-900">{warning}</p>}
      <Button variant="outline" onClick={list} disabled={busy}>{busy ? 'Loading…' : 'Get Availity files'}</Button>
      {files && !files.length && <p className="text-sm">No files in the Availity mailbox.</p>}
      {!!files?.length && (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted-foreground"><th className="py-1">File</th><th>Type</th><th>Received</th><th>Size</th><th /></tr></thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.name} className="border-t">
                <td className="py-1 break-all">{f.name}</td>
                <td>{replyFileKind(f.name)}</td>
                <td>{when(f.modified)}</td>
                <td>{size(f.size)}</td>
                <td className="text-right"><Button size="sm" variant="ghost" onClick={() => openFile(f.name)} disabled={busy}>Open</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {payments.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {payments.map((p, i) => (
            <Button key={i} size="sm" variant="secondary" onClick={() => onLoad(p)}>
              {p.payer ?? 'Payment'} {p.paymentNumber ?? ''}
            </Button>
          ))}
        </div>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader><DialogTitle className="break-all">{open?.name}</DialogTitle></DialogHeader>
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs">{open?.text}</pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
