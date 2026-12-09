import React from 'react'
import {createRoot} from 'react-dom/client'
import './base.css'
import './styles.css'
import './theme.css'
import './brand/fonts.css'
import './brand/tokens.css'
import './brand/components.css'
import './brand/motion.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
