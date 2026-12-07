import { BoringClient, JokeCard, ComingSoonLink, GameVersionLink } from './BoringClient'
import { GITHUB_URL, LINKEDIN_URL } from '@/app/lib/socialLinks'

export default function Boring() {
  return (
    <div className="boring-page">

      {/* ─── TOP RAIL ─── */}
      <header className="rail">
        <div className="rail-inner">
          <a className="brand" href="#top">
            <span className="face" aria-hidden="true" />
            <span>Roger Flores</span>
          </a>
          <span className="slash">/</span>
          <span className="here">boring</span>
          <nav>
            <a href="#projects">projects</a><span className="sep">·</span>
            <a href="#about">about</a><span className="sep">·</span>
            <a href="#connect">connect</a><span className="sep">·</span>
            <a href="/rflores_resume.pdf">resume</a>
            <span className="badges" aria-label="Profiles">
              <a className="badge gh" href={GITHUB_URL} target="_blank" rel="noopener" aria-label="GitHub" title="GitHub">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                </svg>
              </a>
              <a className="badge li" href={LINKEDIN_URL} target="_blank" rel="noopener" aria-label="LinkedIn" title="LinkedIn">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.95v5.66H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.38-1.85 3.62 0 4.29 2.38 4.29 5.48v6.26zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.55V9h3.57v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0z" />
                </svg>
              </a>
            </span>
            <GameVersionLink />
          </nav>
          <details className="rail-menu">
            <summary aria-label="Menu">
              <span>menu</span>
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
                <path d="M2 4.5h12M2 8h12M2 11.5h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </summary>
            <div className="rail-menu-panel">
              <a href="#projects">projects</a>
              <a href="#about">about</a>
              <a href="#connect">connect</a>
              <a href="/rflores_resume.pdf">resume</a>
              <a href={GITHUB_URL} target="_blank" rel="noopener">github <span aria-hidden="true">↗</span></a>
              <a href={LINKEDIN_URL} target="_blank" rel="noopener">linkedin <span aria-hidden="true">↗</span></a>
              <GameVersionLink />
            </div>
          </details>
        </div>
      </header>

      <div className="page" id="top">

        {/* ═══════════ HERO ═══════════ */}
        <section className="hero">

          <div className="hero-status">
            <span className="live-dot" aria-hidden="true" />
            <span>AI agents @ LiveFlow</span>
            <span className="sep">·</span>
            <span>Builds, ships, answers pages</span>
            <span className="sep">·</span>
            <span>SF Bay Area</span>
          </div>

          {/* Atmosphere: layered vector dusk over the Bay (smooth SVG, never pixel art) */}
          <div className="atmos" aria-hidden="true">
            <div className="px-wrap" data-parallax="0.03">
              <img className="land" src="/boring/hero-sun.svg" alt="" />
            </div>

            {/* Clouds */}
            <div className="cloud" style={{ top: '7%', width: 'clamp(170px, 21vw, 300px)', ['--rest-x' as string]: '6vw', ['--dur' as string]: '150s', ['--delay' as string]: '-20s' }}>
              <img src="/boring/cloud-puff.svg" alt="" />
            </div>
            <div className="cloud" style={{ top: '19%', width: 'clamp(110px, 12vw, 180px)', opacity: 0.85, ['--rest-x' as string]: '58vw', ['--dur' as string]: '120s', ['--delay' as string]: '-85s' }}>
              <img src="/boring/cloud-puff-sm.svg" alt="" />
            </div>
            <div className="cloud" style={{ top: '30%', width: 'clamp(220px, 30vw, 440px)', opacity: 0.8, ['--rest-x' as string]: '30vw', ['--dur' as string]: '200s', ['--delay' as string]: '-60s' }}>
              <img src="/boring/cloud-streak.svg" alt="" />
            </div>
            <div className="cloud" style={{ top: '41%', width: 'clamp(180px, 22vw, 340px)', opacity: 0.65, ['--rest-x' as string]: '62vw', ['--dur' as string]: '240s', ['--delay' as string]: '-170s' }}>
              <img src="/boring/cloud-streak.svg" alt="" />
            </div>
            <div className="cloud" style={{ top: '13%', width: 'clamp(90px, 9vw, 140px)', opacity: 0.75, ['--rest-x' as string]: '82vw', ['--dur' as string]: '170s', ['--delay' as string]: '-140s' }}>
              <img src="/boring/cloud-puff-sm.svg" alt="" />
            </div>

            {/* A small high-wing trainer, and a few birds heading home */}
            <div className="plane"><img src="/boring/plane.svg" alt="" /></div>
            <div className="birds"><img src="/boring/birds.svg" alt="" /></div>

            {/* Landscape layers, back to front */}
            <div className="px-wrap" data-parallax="0.03">
              <img className="land" src="/boring/hero-far.svg" alt="" />
            </div>
            <div className="px-wrap" data-parallax="0.06">
              <img className="land" src="/boring/hero-mid.svg" alt="" />
            </div>
            <div className="px-wrap" data-parallax="0.1">
              <img className="land" src="/boring/hero-ridge.svg" alt="" />
            </div>
            <div className="px-wrap" data-parallax="0.16">
              <img className="land" src="/boring/hero-near.svg" alt="" />
            </div>
            <div className="fog" />
          </div>

          {/* Hero content */}
          <div className="hero-content">
            <h1 className="name">
              <span className="word">Roger</span>
              <span className="word last">Flores</span>
            </h1>
            <p className="hero-lede">Full-stack AI engineer &amp; pun enthusiast.</p>
            <div className="hero-facts">
              <span className="chip"><span className="k">Stack</span><b>TS · Python · AWS</b></span>
              <span className="chip"><span className="k">Lately</span><b>RAG · agents · IaC</b></span>
              <span className="chip"><span className="k">Allergic to</span><b>shipping nothing</b></span>
            </div>
          </div>
        </section>

        {/* ═══════════ ABOUT ═══════════ */}
        <section className="about" id="about">
          <div className="about-grid">
            <div className="prose">
              <span className="seclabel">A bit about me</span>
              <p className="hi">Hi, I&apos;m Roger.</p>
              <p>
                I&apos;m an AI engineer in the SF Bay Area. Northeastern CS, then
                production work for Fortune 500s and county governments. These
                days I&apos;m working as a software engineer — AI agents @
                LiveFlow, and building projects that solve problems for friends
                and family.
              </p>
              <p>
                I do the whole stack. I love helping other people, and I&apos;m
                proud of what I do, but I try not to take myself too seriously
                while doing so. Off the clock I&apos;m{' '}
                <span className="soft">learning to fly small planes</span>,{' '}
                <ComingSoonLink label="climbing log">climbing rocks indoors</ComingSoonLink>, walking{' '}
                <ComingSoonLink label="trails list">Bay Area trails</ComingSoonLink>, crushing people in{' '}
                <ComingSoonLink label="games list">board games</ComingSoonLink>, and reading{' '}
                <ComingSoonLink label="reading list">a stack of books that keeps on growing D:</ComingSoonLink>.
                Also red pandas... obviously.
              </p>
              <p>
                I&apos;m always happy to chat about anything! You can reach me at{' '}
                <a href="mailto:rflores3113@gmail.com">rflores3113@gmail.com</a>,
                or <a href={LINKEDIN_URL} target="_blank" rel="noopener" className="anchor">connect on LinkedIn</a>.
              </p>
            </div>

            <aside className="about-rail">
              <JokeCard />
            </aside>
          </div>
        </section>

        {/* ═══════════ PROJECTS ═══════════ */}
        <section className="projects" id="projects">
          <div className="projects-head">
            <div>
              <span className="seclabel">Projects</span>
              <h2 className="proj-section-title">Things I&apos;m building.</h2>
            </div>
            <div className="projects-pager" hidden aria-hidden="true">
              <button className="page-btn" data-dir="prev" aria-label="Previous page">
                <svg viewBox="0 0 14 14" fill="none"><path d="M9 2L4 7L9 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" /></svg>
              </button>
              <span className="page-counter"><b>1</b> / 1</span>
              <button className="page-btn" data-dir="next" aria-label="Next page">
                <svg viewBox="0 0 14 14" fill="none"><path d="M5 2L10 7L5 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" /></svg>
              </button>
            </div>
          </div>

          {/* Podium hero showcase */}
          <article className="podium-hero" aria-label="Featured: Podium">
            <div className="ph-left">
              <h3 className="ph-title">
                Podium
                <span className="ph-status"><span className="pulse" />Live</span>
              </h3>
              <a className="ph-url" href="https://podium.rogerflores.dev" target="_blank" rel="noopener">
                podium.rogerflores.dev
                <span className="arrow">↗</span>
              </a>
              <p className="ph-body">
                A personal LLM assistant. Agentic tools, RAG database,
                AWS backend via Terraform, Next.js frontend on Vercel.
                Try it out! Guests get limited free usage.
              </p>
              <div className="ph-cells">
                <div className="cell"><div className="k">Stack</div><div className="v">Next.js <small>app router</small></div></div>
                <div className="cell"><div className="k">Infra</div><div className="v">AWS <small>terraform iac</small></div></div>
                <div className="cell"><div className="k">Pattern</div><div className="v">RAG <small>+ agents</small></div></div>
                <div className="cell"><div className="k">Status</div><div className="v">Beta <small>open access</small></div></div>
              </div>
            </div>

            <div className="ph-right" aria-hidden="true">
              <div className="pwindow big">
                <div className="pbar">
                  <span className="dot r" /><span className="dot y" /><span className="dot g" />
                  <span className="url">podium.rogerflores.dev</span>
                </div>
                <div className="pthumb pthumb-tall">
                  <img src="/screenshots/podium.png" alt="Podium screenshot" />
                </div>
              </div>
            </div>
          </article>

          {/* Bento grid */}
          <div className="bento" data-page="1">

            {/* Experiments */}
            <a className="bcard" href="https://experiments.rogerflores.dev" target="_blank" rel="noopener" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">experiments.rogerflores.dev</span></div>
                <div className="pthumb">
                  <img src="/screenshots/experiments.png" alt="Experiments screenshot" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Experiments <span className="badge live">Live</span></div>
                  <p className="pblurb">A site where I post writeups on my own experiments tuning and running local LLMs. LoRA, weight probes, math.</p>
                  <div className="ptags"><span className="ptag">LLMs</span><span className="ptag">LoRA</span><span className="ptag">Writeups</span></div>
                  <div className="popen"><span>Open</span><span className="arrow">↗</span></div>
                </div>
              </div>
            </a>

            {/* Longdle */}
            <a className="bcard" href="https://longdle.rogerflores.dev" target="_blank" rel="noopener" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">longdle.rogerflores.dev</span></div>
                <div className="pthumb">
                  <img src="/screenshots/longdle.png" alt="Longdle screenshot" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Longdle <span className="badge live">Live</span></div>
                  <p className="pblurb">Daily wordle, but with 6 letters instead of 5. Infinite replayability via a randomizer mode. Try if you dare!</p>
                  <div className="ptags"><span className="ptag">Next.js</span><span className="ptag">Edge</span><span className="ptag">Daily</span></div>
                  <div className="popen"><span>Open</span><span className="arrow">↗</span></div>
                </div>
              </div>
            </a>

            {/* Property */}
            <a className="bcard" href="https://property.rogerflores.dev" target="_blank" rel="noopener" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">property.rogerflores.dev</span></div>
                <div className="pthumb">
                  <img src="/screenshots/property.png" alt="Property screenshot" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Property <span className="badge wip">Discontinued</span></div>
                  <p className="pblurb">Discontinued, but live. I realized it had technical hurdles best solved by making a new project.</p>
                  <div className="ptags"><span className="ptag">Data</span></div>
                  <div className="popen"><span>Open</span><span className="arrow">↗</span></div>
                </div>
              </div>
            </a>

            {/* Short */}
            <a className="bcard" href="https://short.rogerflores.dev" target="_blank" rel="noopener" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">short.rogerflores.dev</span></div>
                <div className="pthumb">
                  <img src="/screenshots/short.png" alt="Short screenshot" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Short <span className="badge live">Live</span></div>
                  <p className="pblurb">A URL shortener project. Simple, minimal, functional. A test of my own system design and fundamentals.</p>
                  <div className="popen"><span>Open</span><span className="arrow">↗</span></div>
                </div>
              </div>
            </a>

            {/* Talent Search */}
            <a className="bcard" href="https://github.com/RogerFlores3113/talent-tracker" target="_blank" rel="noopener" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">github.com/RogerFlores3113/talent-tracker</span></div>
                <div className="pthumb">
                  <img src="/screenshots/talent-search.svg" alt="Talent Search illustration" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Talent Search <span className="badge live">Released</span></div>
                  <p className="pblurb">A candidate database for recruiters that lives on their own computer. Fast search, a pipeline for every job, and their AI app does the typing.</p>
                  <div className="ptags"><span className="ptag">Python</span><span className="ptag">FastAPI</span><span className="ptag">MCP</span></div>
                  <div className="popen"><span>GitHub</span><span className="arrow">↗</span></div>
                </div>
              </div>
            </a>

            {/* Job App Tracker */}
            <div className="bcard private" data-page="1">
              <div className="pwindow">
                <div className="pbar"><span className="dot r" /><span className="dot y" /><span className="dot g" /><span className="url">localhost · job app tracker</span></div>
                <div className="pthumb">
                  <img src="/screenshots/job-app-tracker.svg" alt="Job App Tracker illustration" />
                </div>
                <div className="pmeta">
                  <div className="ptitle">Job App Tracker <span className="badge wip">Private</span></div>
                  <p className="pblurb">Talent Search&apos;s sibling, for job seekers. Every job you saved or applied to, where it stands, who you talked to, and what to follow up on. Runs on your own computer.</p>
                  <div className="ptags"><span className="ptag">Python</span><span className="ptag">FastAPI</span><span className="ptag">MCP</span></div>
                  <div className="popen muted"><span>Private repo</span></div>
                </div>
              </div>
            </div>

            {/* Search */}
            <div className="bcard coming" data-page="1" aria-hidden="true">
              <div className="pwindow">
                <div className="pbar"><span className="dot d" /><span className="dot d" /><span className="dot d" /><span className="url">search.rogerflores.dev</span></div>
                <div className="pthumb">
                  <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid meet">
                    <rect width="320" height="200" fill="#15201c" />
                    <g stroke="#3d5a3a" strokeWidth="1" fill="#1a2418">
                      <rect x="30" y="34" width="200" height="120" rx="4" />
                      <rect x="60" y="54" width="200" height="120" rx="4" />
                      <rect x="90" y="74" width="200" height="120" rx="4" />
                    </g>
                    <g stroke="#c25a30" strokeWidth="2" fill="none" strokeLinecap="round">
                      <path d="M50 50 L80 70" />
                      <path d="M80 90 L110 110" />
                      <path d="M110 130 L140 150" />
                    </g>
                    <g fill="#f4ead0">
                      <path d="M200 110 L210 124 L204 124 L208 134 L204 136 L200 126 L196 130 Z" />
                    </g>
                    <g fill="#f4ead0" opacity="0.5">
                      <rect x="100" y="90" width="80" height="3" rx="1" />
                      <rect x="100" y="100" width="60" height="3" rx="1" />
                      <rect x="100" y="110" width="70" height="3" rx="1" />
                    </g>
                  </svg>
                </div>
                <div className="pmeta">
                  <div className="ptitle">Search <span className="badge wip">WIP</span></div>
                  <p className="pblurb">LLM-powered screenshot-click-screenshot-click agent loop. The successor to my property project. Collects apartment listings, recruiting leads, job openings, anything that fits a mass search format.</p>
                  <div className="ptags"><span className="ptag">Agents</span><span className="ptag">LLMs</span><span className="ptag">Modular</span></div>
                  <div className="popen muted"><span>Soon</span></div>
                </div>
              </div>
            </div>

          </div>
        </section>

        {/* ═══════════ CONNECT ═══════════ */}
        <section className="cta closer" id="connect">
          <div className="seclabel" style={{ color: 'var(--rust)' }}>Say hi</div>
          <div className="cta-grid">
            <div>
              <h4>Not job hunting, but <em>happy to connect</em>.</h4>
              <p>
                I&apos;m not looking for a new role right now. I&apos;m still
                always happy to chat about anything, so find me on LinkedIn
                or send me an email.
              </p>
              <div className="cta-row">
                <a className="mail-btn" href={LINKEDIN_URL} target="_blank" rel="noopener">
                  Connect on LinkedIn
                  <span className="arrow">↗</span>
                </a>
                <a className="mail-btn ghost" href="mailto:rflores3113@gmail.com">
                  rflores3113@gmail.com
                  <span className="arrow">→</span>
                </a>
              </div>
              <div className="cta-also">
                or grab the <a href="/rflores_resume.pdf">resume (pdf)</a>
              </div>
            </div>

            <div className="cta-grid-cells">
              <div className="cell"><div className="k">Status</div><div className="v">Not job hunting</div></div>
              <div className="cell"><div className="k">Location</div><div className="v">SF Bay Area</div></div>
              <div className="cell"><div className="k">Best way</div><div className="v">LinkedIn</div></div>
              <div className="cell"><div className="k">Reply within</div><div className="v">~24h</div></div>
            </div>
          </div>
        </section>

      </div>

      {/* ─── FOOTER ─── */}
      <footer>
        <div>© 2026 Roger Flores · rogerflores.dev/boring</div>
        <div className="socials">
          <a href={GITHUB_URL} target="_blank" rel="noopener" aria-label="GitHub">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
            </svg>
          </a>
          <a href={LINKEDIN_URL} target="_blank" rel="noopener" aria-label="LinkedIn">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.95v5.66H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.38-1.85 3.62 0 4.29 2.38 4.29 5.48v6.26zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.55V9h3.57v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0z" />
            </svg>
          </a>
          <a href="mailto:rflores3113@gmail.com" aria-label="Email">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square">
              <rect x="3" y="5" width="18" height="14" />
              <path d="M3 7l9 6 9-6" />
            </svg>
          </a>
        </div>
      </footer>

      <BoringClient />
    </div>
  )
}
