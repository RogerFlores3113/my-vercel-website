import type { Metadata } from 'next'
import './jungle.css'

const TITLE = 'Roger Flores, Software Engineer'
const DESCRIPTION = 'Roger Flores, an AI engineer in the SF Bay Area. Building AI agents at LiveFlow, plus side projects like Podium and Talent Search.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: 'https://rogerflores.dev/boring',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: TITLE,
    description: DESCRIPTION,
  },
}

export default function BoringLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Sriracha&family=Bricolage+Grotesque:opsz,wght@12..96,300..600&family=JetBrains+Mono:wght@400;500&family=Fraunces:opsz,wght,SOFT@9..144,400..600,0..100&display=swap"
      />
      {children}
    </>
  )
}
