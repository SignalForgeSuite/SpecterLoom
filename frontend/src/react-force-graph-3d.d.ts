declare module 'react-force-graph-3d' {
  import type { ReactElement } from 'react'

  interface ForceGraphProps<Node, Link> {
    [key: string]: unknown
    graphData: { nodes: Node[]; links: Link[] }
  }

  const ForceGraph3D: <Node, Link>(props: ForceGraphProps<Node, Link>) => ReactElement
  export default ForceGraph3D
}
