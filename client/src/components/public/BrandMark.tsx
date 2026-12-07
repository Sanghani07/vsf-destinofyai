import { cn } from '@/lib/utils';
import { useState } from 'react';

/**
 * Brand wordmark with a small animated glyph. Used in the public navbar
 * and the auth pages.
 */
export function BrandMark({ className }: { className?: string }) {
  const [error, setError] = useState(false);

  return (
    <div className={cn('flex items-center gap-2', className)}>
      {!error ? (
        <img 
          src="/logo-sm.png"
          alt="DestinofyAI"
          onError={() => setError(true)}
          className="h-9 w-9 object-contain brightness-110 contrast-110 drop-shadow-sm" 
        />
      ) : (
        <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg gradient-teal text-primary-foreground shadow-soft">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <path d="M12 21s-7-6.5-7-12a7 7 0 1 1 14 0c0 5.5-7 12-7 12Z" />
            <circle cx="12" cy="9" r="2.2" />
          </svg>
        </span>
      )}
      <span className="text-xl font-bold tracking-tight text-white">DestinofyAI</span>

    </div>
  );
}
