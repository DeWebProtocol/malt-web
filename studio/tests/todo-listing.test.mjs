import {it,expect} from 'vitest'
import {listingText,searchTerms,tagLabel} from '../src/i18n/todo-listing.js'
import manifest from '../../studio-apps/todo/manifest.json'
import listing from '../../studio-apps/todo/listing.json'

it('localizes official Todo descriptions and notes, preserving other publishers and reviewed bytes',()=>{
  const release = {publisherId:'studio',manifest,...listing}
  const locales = ['en','zh-CN','ja','ko']
  const source = JSON.stringify(release)
  const terms = searchTerms(manifest,'studio',listing.tagIds)
  const cards = locales.map(lang => listingText(release,lang))
  expect(new Set(cards.map(c=>c.description)).size).toBe(4)
  expect(new Set(cards.map(c=>c.releaseNotes)).size).toBe(4)
  for (const card of cards) expect(terms).toContain(card.description)
  for (const lang of locales) {
    expect(terms).toContain(tagLabel('planning',lang))
    expect(listingText({...release,publisherId:'someone'},lang)).toEqual(cards[1])
    expect(listingText({...release,releaseNotes:'New content'},lang).releaseNotes).toBe('New content')
    expect(tagLabel('custom',lang)).toBe('custom')
  }
  expect(JSON.stringify(release)).toBe(source)
})
