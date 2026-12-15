import type { ArticleSection } from '@/content/docs';

export function ArticleBody({ sections }: { sections: ArticleSection[] }) {
  return (
    <div className="space-y-8">
      {sections.map((section, index) => (
        <section key={section.heading ?? `section-${index}`}>
          {section.heading && (
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              {section.heading}
            </h2>
          )}
          {section.paragraphs && (
            <div className="mt-3 space-y-3">
              {section.paragraphs.map((paragraph, pIndex) => (
                <p
                  key={pIndex}
                  className="text-base leading-7 text-slate-600"
                >
                  {paragraph}
                </p>
              ))}
            </div>
          )}
          {section.bullets && (
            <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-7 text-slate-600">
              {section.bullets.map((bullet, bIndex) => (
                <li key={bIndex}>{bullet}</li>
              ))}
            </ul>
          )}
          {section.code && (
            <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
              <code>{section.code}</code>
            </pre>
          )}
        </section>
      ))}
    </div>
  );
}
