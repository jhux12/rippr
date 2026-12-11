import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const site = 'https://www.rippr.gg';
export const shareImage = {
  url: `${site}/assets/social/rippr-share-2026-12.jpg`,
  width: 1200,
  height: 630,
  alt: 'rippr — Your next great pull. Basic, Plus and Premium Pokémon card packs with Pip, the cyan sparkle mascot.'
};

// These are public destinations. Account, authentication, payment-result and
// admin pages deliberately keep their existing head content and access rules.
const pages = {
  'index.html': ['/', 'Open Pokémon card packs, keep your pulls, sell for site credit, or request shipping. Your next great pull starts with rippr.'],
  'landing.html': ['/landing'],
  'opening.html': ['/opening.html', 'Explore rippr card packs, review the published odds, and choose your next opening.'],
  'rewards.html': ['/rewards', 'Discover daily spins, Spark Points and rewards for your rippr collection.'],
  'claw.html': ['/claw', 'Explore The Claw, rippr’s capsule machine for collectible cards.'],
  'community.html': ['/community', 'Explore card collections and museums shared by the rippr community.'],
  'museum.html': ['/museum'],
  'how-it-works.html': ['/how-it-works'],
  'shipping.html': ['/shipping', 'Learn how to request shipping for the cards in your rippr collection.'],
  'about.html': ['/about', 'Meet rippr and discover a new way to build your card collection.'],
  'help-center.html': ['/help-center', 'Find answers about rippr accounts, card packs, site credit, rewards and shipping.'],
  'contact-support.html': ['/contact-support', 'Contact the rippr support team for help with your account, cards or shipping.'],
  'terms.html': ['/terms', 'Read the rippr terms of service.'],
  'privacy.html': ['/privacy', 'Read the rippr privacy policy.'],
  'refunds.html': ['/refunds', 'Read the rippr refunds and cancellations policy.'],
  'shipping-policy.html': ['/shipping-policy', 'Read the rippr shipping and delivery policy.'],
  'pack-disclosures.html': ['/pack-disclosures', 'Read about rippr pack odds, card values and site credit.']
};

const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|#39|#\d+|#x[\da-f]+);/gi, entity => {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  const key = entity.slice(1, -1).toLowerCase();
  if (named[key]) return named[key];
  const point = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1));
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
});
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2];

function socialHead(source, path, fallbackDescription) {
  const title = decode(source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || 'rippr — Your next great pull.');
  const descriptionTag = [...source.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]).find(tag => attribute(tag, 'name')?.toLowerCase() === 'description');
  const description = fallbackDescription || decode(attribute(descriptionTag || '', 'content') || 'Open Pokémon card packs, build your collection, and discover your next great pull with rippr.');
  const properties = {
    'og:type': 'website',
    'og:site_name': 'rippr',
    'og:locale': 'en_US',
    'og:title': title,
    'og:description': description,
    'og:url': site + path,
    'og:image': shareImage.url,
    'og:image:secure_url': shareImage.url,
    'og:image:type': 'image/jpeg',
    'og:image:width': String(shareImage.width),
    'og:image:height': String(shareImage.height),
    'og:image:alt': shareImage.alt
  };
  const twitter = {
    'twitter:card': 'summary_large_image',
    'twitter:title': title,
    'twitter:description': description,
    'twitter:image': shareImage.url,
    'twitter:image:alt': shareImage.alt
  };
  return [
    ...Object.entries(properties).map(([key, value]) => `<meta property="${key}" content="${escape(value)}">`),
    ...Object.entries(twitter).map(([key, value]) => `<meta name="${key}" content="${escape(value)}">`)
  ].join('\n');
}

export async function writeSocialPreviews(directory) {
  const image = await readFile(resolve(directory, new URL(shareImage.url).pathname.slice(1)));
  if (image[0] !== 0xff || image[1] !== 0xd8) throw new Error('The social preview image must be a JPEG.');
  for (const [file, [path, description]] of Object.entries(pages)) {
    const destination = resolve(directory, file);
    const source = await readFile(destination, 'utf8');
    if (!/<\/head>/i.test(source)) throw new Error(`Missing HTML head in ${file}`);
    // Keep exactly one set if a source page later acquires hand-written tags.
    const next = source.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, head => {
      const clean = head.replace(/<meta\b[^>]*>/gi, tag => /^(?:og:|twitter:)/i.test(attribute(tag, 'property') || attribute(tag, 'name') || '') ? '' : tag);
      return clean.replace(/<\/head>/i, `\n${socialHead(source, path, description)}\n</head>`);
    });
    await writeFile(destination, next);
  }
  return Object.keys(pages).length;
}
