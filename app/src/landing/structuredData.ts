import { renderToStaticMarkup } from 'react-dom/server'
import type { BreadcrumbList, FAQPage, Thing, WebApplication, WebSite, WithContext } from 'schema-dts'
import { APP_NAME } from '../appName'
import { QUESTIONS } from './Faq'
import { OWNER } from './Privacy'
import { absolute, FAQ, HOME, type PageInfo, SITE_URL } from './pages'

// Each public page's structured data (JSON-LD, written into its head at
// build time), typed against schema.org by schema-dts. The home page says
// what the site and the app are; every other page says where it sits, and
// the questions page, which is only questions and answers, gives them. No
// ratings or reviews: there are none.

const SCREENSHOTS = ['home', 'round', 'entry', 'game-over'].map((name) => `${SITE_URL}/screenshots/${name}.webp`)

export function structuredData(page: PageInfo): WithContext<Thing>[] {
  if (page === HOME) return [website(), app()]
  if (page === FAQ) return [breadcrumbs(page), faq()]
  return [breadcrumbs(page)]
}

function website(): WithContext<WebSite> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    name: APP_NAME,
    url: absolute('/'),
    description: HOME.description,
    inLanguage: 'en',
  }
}

function app(): WithContext<WebApplication> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': `${SITE_URL}/#app`,
    name: APP_NAME,
    url: absolute('/'),
    description:
      'An unofficial score keeper for the card game Flip 7. Show the camera each hand or tap the cards in; it keeps the totals, the history and player stats.',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'A current web browser; the camera scan needs camera access.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
    screenshot: SCREENSHOTS,
    inLanguage: 'en',
    author: { '@type': 'Person', name: OWNER },
    featureList: [
      'Scan a hand with the phone camera',
      'Tap the cards in on a keypad',
      'Running totals, who leads and by how much',
      'Game history and player stats',
      'Works offline, nothing to sign up for',
    ],
  }
}

function breadcrumbs(page: PageInfo): WithContext<BreadcrumbList> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: APP_NAME, item: absolute('/') },
      { '@type': 'ListItem', position: 2, name: page.name, item: absolute(page.path) },
    ],
  }
}

// The answers as shown, links and all (Google allows a few tags in them),
// with the links made absolute.
function faq(): WithContext<FAQPage> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: QUESTIONS.map((q) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: renderToStaticMarkup(q.answer).replaceAll('href="/', `href="${SITE_URL}/`),
      },
    })),
  }
}

// As a script element; '<' escaped so no text can end the element early.
export function jsonLdScript(data: object): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`
}
