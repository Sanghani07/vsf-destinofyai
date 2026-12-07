import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createTenantWithAdminSchema,
  type CreateTenantWithAdminInput,
} from '@destinofy/shared';
import { toast } from 'sonner';
import { Copy, ShieldAlert } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCreateTenant } from '@/hooks/useSuperAdmin';
import { extractApiError } from '@/lib/api';
import type { CreateTenantResponse } from '@/lib/api/superAdmin';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateHospitalDialog({ open, onOpenChange }: Props) {
  const [result, setResult] = useState<CreateTenantResponse | null>(null);
  const create = useCreateTenant();

  const form = useForm<CreateTenantWithAdminInput>({
    resolver: zodResolver(createTenantWithAdminSchema),
    defaultValues: { hospitalName: '', name: '', email: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = await create.mutateAsync(values);
      setResult(res);
      toast.success(`${res.tenant.name} created`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const close = () => {
    setResult(null);
    form.reset();
    onOpenChange(false);
  };

  const copyPassword = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.tempPassword);
    toast.success('Temporary password copied');
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent>
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Hospital ready — share the credentials</DialogTitle>
              <DialogDescription>
                This password is shown only once. Copy it and send it to the new admin via a
                trusted channel. They'll be forced to change it on first sign-in.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <Row label="Hospital" value={result.tenant.name} />
              <Row label="Admin name" value={result.admin.name} />
              <Row label="Admin email" value={result.admin.email} />

              <div className="rounded-lg border border-warning/40 bg-warning/5 p-3">
                <div className="mb-1 flex items-center gap-2 text-xs font-medium text-warning">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Temporary password
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="rounded bg-background px-2 py-1 font-mono text-sm">
                    {result.tempPassword}
                  </code>
                  <Button type="button" variant="outline" size="sm" onClick={copyPassword}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Copy
                  </Button>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit}>
            <DialogHeader>
              <DialogTitle>Onboard a new hospital</DialogTitle>
              <DialogDescription>
                Creates the tenant and the first admin user. A temporary password is generated
                and shown once — share it with the admin via a trusted channel.
              </DialogDescription>
            </DialogHeader>

            <div className="my-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="hospitalName">Hospital name</Label>
                <Input
                  id="hospitalName"
                  placeholder="City General Hospital"
                  {...form.register('hospitalName')}
                />
                {form.formState.errors.hospitalName && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.hospitalName.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="name">Admin name</Label>
                <Input
                  id="name"
                  placeholder="Dr. Saurabh Patel"
                  {...form.register('name')}
                />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Admin email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="admin@hospital.com"
                  {...form.register('email')}
                />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.email.message}
                  </p>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="gradient-teal text-primary-foreground"
              >
                {form.formState.isSubmitting ? 'Creating…' : 'Create hospital'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
