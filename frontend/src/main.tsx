import { StrictMode, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import './styles.css'
import './figma-runtime.css'

createRoot(document.getElementById('root')!).render(
  createElement(
    StrictMode,
    null,
    createElement(App),
  ),
)
