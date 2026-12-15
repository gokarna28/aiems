import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ArticleBody } from '@/components/article-body';
import { BLOG_POSTS, formatPostDate, getBlogPost } from '@/content/blog';

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) return { title: 'Not found — AIEM' };
  return { title: `${post.title} — AIEM Blog`, description: post.excerpt };
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) notFound();

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <Link
        href="/blog"
        className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        All posts
      </Link>
      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
          {post.category}
        </span>
        <span>{formatPostDate(post.date)}</span>
        <span>·</span>
        <span>{post.readMinutes} min read</span>
      </div>
      <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight md:text-4xl">
        {post.title}
      </h1>
      <p className="mt-3 text-lg text-slate-600">{post.excerpt}</p>
      <p className="mt-3 text-sm text-slate-500">By {post.author}</p>
      <div className="mt-8 border-t border-slate-200 pt-8">
        <ArticleBody sections={post.sections} />
      </div>
    </div>
  );
}
