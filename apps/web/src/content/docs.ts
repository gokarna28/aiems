export interface ArticleSection {
  heading?: string;
  paragraphs?: string[];
  bullets?: string[];
  code?: string;
}

export interface DocArticle {
  slug: string;
  title: string;
  description: string;
  category: string;
  updated: string;
  sections: ArticleSection[];
}

export const DOCS: DocArticle[] = [
  {
    slug: 'getting-started',
    title: 'Getting started with AIEM',
    description:
      'Create your account, set up a workspace, connect a store, and review your first insights.',
    category: 'Basics',
    updated: '2026-12-01',
    sections: [
      {
        heading: 'What you need',
        bullets: [
          'A store on WooCommerce, Shopify, Laravel, Next.js, or a custom platform.',
          'Read access to products, orders, and stock data.',
          'An email address for your account.',
        ],
      },
      {
        heading: 'Create your account',
        paragraphs: [
          'Open the sign up page and enter your name, email, and password. After you verify your email, you can sign in.',
        ],
      },
      {
        heading: 'Create a workspace',
        paragraphs: [
          'A workspace holds your stores, products, orders, and team. The first time you sign in, AIEM asks for a workspace name and slug. You can create more workspaces later from the workspace menu.',
        ],
      },
      {
        heading: 'Connect your first store',
        paragraphs: [
          'Open Stores and click Add store. Enter your WooCommerce store name and website URL. A pairing code appears on the connection page. Install the AIEMS WooCommerce plugin in WordPress and enter the code there. See Connect your store for the full steps.',
        ],
      },
      {
        heading: 'Review your dashboard',
        paragraphs: [
          'After the first sync, the overview shows sales, stock, and open alerts. Check Alerts to see the problems AIEM found. Nothing changes on your store until you approve it.',
        ],
      },
    ],
  },
  {
    slug: 'connect-your-store',
    title: 'Connect your store',
    description:
      'Add a WooCommerce store, get a pairing code, and connect the WordPress plugin.',
    category: 'Integrations',
    updated: '2026-12-16',
    sections: [
      {
        heading: 'Supported platform',
        paragraphs: [
          'WooCommerce is the first supported platform. A store can belong to only one workspace.',
        ],
      },
      {
        heading: 'Add the store',
        paragraphs: [
          'Open Stores and click Add store. Enter the store name and the full WooCommerce website URL. AIEM checks the URL and your plan, then creates the store in pending status.',
        ],
      },
      {
        heading: 'Use the pairing code',
        paragraphs: [
          'The connection page shows a one-time pairing code. The code expires after 15 minutes. Install and activate the AIEMS WooCommerce plugin in WordPress, open the AIEMS menu, enter the code, and click Connect.',
        ],
      },
      {
        heading: 'Check the connection',
        paragraphs: [
          'After the plugin pairs, the store status changes to connected. The plugin receives a store API key and webhook secret. These values stay on your WordPress site.',
        ],
        code: 'POST /api/v1/pairing/complete\nContent-Type: application/json',
      },
      {
        heading: 'If the code expires',
        paragraphs: [
          'Open the store connection page and click Generate pairing code. A new code replaces the old code. Then enter the new code in the plugin.',
        ],
      },
    ],
  },
  {
    slug: 'api-keys-and-webhooks',
    title: 'API keys and webhooks',
    description:
      'Keep keys scoped to one store and verify that each webhook event is genuine.',
    category: 'Integrations',
    updated: '2026-11-20',
    sections: [
      {
        heading: 'Scoped keys',
        paragraphs: [
          'Each store has its own API key. A key works only for that store. Do not share one key between stores.',
        ],
      },
      {
        heading: 'Webhook secret',
        paragraphs: [
          'AIEM signs each webhook event with the store secret. Verify the signature on your side before you trust the event. If a secret leaks, rotate it and update your store.',
        ],
      },
      {
        heading: 'Retries and errors',
        paragraphs: [
          'A failed event can be sent again. AIEM stores the error message on the store record, so you can find the cause quickly.',
        ],
      },
    ],
  },
  {
    slug: 'alerts-and-daily-digest',
    title: 'Alerts and the daily digest',
    description:
      'See what needs attention and get a short summary each day.',
    category: 'Operations',
    updated: '2026-11-12',
    sections: [
      {
        heading: 'What alerts cover',
        bullets: [
          'Low stock on products that still sell.',
          'Slow-moving stock that ties up money.',
          'Failed orders and failed sync runs.',
          'Large changes in sales or refunds.',
        ],
      },
      {
        heading: 'Alert levels',
        paragraphs: [
          'Each alert has a level: info, warning, or critical. Critical alerts are the ones that need action today. Open an alert to see the data behind it.',
        ],
      },
      {
        heading: 'Daily digest',
        paragraphs: [
          'The digest is a short summary of sales, stock, and alerts. It is sent once a day to the email address you set in workspace settings.',
        ],
      },
    ],
  },
  {
    slug: 'approvals',
    title: 'Review and approve actions',
    description:
      'AIEM proposes changes. You decide if they run on your store.',
    category: 'Operations',
    updated: '2026-11-12',
    sections: [
      {
        heading: 'How an approval works',
        bullets: [
          'AIEM finds a problem and drafts a proposed action.',
          'The action waits in Approvals with the reason and the expected result.',
          'A workspace member approves or rejects the action.',
          'Only approved actions run. Each result is logged.',
        ],
      },
      {
        heading: 'Which stores can run actions',
        paragraphs: [
          'Some platforms allow write access. Others are read-only. If the store is read-only, AIEM shows you the steps to apply the change yourself.',
        ],
      },
      {
        heading: 'Audit trail',
        paragraphs: [
          'Each approval, rejection, and run result is stored with the user and the time. You can use this log to check what changed.',
        ],
      },
    ],
  },
  {
    slug: 'plans-and-usage',
    title: 'Plans, limits, and usage',
    description:
      'Understand what each plan includes and how AIEM counts your usage.',
    category: 'Billing',
    updated: '2026-12-01',
    sections: [
      {
        heading: 'Plan limits',
        paragraphs: [
          'Each plan sets a limit on stores, users, AI units, API requests, and storage. The current plan and usage are shown in workspace settings.',
        ],
      },
      {
        heading: 'AI units',
        paragraphs: [
          'One AI unit is one AI request to the assistant. Webhook events and normal dashboard views do not use AI units.',
        ],
      },
      {
        heading: 'Upgrades',
        paragraphs: [
          'To move to a higher plan, open the pricing page and compare the plans. An admin can change the plan on your workspace.',
        ],
      },
    ],
  },
];

export function getDoc(slug: string): DocArticle | undefined {
  return DOCS.find((doc) => doc.slug === slug);
}
