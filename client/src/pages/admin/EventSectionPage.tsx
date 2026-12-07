import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/admin/PageHeader';
import { eventOptions } from '@/lib/eventWorkspace';

/** Landing page for an event option whose tools are not built yet. */
export function EventSectionPage() {
  const { section } = useParams();
  const option = eventOptions.find((o) => o.key === section && o.href.startsWith('/admin/event/'));
  if (!option) return <Navigate to="/admin/dashboard" replace />;

  return (
    <>
      <PageHeader eyebrow="Event" title={option.title} description={option.body} />
      <Card className="border-border/70">
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
            <option.icon className="h-5 w-5" />
          </span>
          <p className="text-sm text-muted-foreground">
            This section is not set up yet. Nothing has been added here so far.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/dashboard">
              <ArrowLeft className="mr-1 h-4 w-4" />
              Back to dashboard
            </Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
