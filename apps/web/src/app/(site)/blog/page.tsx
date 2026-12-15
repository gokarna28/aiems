import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { BLOG_POSTS, formatPostDate } from '@/content/blog';

export const metadata: Metadata = {
  title: 'Blog — AIEM',
  description:
    'Notes on e-commerce operations, product updates, and guides from the AIEM team.',
};

export default function BlogPage() {
  const posts = [...BLOG_POSTS].sort((a, b) => (a.date < b.date ? 1 : -1));

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Blog</h1>
      <p className="mt-4 text-lg text-slate-600">
        Notes on e-commerce operations, product updates, and guides from the
        AIEM team.
      </p>

      <div className="mt-10 space-y-4">
        {posts.map((post) => (
          <Link key={post.slug} href={`/blog/${post.slug}`}>
            <Card className="bg-white transition-colors hover:border-slate-400">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                    {post.category}
                  </span>
                  <span>{formatPostDate(post.date)}</span>
                  <span>·</span>
                  <span>{post.readMinutes} min read</span>
                </div>
                <CardTitle className="mt-2">{post.title}</CardTitle>
                <CardDescription>{post.excerpt}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
