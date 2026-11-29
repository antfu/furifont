/// <reference lib="dom" />
import type { Page } from '@playwright/test'
import type { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { VERSION_PROBE } from '@furifont/core'
import { APART } from '@furifont/helper-web'
import { expect, test } from '@playwright/test'
import { TEST_FONT, TEST_OTF, TEST_READINGS, TEST_ROMAJI_FONT, TEST_VARIABLE_FONT, TEST_VERTICAL_FONT, TEST_VERTICAL_ROMAJI_FONT, TEST_VERTICAL_VARIABLE_FONT, WOFF2_PAGE } from './setup'

const ORIGIN = 'https://furifont.test'
const VS = (n: number): string => String.fromCodePoint(0xE01E0 + n)

/** Shows `body` on a page that has the test font, or another, as `Furifont`, at 40px. */
async function show(page: Page, body: string, file = TEST_FONT): Promise<void> {
  const font = await readFile(file)
  await page.route(`${ORIGIN}/**`, route => route.request().url().endsWith('.woff2')
    ? route.fulfill({ body: font, contentType: 'font/woff2' })
    : route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><meta charset="utf-8"><style>
          @font-face { font-family: Furifont; src: url(/test.woff2); font-weight: 250 900 }
          body { margin: 16px; font: 40px/normal Furifont; }
          p { margin: 0 0 8px; width: fit-content; }
          .off { font-feature-settings: "ss01"; }
          .v { writing-mode: vertical-rl; width: auto; height: fit-content; }
        </style>${body}`,
      }))
  await page.goto(`${ORIGIN}/`)
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => page.evaluate(() => document.fonts.check('40px Furifont'))).toBe(true)
}

const shot = (page: Page, selector: string): Promise<Buffer> => page.locator(selector).screenshot()

test('draws ruby that ss01 turns off', async ({ page }) => {
  await show(page, '<p id="on">日本</p><p id="off" class="off">日本</p>')
  expect(await shot(page, '#on')).not.toEqual(await shot(page, '#off'))
})

/** The first `ems` characters of `selector`, ruby included. */
async function shotEms(page: Page, selector: string, ems: number): Promise<Buffer> {
  const box = (await page.locator(selector).boundingBox())!
  return page.screenshot({ clip: { x: box.x, y: box.y, width: ems * 40, height: box.height } })
}

test('puts romaji over kana by the kana of its run, beside the kanji\'s, and ss01 turns it off', async ({ page }) => {
  await show(page, `
    <p id="on">かな</p><p id="off" class="off">かな</p>
    <p id="kya">きゃ</p><p id="kia">きあ</p>
    <p id="kk">っか</p><p id="ks">っさ</p>
    <p id="word">日本の</p><p id="kanji">日本</p>`, TEST_ROMAJI_FONT)
  expect(await shot(page, '#on')).not.toEqual(await shot(page, '#off'))
  // kya spans both kana, so き alone does not show ki.
  expect(await shotEms(page, '#kya', 1)).not.toEqual(await shotEms(page, '#kia', 1))
  // っ shows the consonant it doubles.
  expect(await shotEms(page, '#kk', 1)).not.toEqual(await shotEms(page, '#ks', 1))
  expect(await shotEms(page, '#word', 2)).toEqual(await shotEms(page, '#kanji', 2))
})

test('reads a kanji no word claims after another kanji as a suffix, before a kanji only if it seldom starts words', async ({ page }) => {
  // 京学 is no word: 学 reads がく, as it does ending most runs. 都 starts more runs than it ends: と ending 読都, nothing inside 読都読.
  await show(page, `
    <p id="suffix">京学</p><p id="suffix-off" class="off">京学</p>
    <p id="end">読都</p><p id="end-off" class="off">読都</p>
    <p id="inside">読都読</p><p id="inside-off" class="off">読都読</p>`)
  expect(await shot(page, '#suffix')).not.toEqual(await shot(page, '#suffix-off'))
  expect(await shot(page, '#end')).not.toEqual(await shot(page, '#end-off'))
  expect(await shot(page, '#inside')).toEqual(await shot(page, '#inside-off'))
})

test('picks a reading with a variation selector, or none', async ({ page }) => {
  await show(page, `
    <p id="default">市場</p><p id="second">市${VS(2)}場</p>
    <p id="suppressed">日${VS(0)}本</p><p id="plain" class="off">日本</p>`)
  expect(await shot(page, '#second')).not.toEqual(await shot(page, '#default'))
  expect(await shot(page, '#suppressed')).toEqual(await shot(page, '#plain'))
})

test('picks a reading of a kanji with salt on markup, as a selector does in the text', async ({ page }) => {
  // 来 is こ in 来ない: the font never sees the ない, so the markup has to say it.
  const { kanji } = JSON.parse(await readFile(TEST_READINGS, 'utf8')) as { kanji: Record<string, string[]> }
  const salt = kanji['来']!.indexOf('こ') + 1
  expect(salt).toBeGreaterThan(0)
  await show(page, `
    <p id="salt"><span style="font-feature-settings:'salt' ${salt}">来</span>ない</p>
    <p id="selector">来${VS(salt)}ない</p><p id="plain">来ない</p>
    <p id="zero"><span style="font-feature-settings:'salt' 0">来</span>ない</p>`)
  expect(await shot(page, '#salt')).toEqual(await shot(page, '#selector'))
  expect(await shot(page, '#salt')).not.toEqual(await shot(page, '#plain'))
  expect(await shot(page, '#zero')).toEqual(await shot(page, '#plain'))
})

test('picks the reading of a word with salt on a span around its kanji, and leaves the second kanji alone', async ({ page, browserName }) => {
  // 今日 is こんにち before では, and 日日 shows that only the first kanji of a run takes salt.
  const { words } = JSON.parse(await readFile(TEST_READINGS, 'utf8')) as { words: Record<string, string[]> }
  const salt = words['今日']!.findIndex(w => w.startsWith('今[こん]')) + 1
  expect(salt).toBeGreaterThan(1)
  const on = `font-feature-settings:'salt' ${salt}`
  await show(page, `
    <p id="salt"><span style="${on}">今日</span>では</p>
    <p id="selector">今${VS(salt)}日では</p><p id="plain">今日では</p>
    <p id="gate"><span style="${on}">日日</span></p><p id="split"><span style="${on}">日</span>日</p>`)
  expect(await shot(page, '#salt')).not.toEqual(await shot(page, '#plain'))
  expect(await shot(page, '#gate')).toEqual(await shot(page, '#split'))
  // WebKit draws a word's selector as the first kanji's own reading: the selector is what is wrong there, not salt.
  if (browserName !== 'webkit')
    expect(await shot(page, '#salt')).toEqual(await shot(page, '#selector'))
})

test('reads two kanji in neighbouring spans each on its own, when their features differ', async ({ page, browserName }) => {
  // A pair can split a run into words, a span each, and both may take the same salt: without APART, Chromium and Firefox shape the two spans as the word 今日.
  const { kanji, words } = JSON.parse(await readFile(TEST_READINGS, 'utf8')) as { kanji: Record<string, string[]>, words: Record<string, string[]> }
  expect(Math.min(kanji['今']!.length, kanji['日']!.length, words['今日']!.length)).toBeGreaterThan(1)
  const on = `font-feature-settings:'salt' 2`
  const alone = 'display:inline-block'
  await show(page, `
    <p id="split"><span style="${on}">今</span><span style="${on},${APART.replaceAll('"', '\'')}">日</span>は</p>
    <p id="alone"><span style="${alone};${on}">今</span><span style="${alone};${on}">日</span>は</p>
    <p id="same"><span style="${on}">今</span><span style="${on}">日</span>は</p>
    <p id="word"><span style="${on}">今日</span>は</p>`)
  expect(await shot(page, '#split')).toEqual(await shot(page, '#alone'))
  expect(await shot(page, '#split')).not.toEqual(await shot(page, '#word'))
  // WebKit shapes every span on its own; the others join spans whose features are the same.
  if (browserName !== 'webkit')
    expect(await shot(page, '#same')).toEqual(await shot(page, '#word'))
})

test('draws a variable font\'s ruby at the weight of the text, inside its line', async ({ page }) => {
  await show(page, `
    <p id="light" style="font-weight:250">日本</p><p id="heavy" style="font-weight:900">日本</p>
    <p id="clipped" style="font-weight:900;overflow:hidden">日本</p>`, TEST_VARIABLE_FONT)
  /** The band above the em box, where the ruby is. */
  const ruby = async (selector: string): Promise<Buffer> => {
    const box = (await page.locator(selector).boundingBox())!
    return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height * 0.3 } })
  }
  expect(await ruby('#heavy')).not.toEqual(await ruby('#light'))
  expect(await shot(page, '#clipped')).toEqual(await shot(page, '#heavy'))
})

test('fits the ruby in the default line height', async ({ page }) => {
  // Clipped to its line box, the ruby must still show in full.
  await show(page, '<p id="clipped" style="overflow:hidden">日本</p><p id="free" style="overflow:visible">日本</p>')
  expect(await shot(page, '#clipped')).toEqual(await shot(page, '#free'))
})

test('tells a canvas its version by the width of its probe', async ({ page }) => {
  await show(page, '<p>日本</p>')
  // The test font is 0.0.0: two ems and no thousandths, which WebKit measures a little short.
  expect(await page.evaluate((probe) => {
    const context = document.createElement('canvas').getContext('2d')!
    context.font = '1000px Furifont'
    return Math.round(context.measureText(probe).width)
  }, String.fromCodePoint(VERSION_PROBE.base, VERSION_PROBE.selector))).toBe(2000)
})

// Firefox compresses with its own Brotli; Chromium and Playwright's WebKit have no Brotli compression stream and load brotli-wasm.
test('compresses a WOFF2 in the browser that draws like its OpenType font', async ({ page }) => {
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><script type="module" src="/woff2.js"></script>' })
    return route.fulfill({ path: path === '/test.otf' ? TEST_OTF : join(WOFF2_PAGE, path) })
  })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => 'toWoff2' in window)
  const sizes = await page.evaluate(async () => {
    const otf = new Uint8Array(await (await fetch('/test.otf')).arrayBuffer())
    const woff2 = await window.toWoff2(otf)
    for (const [family, data] of [['OTF', otf], ['WOFF2', woff2]] as const)
      document.fonts.add(await new FontFace(family, data).load())
    document.body.innerHTML = '<p id="otf" style="font: 40px OTF">日本語の市場</p><p id="woff2" style="font: 40px WOFF2">日本語の市場</p>'
    return { otf: otf.length, woff2: woff2.length }
  })
  expect(sizes.woff2).toBeLessThan(sizes.otf)
  expect(await shot(page, '#woff2')).toEqual(await shot(page, '#otf'))
})

test.describe('a vertical font', () => {
  /** Part of a column across it, from its left: `[from, to]` in ems from its centre. */
  async function across(page: Page, selector: string, [from, to]: [number, number]): Promise<Buffer> {
    const box = (await page.locator(selector).boundingBox())!
    const centre = box.x + box.width / 2
    return page.screenshot({ clip: { x: centre + from * 40, y: box.y, width: (to - from) * 40, height: box.height } })
  }

  test('draws ruby right of the kanji in vertical text', async ({ page }) => {
    await show(page, `
      <p id="on" class="v">日本</p><p id="off" class="v off">日本</p>
      <p id="word" class="v">今日</p><p id="word-off" class="v off">今日</p>`, TEST_VERTICAL_FONT)
    expect(await shot(page, '#on')).not.toEqual(await shot(page, '#off'))
    expect(await shot(page, '#word')).not.toEqual(await shot(page, '#word-off'))
    // The ruby is right of the column's em box, and nothing is left of it.
    expect(await across(page, '#on', [0.55, 1.05])).not.toEqual(await across(page, '#off', [0.55, 1.05]))
    expect(await across(page, '#on', [-1.05, -0.55])).toEqual(await across(page, '#off', [-1.05, -0.55]))
  })

  test('shows plain kanji in horizontal text', async ({ page }) => {
    await show(page, '<p id="on">日本の今日</p><p id="off" class="off">日本の今日</p>', TEST_VERTICAL_FONT)
    expect(await shot(page, '#on')).toEqual(await shot(page, '#off'))
  })

  test('picks a reading with a variation selector, or none', async ({ page }) => {
    await show(page, `
      <p id="default" class="v">市場</p><p id="second" class="v">市${VS(2)}場</p>
      <p id="suppressed" class="v">日${VS(0)}本</p><p id="plain" class="v off">日本</p>`, TEST_VERTICAL_FONT)
    expect(await shot(page, '#second')).not.toEqual(await shot(page, '#default'))
    expect(await shot(page, '#suppressed')).toEqual(await shot(page, '#plain'))
  })

  test('draws a variable font\'s ruby at the weight of the text', async ({ page }) => {
    await show(page, `
      <p id="light" class="v" style="font-weight:250">日本</p><p id="heavy" class="v" style="font-weight:900">日本</p>`, TEST_VERTICAL_VARIABLE_FONT)
    expect(await across(page, '#heavy', [0.55, 1.05])).not.toEqual(await across(page, '#light', [0.55, 1.05]))
  })

  test('puts romaji beside kana by the kana of its run, past the vertical forms of small kana', async ({ page }) => {
    await show(page, `
      <p id="kya" class="v">きゃ</p><p id="kia" class="v">きあ</p>
      <p id="kk" class="v">っか</p><p id="ks" class="v">っさ</p>`, TEST_VERTICAL_ROMAJI_FONT)
    /** The first em down the column, ruby included. */
    const first = async (selector: string): Promise<Buffer> => {
      const box = (await page.locator(selector).boundingBox())!
      return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: 40 } })
    }
    // kya spans both kana, so き alone does not show ki; っ shows the consonant it doubles.
    expect(await first('#kya')).not.toEqual(await first('#kia'))
    expect(await first('#kk')).not.toEqual(await first('#ks'))
  })
})
