import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ScanLine,
  Sparkles,
  MapPin,
  MessageSquare,
  Mic,
  Languages,
  Accessibility,
  Building2,
  Activity,
  Shield,
  Compass,
  Cpu,
  Award,
  Trophy,
  Rocket,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PublicNav } from '@/components/public/PublicNav';
import { BrandMark } from '@/components/public/BrandMark';
import { Hero3DMap } from '@/components/public/Hero3DMap';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';

export function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
      <PublicNav />

      <Hero />
      <HowItWorks />
      <Features />
      <Hospitals />
      <OurStory />
      <FAQ />
      <Footer />
    </div>
  );
}

/* ---------------------------------- FAQ ---------------------------------- */

function FAQ() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="relative bg-secondary/20 py-24 sm:py-32">
      <div className="container max-w-4xl">
        <SectionHeading
          eyebrow="FAQ"
          title="Frequently Asked Questions"
          subtitle="Everything you need to know about DestinofyAI"
        />

        <div className="mt-16 flex flex-col gap-4">
          {faqs.map((faq, i) => (
            <div
              key={i}
              className={cn(
                "group overflow-hidden rounded-2xl border transition-all duration-300",
                openIndex === i 
                  ? "border-primary/40 bg-card shadow-elevate" 
                  : "border-border/70 bg-background/50 hover:border-primary/20"
              )}
            >
              <button
                onClick={() => setOpenIndex(openIndex === i ? null : i)}
                className="flex w-full items-center justify-between p-6 text-left"
              >
                <span className={cn(
                  "text-base font-semibold transition-colors duration-300",
                  openIndex === i ? "text-primary" : "text-foreground group-hover:text-primary/80"
                )}>
                  {faq.question}
                </span>
                <motion.span
                  animate={{ rotate: openIndex === i ? 180 : 0 }}
                  className="ml-4 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/50 text-muted-foreground"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </motion.span>
              </button>
              
              <AnimatePresence initial={false}>
                {openIndex === i && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeInOut" }}
                  >
                    <div className="border-t border-border/40 p-6 pt-0 text-sm leading-relaxed text-muted-foreground">
                      {faq.answer}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const faqs = [
  {
    question: "How does DestinofyAI work without GPS?",
    answer: "DestinofyAI uses a QR code-based system. Users scan QR codes placed at key locations, and our system provides step-by-step text directions based on the building's floor plans and pre-mapped paths.",
  },
  {
    question: "What's required to set up DestinofyAI for our hospital?",
    answer: "You need digital floor plans of your building, an admin account to upload and verify paths, and QR codes placed at navigation points. Our AI assists with path generation, and setup typically takes 1-2 weeks.",
  },
  {
    question: 'Do users need to install any app or sign up?',
    answer:
      'No. Patients simply scan the QR code at the entrance from their phone’s camera — no app install, no account, no sign-up. They get directions instantly and can close the browser tab once they’ve reached their destination.',
  },
  {
    question: "Is DestinofyAI accessible for elderly or visually impaired users?",
    answer: "Absolutely. Our text-based directions are simple and clear. We also support text-to-speech for visually impaired users, and the large QR codes are easy to scan.",
  },
  {
    question: "How accurate are the navigation instructions?",
    answer: "All paths are verified by hospital administrators before going live. Our AI suggests routes, but human verification ensures 99% accuracy and accounts for real-world conditions.",
  },
  {
    question: "Can we update paths when construction or renovations occur?",
    answer: "Yes, administrators can easily update paths, mark areas as temporarily unavailable, and add new locations through the admin dashboard at any time.",
  },
];

/* ---------------------------------- Hero ---------------------------------- */

function HeroVisualizer() {
  const text = "Where is cardiology?";
  const [displayText, setDisplayText] = useState("");
  const [phase, setPhase] = useState(0); 

  useEffect(() => {
    let currentText = "";
    let i = 0;
    
    const startSequence = () => {
      setDisplayText("");
      setPhase(0);
      currentText = "";
      i = 0;
      
      const typingInterval = setInterval(() => {
        if (i < text.length) {
          currentText += text[i];
          setDisplayText(currentText);
          i++;
        } else {
          clearInterval(typingInterval);
          setTimeout(() => setPhase(1), 500);
        }
      }, 50);
      return typingInterval;
    };

    let typingInterval = startSequence();
    
    // Loop the entire animation every 15 seconds
    const loop = setInterval(() => {
      clearInterval(typingInterval);
      typingInterval = startSequence();
    }, 15000);
    
    return () => {
      clearInterval(typingInterval);
      clearInterval(loop);
    };
  }, []);

  useEffect(() => {
    if (phase > 0 && phase < 5) {
      const timer = setTimeout(() => setPhase(p => p + 1), 600);
      return () => clearTimeout(timer);
    }
  }, [phase]);

  return (
    <div className="relative h-[400px] sm:h-[500px] lg:h-[600px] w-full mt-8 lg:mt-0 lg:ml-8 animate-fade-in flex items-center justify-center">
      <AnimatePresence mode="wait">
        {phase < 5 ? (
          <motion.div 
            key="chat"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-md relative rounded-2xl border border-border/70 bg-background/60 p-1.5 shadow-elevate backdrop-blur z-20"
          >
            <div className="rounded-xl bg-secondary/60 p-6 flex flex-col gap-4">
              <div className="flex items-center gap-1.5 mb-2">
                <span className="h-3 w-3 rounded-full bg-destructive/70" />
                <span className="h-3 w-3 rounded-full bg-warning/80" />
                <span className="h-3 w-3 rounded-full bg-success/70" />
                <span className="ml-3 text-sm text-muted-foreground">DestinofyAI Assistant</span>
              </div>
              
              {/* User Input */}
              <div className="rounded-lg bg-background p-4 text-base shadow-soft">
                <div className="text-xs text-muted-foreground mb-1">You asked</div>
                <div className="font-medium flex items-center min-h-[24px]">
                  {displayText}
                  {phase === 0 && (
                    <motion.span 
                      animate={{ opacity: [1, 0] }} 
                      transition={{ repeat: Infinity, duration: 0.6 }} 
                      className="w-2 h-5 bg-primary ml-1 inline-block"
                    />
                  )}
                </div>
              </div>

              {/* Route Container */}
              <AnimatePresence>
                {phase >= 1 && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: 'auto' }}
                    className="rounded-lg gradient-subtle p-4 text-sm"
                  >
                    <div className="text-xs uppercase tracking-wide text-primary mb-2">Route · 2 min</div>
                    <ol className="space-y-3 text-sm">
                      {phase >= 2 && (
                        <motion.li initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-3">
                          <span className="font-mono text-xs text-muted-foreground mt-0.5">01</span>
                          Walk straight 20m down the main corridor
                        </motion.li>
                      )}
                      {phase >= 3 && (
                        <motion.li initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-3">
                          <span className="font-mono text-xs text-muted-foreground mt-0.5">02</span>
                          Take Lift A to the 2nd floor
                        </motion.li>
                      )}
                      {phase >= 4 && (
                        <motion.li initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-3">
                          <span className="font-mono text-xs text-muted-foreground mt-0.5">03</span>
                          Turn right — Cardiology is on your left
                        </motion.li>
                      )}
                    </ol>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        ) : (
          <motion.div 
            key="map"
            initial={{ opacity: 0, scale: 0.9, filter: "blur(10px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            transition={{ duration: 1, ease: "easeOut" }}
            className="absolute inset-0 w-full h-full flex items-center justify-center"
          >
            <Hero3DMap />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative isolate flex min-h-[100svh] items-center pt-24 pb-12 overflow-hidden">
      {/* Soft radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-[5] [background:radial-gradient(40%_50%_at_50%_50%,hsl(var(--background))_0%,transparent_80%)]"
      />

      <div className="container grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
        {/* Left Side: Text Content */}
        <div className="max-w-xl text-left z-10 pt-10 lg:pt-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur-sm animate-fade-in">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Next-gen indoor wayfinding
          </span>

          <h1 className="mt-7 text-4xl font-semibold tracking-tight sm:text-5xl md:text-6xl lg:text-[4.2rem] lg:leading-[1.1]">
            <span className="block">Never get lost</span>
            <span className="block text-gradient mt-1">indoors again.</span>
          </h1>

          <p className="mt-6 text-base text-muted-foreground sm:text-lg">
            Hardware-free navigation for complex spaces. Visitors scan a QR code at the entrance, search for their destination, and get a smooth turn-by-turn route directly on their phone.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row gap-4">
            <Button asChild size="lg" className="gradient-teal text-primary-foreground shadow-elevate w-full sm:w-auto">
              <Link to="/login">
                Sign in
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="bg-background/60 backdrop-blur-sm w-full sm:w-auto">
              <a href="#how-it-works">See how it works</a>
            </Button>
          </div>

          <p className="mt-6 text-xs text-muted-foreground">
            No app to install · Works on every smartphone · Sub-second routing
          </p>
          
          {/* Trust signals moved under the text for left alignment */}
          <div className="mt-12 flex gap-8 sm:gap-12">
            {trustStats.map((s, i) => (
              <div
                key={s.label}
                className="animate-slide-up"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <div className="text-2xl font-semibold tracking-tight text-foreground">{s.value}</div>
                <div className="mt-1 text-xs text-muted-foreground">{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Side: Visualizer Sequence */}
        <HeroVisualizer />
      </div>
    </section>
  );
}

const trustStats = [
  { value: '<2s', label: 'Avg. response time' },
  { value: '100+', label: 'Concurrent patients' },
  { value: '∞', label: 'Languages, via AI' },
] as const;

/* ------------------------------- How it works ------------------------------ */

function HowItWorks() {
  return (
    <section id="how-it-works" className="relative bg-background py-24 sm:py-32">
      <div className="container max-w-[1300px]">
        <SectionHeading
          eyebrow="How it works"
          title="From entrance to destination, in three taps."
          subtitle="No downloads, no logins, no learning curve. Patients just point, ask, and walk."
        />

        <div className="mt-16 grid gap-6 md:grid-cols-3">
          {steps.map((step, i) => (
            <StepCard key={step.title} step={step} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}

const steps = [
  {
    icon: ScanLine,
    title: 'Scan the QR',
    body:
      'A QR code at every entrance places the patient on the map automatically. No manual location selection required.',
  },
  {
    icon: MessageSquare,
    title: 'Ask anything',
    body:
      'Type or speak: "cardiology", "Dr. Mehta", "X-Ray". Our AI understands typos, synonyms, and 100+ languages.',
  },
  {
    icon: MapPin,
    title: 'Walk to it',
    body:
      'Animated turn-by-turn directions on the floor plan, with lift / stairs guidance and accessibility filters.',
  },
] as const;

function StepCard({ step, index }: { step: (typeof steps)[number]; index: number }) {
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-border/70 bg-card p-6 shadow-soft transition-all',
        'hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elevate',
      )}
    >
      <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-primary/5 blur-2xl transition-opacity group-hover:opacity-80" />

      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl gradient-teal text-primary-foreground">
          <step.icon className="h-5 w-5" />
        </span>
        <span className="text-xs font-mono font-medium uppercase tracking-widest text-muted-foreground">
          Step {String(index + 1).padStart(2, '0')}
        </span>
      </div>

      <h3 className="mt-5 text-lg font-semibold tracking-tight">{step.title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
    </div>
  );
}

/* --------------------------------- Features -------------------------------- */

function Features() {
  return (
    <section id="features" className="relative bg-secondary/40 py-24 sm:py-32">
      <div className="container max-w-[1300px]">
        <SectionHeading
          eyebrow="Features"
          title="Built for the messiness of real hospitals."
          subtitle="Pretty floor plans aren't enough. Patients arrive stressed, in a rush, and don't speak the same language."
        />

        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f, i) => (
            <div
              key={f.title}
              className="rounded-2xl border border-border/70 bg-background p-6 shadow-soft transition-all hover:border-primary/30 hover:shadow-elevate"
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <f.icon className="h-4 w-4" />
              </div>
              <h3 className="mt-4 text-base font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const features = [
  {
    icon: Languages,
    title: 'Multilingual by default',
    body:
      'Hindi, Gujarati, Marathi, Tamil, and more. Select your language and navigation steps speak back to you in your own language.',
  },
  {
    icon: Accessibility,
    title: 'Accessibility first',
    body:
      'Wheelchair? Walking with a cane? Toggle accessibility mode and routes avoid stairs automatically.',
  },
  {
    icon: Mic,
    title: 'Voice or text',
    body:
      'Tap the mic and speak the destination — “Cardiology”, “Dr. Mehta”, “X-Ray”. Great for elderly patients, parents holding a child, or anyone in a hurry.',
  },
  {
    icon: Activity,
    title: 'Faster than signage',
    body:
      'Sub-2-second responses, smooth pan-zoom maps, animated polylines. Feels native, not like a kiosk.',
  },
  {
    icon: Building2,
    title: 'Multi-floor aware',
    body:
      'Lifts, stairs, ramps and skywalks are first-class. The system knows when to send patients to floor 2 vs the basement.',
  },
  {
    icon: Shield,
    title: 'Hospital-grade isolation',
    body:
      'Strict data isolation per hospital, secure file uploads, full audit logs, and encrypted sessions. Your data stays your data.',
  },
] as const;

/* -------------------------------- Hospitals -------------------------------- */

function Hospitals() {
  return (
    <section id="hospitals" className="relative bg-background py-24 sm:py-32">
      <div className="container max-w-6xl">
        <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-card p-8 shadow-elevate sm:p-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full gradient-teal opacity-20 blur-3xl"
          />
          <div className="relative grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                For hospitals & clinics
              </span>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
                Your floor plans, navigation-ready in <span className="text-primary">a single afternoon</span>.
              </h2>
              <p className="mt-4 text-base text-muted-foreground">
                Upload your floor plan PNG. Our AI extracts every room, corridor and lift. Review the
                result, place the entrance QR — and you're live.
              </p>

              <ul className="mt-6 space-y-2.5 text-sm">
                {hospitalBullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    <span className="text-muted-foreground">{b}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" className="gradient-teal text-primary-foreground">
                  <Link to="/login">
                    Sign in
                    <ArrowRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg">
                  <a href="mailto:hello@destinofy.ai">Talk to us</a>
                </Button>
              </div>
            </div>

            <div className="relative">
              <PreviewCard />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const hospitalBullets = [
  'Strict per-hospital data isolation — staff never see other hospitals\' data',
  'AI extracts rooms automatically; admins fine-tune in the graph editor',
  'Audit logs, role-based access, super-admin oversight built in',
  'Scales to 100+ concurrent patients without lag',
];

function PreviewCard() {
  return (
    <div className="relative rounded-2xl border border-border/70 bg-background/60 p-1.5 shadow-elevate backdrop-blur">
      <div className="rounded-xl bg-secondary/60 p-4">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-destructive/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-warning/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-success/70" />
          <span className="ml-3 text-xs text-muted-foreground">destinofy.ai/navigate</span>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-lg bg-background p-3 text-sm shadow-soft">
            <div className="text-xs text-muted-foreground">You asked</div>
            <div className="mt-0.5 font-medium">Where is cardiology?</div>
          </div>
          <div className="rounded-lg gradient-subtle p-3 text-sm">
            <div className="text-xs uppercase tracking-wide text-primary">Route · 2 min</div>
            <ol className="mt-2 space-y-1.5 text-sm">
              <li className="flex items-start gap-2">
                <span className="font-mono text-xs text-muted-foreground">01</span>
                Walk straight 20m down the main corridor
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-xs text-muted-foreground">02</span>
                Take Lift A to the 2nd floor
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-xs text-muted-foreground">03</span>
                Turn right — Cardiology is on your left
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- Footer --------------------------------- */

function Footer() {
  const [contactOpen, setContactOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen]  = useState(false);
  const [termsOpen, setTermsOpen]      = useState(false);

  const linkCls = 'text-sm text-slate-400 hover:text-primary transition-colors text-left';
  const btnLinkCls = `${linkCls} bg-transparent border-0 p-0 cursor-pointer`;

  return (
    <>
      <footer className="relative border-t border-white/5 bg-[#020617] pt-20 pb-10">
        <div className="container">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-4 lg:gap-8">

            {/* Brand column */}
            <div className="flex flex-col gap-6">
              <BrandMark />
              <p className="max-w-xs text-sm leading-relaxed text-slate-400">
                AI-powered indoor navigation for healthcare facilities. Making hospitals easier to navigate for everyone.
              </p>
              <div className="flex gap-3">
                {/* Phone → contact modal */}
                <button onClick={() => setContactOpen(true)} className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white transition-all" aria-label="Contact us">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z" /></svg>
                </button>
                {/* Email → contact modal */}
                <button onClick={() => setContactOpen(true)} className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white transition-all" aria-label="Email us">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                </button>
                {/* Location — decorative */}
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/5 text-slate-400">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" /></svg>
                </span>
              </div>
            </div>

            {/* Links columns */}
            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-3">

              {/* Product */}
              <div className="flex flex-col gap-4">
                <h4 className="text-sm font-semibold text-white">Product</h4>
                <nav className="flex flex-col gap-2.5">
                  <a href="#features"    className={linkCls}>Features</a>
                  <a href="#how-it-works" className={linkCls}>How It Works</a>
                  <a href="#hospitals"   className={linkCls}>Use Cases</a>
                  <a href="/login"       className={linkCls}>Sign In</a>
                </nav>
              </div>

              {/* Resources */}
              <div className="flex flex-col gap-4">
                <h4 className="text-sm font-semibold text-white">Resources</h4>
                <nav className="flex flex-col gap-2.5">
                  <a href="#faq"       className={linkCls}>FAQ</a>
                  <a href="#our-story" className={linkCls}>Our Story</a>
                  <a href="#hospitals" className={linkCls}>For Hospitals</a>
                  <button onClick={() => setContactOpen(true)} className={btnLinkCls}>Support</button>
                </nav>
              </div>

              {/* Company */}
              <div className="flex flex-col gap-4">
                <h4 className="text-sm font-semibold text-white">Company</h4>
                <nav className="flex flex-col gap-2.5">
                  <a href="#our-story" className={linkCls}>About Us</a>
                  <button onClick={() => setContactOpen(true)} className={btnLinkCls}>Contact</button>
                  <button onClick={() => setPrivacyOpen(true)}  className={btnLinkCls}>Privacy Policy</button>
                  <button onClick={() => setTermsOpen(true)}    className={btnLinkCls}>Terms of Service</button>
                </nav>
              </div>
            </div>
          </div>

          {/* Bottom bar */}
          <div className="mt-20 flex flex-col items-center justify-between gap-6 border-t border-white/5 pt-10 sm:flex-row">
            <p className="text-xs text-slate-500">
              © {new Date().getFullYear()} DestinofyAI. All rights reserved.
            </p>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              Made with <span className="text-red-500">❤️</span> for better healthcare navigation
            </div>
          </div>
        </div>
      </footer>

      {contactOpen && <ContactModal onClose={() => setContactOpen(false)} />}
      {privacyOpen && <PolicyModal title="Privacy Policy" onClose={() => setPrivacyOpen(false)}><PrivacyContent /></PolicyModal>}
      {termsOpen   && <PolicyModal title="Terms of Service" onClose={() => setTermsOpen(false)}><TermsContent /></PolicyModal>}
    </>
  );
}

/* ─── Contact Modal ─────────────────────────────────────────────────────────── */

function ContactModal({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.post('/api/public/contact', form);
      setDone(true);
    } catch {
      setError('Something went wrong. Please try again or email us directly at destinofyai@gmail.com');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0f172a] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Contact Us</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors text-xl leading-none">✕</button>
        </div>

        {done ? (
          <div className="py-8 text-center">
            <div className="mb-3 text-4xl">✅</div>
            <p className="font-semibold text-white">Message sent!</p>
            <p className="mt-1 text-sm text-slate-400">We'll get back to you soon.</p>
            <button onClick={onClose} className="mt-6 rounded-xl bg-primary px-6 py-2 text-sm font-semibold text-white hover:bg-primary/90 transition-colors">Close</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-400">Name *</label>
                <input required value={form.name} onChange={set('name')} placeholder="Saurabh" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50" />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-400">Phone</label>
                <input value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50" />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-400">Email *</label>
              <input required type="email" value={form.email} onChange={set('email')} placeholder="you@hospital.com" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-400">Message *</label>
              <textarea required rows={4} value={form.message} onChange={set('message')} placeholder="Tell us about your hospital or ask a question…" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none" />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button type="submit" disabled={submitting} className="mt-1 rounded-xl py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60" style={{ background: '#0e7490' }}>
              {submitting ? 'Sending…' : 'Send Message'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ─── Policy Modal ───────────────────────────────────────────────────────────── */

function PolicyModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div className="w-full max-w-lg max-h-[80vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0f172a] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors text-xl leading-none">✕</button>
        </div>
        <div className="prose prose-sm prose-invert max-w-none text-slate-300">
          {children}
        </div>
      </div>
    </div>
  );
}

function PrivacyContent() {
  return (
    <div className="flex flex-col gap-4 text-sm text-slate-300 leading-relaxed">
      <p className="text-xs text-slate-500">Last updated: June 2026</p>
      <section><h3 className="mb-1 font-semibold text-white">1. Information We Collect</h3><p>We collect name and email for admin accounts, OTP codes for authentication, and anonymous navigation queries (e.g. "Cardiology") submitted by hospital patients. Patient queries are not linked to any personal identity.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">2. How We Use It</h3><p>To provide indoor navigation, send OTP verification emails, respond to contact form enquiries, and improve route accuracy.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">3. Data Sharing</h3><p>We do not sell or share your personal data with third parties for marketing. Navigation query logs are anonymised and used only for service improvement.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">4. Data Retention</h3><p>Admin account data is retained while the account is active. Navigation logs are retained for up to 90 days. Contact form submissions are retained for up to 12 months.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">5. Your Rights</h3><p>You may request deletion of your data at any time by emailing <span className="text-primary">destinofyai@gmail.com</span>.</p></section>
    </div>
  );
}

function TermsContent() {
  return (
    <div className="flex flex-col gap-4 text-sm text-slate-300 leading-relaxed">
      <p className="text-xs text-slate-500">Last updated: June 2026</p>
      <section><h3 className="mb-1 font-semibold text-white">1. Service Description</h3><p>DestinofyAI provides an AI-powered indoor navigation platform for healthcare facilities. Hospital administrators may register, configure floor maps, and generate QR codes for patient use.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">2. Admin Responsibilities</h3><p>Admins are responsible for the accuracy of floor plan data, room names, and navigation graphs uploaded to the platform. DestinofyAI is not liable for navigation errors arising from incorrect data.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">3. Patient Use</h3><p>Patients use DestinofyAI by scanning QR codes placed by the hospital. No patient account or personal data is required.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">4. Acceptable Use</h3><p>You agree not to use DestinofyAI for any unlawful purpose or to upload inaccurate, misleading, or harmful content.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">5. Disclaimer</h3><p>DestinofyAI is provided "as is". We do not guarantee uninterrupted availability or error-free navigation in all hospital layouts.</p></section>
      <section><h3 className="mb-1 font-semibold text-white">6. Contact</h3><p>For questions about these terms, email <span className="text-primary">destinofyai@gmail.com</span>.</p></section>
    </div>
  );
}

/* ------------------------------- Our Story -------------------------------- */

function OurStory() {
  return (
    <section id="our-story" className="relative overflow-hidden bg-background py-24 sm:py-32">
      {/* Ambient glow blobs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 top-1/4 h-96 w-96 rounded-full gradient-teal opacity-[0.08] blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 bottom-10 h-80 w-80 rounded-full bg-primary opacity-[0.08] blur-3xl"
      />

      <div className="relative container max-w-4xl">
        <SectionHeading
          eyebrow="Our Story"
          title="The Journey Behind DestinofyAI"
          subtitle="From a simple question to a platform recognised at India's leading innovation showcases."
        />

        <div className="relative mt-20">
          {/* Gradient timeline line — muted at top, primary toward the bottom */}
          <div
            aria-hidden="true"
            className="absolute left-6 top-6 bottom-6 w-px bg-gradient-to-b from-border via-primary/30 to-primary/70 sm:left-7"
          />

          <ol className="space-y-14">
            {milestones.map((m) => {
              const Icon = m.icon;
              return (
                <li key={m.title} className="relative pl-20 sm:pl-24">
                  {/* Icon marker */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute left-0 top-0 flex h-12 w-12 items-center justify-center rounded-full border-2 transition-all sm:h-14 sm:w-14',
                      m.featured
                        ? 'border-primary bg-primary text-primary-foreground shadow-[0_0_32px_-4px_hsl(var(--primary))]'
                        : 'border-border bg-card text-muted-foreground',
                    )}
                  >
                    <Icon className={cn(m.featured ? 'h-6 w-6' : 'h-5 w-5')} />
                  </span>

                  {m.featured ? (
                    <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-6 sm:p-8">
                      {/* Decorative blob inside the card */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full gradient-teal opacity-25 blur-2xl"
                      />
                      <div className="relative">
                        <div className="mb-2 flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-primary">
                          <Sparkles className="h-3 w-3" />
                          Proudest milestone
                        </div>
                        <p className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                          {m.title}
                        </p>
                        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground sm:text-base">
                          {m.body}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{m.title}</h3>
                      <p className="mt-2 max-w-prose text-base leading-relaxed text-muted-foreground">
                        {m.body}
                      </p>
                      {m.tags && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {m.tags.map((t) => (
                            <span
                              key={t}
                              className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary"
                            >
                              <Sparkles className="h-3 w-3" />
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>

          {/* Closing vision */}
          <div className="mt-16 pl-20 sm:pl-24">
            <span
              aria-hidden="true"
              className="block font-serif text-7xl leading-none text-primary/40"
            >
              &ldquo;
            </span>
            <p className="-mt-6 text-xl font-medium italic leading-snug text-foreground/90 sm:text-2xl">
              To become India's leading AI-powered indoor navigation platform, transforming
              the way people move through spaces.
            </p>
            <span
              aria-hidden="true"
              className="mt-1 block text-right font-serif text-7xl leading-none text-primary/40"
            >
              &rdquo;
            </span>
            {/* Negative top margin pulls "Our vision" up into the empty
                area below the closing quote's high-sitting glyph. */}
            <div className="-mt-10 flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground">
              <span className="h-px w-8 bg-primary/50" />
              Our vision
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface Milestone {
  icon: LucideIcon;
  title: string;
  body: string;
  tags?: string[];
  featured?: boolean;
}

const milestones: Milestone[] = [
  {
    icon: Compass,
    title: 'An everyday problem',
    body:
      "People often struggle to find their way inside large buildings — hospitals, college campuses, airports, museums, malls. Getting lost indoors causes confusion, stress, and wasted time. We asked one question: what if indoor navigation could be as easy as Google Maps outdoors?",
  },
  {
    icon: Cpu,
    title: 'From concept to system',
    body:
      "Built with innovation and purpose, DestinofyAI is an AI-powered indoor navigation system. A QR scan reveals where you are; type a destination and you get the shortest route on your phone. Simple, fast, no app install — accessible to everyone without technical setup.",
  },
  {
    icon: Award,
    title: "Recognised at India's innovation showcases",
    body:
      'Presenting DestinofyAI in front of innovators, founders and industry experts gave us valuable feedback and strengthened our belief in the project.',
    tags: ['Tech Expo', 'Vadodara Startup Festival 6.0', 'Technovate'],
  },
  {
    icon: Trophy,
    title: '₹1,20,000 grant secured',
    body:
      "One of our proudest milestones. The funding recognised the impact and future possibilities of DestinofyAI, and let us deepen the technology, harden the architecture, and move closer to real-world rollout.",
    featured: true,
  },
  {
    icon: Rocket,
    title: 'Today, and tomorrow',
    body:
      "DestinofyAI is a mission to redefine indoor navigation. We aim to bring it to hospitals, airports, colleges, malls, museums and public institutions across India, ensuring no one ever feels lost in unfamiliar spaces again.",
  },
];

/* ---------------------------- Reusable section UI -------------------------- */

function SectionHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <span className="text-xs font-mono font-medium uppercase tracking-[0.18em] text-primary">
        {eyebrow}
      </span>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      <p className="mt-3 text-base text-muted-foreground">{subtitle}</p>
    </div>
  );
}
