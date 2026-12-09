import React from 'react'
import {createRoot} from 'react-dom/client'
import './base.css'
import './styles.css'
import './theme.css'
import './brand/fonts.css'
import './brand/tokens.css'
import './brand/components.css'
import './brand/motion.css'
import './brand/modals.css'
import './brand/screens/entry.css'
import './brand/screens/shell.css'
import './brand/screens/library.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
