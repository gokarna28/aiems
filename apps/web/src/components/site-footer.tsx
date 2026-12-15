import Link from 'next/link';

const COLUMNS = [
  {
    title: 'Product',
    links: [
      { href: '/product', label: 'Product overview' },
      { href: '/solutions', label: 'Solutions' },
      { href: '/pricing', label: 'Pricing' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { href: '/docs', label: 'Documentation' },
      { href: '/blog', label: 'Blog' },
    ],
  },
  {
    title: 'Account',
    links: [
      { href: '/signup', label: 'Create account' },
      { href: '/login', label: 'Sign in' },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 md:grid-cols-4">
        <div>
          <div className="text-lg font-bold tracking-tight">AIEM</div>
          <p className="mt-2 max-w-xs text-sm text-slate-600">
            AI operations assistant for e-commerce merchants. Connect your
            stores, see what needs attention, and act with approval.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <div className="text-sm font-semibold text-slate-900">
              {column.title}
            </div>
            <ul className="mt-3 space-y-2">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-slate-600 hover:text-slate-900"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-200">
        <div className="mx-auto max-w-6xl px-6 py-5 text-xs text-slate-500">
          © 2026 AIEM. AI e-commerce operations assistant.
        </div>
      </div>
    </footer>
  );
}
