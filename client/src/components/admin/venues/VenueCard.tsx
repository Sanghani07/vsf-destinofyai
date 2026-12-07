import { Link } from 'react-router-dom';
import { ArrowRight, Building2, MapPin } from 'lucide-react';
import type { Venue } from '@destinofy/shared';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

function formatRelative(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString();
}

export function VenueCard({ venue }: { venue: Venue }) {
  return (
    <Link to={`/admin/venues/${venue.id}`} className="group block">
      <Card className="border-border/70 transition-all group-hover:-translate-y-0.5 group-hover:border-primary/30 group-hover:shadow-elevate">
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
              <Building2 className="h-5 w-5" />
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </div>

          <h3 className="mt-4 truncate text-base font-semibold">{venue.name}</h3>
          {venue.address ? (
            <p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
              <MapPin className="mt-px h-3 w-3 shrink-0" />
              <span className="line-clamp-2">{venue.address}</span>
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground/80">No address yet</p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {venue.entryPoints.length} entry point{venue.entryPoints.length === 1 ? '' : 's'}
            </Badge>
            <span className="text-xs text-muted-foreground">
              · created {formatRelative(venue.createdAt)}
            </span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
