import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AuthProvider } from './context/AuthContext'
import { NowProvider } from './context/NowContext'
import './index.css'

const container = document.getElementById('root')
if (!container) throw new Error('Root element #root not found')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <NowProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </NowProvider>
    </ErrorBoundary>
  </StrictMode>,
)
