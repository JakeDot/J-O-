import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import React from 'react';
import './i18n';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  componentDidCatch(error: any, errorInfo: any) {
    console.error("Uncaught error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return <div style={{padding: 20, color: 'red'}}>
        <h2>Something went wrong.</h2>
        <pre>{this.state.error?.toString()}</pre>
        <pre>{this.state.error?.stack}</pre>
      </div>;
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root')!;

window.onerror = function(message, source, lineno, colno, error) {
  rootEl.innerHTML = `<div style="padding: 20px; color: red;">
    <h2>Global Error Caught</h2>
    <p>${message}</p>
    <p>${source}:${lineno}:${colno}</p>
    <pre>${error?.stack}</pre>
  </div>`;
};

window.addEventListener('unhandledrejection', function(event) {
  rootEl.innerHTML = `<div style="padding: 20px; color: red;">
    <h2>Unhandled Promise Rejection</h2>
    <p>${event.reason}</p>
    <pre>${event.reason?.stack}</pre>
  </div>`;
});

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

