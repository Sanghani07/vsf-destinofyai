import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandMark } from './BrandMark';
import { useScrolled } from '@/hooks/useScrolled';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// Public-facing nav only exposes "Sign in". Hospitals are onboarded by
// DestinofyAI ops — there is no self-service registration.

// Anchor links live on the landing page. The `anchor` key is the section id;
// at render time we prefix it with `/` when we're NOT on the landing route so
// clicking from /blog (or any other public page) navigates back home first.
const anchorLinks = [
  { anchor: 'how-it-works', label: 'How it works' },
  { anchor: 'features', label: 'Features' },
  { anchor: 'hospitals', label: 'For hospitals' },
  { anchor: 'our-story', label: 'Blog' },
  { anchor: 'faq', label: 'FAQ' },
];

export function PublicNav() {
  const scrolled = useScrolled(8);
  const [isOpen, setIsOpen] = useState(false);
  const location = useLocation();
  const onLanding = location.pathname === '/';
  const anchorHref = (a: string) => (onLanding ? `#${a}` : `/#${a}`);

  return (
    <>
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-50 transition-all duration-300',
          scrolled || isOpen
            ? 'border-b border-white/10 bg-[#020617] backdrop-blur-md'
            : 'border-b border-transparent bg-transparent',
        )}
      >
        <div className="container flex h-16 items-center justify-between">
          <Link to="/" aria-label="DestinofyAI home" className="z-50">
            <BrandMark />
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden items-center gap-7 md:flex" aria-label="Main">
            {anchorLinks.map((l) => (
              <a
                key={l.anchor}
                href={anchorHref(l.anchor)}
                className="text-sm font-medium text-slate-400 transition-colors hover:text-white"
              >
                {l.label}
              </a>
            ))}
          </nav>

          {/* Desktop Actions */}
          <div className="hidden items-center gap-2 md:flex">
            <Button
              asChild
              size="sm"
              className="gradient-teal text-primary-foreground rounded-full px-6 shadow-glow transition-all hover:scale-105 active:scale-95"
            >
              <Link to="/login">
                Sign in
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          {/* Mobile Toggle */}
          <button
            onClick={() => setIsOpen(!isOpen)}
            className="relative z-50 flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-white md:hidden"
            aria-label="Toggle menu"
          >
            {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Menu Overlay - MOVED OUTSIDE HEADER */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-[9999] md:hidden">
            {/* Dark Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOpen(false)}
              className="absolute inset-0 bg-black/90"
            />
            
            {/* Compact Dropdown Card */}
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ type: 'spring', damping: 20, stiffness: 300 }}
              style={{ backgroundColor: '#05070a' }}
              className="absolute top-[72px] right-4 left-4 z-50 overflow-hidden rounded-2xl border border-white/10 p-5 shadow-[0_20px_50px_rgba(0,0,0,0.5)] md:hidden"
            >
              {/* Internal Close Button */}
              <button 
                onClick={() => setIsOpen(false)}
                className="absolute top-4 right-4 p-1.5 rounded-full bg-white/5 text-slate-400 hover:text-white transition-colors"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>

              <nav className="flex flex-col gap-4">
                <div className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-mono">Navigation</div>
                <div className="grid gap-1">
                  {anchorLinks.map((l) => (
                    <a
                      key={l.anchor}
                      href={anchorHref(l.anchor)}
                      onClick={() => setIsOpen(false)}
                      className="flex h-9 items-center text-sm font-medium text-slate-300 hover:text-white transition-colors"
                    >
                      {l.label}
                    </a>
                  ))}
                </div>
                
                <div className="mt-2 flex flex-col gap-3 border-t border-white/5 pt-5">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-mono">Account</div>
                  <Link
                    to="/login"
                    onClick={() => setIsOpen(false)}
                    className="flex h-10 items-center justify-center rounded-lg gradient-teal text-xs font-bold text-primary-foreground shadow-lg px-6 active:scale-95 transition-transform"
                  >
                    Sign in
                  </Link>
                </div>
              </nav>

              <div className="mt-6 text-center border-t border-white/5 pt-3">
                 <p className="text-[9px] text-slate-600 tracking-wider">
                   © {new Date().getFullYear()} DESTINOFYAI
                 </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
