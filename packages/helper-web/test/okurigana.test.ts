import { createOkuriganaReader } from '@furifont/helper-web'
import { describe, expect, it } from 'vitest'

const reader = createOkuriganaReader({
  pairs: {
    来: { 'こ': ['ない'], 'き': ['ます'], '': ['に'] },
    今日: { こんにち: ['では'] },
    先生: { 'さき い': ['きのこる'] },
    今生: { 'いま い': ['き'] },
    今来: { 'いま こ': ['ない'], 'いま ゆ': ['く'] },
    今日来: { 'きょう こ': ['ない'] },
  },
  readings: { 来: ['らい', 'き', 'く', 'こ'], 先: ['せん', 'さき'], 生: ['せい', 'しょう', 'い'], 今: ['こん', 'いま'] },
  words: { 今日: ['今日[きょう]', '今[こん]日[にち]'] },
  lone: { 先: 'さき', 今: 'いま' },
})

describe('createOkuriganaReader', () => {
  it('reads a kanji, or a word, by the longest okurigana after it', () => {
    expect(reader.find('来ない、来ます、今日では')).toEqual([
      { at: 0, length: 1, reading: 'こ', salt: 4 },
      { at: 4, length: 1, reading: 'き', salt: 2 },
      { at: 8, length: 2, reading: 'こんにち', salt: 2 },
    ])
  })

  it('leaves a run to the font when its pair reads two ways, or the font shows the reading anyway', () => {
    expect(reader.find('来に、今日は')).toEqual([])
    expect(reader.saltOf('今日', 'きょう')).toBe(0)
    expect(reader.saltOf('先', 'さき')).toBe(0)
  })

  it('reads a run that its okurigana split into words one kanji at a time, each as it reads alone', () => {
    // 先 shows さき alone, but only in a span of its own: next to 生 the font reads 先生.
    expect(reader.find('この先生きのこるには')).toEqual([
      { at: 2, length: 1, reading: 'さき', salt: 2 },
      { at: 3, length: 1, reading: 'い', salt: 3, apart: true },
    ])
    expect(reader.find('この先生は')).toEqual([])
  })

  it('marks every other kanji of a split, so that two with the same salt are not shaped as one run', () => {
    expect(reader.find('今生きている').map(({ salt, apart }) => [salt, apart])).toEqual([[2, undefined], [3, true]])
    expect(reader.find('今来ない').map(({ salt, apart }) => [salt, apart])).toEqual([[2, undefined], [4, true]])
  })

  it('leaves a split alone when the font cannot show a kanji\'s reading, or a word has several kanji', () => {
    expect(reader.splitOf('今来', 'いま ゆ')).toEqual([])
    expect(reader.find('今来く')).toEqual([])
    expect(reader.splitOf('今日来', 'きょう こ')).toEqual([])
    expect(reader.splitOf('先生', 'さきい')).toEqual([])
  })
})
