import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '@/components/shared/brand-mark';

/** Fallback route view for unrecognized paths. */
export function NotFoundPage() {
  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-14 sm:h-16 max-w-5xl items-center px-4 sm:px-6">
          <Link to="/">
            <BrandMark compact />
          </Link>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-4 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
          404
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          The requested route does not exist in the current application shell.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white hover:bg-slate-800 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Return to Portal Entry</span>
        </Link>
      </main>
    </div>
  );
}
