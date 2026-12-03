import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
// Self-hosted IBM Plex (latin subset): no request to Google Fonts, so no
// visitor IP/referrer leaves for a third party and the CSP needs no font origin.
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-sans/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-700.css'
import './index.css'
import { ThreatProvider } from './context/ThreatContext'
import { Layout, MapView } from './pages'

// Route-level code splitting: the map is the landing view, everything else
// loads on first visit (the Suspense boundary lives in Layout).
const VulnerabilitiesPage = lazy(() => import('./pages/VulnerabilitiesPage').then(m => ({ default: m.VulnerabilitiesPage })))
const ThreatIntelPage = lazy(() => import('./pages/ThreatIntelPage').then(m => ({ default: m.ThreatIntelPage })))
const DataBreachPage = lazy(() => import('./pages/DataBreachPage').then(m => ({ default: m.DataBreachPage })))
const TriagePage = lazy(() => import('./pages/TriagePage').then(m => ({ default: m.TriagePage })))
const StackPage = lazy(() => import('./pages/StackPage').then(m => ({ default: m.StackPage })))
const BriefPage = lazy(() => import('./pages/BriefPage').then(m => ({ default: m.BriefPage })))
const PriorityPage = lazy(() => import('./pages/PriorityPage').then(m => ({ default: m.PriorityPage })))
const VendorsPage = lazy(() => import('./pages/VendorsPage').then(m => ({ default: m.VendorsPage })))
const TvPage = lazy(() => import('./pages/TvPage').then(m => ({ default: m.TvPage })))
const CvePage = lazy(() => import('./pages/CvePage').then(m => ({ default: m.CvePage })))
const DepsPage = lazy(() => import('./pages/DepsPage').then(m => ({ default: m.DepsPage })))
const ReconPage = lazy(() => import('./pages/ReconPage').then(m => ({ default: m.ReconPage })))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThreatProvider>
        <Routes>
          <Route path="/tv" element={<Suspense fallback={null}><TvPage /></Suspense>} />
          <Route element={<Layout />}>
            <Route path="/" element={<MapView />} />
            <Route path="/vulnerabilities" element={<VulnerabilitiesPage />} />
            <Route path="/threat-intel" element={<ThreatIntelPage />} />
            <Route path="/breaches" element={<DataBreachPage />} />
            <Route path="/triage" element={<TriagePage />} />
            <Route path="/stack" element={<StackPage />} />
            <Route path="/brief" element={<BriefPage />} />
            <Route path="/priority" element={<PriorityPage />} />
            <Route path="/vendors" element={<VendorsPage />} />
            <Route path="/recon" element={<ReconPage />} />
            <Route path="/deps" element={<DepsPage />} />
            <Route path="/cve" element={<CvePage />} />
            <Route path="/cve/:id" element={<CvePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ThreatProvider>
    </BrowserRouter>
  </StrictMode>,
)
