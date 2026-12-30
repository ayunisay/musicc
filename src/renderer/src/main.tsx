import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { engine } from './audio/engine'
import { player } from './audio/player'
import { installMediaSession } from './mediaSession'
import { startLoudnessAnalyzer } from './loudness'
import { installTrayBridge } from './trayBridge'
import { startDuplicateWatch } from './duplicates'
import { startPlayTracking } from './plays'
import { startTrackColor } from './trackColor'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

engine.warmUp()
installMediaSession(engine, player)
installTrayBridge(engine, player)
startPlayTracking()
void startTrackColor()
void player.restore()
void startLoudnessAnalyzer()
startDuplicateWatch()
