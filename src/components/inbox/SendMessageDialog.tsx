// Admins send a saved how-to message, with an optional screenshot, to staff
// (src/lib/staffMessages.ts). The screenshot can be pasted or chosen, and
// circled before sending.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Loader2, PenLine, Send, X } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/components/AuthProvider';
import { ScreenshotMarkup } from '@/components/support/ScreenshotMarkup';
import { loadRecipients, sendStaffMessage, uploadMessageImage, type Recipient } from '@/lib/staffMessages';

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

interface Props {
  open: boolean;
  senderId: string;
  senderName: string;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
}

export const SendMessageDialog: React.FC<Props> = ({ open, senderId, senderName, onOpenChange, onSent }) => {
  const { toast } = useToast();
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [people, setPeople] = useState<Recipient[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [marking, setMarking] = useState<HTMLCanvasElement | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || people) return;
    loadRecipients()
      .then(setPeople)
      .catch(() => setPeople([]));
  }, [open, people]);

  // A fresh form each time it opens.
  useEffect(() => {
    if (open) return;
    setChosen(new Set());
    setTitle('');
    setText('');
    setImage((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
  }, [open]);

  const everyone = !!people?.length && chosen.size === people.length;
  const toggle = (id: string) =>
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const setPicture = (blob: Blob) =>
    setImage((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { blob, url: URL.createObjectURL(blob) };
    });

  const onPaste = (e: React.ClipboardEvent) => {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    setPicture(file);
  };

  const startMarkup = async () => {
    if (!image) return;
    try {
      setMarking(await blobToCanvas(image.blob));
    } catch {
      toast({ title: 'Could not open that image for drawing', variant: 'destructive' });
    }
  };

  const canSend = useMemo(() => !!title.trim() && chosen.size > 0 && !sending, [title, chosen, sending]);

  const send = async () => {
    if (!user) return;
    setSending(true);
    try {
      const imagePath = image ? await uploadMessageImage(user.id, image.blob) : null;
      await sendStaffMessage({ senderId, senderName, recipientIds: [...chosen], title, text, imagePath });
      toast({ title: chosen.size === 1 ? 'Message sent' : `Message sent to ${chosen.size} people` });
      onSent();
      onOpenChange(false);
    } catch (e) {
      toast({ title: 'Message not sent', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Dialog open={open && !marking} onOpenChange={(o) => !sending && onOpenChange(o)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onPaste={onPaste}>
          <DialogHeader>
            <DialogTitle>New message</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>To</Label>
                {!!people?.length && (
                  <button
                    type="button"
                    className="text-xs text-primary underline-offset-2 hover:underline"
                    onClick={() => setChosen(everyone ? new Set() : new Set(people.map((p) => p.id)))}
                  >
                    {everyone ? 'Clear all' : 'Select all'}
                  </button>
                )}
              </div>
              <div className="grid max-h-40 grid-cols-1 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                {people === null ? (
                  <p className="p-2 text-sm text-muted-foreground">Loading.</p>
                ) : people.length === 0 ? (
                  <p className="p-2 text-sm text-muted-foreground">No staff found.</p>
                ) : (
                  people.map((p) => (
                    <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                      <Checkbox checked={chosen.has(p.id)} onCheckedChange={() => toggle(p.id)} />
                      {p.name}
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="staff-message-title">Title</Label>
              <Input
                id="staff-message-title"
                value={title}
                maxLength={120}
                placeholder="Where to restart an authorization"
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="staff-message-text">Message</Label>
              <Textarea id="staff-message-text" rows={5} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label>Screenshot</Label>
              {image ? (
                <div className="space-y-2">
                  <img src={image.url} alt="Screenshot" className="max-h-72 w-full rounded-md border object-contain" />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => void startMarkup()}>
                      <PenLine className="mr-1 h-4 w-4" />
                      Draw
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                      <ImagePlus className="mr-1 h-4 w-4" />
                      Replace
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setImage((old) => {
                          if (old) URL.revokeObjectURL(old.url);
                          return null;
                        })
                      }
                    >
                      <X className="mr-1 h-4 w-4" />
                      Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full flex-col items-center gap-1 rounded-md border border-dashed px-4 py-6 text-sm text-muted-foreground hover:bg-muted/40"
                  title="Choose an image, or paste one"
                >
                  <ImagePlus className="h-5 w-5" />
                  Add screenshot
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setPicture(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
              Cancel
            </Button>
            <Button onClick={() => void send()} disabled={!canSend}>
              {sending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {marking && (
        <ScreenshotMarkup
          image={marking}
          hint="Circle what staff should look at, then select Attach."
          onCancel={() => setMarking(null)}
          onSave={(png) => {
            setPicture(png);
            setMarking(null);
          }}
        />
      )}
    </>
  );
};
