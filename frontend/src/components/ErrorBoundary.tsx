import { Component, type ReactNode } from 'react';

/** Never leave a black screen: show what happened and a way back. */
export class ErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('UI error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="scroll" style={{ paddingTop: 'calc(var(--sat) + 60px)' }}>
        <div className="errorbox">
          <b>Something went wrong on this screen</b>
          <div className="note" style={{ color: 'inherit' }}>{this.state.error.message}</div>
        </div>
        <button className="btn primary" style={{ marginTop: 16 }} onClick={() => { this.setState({ error: null }); this.props.onReset?.(); }}>Back</button>
        <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => location.reload()}>Reload app</button>
      </div>
    );
  }
}
