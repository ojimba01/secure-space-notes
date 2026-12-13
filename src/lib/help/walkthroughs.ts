// Walkthroughs: the Help panel's "Show me". Each step names the page to be on,
// the control to circle, and what to say. The person presses the real control;
// the walkthrough waits for that press, then moves on (src/components/help/Walkthrough.tsx).
//
// Targets are found in the page the way a person would find them: by a
// button's words or label, never by a hidden id, so a walkthrough keeps working
// while the page changes around it.

export interface WalkStep {
  /**
   * What the bubble says. Short, one action. A name on the screen goes in
   * [[double brackets]]: the bubble shows it in quotes and in colour, so it is
   * not read as the start of a sentence.
   */
  say: string;
  /** Page to open first, when the step starts somewhere else. */
  route?: string;
  /** The control to circle; null while it is not on screen yet. */
  target: () => Element | null;
  /** Optional: the elements to ring together (a table column), in place of the target's own outline. */
  area?: () => Element[];
  /** 'click': moves on when the circled control is pressed. 'next': shows a Next button. */
  advance: 'click' | 'next';
}

export interface Walkthrough {
  id: string;
  title: string;
  /** Words people use for it, for matching a question without the assistant. */
  keywords: string[];
  steps: WalkStep[];
  /** 'admins': only admins see it in the Help guide. */
  audience?: 'admins';
  /** No way out before the end: no X, and Escape does nothing. */
  required?: boolean;
  /** Each step is read aloud with the browser's own voice. */
  speak?: boolean;
  /** The last step's button. */
  doneLabel?: string;
}

/** Help's own panel and the walkthrough bubble are never what a step points at. */
const ours = (el: Element) => !!el.closest('[data-help-ui]');

const visible = (el: Element) => {
  if (ours(el)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
};

/** The first visible element matching a selector whose words start with the text. */
export function byText(selector: string, text: string | RegExp, root: ParentNode = document): Element | null {
  for (const el of Array.from(root.querySelectorAll(selector))) {
    const words = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const ok = typeof text === 'string' ? words === text || words.startsWith(`${text} `) || words.startsWith(text) : text.test(words);
    if (ok && visible(el)) return el;
  }
  return null;
}

/** The first visible element matching a selector. */
export function first(selector: string, root: ParentNode = document): Element | null {
  for (const el of Array.from(root.querySelectorAll(selector))) if (visible(el)) return el;
  return null;
}

/** The open dialog whose title starts with the text. */
const dialogTitled = (text: string | RegExp) => {
  for (const d of Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))) {
    const title = d.querySelector('h2, [id$="-title"]');
    const words = (title?.textContent ?? '').trim();
    if ((typeof text === 'string' ? words.startsWith(text) : text.test(words)) && visible(d)) return d;
  }
  return null;
};
/** The window on top: the last open one. */
const anyDialog = () => {
  const open = Array.from(document.querySelectorAll('[role="dialog"]')).filter(visible);
  return open[open.length - 1] ?? null;
};

/**
 * How to bill: every step, read aloud, with no way out before the end. It
 * starts by itself the first time an admin opens Billing, and the How to bill
 * button on the Billing page plays it again (src/components/help/BillingTour.tsx).
 */
const billTile = (name: string) => byText('button[aria-pressed]', name);
const inSheet = (selector: string) => first(`[role="dialog"] ${selector}`);
const claimList = (view: 'bill' | 'waiting' | 'paid') => first(`[data-claim-list="${view}"]`);

/** The admin dashboard, shown to admins before How to bill. */
export const DASHBOARD_TOUR: Walkthrough = {
  id: 'dashboard-tour',
  title: 'How to use the dashboard',
  audience: 'admins',
  keywords: ['admin dashboard', 'intake calls', 'review', 'hsp', 'forms to review', 'touchpoints'],
  required: true,
  speak: true,
  doneLabel: 'Got it',
  steps: [
    {
      say: 'Turn on your sound. The [[Admin dashboard]] is the first place to check each day.',
      route: '/admin',
      target: () => byText('h1', 'Admin dashboard'),
      advance: 'next',
    },
    {
      say: '[[Intake calls]] follows each new member from the first call to a reviewed intake. Each tab is one step.',
      target: () => first('[data-tutorial="intake-stages"] [role="tablist"]'),
      advance: 'next',
    },
    { say: 'Press [[Not called yet]].', target: () => first('[data-intake-tab="not_called"]'), advance: 'click' },
    {
      say: 'The list shows new members nobody has called yet. Choose a staff member for each one, then press [[Send to staff]].',
      target: () => first('[data-tutorial="intake-stages"]'),
      advance: 'next',
    },
    { say: 'Press [[Waiting on client]].', target: () => first('[data-intake-tab="waiting"]'), advance: 'click' },
    {
      say: 'The list shows members a staff member called who did not answer, with each call and the next follow-up.',
      target: () => first('[data-tutorial="intake-stages"]'),
      advance: 'next',
    },
    { say: 'Press [[Ready for review]].', target: () => first('[data-intake-tab="review"]'), advance: 'click' },
    {
      say: 'When a staff member completes an intake, the member moves to this list.',
      target: () => first('[data-tutorial="intake-stages"]'),
      advance: 'next',
    },
    {
      say: 'Press [[Intake]] or [[HSP]] to open the form and check it.',
      target: () => first('[data-intake-list="review"] [data-form-chip="Intake"]') ?? first('[data-tutorial="intake-stages"]'),
      advance: 'next',
    },
    {
      say: 'When both forms are correct, press [[Mark reviewed]]. The member moves to [[Reviewed]].',
      target: () => byText('[data-intake-list="review"] button', 'Mark reviewed') ?? first('[data-intake-tab="reviewed"]'),
      advance: 'next',
    },
    { say: '[[Add client]] adds a new member to [[Not called yet]].', target: () => byText('button', 'Add client'), advance: 'next' },
    {
      say: '[[Forms to review]] lists each Intake and HSP that staff completed in the last 30 days.',
      target: () => first('[data-dashboard="forms"]'),
      advance: 'next',
    },
    { say: '[[HSPs]] lists the HSPs that are overdue or due within 5 days.', target: () => first('[data-dashboard="hsps"]'), advance: 'next' },
    {
      say: '[[Urgent claims]] lists the billing periods that are past or close to the last day to bill.',
      target: () => first('[data-dashboard="claims"]'),
      advance: 'next',
    },
    {
      say: '[[Touchpoints]] shows each case manager, their clients, and how many clients are behind on visits.',
      target: () => first('[data-dashboard="touchpoints"]'),
      advance: 'next',
    },
    {
      say: 'To see this tour again, press [[How to use the dashboard]].',
      target: () => byText('button', 'How to use the dashboard'),
      advance: 'next',
    },
  ],
};

/** The Revenue section of Billing, shown the first time someone opens it. */
export const REVENUE_TOUR: Walkthrough = {
  id: 'revenue-tour',
  title: 'How to read revenue',
  keywords: ['revenue', 'expected', 'collected', 'lost income', 'pending income'],
  required: true,
  speak: true,
  doneLabel: 'Got it',
  steps: [
    {
      say: 'Turn on your sound. [[Revenue]] shows the money you expected and the money you collected.',
      target: () => first('[data-tour="revenue-tab"]'),
      advance: 'next',
    },
    { say: 'This box shows what you billed this month and what you expected to bill.', target: () => first('[data-revenue="this-month"]'), advance: 'next' },
    { say: 'This box shows the claims you marked as paid this month.', target: () => first('[data-revenue="collected"]'), advance: 'next' },
    { say: '[[Waiting on the MCO]] shows the claims you marked as billed that are not paid yet.', target: () => first('[data-revenue="waiting"]'), advance: 'next' },
    { say: '[[By month]] shows two months back, this month and three months ahead.', target: () => first('[data-revenue="by-month"]'), advance: 'next' },
    {
      say: 'The [[Expected]] column shows what you should bill each month.',
      target: () => first('[data-revenue="by-month"] th[data-col="expected"]'),
      area: () => Array.from(document.querySelectorAll('[data-revenue="by-month"] [data-col="expected"]')),
      advance: 'next',
    },
    {
      say: 'The [[Collected]] column shows what was paid each month.',
      target: () => first('[data-revenue="by-month"] th[data-col="collected"]'),
      area: () => Array.from(document.querySelectorAll('[data-revenue="by-month"] [data-col="collected"]')),
      advance: 'next',
    },
    { say: 'Press [[Analyze lost and pending income]].', target: () => first('[data-tour="analyze-income"]'), advance: 'click' },
    { say: '[[Pending income]] is money you can still bill. Bill it before the last day to bill.', target: () => first('[data-revenue="pending-income"]'), advance: 'next' },
    { say: '[[Lost income]] is money past the last day to bill. It can no longer be billed.', target: () => first('[data-revenue="lost-income"]'), advance: 'next' },
    { say: 'Press a month to see each member in it.', target: () => first('[data-revenue-section="claimable"] tbody tr') ?? first('[data-revenue-section="claimable"]'), advance: 'next' },
    { say: 'Press [[Back to current revenue]] to go back.', target: () => first('[data-revenue="back"]'), advance: 'click' },
    { say: 'To see this tour again, press [[How to read revenue]].', target: () => byText('button', 'How to read revenue'), advance: 'next' },
  ],
};

export const BILLING_TOUR: Walkthrough = {
  id: 'billing-tour',
  title: 'How to bill',
  audience: 'admins',
  keywords: ['bill', 'billing', 'claim', 'availity', 'paid', 'payment', 'denied'],
  required: true,
  speak: true,
  doneLabel: 'Got it',
  steps: [
    {
      say: 'Turn on your sound. This tour shows you how to bill, one step at a time.',
      route: '/billing',
      target: () => byText('h1', 'Billing'),
      advance: 'next',
    },
    { say: '[[Billing]] is here in the left menu.', target: () => first('[data-tutorial="billing-nav"]'), advance: 'next' },
    { say: 'Press [[Bill now]].', route: '/billing', target: () => billTile('Bill now'), advance: 'click' },
    {
      say: 'The list shows the members to bill next. Members with billing cycles that are about to expire are at the top.',
      target: () => claimList('bill'),
      advance: 'next',
    },
    { say: 'Press a member’s name to open their [[Billing]] tab.', target: () => first('[data-claim-member]'), advance: 'click' },
    {
      say: 'The top of the tab shows billing details, such as the diagnosis code and the HCPCS code.',
      target: () => first('[data-billing-details]'),
      advance: 'next',
    },
    {
      say: 'The [[Status]] column shows whether each billing period is [[Not billed]], [[Billed]] or [[Paid]].',
      target: () => first('[data-billing-periods] th[data-col="status"]'),
      area: () => Array.from(document.querySelectorAll('[data-billing-periods] [data-col="status"]')),
      advance: 'next',
    },
    { say: 'Press [[Bill]] to open the claim sheet.', target: () => first('[data-claim-bill]'), advance: 'click' },
    {
      say: 'The claim sheet shows every box in the order Availity asks for it. Eligibility comes first, then the claim.',
      target: () => dialogTitled(/Claim sheet/),
      advance: 'next',
    },
    { say: 'Press the copy button beside a box, then paste it into Availity.', target: () => inSheet('button[aria-label^="Copy "]'), advance: 'click' },
    { say: 'The orange boxes are the ones you need to confirm are correct.', target: () => inSheet('.border-orange-400'), advance: 'next' },
    { say: 'Submit the claim in Availity.', target: () => byText('[role="dialog"] h3', '2. File the claim'), advance: 'next' },
    {
      say: 'Come back here and press [[Mark as billed]]. The claim moves from the [[Bill now]] list to the [[Waiting for payment]] list.',
      target: () => byText('[role="dialog"] button', 'Mark as billed'),
      advance: 'click',
    },
    {
      say: 'Press [[Waiting for payment]].',
      route: '/billing',
      target: () => billTile('Waiting for payment'),
      advance: 'click',
    },
    {
      say: 'The list shows the claims you marked as billed. They stay here until you mark them as paid.',
      target: () => claimList('waiting'),
      advance: 'next',
    },
    {
      say: 'When the payment arrives, press [[Paid]]. The claim moves to [[Paid this month]].',
      target: () => byText('table button', 'Paid') ?? claimList('waiting'),
      advance: 'next',
    },
    {
      say: 'If the claim is denied, press [[Denied]]. The claim goes back to [[Bill now]].',
      target: () => byText('table button', 'Denied') ?? claimList('waiting'),
      advance: 'next',
    },
    { say: 'Press [[Paid this month]].', target: () => billTile('Paid this month'), advance: 'click' },
    { say: 'The list shows the claims you marked as paid this month.', target: () => claimList('paid'), advance: 'next' },
    { say: 'To see this tour again, press [[How to bill]].', target: () => byText('button', 'How to bill'), advance: 'next' },
  ],
};

export const WALKTHROUGHS: Walkthrough[] = [
  DASHBOARD_TOUR,
  BILLING_TOUR,
  {
    id: 'start-intake',
    title: 'Start an intake',
    keywords: ['intake', 'start intake', 'new client call', 'called the client', 'reached', 'client intake'],
    // Every way there is, one after another: the card of a client waiting on
    // their call, Blank forms, and the client's record.
    steps: [
      {
        say: 'There are three ways to start an intake. Way 1: press Start intake on the card of a client awaiting their intake call.',
        route: '/?view=clients',
        target: () => byText('button', 'Start intake'),
        advance: 'next',
      },
      {
        say: 'Way 2: in Blank forms, press Client Intake, then choose the client.',
        route: '/?view=forms',
        target: () => first('[aria-label="Fill out the Client Intake"]'),
        advance: 'next',
      },
      {
        say: 'Way 3: from the client’s record. Open the client by pressing their row.',
        route: '/?view=clients',
        target: () => first('[aria-label^="Open "][role="button"]'),
        advance: 'click',
      },
      {
        say: 'Press the Forms tab.',
        target: () => byText('[role="tab"]', 'Forms'),
        advance: 'click',
      },
      {
        say: 'Press Begin on the Client Intake row.',
        target: () => {
          for (const row of Array.from(document.querySelectorAll('.forms-row-wide'))) {
            if (!/Client Intake/.test(row.textContent ?? '')) continue;
            const begin = byText('button', /^(Begin|Continue|Edit)$/, row);
            if (begin) return begin;
          }
          return null;
        },
        advance: 'click',
      },
      {
        say: 'Fill in the Client Intake. Nothing is saved while this walkthrough runs.',
        target: () => dialogTitled('Client Intake') ?? anyDialog(),
        advance: 'next',
      },
    ],
  },
  {
    id: 'close-out-client',
    title: 'Close out a client',
    keywords: ['close out', 'stop calling', 'remove', 'no longer', 'x', 'not calling', 'close case', 'awaiting'],
    steps: [
      {
        say: 'Press the X on the client’s card.',
        route: '/?view=clients',
        target: () => first('[aria-label^="Close out "]'),
        advance: 'click',
      },
      {
        say: 'Choose why you are closing them out.',
        target: () => first('[role="alertdialog"] [role="radiogroup"]'),
        advance: 'click',
      },
      {
        say: 'Press Close out.',
        target: () => byText('[role="alertdialog"] button', 'Close out'),
        advance: 'click',
      },
    ],
  },
  {
    id: 'add-touchpoint',
    title: 'Add a touchpoint',
    keywords: ['touchpoint', 'visit', 'log a visit', 'phone call', 'contact'],
    steps: [
      {
        say: 'Press Add touchpoint.',
        route: '/?view=compliance',
        target: () => byText('button', 'Add touchpoint'),
        advance: 'click',
      },
      {
        say: 'Choose the client, the date and how you met, then save.',
        target: () => anyDialog(),
        advance: 'next',
      },
    ],
  },
  {
    id: 'clinical-note',
    title: 'Write a clinical note',
    keywords: ['note', 'clinical note', 'progress note', 'write a note', 'generate'],
    steps: [
      {
        say: 'Open the client by pressing their row.',
        route: '/?view=clients',
        target: () => first('[aria-label^="Open "][role="button"]'),
        advance: 'click',
      },
      {
        say: 'Press the Touchpoints tab.',
        target: () => byText('[role="tab"]', 'Touchpoints'),
        advance: 'click',
      },
      {
        say: 'Press Clinical note.',
        target: () => byText('button', 'Clinical note'),
        advance: 'click',
      },
      {
        say: 'Answer each question, then press Generate note.',
        target: () => anyDialog(),
        advance: 'next',
      },
    ],
  },
  {
    id: 'upload-document',
    title: 'Upload a document',
    keywords: ['upload', 'document', 'file', 'scan', 'pdf', 'attach'],
    steps: [
      {
        say: 'Open the client by pressing their row.',
        route: '/?view=clients',
        target: () => first('[aria-label^="Open "][role="button"]'),
        advance: 'click',
      },
      {
        say: 'Press Upload documents.',
        target: () => byText('button', 'Upload documents'),
        advance: 'click',
      },
      {
        say: 'Drop the files here or choose them.',
        target: () => anyDialog(),
        advance: 'next',
      },
    ],
  },
];

export const walkthroughById = (id: string | null | undefined) => WALKTHROUGHS.find((w) => w.id === id) ?? null;

/** Best walkthrough for a question by its words, when the assistant is not available. */
export function matchByWords(question: string): Walkthrough | null {
  const q = ` ${question.toLowerCase()} `;
  let best: Walkthrough | null = null;
  let score = 0;
  for (const w of WALKTHROUGHS) {
    let s = 0;
    for (const k of [w.title.toLowerCase(), ...w.keywords]) if (q.includes(k.length <= 2 ? ` ${k} ` : k)) s += k.length;
    if (s > score) {
      score = s;
      best = w;
    }
  }
  return best;
}
