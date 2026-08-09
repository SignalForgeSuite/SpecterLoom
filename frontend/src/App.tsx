import { GraphWorkspace } from './components/GraphWorkspace'
import { HeaderControls } from './components/HeaderControls'
import { NavigationRail } from './components/NavigationRail'
import { NodeInspector } from './components/NodeInspector'

export default function App() {
  return (
    <main className="app-shell">
      <HeaderControls />
      <div className="workspace-grid">
        <NavigationRail />
        <GraphWorkspace />
        <NodeInspector />
      </div>
    </main>
  )
}
