import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition';
import { cn } from '@/lib/utils';
import type { PublicDestination } from '@/lib/api/publicNav';

interface Props {
  destinations: PublicDestination[];
  onSubmit: (query: string) => void;
  isSubmitting?: boolean;
  language?: string;
  placeholder?: string;
}

function score(item: PublicDestination, q: string): number {
  const qq = q.toLowerCase().trim();
  if (!qq) return 0;
  const name = item.name.toLowerCase();
  if (name === qq) return 100;
  if (name.startsWith(qq)) return 60;
  if (name.includes(qq)) return 40;
  if (item.aliases?.some((a) => a.toLowerCase().startsWith(qq))) return 30;
  if (item.aliases?.some((a) => a.toLowerCase().includes(qq))) return 20;
  return 0;
}

export function SearchBar({ destinations, onSubmit, isSubmitting, language = 'en-US', placeholder = 'Where to? Try cardiology, x-ray, Dr. Mehta…' }: Props) {
  const [value, setValue] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const speech = useSpeechRecognition({
    language,
    onResult: (transcript) => {
      setValue(transcript);
      // Auto-submit on a final voice result.
      if (transcript.trim()) {
        onSubmit(transcript.trim());
      }
    },
  });

  // Reflect interim transcript in the input while listening.
  useEffect(() => {
    if (speech.listening && speech.transcript) setValue(speech.transcript);
  }, [speech.listening, speech.transcript]);

  // Click outside closes the suggestions.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setShowSuggestions(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const suggestions = useMemo(() => {
    if (!value.trim()) return [];
    return destinations
      .map((d) => ({ d, s: score(d, value) }))
      .filter(({ s }) => s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map(({ d }) => d);
  }, [destinations, value]);

  const submit = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setShowSuggestions(false);
    onSubmit(trimmed);
  };

  const onMicClick = () => {
    if (!speech.supported) return;
    if (speech.listening) speech.stop();
    else speech.start();
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-2 rounded-2xl border bg-card p-1.5 pl-4 shadow-soft">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setShowSuggestions(true);
          }}
          onFocus={() => setShowSuggestions(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit(value);
            }
          }}
          placeholder={placeholder}
          className="flex-1 bg-transparent text-sm placeholder:text-muted-foreground/80 focus:outline-none"
          aria-label="Destination search"
          autoComplete="off"
          spellCheck={false}
        />
        {value && !speech.listening && (
          <button
            type="button"
            onClick={() => {
              setValue('');
              inputRef.current?.focus();
            }}
            className="rounded-full p-1 text-muted-foreground hover:bg-secondary"
            aria-label="Clear"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {speech.supported && (
          <button
            type="button"
            onClick={onMicClick}
            disabled={isSubmitting}
            aria-label={speech.listening ? 'Stop listening' : 'Voice search'}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
              speech.listening
                ? 'bg-destructive text-destructive-foreground animate-pulse'
                : 'bg-secondary text-foreground hover:bg-accent',
            )}
          >
            {speech.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <Button
          size="sm"
          disabled={!value.trim() || isSubmitting}
          onClick={() => submit(value)}
          className="gradient-teal text-primary-foreground"
        >
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Go'}
        </Button>
      </div>

      {showSuggestions && suggestions.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 shadow-elevate">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  setValue(s.name);
                  submit(s.name);
                }}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <span className="truncate font-medium">{s.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{s.type}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
