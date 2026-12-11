import { record, talks, vet } from '../content'
import { site } from '../site'
import './Sections.css'

const steps = [
  {
    title: 'Aligned with your team at home',
    text: 'Before travelling, we agree on the scope, radiographic views and priorities with you, your trainer and your home veterinarian — tailored to the discipline and to North American or international expectations.',
  },
  {
    title: 'On site, anywhere in Europe',
    text: 'At the yard across Europe: history, conformation, symmetry and feet, followed by a full clinical examination and careful palpation over every limb, joint and along the back.',
  },
  {
    title: 'The horse in motion',
    text: 'Walk and trot in hand on hard and soft ground, on the circle, flexion tests, and under saddle in the work the horse is being bought to do.',
  },
  {
    title: 'Imaging that travels cleanly',
    text: 'Portable digital radiographs of the regions that matter for the intended sport, and ultrasound when a tendon, ligament or joint asks for it — sent straight to your veterinarian at home in diagnostic quality.',
  },
  {
    title: 'A clear report across time zones',
    text: 'Findings in plain language, each one weighed against what you intend to do with this horse, walked through directly with you and your home veterinarian before you commit and ship.',
  },
]

const tourCare = [
  {
    tag: 'Arrival & baseline',
    title: 'Settling in at your European base',
    text: 'Post-travel and early-season orthopaedic assessment at your yard in Belgium or on the circuit — establishing how each horse moves and feels before the show schedule begins.',
  },
  {
    tag: 'Through the tour',
    title: 'Regular eyes on the string between shows',
    text: 'Scheduled follow-up in training and after competition weeks to spot subtle shifts in balance, soundness or recovery early — before a minor compensation costs part of the season.',
  },
  {
    tag: 'At the yard',
    title: 'Targeted diagnostics when a question arises',
    text: 'Focused orthopaedic evaluations, portable digital radiography and ultrasound brought directly to your European stable whenever a limb, joint or back needs a closer look.',
  },
  {
    tag: 'Transatlantic continuity',
    title: 'In step with your veterinarian at home',
    text: 'Clinical notes, imaging and competition-compliant management kept aligned with your primary vet and trainer — from arrival in Europe right through pre-departure checks.',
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
            A dual US and Belgian citizen holding the US veterinary equivalence, with licences in Maryland,
            Florida and Belgium, she works across both sides of the Atlantic — travelling everywhere in Europe
            to examine horses for North American and international buyers, and following visiting competition
            stables through their European season.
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
          <p className="eyebrow">Pre-purchase · Across Europe</p>
          <h2>Buying a horse in Europe, <em>with an eye you can trust on the ground.</em></h2>
          <p>
            When the horse is in Europe and you are in North America — or buying from abroad — Melanie travels
            anywhere on the continent to examine it at the seller’s yard. Qualified on both sides of the
            Atlantic, she bridges European and American pre-purchase expectations so nothing is lost in
            translation.
          </p>
          <p>
            A pre-purchase examination is not a verdict on the horse. It is an honest account of what is there
            today, set against the sport you have in mind — shared directly with you, your trainer and your
            veterinarian at home.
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

      <section id="orthopaedics" className="band band--paper band--ruled">
        <div className="band__intro">
          <p className="eyebrow">Orthopaedics · European tour</p>
          <h2>Sound through the European season, <em>from arrival to departure.</em></h2>
          <p>
            Alongside pre-purchase work, a dedicated clientele of North American and international stables —
            whether keeping a European base in Belgium or flying horses over for the spring and summer circuit
            — rely on Melanie for ongoing orthopaedic follow-up while campaigning in Europe.
          </p>
          <p>
            It is the same discipline she brings to the Belgian national squad: watching competition horses in
            work, catching small changes early, and coordinating closely with riders, trainers and home
            veterinarians so a horse is never pushed past an emerging issue.
          </p>
        </div>
        <ul className="care">
          {tourCare.map(item => (
            <li key={item.title}>
              <span className="care__tag">{item.tag}</span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="imaging" className="band band--xray">
        <div className="band__intro">
          <p className="eyebrow">Imaging</p>
          <h2>What the hands suspect, <em>the plate confirms.</em></h2>
          <p>
            Whether weighing a purchase across an ocean or checking a competition horse mid-season, portable
            radiography and ultrasound go wherever the horse is stabled. Each view is chosen for a reason,
            positioned with care, and read alongside the clinical findings — ready to share immediately with
            your team at home.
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
          <h2>Buying in Europe, or campaigning here? <em>Let’s plan it together.</em></h2>
          <p>
            Tell us about the horse and where in Europe it is stabled — or share your dates and base for an
            upcoming tour — and we will arrange the visit{site.area ? ` — ${site.area}` : ''}.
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
        <span>{vet.name}, {vet.credentials} · Sport-horse orthopaedics · European pre-purchase examinations</span>
      </footer>
    </>
  )
}
