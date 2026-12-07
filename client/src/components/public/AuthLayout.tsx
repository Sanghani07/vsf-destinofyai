import { ArrowLeft, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  children: ReactNode;
  /** Bullet copy for the brand panel — keep them short. */
  bullets?: string[];
  eyebrow?: string;
  headline?: string;
  subline?: string;
  /** When set, renders a "← Back" link at the top of the left brand
   *  panel. Pass "/" + "Back to home" on the sign-in page. */
  backHref?: string;
  backLabel?: string;
}

/**
 * Two-column auth layout. Left panel = brand + value prop on desktop,
 * collapses to a thin banner on mobile. Right column hosts the form card.
 */
import { PublicNav } from './PublicNav';

export function AuthLayout({
  children,
  bullets,
  eyebrow = 'Indoor navigation',
  headline = 'Get patients to their destination, in seconds.',
  subline = 'Set up your hospital in minutes. Patients scan a QR, ask, and walk.',
  backHref,
  backLabel = 'Back',
}: Props) {
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#020617] flex flex-col items-center justify-center p-4">
      <PublicNav />
      
      {/* Deep, Subtle Ambient Background */}
      <div className="absolute inset-0 z-0">
        <div className="absolute top-[-20%] left-[-10%] w-[70%] h-[70%] rounded-full bg-indigo-900/10 blur-[150px]" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[70%] h-[70%] rounded-full bg-slate-900/20 blur-[150px]" />
        
        {/* Extreme-minimal grid overlay */}
        <div 
          className="absolute inset-0 opacity-[0.02]" 
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '48px 48px' }} 
        />
      </div>

      <div className="relative z-10 w-full max-w-6xl grid lg:grid-cols-[1fr_440px] gap-8 lg:gap-12 items-center pt-16 pb-2">
        {/* Left Side: Professional Brand Content */}
        <div className="hidden lg:flex flex-col gap-6 animate-fade-in">
          <div className="space-y-4">
            {backHref && (
              <Link
                to={backHref}
                className="flex w-fit items-center gap-1.5 text-sm text-slate-400 transition-colors hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel}
              </Link>
            )}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-slate-400 text-[10px] uppercase tracking-widest font-mono">
              <Sparkles className="h-3 w-3 text-cyan-500/50" />
              {eyebrow}
            </div>
            <h2 className="text-5xl font-semibold tracking-tight text-white leading-[1.15]">
              {headline.split('.').map((part, i) => (
                <span key={i} className="block text-white/95 last:text-white/60">{part}{i === 0 ? '.' : ''}</span>
              ))}
            </h2>
            <p className="text-lg text-slate-500 leading-relaxed max-w-md">
              {subline}
            </p>

            {bullets && (
              <div className="mt-8 space-y-4">
                {bullets.map((b, i) => (
                  <div key={i} className="flex items-center gap-4 text-slate-400 group/item">
                    <div className="h-1.5 w-1.5 rounded-full bg-cyan-500/50 group-hover/item:bg-cyan-400 transition-colors" />
                    <span className="text-sm tracking-wide">{b}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-8 pt-8 border-t border-white/5">
             <p className="text-sm text-slate-500">
               Trusted by next-gen medical centers for seamless patient flow.
             </p>
          </div>
        </div>

        {/* Right Side: The Form Card */}
        <div className="relative group">
          {/* Outer deep-glow effect */}
          <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500/20 to-slate-500/20 rounded-[2rem] blur-2xl opacity-0 group-hover:opacity-100 transition duration-1000" />
          
          <main className="relative flex flex-col bg-[#050810]/80 backdrop-blur-3xl border border-white/5 rounded-[2rem] overflow-hidden shadow-[0_0_50px_-12px_rgba(0,0,0,0.5)]">
            <div className="p-8">
              <div className="animate-slide-up">
                {children}
              </div>
            </div>

            {/* Subtle bottom accent */}
            <div className="h-1.5 w-full bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />
          </main>
        </div>
      </div>
    </div>
  );
}
