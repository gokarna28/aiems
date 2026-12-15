import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ArticleBody } from '@/components/article-body';
import { DOCS, getDoc } from '@/content/docs';

export function generateStaticParams() {
  return DOCS.map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const doc = getDoc(slug);
  if (!doc) return { title: 'Not found — AIEM' };
  return { title: `${doc.title} — AIEM Docs`, description: doc.description };
}

export default async function DocPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const doc = getDoc(slug);
  if (!doc) notFound();

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <Link
        href="/docs"
        className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        All documentation
      </Link>
      <div className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {doc.category}
      </div>
      <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">
        {doc.title}
      </h1>
      <p className="mt-3 text-lg text-slate-600">{doc.description}</p>
      <div className="mt-8 border-t border-slate-200 pt-8">
        <ArticleBody sections={doc.sections} />
      </div>
    </div>
  );
}
