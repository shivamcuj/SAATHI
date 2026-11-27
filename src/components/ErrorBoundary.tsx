import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Catches render-time errors so a single bad component cannot blank the whole
 * page. Without this, any thrown error unmounts the entire React tree.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught error in the task list:', error, info)
  }

  private handleReload = () => {
    // A fresh document is the only way to clear state that is throwing on
    // every render (including state restored from storage).
    window.location.reload()
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 text-center">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-sm text-soft">
          The app hit an unexpected error. Your tasks are saved to your account — reload to carry
          on.
        </p>

        <pre className="mt-5 max-h-40 overflow-auto rounded-xl bg-sunken p-3 text-left text-xs text-soft">
          {error.message}
        </pre>

        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={this.handleReload} className="btn btn-primary">
            Reload
          </button>
          <button type="button" onClick={this.handleReload} className="btn btn-quiet">
            Dismiss
          </button>
        </div>
      </div>
    )
  }
}
