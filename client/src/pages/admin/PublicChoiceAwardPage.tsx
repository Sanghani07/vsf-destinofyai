import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, ChevronDown, Loader2, Pencil, Plus, Search, Trash2, Trophy, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/admin/PageHeader';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { extractApiError } from '@/lib/api';
import { awardStartupsApi, type AwardStartup, type AwardStartupInput } from '@/lib/api/awardStartups';
import { awardApi } from '@/lib/api/award';

// Admin: the startups entered for the People's Choice startup award (loaded
// from the registration sheet; add, edit or remove them here).

const KEY = ['award-startups'] as const;
const STAGES = [
  'Idea Stage', 'Prototype Development', 'MVP (Minimum Viable Product) Developed', 'Product/Service Launched',
  'Early Revenue Stage', 'Growth and Expansion Stage', 'Scaling Stage', 'Mature Business Stage',
];
const EMPTY: AwardStartupInput = {
  name: '', founders: '', department: '', institute: '', stage: '', usp: '', achievements: '',
  funding: '', revenue: '', links: '', email: '', phone: '',
};

export function PublicChoiceAwardPage() {
  const qc = useQueryClient();
  const { data: startups, isLoading } = useQuery({ queryKey: KEY, queryFn: awardStartupsApi.list });
  // Live votes (refreshed every 10 s while the page is open).
  const { data: results } = useQuery({ queryKey: ['award-results'], queryFn: awardApi.results, refetchInterval: 10_000 });
  const votesOf = (id: string) => results?.votes[id] ?? 0;
  const ranking = useMemo(
    () => [...(startups ?? [])].filter((s) => votesOf(s.id) > 0).sort((a, b) => votesOf(b.id) - votesOf(a.id)).slice(0, 3),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startups, results],
  );
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; form: AwardStartupInput } | null>(null);
  const [toDelete, setToDelete] = useState<AwardStartup | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: ({ id, form }: { id: string | null; form: AwardStartupInput }) =>
      id ? awardStartupsApi.update(id, form) : awardStartupsApi.create(form),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: KEY });
      toast.success(v.id ? 'Startup updated' : 'Startup added');
      setEditing(null);
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => awardStartupsApi.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      toast.success('Startup removed');
      setToDelete(null);
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = startups ?? [];
    if (!q) return all;
    return all.filter((s) => [s.name, s.founders, s.department, s.institute, s.stage].join(' ').toLowerCase().includes(q));
  }, [startups, query]);

  const byStage = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of startups ?? []) if (s.stage) m.set(s.stage, (m.get(s.stage) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => STAGES.indexOf(a[0]) - STAGES.indexOf(b[0]));
  }, [startups]);

  return (
    <>
      <PageHeader
        eyebrow="Event"
        title="Public choice startup award"
        description="The startups entered for the People's Choice award — from the registration sheet."
        actions={
          <Button className="gradient-teal text-primary-foreground" onClick={() => setEditing({ id: null, form: EMPTY })}>
            <Plus className="mr-1 h-4 w-4" /> Add startup
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : !startups?.length ? (
        <EmptyState icon={Award} title="No startups yet" description="Add the startups entered for the award." />
      ) : (
        <>
          <div className="mb-4 grid gap-3 md:grid-cols-[auto_auto_1fr]">
            <Card className="border-border/70">
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
                  <Users className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-2xl font-bold leading-none">{results?.voters ?? 0}</p>
                  <p className="text-xs text-muted-foreground">visitors voted · live</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Trophy className="h-3.5 w-3.5" /> Leading
                </p>
                {ranking.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No votes yet</p>
                ) : (
                  <ol className="grid gap-0.5 text-sm">
                    {ranking.map((s, i) => (
                      <li key={s.id} className="flex items-center gap-2">
                        <span className="w-4 font-bold">{i + 1}.</span>
                        <span className="flex-1 truncate font-medium">{s.name}</span>
                        <span className="tabular-nums text-muted-foreground">{votesOf(s.id)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>
          <div className="mb-4 grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center">
            <Card className="border-border/70">
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
                  <Award className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-2xl font-bold leading-none">{startups.length}</p>
                  <p className="text-xs text-muted-foreground">startups registered</p>
                </div>
              </CardContent>
            </Card>
            <div className="flex flex-wrap gap-1.5">
              {byStage.map(([stage, n]) => (
                <Badge key={stage} variant="outline" className="cursor-pointer" onClick={() => setQuery(stage)}>
                  {stage} · {n}
                </Badge>
              ))}
            </div>
          </div>

          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search startup, founder, institute or stage…" className="pl-9" />
          </div>

          <div className="grid gap-3">
            {list.map((s, i) => {
              const expanded = open === s.id;
              return (
                <Card key={s.id} className="border-border/70">
                  <CardContent className="p-0">
                    <button type="button" onClick={() => setOpen(expanded ? null : s.id)} className="flex w-full items-start gap-3 p-4 text-left">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-sm font-bold">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">{s.name}</p>
                          {s.stage && <Badge variant="primary">{s.stage}</Badge>}
                          <Badge variant={votesOf(s.id) ? 'success' : 'outline'}>{votesOf(s.id)} vote{votesOf(s.id) === 1 ? '' : 's'}</Badge>
                        </div>
                        <p className="mt-0.5 text-sm text-muted-foreground">{s.founders || '—'}</p>
                        <p className="text-xs text-muted-foreground">{[s.department, s.institute].filter(Boolean).join(' · ')}</p>
                      </div>
                      <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                    {expanded && (
                      <div className="grid gap-3 border-t px-4 pb-4 pt-3 text-sm sm:grid-cols-2">
                        <Field label="USP / Benefits / Impact" wide>{s.usp}</Field>
                        <Field label="Top achievements" wide>{s.achievements}</Field>
                        <Field label="Total funding received">{s.funding}</Field>
                        <Field label="Previous FY revenue">{s.revenue}</Field>
                        <Field label="Links" wide><Linkify text={s.links} /></Field>
                        <Field label="Email">{s.email}</Field>
                        <Field label="Mobile">{s.phone}</Field>
                        <div className="flex gap-2 sm:col-span-2">
                          <Button variant="outline" size="sm" onClick={() => setEditing({ id: s.id, form: pick(s) })}>
                            <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button variant="outline" size="sm" className="text-destructive" onClick={() => setToDelete(s)}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
            {list.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No startup matches “{query}”.</p>}
          </div>
        </>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Edit startup' : 'Add startup'}</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              id="startup-form"
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(editing);
              }}
            >
              {(
                [
                  ['name', 'Startup name *', false], ['founders', 'Founder(s)', false],
                  ['department', 'Department', false], ['institute', 'Institute', false],
                  ['funding', 'Total funding received', false], ['revenue', 'Previous FY revenue', false],
                  ['email', 'Email', false], ['phone', 'Mobile number', false],
                ] as const
              ).map(([k, label]) => (
                <div key={k} className="grid gap-1.5">
                  <Label htmlFor={`f-${k}`}>{label}</Label>
                  <Input id={`f-${k}`} value={editing.form[k]} required={k === 'name'}
                    onChange={(e) => setEditing({ ...editing, form: { ...editing.form, [k]: e.target.value } })} />
                </div>
              ))}
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="f-stage">Current stage</Label>
                <select id="f-stage" value={editing.form.stage}
                  onChange={(e) => setEditing({ ...editing, form: { ...editing.form, stage: e.target.value } })}
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">—</option>
                  {[...new Set([...STAGES, editing.form.stage].filter(Boolean))].map((st) => <option key={st}>{st}</option>)}
                </select>
              </div>
              {([['usp', 'USP / Benefits / Impact'], ['achievements', 'Top achievements'], ['links', 'Links']] as const).map(([k, label]) => (
                <div key={k} className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor={`f-${k}`}>{label}</Label>
                  <Textarea id={`f-${k}`} rows={3} value={editing.form[k]}
                    onChange={(e) => setEditing({ ...editing, form: { ...editing.form, [k]: e.target.value } })} />
                </div>
              ))}
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" form="startup-form" className="gradient-teal text-primary-foreground" disabled={save.isPending}>
              {save.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {editing?.id ? 'Save changes' : 'Add startup'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(toDelete)}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Remove this startup?"
        description={<>“{toDelete?.name}” will be removed from the award list.</>}
        confirmLabel="Remove"
        isLoading={remove.isPending}
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete.id);
        }}
      />
    </>
  );
}

const pick = (s: AwardStartup): AwardStartupInput => ({
  name: s.name, founders: s.founders, department: s.department, institute: s.institute, stage: s.stage, usp: s.usp,
  achievements: s.achievements, funding: s.funding, revenue: s.revenue, links: s.links, email: s.email, phone: s.phone,
});

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-0.5 break-words">{children || <span className="text-muted-foreground">—</span>}</div>
    </div>
  );
}

/** Web addresses in the text become links (opened in a new tab). */
function Linkify({ text }: { text: string }) {
  if (!text) return null;
  const parts = text.split(/((?:https?:\/\/|www\.)[^\s|]+|\b[a-z0-9-]+\.(?:com|in|org|net|io|co)\b[^\s|]*)/gi);
  return (
    <>
      {parts.map((p, i) =>
        /^(https?:\/\/|www\.|[a-z0-9-]+\.(com|in|org|net|io|co))/i.test(p) ? (
          <a key={i} href={/^https?:/i.test(p) ? p : `https://${p}`} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
