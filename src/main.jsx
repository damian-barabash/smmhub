import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist'
import './styles/base.css'
import './styles/pages.css'
import { MotionConfig } from 'motion/react'
import { calm } from './components/ui.jsx'
import { AppProvider } from './lib/app.jsx'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<MotionConfig transition={calm} reducedMotion="user"><BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter></MotionConfig>)
