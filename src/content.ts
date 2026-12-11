// Who the veterinarian is and what she teaches. Every line here is on the page, so every
// line should be true: sources and open questions are in marketing/fact-sheet.md.

export const vet = {
  name: 'Dr. Melanie de Schaetzen',
  credentials: 'DVM',
  role: 'Team veterinarian, Belgian dressage team',
}

export const record: { label: string; value: string }[] = [
  { label: 'Olympic Games', value: 'Tokyo 2020 · Paris 2024' },
  { label: 'World Championships', value: 'Tryon 2018 · Herning 2022 · Aachen 2026' },
  { label: 'Belgian national teams', value: 'Dressage team veterinarian · with the teams since 2015' },
  { label: 'United States & Europe', value: 'Dual US–Belgian citizen · licensed in Maryland, Florida & Belgium' },
  { label: 'Where she works', value: 'Based in Belgium · travels across Europe for buyers & touring stables' },
]

export interface Talk {
  title: string
  date: string
  format: string
  with: string
  href: string
  upcoming?: boolean
}

const VETPD = 'https://www.vetpd.com/destination-events/course-detail/'

export const talks: Talk[] = [
  {
    title: 'Equine Pre-Purchase Examination: An International Perspective',
    date: '1–2 October 2027',
    format: 'Two-day practical course · near Poznań, Poland',
    with: 'With Mark Georgetti and Maciej Przewoźny',
    href: `${VETPD}Equine-Pre-Purchase-Examination-PL-2027`,
    upcoming: true,
  },
  {
    title: 'Subclinical Laminitis: Shedding Light on an Under-Diagnosed Condition',
    date: 'September 2025',
    format: 'International panel discussion',
    with: 'With Lucy Meehan-Howard and Andrew van Eps · chaired by Rachel Murray',
    href: `${VETPD}Subclinical_Laminitis_-_Shedding_Light_on_an_Under-Diagnosed_Condition`,
  },
  {
    title: 'Veterinary Ethics in Equestrian Sports',
    date: 'August 2024',
    format: 'International panel discussion',
    with: 'With Dominik Burger and Barbara Crabbe · chaired by Prof. Madeleine Campbell',
    href: `${VETPD}Veterinary%20Ethics%20in%20Equestrian%20Sports`,
  },
  {
    title: 'Sports Horse Pre-Purchase Examination: North America vs. Europe',
    date: 'November 2023',
    format: 'International panel discussion',
    with: 'With Philippe Benoit and Christiana Ober · chaired by Tim Ober',
    href: `${VETPD}online-panel-discussion-%E2%80%93-sports-horse-pre-purchase-examination-%E2%80%93-north-america-vs.-europe...`,
  },
  {
    title: 'International Transportation of Sports Horses',
    date: 'March 2023',
    format: 'International panel discussion',
    with: 'With Nathan Anthony and Jonathan Foreman · chaired by Jenny Hall, FEI Veterinary Committee',
    href: `${VETPD}international-transportation-of-sports-horses-us-20230307`,
  },
]
