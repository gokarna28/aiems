import type { ArticleSection } from './docs';

export interface BlogPost {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  author: string;
  category: string;
  readMinutes: number;
  sections: ArticleSection[];
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: 'why-aiem-asks-before-it-acts',
    title: 'Why AIEM asks before it acts',
    excerpt:
      'An assistant that changes your store without a check is a risk. Here is how our approval step works.',
    date: '2026-11-18',
    author: 'The AIEM Team',
    category: 'Product',
    readMinutes: 4,
    sections: [
      {
        paragraphs: [
          'Most stores do not need more reports. They need clear next steps. But a next step that runs by itself can cost money when it is wrong.',
          'So AIEM is built around one rule: the assistant proposes, and a person approves.',
        ],
      },
      {
        heading: 'The problem with silent automation',
        paragraphs: [
          'A stock level can be wrong. A discount can cut a margin to zero. A product can be active in one store and hidden in another. If an automated job changes data on a bad input, the store pays for it.',
        ],
      },
      {
        heading: 'How approval works',
        bullets: [
          'AIEM reads sales, stock, and orders, then finds a problem.',
          'It drafts a concrete action and shows the reason and the expected result.',
          'The action waits in the Approvals page until a workspace member approves or rejects it.',
          'Approved actions run and write a result to the log.',
        ],
      },
      {
        heading: 'When you want speed',
        paragraphs: [
          'You can still move fast. The Approvals page puts the full context on one screen, so a decision takes a few seconds. And every decision leaves a record, so your team can learn from it.',
        ],
      },
    ],
  },
  {
    slug: 'find-stockouts-before-they-happen',
    title: 'Find stockouts before they happen',
    excerpt:
      'Low stock is easy to miss when it sits in a product list. Here are the signals AIEM watches.',
    date: '2026-11-04',
    author: 'The AIEM Team',
    category: 'Operations',
    readMinutes: 5,
    sections: [
      {
        paragraphs: [
          'A stockout rarely starts on the day it happens. The warning signs show up days or weeks earlier, spread across orders, stock levels, and product pages.',
        ],
      },
      {
        heading: 'Signals that matter',
        bullets: [
          'Selling speed over the last 7 and 30 days.',
          'Days of cover left at the current speed.',
          'Restock lead time recorded for the supplier.',
          'Open backorders and cancelled orders on the same product.',
        ],
      },
      {
        heading: 'What AIEM does with them',
        paragraphs: [
          'AIEM compares selling speed with days of cover and raises an alert when the stock will run out before a normal restock can arrive. The alert names the product, the store, and the suggested quantity.',
          'From there, you can approve a reorder note or send the list to your supplier.',
        ],
      },
      {
        heading: 'Start small',
        paragraphs: [
          'Connect one store and watch the first week of alerts. Most merchants find two or three products that need attention right away.',
        ],
      },
    ],
  },
  {
    slug: 'connect-woocommerce-the-right-way',
    title: 'Connect WooCommerce the right way',
    excerpt:
      'A short guide to API keys, webhooks, and the checks that prevent sync errors.',
    date: '2026-10-21',
    author: 'The AIEM Team',
    category: 'Integrations',
    readMinutes: 6,
    sections: [
      {
        paragraphs: [
          'WooCommerce is one of the most common platforms we connect. The setup is short, but a few details prevent most problems.',
        ],
      },
      {
        heading: 'Use a dedicated key',
        paragraphs: [
          'Create a read key for AIEM in WooCommerce. Give it read access to products, orders, and stock. Do not reuse the key from another plugin.',
        ],
      },
      {
        heading: 'Add the webhook',
        paragraphs: [
          'Point the WooCommerce webhook to the AIEM ingest endpoint and paste the store secret. Send events for order creation, order updates, and product stock changes.',
        ],
      },
      {
        heading: 'Check the first sync',
        paragraphs: [
          'After the first sync, open the store in AIEM. The status must say connected, and the last sync time must be recent. If the status says error, read the message and check the key permissions first.',
        ],
      },
    ],
  },
  {
    slug: 'release-notes-november-2026',
    title: 'Release notes: November 2026',
    excerpt:
      'Platform settings for admins, a searchable audit log, and faster store status checks.',
    date: '2026-11-28',
    author: 'The AIEM Team',
    category: 'Product update',
    readMinutes: 3,
    sections: [
      {
        paragraphs: [
          'This month we finished the admin side of AIEM and made daily operations faster.',
        ],
      },
      {
        heading: 'Platform settings',
        paragraphs: [
          'Platform admins can now edit platform settings in one place. Each change is saved by category and written to the audit log.',
        ],
      },
      {
        heading: 'Audit log',
        paragraphs: [
          'The audit log lists every important action with the actor, the resource, and the time. You can filter by actor type, category, and search text.',
        ],
      },
      {
        heading: 'Store status checks',
        paragraphs: [
          'Store status checks now show the last error message next to each store, so you can find a failed sync without opening a report.',
        ],
      },
    ],
  },
  {
    slug: 'run-multi-store-operations-from-one-dashboard',
    title: 'Run multi-store operations from one dashboard',
    excerpt:
      'See stock, orders, and alerts across stores, and act on the store that needs help first.',
    date: '2026-10-09',
    author: 'The AIEM Team',
    category: 'Guides',
    readMinutes: 5,
    sections: [
      {
        paragraphs: [
          'When you run more than one store, the hard part is not the data. It is knowing which store needs attention today.',
        ],
      },
      {
        heading: 'One workspace for all stores',
        paragraphs: [
          'Add each store to the same workspace. Each store keeps its own API key and webhook secret, and each store shows its own status and last error.',
        ],
      },
      {
        heading: 'Compare and prioritise',
        paragraphs: [
          'The overview shows sales, stock, and alerts for the active workspace. Use Alerts to see every store on one list, sorted by level. Critical issues from any store appear first.',
        ],
      },
      {
        heading: 'Keep control',
        paragraphs: [
          'Each proposed action names its store, so approvals never leave you guessing where a change will run. Reject an action if the store is not ready for it.',
        ],
      },
    ],
  },
];

export function getBlogPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug);
}

export function formatPostDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
