import { Component, Suspense, type ReactNode } from 'react';
import { Loading } from './Notice.tsx';

/** A heavy part of a screen that loads on demand: if it fails, the rest of the screen stays. */
export class LazyView extends Component<{ label: string; failed: string; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() { return { broken: true }; }

  render() {
    if (this.state.broken) return <div className="notice notice--error" role="alert">{this.props.failed}</div>;
    return <Suspense fallback={<Loading label={this.props.label} />}>{this.props.children}</Suspense>;
  }
}
