import { useEffect, useRef, useState } from 'react'
import type { HeroEngine, PlateView } from '../hero/engine'
import './Hero.css'

function webglAvailable() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'))
  } catch {
    return false
  }
}

/**
 * The banner: a horse at the gallop, and a hand-held X-ray plate that follows
 * the pointer. The engine owns the canvas and moves the plate's frame directly
 * (no React renders per frame); React only supplies the furniture around it.
 */
export function Hero() {
  const section = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const plate = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLElement>(null)
  const detail = useRef<HTMLSpanElement>(null)
  const [supported] = useState(webglAvailable)
  const [ready, setReady] = useState(false)
  const state = !supported ? 'unsupported' : ready ? 'ready' : 'loading'

  useEffect(() => {
    if (!supported || !section.current || !stage.current) return
    let shown = { label: '\u0000', held: false, carried: false }
    const onPlate = (view: PlateView) => {
      const el = plate.current
      if (!el) return
      el.style.width = `${view.width}px`
      el.style.height = `${view.height}px`
      el.style.transform = `translate3d(${view.x - view.width / 2}px, ${view.y - view.height / 2}px, 0) rotate(${view.rotation}rad)`
      el.style.setProperty('--hold', view.hold.toFixed(3))
      const held = view.hold > 0
      if (held !== shown.held || view.carried !== shown.carried) {
        el.classList.toggle('is-held', held)
        el.classList.toggle('is-carried', view.carried)
      }
      if (view.label !== shown.label && label.current && detail.current) {
        label.current.textContent = view.label || 'No anatomy in field'
        detail.current.textContent = view.label ? view.detail : 'Bring the plate over the horse'
      }
      shown = { label: view.label, held, carried: view.carried }
    }
    // three.js is most of the page's weight: fetch it after the copy has painted
    let engine: HeroEngine | undefined
    let cancelled = false
    const options = { stage: stage.current, container: section.current, onPlate, onReady: () => setReady(true) }
    import('../hero/engine').then(({ HeroEngine }) => {
      if (cancelled) return
      engine = new HeroEngine(options)
      if (import.meta.env.DEV) (window as unknown as { __hero: HeroEngine }).__hero = engine
    })
    return () => {
      cancelled = true
      engine?.dispose()
    }
  }, [supported])

  return (
    <section ref={section} className={`hero hero--${state}`} aria-labelledby="hero-title">
      <div ref={stage} className="hero__stage" aria-hidden="true" />

      <div ref={plate} className="plate" aria-hidden="true">
        <span className="plate__handle" />
        <span className="plate__status"><i />{' '}<b className="plate__live">Live</b><b className="plate__held">Exposure held</b></span>
        <span className="plate__view">LM</span>
        <span className="plate__readout">
          <strong ref={label} />
          <span ref={detail} />
        </span>
        <span className="plate__progress" />
        <span className="plate__hint">
          <span className="plate__hint-mouse">Move over the horse · click to hold an exposure</span>
          <span className="plate__hint-touch">Drag across the horse · tap to hold an exposure</span>
        </span>
      </div>

      <header className="hero__nav" data-plate-ignore>
        <a className="wordmark" href="#top" aria-label="Vet De Schaetzen — home">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <rect x="3.5" y="5.5" width="25" height="21" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M11 22c0-5 1.2-8.5 4.6-11.4M15.6 10.6c2.4.4 4.1 1.6 5.4 3.9M14.2 14.3l5.2 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>Vet De Schaetzen</span>
        </a>
        <nav aria-label="Primary">
          <a href="#about">Dr. de Schaetzen</a>
          <a href="#examination">Buying in Europe</a>
          <a href="#orthopaedics">Orthopaedics on tour</a>
          <a href="#imaging">Imaging</a>
          <a className="nav__cta" href="#contact">Contact</a>
        </nav>
      </header>

      <div className="hero__copy" data-plate-ignore>
        <p className="eyebrow">Dr. Melanie de Schaetzen · Sport-horse orthopaedics · European pre-purchase</p>
        <h1 id="hero-title">See the horse <em>beneath</em> the horse.</h1>
        <p className="lede">
          For American and international buyers sourcing a sport horse anywhere in Europe — and for
          visiting stables campaigning here on tour. The veterinarian of the Belgian dressage team
          travels continent-wide for pre-purchase examinations and orthopaedic follow-up.
        </p>
        <div className="hero__actions">
          <a className="button" href="#contact">Arrange a visit</a>
          <a className="link" href="#examination">Buying in Europe <span aria-hidden="true">↓</span></a>
          <a className="link" href="#orthopaedics">On tour <span aria-hidden="true">↓</span></a>
        </div>
      </div>
    </section>
  )
}
