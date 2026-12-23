import 'pixi.js/unsafe-eval'
import { createRoot } from 'react-dom/client'
import { startAgent } from './agent.ts'
import { App } from './ui/App.tsx'
import './fonts.ts'
import './theme.css'

startAgent()
createRoot(document.getElementById('root')!).render(<App />)
