import { BUSINESS } from '@/lib/legal/documents';
import { SCHEMA_ORG_CONTEXT, seoUrl, type StructuredData } from './structured-data';

/**
 * The operator and the site, for the root layouts.
 *
 * Its own module because it is the one structured-data builder that reads `BUSINESS`: kept in
 * `./structured-data`, that import pulled the whole legal module (terms, refund and privacy text,
 * ~18 kB gzip) into the browser bundle of every page whose FAQ island builds its JSON-LD there.
 */
export function siteStructuredData(origin: string): StructuredData {
  const url = seoUrl(origin, '/');
  return {
    '@context': SCHEMA_ORG_CONTEXT,
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${url}#organization`,
        name: 'TWINGS',
        legalName: BUSINESS.nameKo,
        alternateName: BUSINESS.name,
        url,
        logo: seoUrl(origin, '/brand/twings-mark-black.png'),
        email: BUSINESS.email,
        // Add sameAs only after an official company profile is verified; guessing social handles
        // would claim an identity that the public site does not establish.
      },
      {
        '@type': 'WebSite',
        '@id': `${url}#website`,
        name: 'TWINGS',
        url,
        inLanguage: ['ko', 'en'],
        publisher: { '@id': `${url}#organization` },
      },
    ],
  };
}
