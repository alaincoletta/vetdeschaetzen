import { site } from '../site'
import './Sections.css'

const steps = [
  {
    title: 'History and first impression',
    text: 'What the horse has done, what you want it to do, and how it stands in front of us: conformation, symmetry, feet, the way it carries itself.',
  },
  {
    title: 'Clinical examination',
    text: 'Heart, lungs, eyes, mouth and skin, then hands over every limb and along the back: heat, filling, pain, range of motion.',
  },
  {
    title: 'The horse in motion',
    text: 'Walk and trot in hand on a hard surface, on the circle, flexion tests, and under saddle where that is the job the horse is being bought for.',
  },
  {
    title: 'Imaging, where it answers a question',
    text: 'Radiographs of the regions that matter for the intended use, and ultrasound when a tendon or ligament asks for it.',
  },
  {
    title: 'A report you can decide on',
    text: 'Findings in plain language, each one weighed against what you intend to do with this horse. Not a pass or a fail: a clear picture of risk.',
  },
]

const views = [
  ['Feet', 'Coffin bone, navicular bone, hoof balance'],
  ['Fetlocks', 'Joint margins, sesamoids, sagittal ridge'],
  ['Carpi', 'Carpal joints, chip fragments'],
  ['Hocks', 'Distal tarsal joints, tibial ridge'],
  ['Stifles', 'Trochlear ridges, femoral condyles'],
  ['Back and neck', 'Spinous processes, articular facets'],
]

const YEAR = new Date().getFullYear()

export function Sections() {
  const contact = [
    site.phone && { label: 'Call', value: site.phone, href: `tel:${site.phone.replace(/\s+/g, '')}` },
    site.email && { label: 'Write', value: site.email, href: `mailto:${site.email}` },
  ].filter(Boolean) as { label: string; value: string; href: string }[]

  return (
    <>
      <section id="examination" className="band band--paper">
        <div className="band__intro">
          <p className="eyebrow">The pre-purchase examination</p>
          <h2>One careful afternoon, <em>so the years after it go well.</em></h2>
          <p>
            A pre-purchase examination is not a verdict on the horse. It is an honest account of what is there
            today, set against the work you have in mind — so the decision is yours, and it is an informed one.
          </p>
        </div>
        <ol className="steps">
          {steps.map((step, i) => (
            <li key={step.title}>
              <span className="steps__n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="imaging" className="band band--xray">
        <div className="band__intro">
          <p className="eyebrow">Imaging</p>
          <h2>What the hands suspect, <em>the plate confirms.</em></h2>
          <p>
            Orthopaedics is where most purchase decisions are won or lost. Each view is chosen for a reason,
            positioned with care, and read alongside the clinical findings rather than instead of them.
          </p>
        </div>
        <ul className="views">
          {views.map(([name, detail]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="contact" className="band band--paper band--contact">
        <div className="band__intro">
          <p className="eyebrow">Contact</p>
          <h2>Found a horse? <em>Let’s look at it together.</em></h2>
          <p>
            Tell us about the horse, where it is stabled and what you hope to do with it, and we will arrange
            the examination{site.area ? ` — ${site.area}` : ''}.
          </p>
        </div>
        {contact.length > 0 ? (
          <ul className="contact">
            {contact.map(c => (
              <li key={c.label}>
                <span>{c.label}</span>
                <a href={c.href}>{c.value}</a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="contact contact--pending">Contact details will be published here shortly.</p>
        )}
      </section>

      <footer className="footer">
        <span>© {YEAR} {site.name}</span>
        <span>Equine orthopaedics · Pre-purchase examinations</span>
      </footer>
    </>
  )
}
