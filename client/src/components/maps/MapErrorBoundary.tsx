import { Component, type ReactNode } from 'react';

/**
 * Keeps a failing map (e.g. Google's daily quota reached) from taking the
 * whole patient page down — the rest of the page and the indoor map still work.
 */
export class MapErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('Map failed to load:', error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
