export function serializeJsonLd(schema: unknown): string {
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}

export function buildOrganizationSchema(origin: string) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: 'SELIDIKI',
    alternateName: 'SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia',
    url: origin,
    logo: `${origin}/icon-512.png`,
    description:
      'Platform deteksi dini penipuan digital Indonesia untuk memeriksa tautan phishing, file .APK, pinjol & investasi ilegal OJK Satgas PASTI, nomor HP, rekening bank, dan pola chat mencurigakan.',
    areaServed: {
      '@type': 'Country',
      name: 'Indonesia',
    },
  };
}

export function buildWebsiteSchema(origin: string) {
  return {
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    url: origin,
    name: 'SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia',
    inLanguage: 'id-ID',
    publisher: { '@id': `${origin}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/check?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildWebApplicationSchema(origin: string) {
  return {
    '@type': 'WebApplication',
    '@id': `${origin}/#webapp`,
    name: 'SELIDIKI Check',
    url: `${origin}/check`,
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'All',
    inLanguage: 'id-ID',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'IDR',
    },
    provider: { '@id': `${origin}/#organization` },
  };
}

export function buildDatasetSchema({
  origin,
  id,
  name,
  description,
  url,
  keywords,
  dateModified,
}: {
  origin: string;
  id: string;
  name: string;
  description: string;
  url: string;
  keywords: string[];
  dateModified?: string | null;
}) {
  return {
    '@type': 'Dataset',
    '@id': `${url}#${id}`,
    name,
    description,
    url,
    inLanguage: 'id-ID',
    keywords,
    isAccessibleForFree: true,
    ...(dateModified ? { dateModified } : {}),
    creator: { '@id': `${origin}/#organization` },
    publisher: { '@id': `${origin}/#organization` },
  };
}

export function buildBreadcrumbSchema(items: Array<[string, string]>) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([item, name], idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      item,
      name,
    })),
  };
}

export function buildFaqSchema(faqs: Array<{ question: string; answer: string }>) {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: answer,
      },
    })),
  };
}

export function buildArticleSchema({
  origin,
  url,
  headline,
  description,
  keywords,
  datePublished,
  dateModified,
  authorName = 'Tim Edukasi SELIDIKI',
}: {
  origin: string;
  url: string;
  headline: string;
  description: string;
  keywords?: string;
  datePublished?: string | null;
  dateModified?: string | null;
  authorName?: string;
}) {
  return {
    '@type': 'Article',
    '@id': `${url}#article`,
    mainEntityOfPage: url,
    headline,
    description,
    inLanguage: 'id-ID',
    ...(keywords ? { keywords } : {}),
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
    author: { '@type': 'Organization', name: authorName },
    publisher: {
      '@type': 'Organization',
      name: 'SELIDIKI',
      url: origin,
    },
  };
}
