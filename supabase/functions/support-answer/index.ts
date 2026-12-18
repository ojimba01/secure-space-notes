// The support assistant: answers a new support request on its own when the
// request asks how to do something or where something is, and one of the
// Help guides covers it.
//
// The reply says what to do in a sentence or two and attaches the Help
// guide's screenshots for the steps that matter, each with the red ring on
// the control to select (public/help/<guide id>-<step>.jpg). When no guide
// fits, or the request reports something broken, it does not reply and the
// request waits for support as before.
//
// Called by the app straight after a request is opened (src/lib/support.ts).
// Only the person who opened the request can call it, only once, and only
// before anyone has replied. Runs only when ANTHROPIC_API_KEY is set, under the
// same HIPAA BAA as help-assistant. A request may name a client, so nothing
// from it is logged here.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const MODEL = 'claude-opus-5-5';

/** Written as the author of the assistant's replies; matches SUPPORT_ASSISTANT in src/lib/support.ts. */
const ASSISTANT_AUTHOR = '00000000-0000-0000-0000-000000000000';

/** Where the Help guide screenshots are served. A request's own page is used only on these hosts. */
const DEFAULT_SITE = 'https://scmclinicalnotes.com';
const SITE_HOSTS = [/^scmclinicalnotes\.com$/, /^www\.scmclinicalnotes\.com$/, /\.lovable\.app$/, /\.lovableproject\.com$/];

const MAX_PICTURES = 3;
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

const FOOTER = 'This is an automatic reply. If this does not help, reply here and support will follow up.';

const SYSTEM = `You are the support assistant inside Clinical Notes, a case management app for a New Jersey housing program.

A staff member has sent a support request. You receive the request and the Help guides that staff member can see, each with numbered steps. Each step has a screenshot with a red ring around the control to select.

Decide whether one guide answers the request.
- Answer only when the request asks how to do something, or where something is, and one guide clearly covers it. Set guide to that guide's id.
- Set guide to "none" when the request reports an error, something broken, missing or wrong data, a billing or clinical question, an account or access problem, or anything no guide clearly covers. Support will answer those.

When you answer:
- reply: one to three short sentences that tell them what to select, in order, using only the buttons, tabs and pages named in that guide's steps. Do not invent buttons, pages or features. Say the red circles in the pictures show where to select.
- steps: the step numbers whose screenshots show where to select, in order, at most ${MAX_PICTURES}. Include the step with the button they could not find.
- Use plain, standard words. Address the staff member as "you". No greeting, sign-off, headings, lists or markdown.
- Never repeat names, ID numbers or dates from the request.
- Never give clinical, legal or billing advice, and never promise a fix.`;

interface GuideIn {
  id: string;
  title: string;
  audience: 'everyone' | 'admins' | 'superadmins';
  steps: { title: string; text: string }[];
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

/** The site to take screenshots from: the request's own page when it is the app, otherwise the live site. */
function siteFor(pageUrl: string | null): string {
  if (Deno.env.get('APP_URL')) return Deno.env.get('APP_URL')!.replace(/\/$/, '');
  try {
    const u = new URL(pageUrl ?? '');
    if (u.protocol === 'https:' && SITE_HOSTS.some((h) => h.test(u.hostname))) return u.origin;
  } catch {
    // Not a URL: use the live site.
  }
  return DEFAULT_SITE;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: who } = await asCaller.auth.getUser();
  if (!who?.user) return json({ answered: false, reason: 'Not signed in' }, 401);

  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return json({ answered: false, reason: 'Not switched on' });

  let body: { ticketId?: string; guides?: GuideIn[] } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body is answered below.
  }
  if (!body.ticketId) return json({ answered: false, reason: 'No ticket' }, 400);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Only the person who opened it, and only while nobody has replied.
  const { data: ticket } = await admin
    .from('support_tickets')
    .select('id, created_by, title, message, page_url, status')
    .eq('id', body.ticketId)
    .maybeSingle();
  if (!ticket || ticket.created_by !== who.user.id) return json({ answered: false, reason: 'Not found' }, 404);
  if (ticket.status !== 'open') return json({ answered: false, reason: 'Already handled' });
  const { count } = await admin
    .from('support_ticket_messages')
    .select('id', { count: 'exact', head: true })
    .eq('ticket_id', ticket.id);
  if (count) return json({ answered: false, reason: 'Already answered' });

  // The guides the person can see: case managers everyone guides, admins also
  // admins guides, superadmins all of them. The role comes from the database,
  // not from the app.
  const { data: roleRows } = await admin.from('user_roles').select('role').eq('user_id', who.user.id);
  const roles = new Set((roleRows ?? []).map((r: { role: string }) => r.role));
  const sees = (a: string) =>
    a === 'everyone' || (a === 'admins' && (roles.has('admin') || roles.has('superadmin'))) || (a === 'superadmins' && roles.has('superadmin'));
  const guides = (body.guides ?? [])
    .filter(
      (g) =>
        g &&
        typeof g.id === 'string' &&
        /^[a-z0-9-]{1,60}$/.test(g.id) &&
        Array.isArray(g.steps) &&
        g.steps.length > 0 &&
        g.steps.length <= 12 &&
        sees(g.audience),
    )
    .slice(0, 150);
  if (!guides.length) return json({ answered: false, reason: 'No guides' }, 400);

  const list = guides
    .map(
      (g) =>
        `- ${g.id}: ${String(g.title).slice(0, 120)}\n${g.steps
          .map((s, i) => `  ${i + 1}. ${String(s.title).slice(0, 80)}: ${String(s.text).slice(0, 400)}`)
          .join('\n')}`,
    )
    .join('\n');
  let page = '';
  try {
    page = ticket.page_url ? new URL(ticket.page_url).pathname : '';
  } catch {
    // No page.
  }
  const request = [
    ticket.title ? `Title: ${String(ticket.title).slice(0, 200)}` : '',
    `Request: ${String(ticket.message).slice(0, 3000)}`,
    page ? `Page they were on: ${page}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const ids = [...guides.map((g) => g.id), 'none'];

  let choice: { guide: string; steps: number[]; reply: string };
  try {
    const client = new Anthropic({ apiKey: key });
    // Typed loosely because the "default" fallback form is newer than some SDK types.
    const response = (await client.beta.messages.create({
      model: MODEL,
      max_tokens: 1500,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              guide: { type: 'string', enum: ids },
              steps: { type: 'array', items: { type: 'integer' } },
              reply: { type: 'string' },
            },
            required: ['guide', 'steps', 'reply'],
            additionalProperties: false,
          },
        },
      },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content: `Help guides:\n${list}\n\n${request}` }],
    } as unknown as Parameters<typeof client.beta.messages.create>[0])) as Anthropic.Beta.BetaMessage;
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
      return json({ answered: false, reason: 'No answer' });
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    choice = JSON.parse(text);
  } catch (err) {
    const reason =
      err instanceof Anthropic.AuthenticationError
        ? 'The API key was not accepted'
        : err instanceof Anthropic.APIError
          ? `Claude returned ${err.status}`
          : 'Something went wrong';
    return json({ answered: false, reason });
  }

  const guide = guides.find((g) => g.id === choice.guide);
  const reply = String(choice.reply ?? '').trim().slice(0, 1200);
  if (!guide || !reply) return json({ answered: false, reason: 'No guide fits' });

  // The steps to picture: valid, in order, no repeats. When none are named, the last step.
  let steps = [...new Set((choice.steps ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= guide.steps.length))]
    .sort((a, b) => a - b)
    .slice(0, MAX_PICTURES);
  if (!steps.length) steps = [guide.steps.length];

  // Copy each screenshot into the person's own folder, so their login can open it.
  const site = siteFor(ticket.page_url);
  const attachments: { path: string; kind: 'screenshot'; name: string }[] = [];
  for (const n of steps) {
    const name = `${guide.id}-${n}.jpg`;
    try {
      const res = await fetch(`${site}/help/${name}`, { redirect: 'error' });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('image/')) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_PICTURE_BYTES) continue;
      const path = `${ticket.created_by}/support-assistant/${ticket.id}/${name}`;
      const { error } = await admin.storage.from('support-attachments').upload(path, bytes, { contentType: type, upsert: true });
      if (!error) attachments.push({ path, kind: 'screenshot', name: `${guide.title}, step ${n}.jpg` });
    } catch {
      // A missing picture leaves the others.
    }
  }
  // The pictures are the point of the reply; without them, support answers.
  if (!attachments.length) return json({ answered: false, reason: 'No pictures' });

  // A last check that nobody replied while this was being written.
  const { count: since } = await admin
    .from('support_ticket_messages')
    .select('id', { count: 'exact', head: true })
    .eq('ticket_id', ticket.id);
  if (since) return json({ answered: false, reason: 'Already answered' });

  const { error } = await admin.from('support_ticket_messages').insert({
    ticket_id: ticket.id,
    author: ASSISTANT_AUTHOR,
    body: `${reply}\n\n${FOOTER}`,
    from_support: true,
    attachments,
  });
  if (error) return json({ answered: false, reason: 'Could not save the reply' });
  return json({ answered: true, guide: guide.id, steps });
});
