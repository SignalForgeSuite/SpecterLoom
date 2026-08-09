import { Component, type ErrorInfo, type ReactNode } from 'react'
import { GraphWorkspace } from './components/GraphWorkspace'
import { HeaderControls } from './components/HeaderControls'
import { NavigationRail } from './components/NavigationRail'
import { NodeInspector } from './components/NodeInspector'

interface AppErrorBoundaryProps {
  children: ReactNode
}

interface AppErrorBoundaryState {
  hasError: boolean
}

class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('SpecterLoom dashboard render failure', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-shell error-fallback" role="alert">
          <p className="eyebrow">SYSTEM RENDER FAULT</p>
          <h1>SpecterLoom interface unavailable</h1>
          <button type="button" onClick={() => window.location.reload()}>Reload interface</button>
        </main>
      )
    }

    return this.props.children
  }
}

function Dashboard() {
  return (
    <main className="app-shell relative isolate">
      <div className="ambient-glow ambient-glow-radar" aria-hidden="true" />
      <div className="ambient-glow ambient-glow-counterbalance" aria-hidden="true" />
      <HeaderControls />
      <div className="workspace-grid">
        <NavigationRail />
        <GraphWorkspace />
        <NodeInspector />
      </div>
    </main>
  )
}

export default function App() {
  return (
    <AppErrorBoundary>
      <Dashboard />
    </AppErrorBoundary>
  )
}
