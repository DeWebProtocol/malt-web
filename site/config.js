export const href = (base, path) => (path.startsWith('/') ? base + path.slice(1) : path)

export default {
  title: 'MALT',
  description: 'Developers build apps with the MALT data model. You own your data and choose where to store it.',
  lang: 'en-US',
  cleanUrls: true,
  head: [
    ['meta', { name: 'theme-color', content: '#643bfa' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'MALT' }],
    [
      'meta',
      {
        property: 'og:description',
        content: 'Developers build apps with the MALT data model. You own your data and choose where to store it.'
      }
    ]
  ],
  themeConfig: {
    logo: '/visuals/malt-mark.svg',
    nav: [
      { text: 'Home', link: '/' },
      { text: 'How it works', link: '/how-it-works' },
      { text: 'Storage', link: '/storage' },
      { text: 'Privacy', link: '/privacy' },
      { text: 'Developers', link: '/developers' },
      { text: 'Research', link: '/research' },
      { text: 'Docs', link: '/overview' }
    ],
    sidebar: [
      {
        text: 'Overview',
        items: [{ text: 'MALT Design Overview', link: '/overview' }]
      },
      {
        text: 'Using MALT',
        items: [
          { text: 'Get started with Studio', link: '/studio' },
          { text: 'MALT Extension', link: '/extension' },
          { text: 'Service Boundary', link: '/service' }
        ]
      },
      {
        text: 'Developers',
        items: [
          { text: 'Build a Studio app', link: '/docs/apps' },
          { text: 'Studio SDK API', link: '/docs/studio-sdk' },
          { text: 'MALT JavaScript SDK', link: '/docs/sdk' },
          { text: 'Gateway HTTP API', link: '/docs/api' }
        ]
      },
      {
        text: 'Tools',
        items: [
          { text: 'Verify Result', link: '/tools/verify' },
          { text: 'Resolve Content', link: '/tools/resolve' }
        ]
      },
      {
        text: 'Research Narrative',
        items: [
          { text: 'Problem', link: '/narrative/problem' },
          { text: 'Abstraction', link: '/narrative/abstraction' },
          { text: 'System Design', link: '/narrative/system-design' },
          { text: 'Evaluation Story', link: '/narrative/evaluation-story' }
        ]
      },
      {
        text: 'Technical Docs',
        items: [
          { text: 'Local Runtime', link: '/docs/runtime' },
          { text: 'ProofLists', link: '/docs/prooflists' },
          { text: 'UnixFS Application', link: '/docs/unixfs-layout' },
          { text: 'Evaluation Protocol', link: '/docs/evaluation' }
        ]
      },
      {
        text: 'Concepts',
        items: [
          { text: 'Roots and Proofs', link: '/concepts/roots' },
          { text: 'Prefix and Positional Authentication', link: '/concepts/list-map' },
          { text: 'ArcTable and Commitments', link: '/concepts/arctable' }
        ]
      },
      {
        text: 'Evaluation',
        items: [
          { text: 'Evaluation Bridge', link: '/evaluation' },
          { text: 'Evaluation Story', link: '/narrative/evaluation-story' },
          { text: 'Evaluation Protocol', link: '/docs/evaluation' }
        ]
      }
    ],
    footer: [
      { text: 'Documentation', link: '/overview' },
      { text: 'Verify', link: '/tools/verify' },
      { text: 'Resolve', link: '/tools/resolve' },
      { text: 'MALT Core', link: 'https://github.com/DeWebProtocol/malt-core' },
      { text: 'GitHub', link: 'https://github.com/DeWebProtocol' }
    ],
    editLink: {
      pattern: 'https://github.com/dewebprotocol/malt-web/edit/react/docs/:path',
      text: 'Edit this page on GitHub'
    }
  }
}
