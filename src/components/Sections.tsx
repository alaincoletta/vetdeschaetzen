import { record, talks, vet } from '../content'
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
      <section id="about" className="band band--paper band--about">
        <div className="band__intro">
          <p className="eyebrow">Your veterinarian</p>
          <h2>Dr. Melanie de&nbsp;Schaetzen. <em>The eye that looks after Belgium’s championship horses.</em></h2>
          <p>
            Melanie graduated from the University of Liège in 2005, trained at the Royal Veterinary College in
            London and practised in Cheshire before opening her own practice in Belgium in 2010. Since 2015 she
            has been with the Belgian national teams: she is the veterinarian of the dressage team and often
            covers for the jumping, youth and young-rider teams.
          </p>
          <p>
            She also holds the US veterinary equivalence, with licences in Maryland and Florida, and works
            for clients on both sides of the Atlantic: a horse examined in Europe can be bought with
            confidence from North America.
          </p>
        </div>
        <dl className="record">
          {record.map(item => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="examination" className="band band--paper band--ruled">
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

      <section id="teaching" className="band band--paper">
        <div className="band__intro">
          <p className="eyebrow">Teaching</p>
          <h2>Asked to explain it <em>to other veterinarians.</em></h2>
          <p>
            Melanie is a regular panellist for VetPD, which provides continuing education to equine
            veterinarians worldwide, alongside team veterinarians and specialists from Europe, North America
            and Australia.
          </p>
        </div>
        <ol className="talks">
          {talks.map(talk => (
            <li key={talk.title}>
              <span className="talks__date">{talk.upcoming ? <b>Upcoming · </b> : null}{talk.date}</span>
              <h3><a href={talk.href} target="_blank" rel="noreferrer">{talk.title}</a></h3>
              <p>{talk.format}</p>
              <p>{talk.with}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="contact" className="band band--paper band--contact band--ruled">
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
        <span>{vet.name}, {vet.credentials} · Equine orthopaedics · Pre-purchase examinations</span>
      </footer>
    </>
  )
}
