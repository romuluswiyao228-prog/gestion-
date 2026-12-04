import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './lib/uuidPolyfill'
import { initPwaInstallCapture } from './lib/pwaInstall'
import './index.css'
import App from './App'

initPwaInstallCapture()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
