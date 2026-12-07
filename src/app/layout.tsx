import type { ReactNode } from 'react'
import './globals.css'

export const metadata = { title: 'Panelsmith', description: 'Make a comic page from a topic. Bring your own API keys.' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <a href="/" className="brand">
            Panelsmith
          </a>
          <span className="muted">Local comic maker. Your keys stay on this machine.</span>
        </header>
        <main>{children}</main>
      </body>
    </html>
  )
}
