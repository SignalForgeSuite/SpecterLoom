import { StrictMode, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import './tokens.css'
import './styles.css'
import './figma-runtime.css'
import './module-workspaces.css'
import './launcher-investigation-fix.css'
import './login-background-hotfix.css'
import './phase2a.css'

createRoot(document.getElementById('root')!).render(
  createElement(
    StrictMode,
    null,
    createElement(App),
  ),
)
