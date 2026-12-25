import { test, expect, type Page } from './helpers/test'
import { getTestUser, loginAs } from './helpers/auth'
import {
  clearUserBindersByEmail,
  clearUserCardsByEmail,
  createMultiPageBinder,
  getCardWithImage,
  getUserIdByEmail,
  upsertOwnedUserCard,
} from './helpers/db'
import { forwardedHeaders, uniqueTestIp } from './helpers/rate-limit-ip'

const USER = getTestUser('searchinput')

test.use({ extraHTTPHeaders: forwardedHeaders(uniqueTestIp()) })

// 略長於 debounce（300ms），用來證明「停頓夠久仍不送出」與「之後沒有多餘請求」
const SETTLE_MS = 700

/** 記錄帶 q 的 API 請求，以及列表頁的 RSC 請求（網址更新一次；多出來的即為分頁連結預抓）。 */
function trackRequests(page: Page, api: string, listPath: string) {
  const apiCalls: URL[] = []
  const rscCalls: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === api && url.searchParams.has('q')) apiCalls.push(url)
    if (url.pathname === listPath && url.searchParams.has('q') && url.searchParams.has('_rsc')) {
      rscCalls.push(req.url())
    }
  })
  return { apiCalls, rscCalls }
}

/** 以 CDP 模擬輸入法：每個組字狀態都停頓超過 debounce，最後確認候選字。 */
async function composeText(page: Page, states: string[], committed: string, duringComposition: () => void) {
  const cdp = await page.context().newCDPSession(page)
  for (const text of states) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    await page.waitForTimeout(400)
  }
  duringComposition()
  await cdp.send('Input.insertText', { text: committed })
}

test.describe('搜尋框請求次數 — /cards', () => {
  test('逐字輸入只送出一次搜尋與一次 RSC', async ({ page }) => {
    await page.goto('/cards?game=PTCG&language=EN')
    await page.getByTestId('card-grid').waitFor()
    const { apiCalls, rscCalls } = trackRequests(page, '/api/cards', '/cards')

    await page.getByTestId('search-input').pressSequentially('pikachu', { delay: 50 })
    await expect(page).toHaveURL(/q=pikachu/)
    await page.waitForTimeout(SETTLE_MS)

    expect(apiCalls.map((u) => u.searchParams.get('q'))).toEqual(['pikachu'])
    expect(rscCalls).toHaveLength(1)
  })

  test('注音組字中不送出，選字後才送出一次', async ({ page }) => {
    await page.goto('/cards?game=PTCG')
    await page.getByTestId('card-grid').waitFor()
    const { apiCalls, rscCalls } = trackRequests(page, '/api/cards', '/cards')

    await page.getByTestId('search-input').click()
    await composeText(page, ['ㄆ', 'ㄆㄧ', 'ㄆㄧˊ', '皮'], '皮卡丘', () => {
      expect(apiCalls).toHaveLength(0)
      expect(page.url()).not.toContain('q=')
    })

    await expect(page.getByTestId('search-input')).toHaveValue('皮卡丘')
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('皮卡丘')
    await page.waitForTimeout(SETTLE_MS)
    expect(apiCalls.map((u) => u.searchParams.get('q'))).toEqual(['皮卡丘'])
    expect(rscCalls).toHaveLength(1)
  })

  test('搜尋後點卡再關閉，搜尋字、網址與結果都保留；重整後亦同', async ({ page }) => {
    await page.goto('/cards?game=PTCG&language=EN')
    await page.getByTestId('card-grid').waitFor()
    await page.getByTestId('search-input').fill('pikachu')
    await expect(page).toHaveURL(/q=pikachu/)
    await page.getByTestId('card-grid').waitFor()
    const total = await page.getByTestId('result-total').innerText()

    await page.getByTestId('card-item').first().click()
    await expect(page.getByTestId('card-detail-drawer')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('card-detail-drawer')).not.toBeVisible()

    const expectPreserved = async () => {
      await expect(page).toHaveURL(/\/cards\?.*q=pikachu/)
      await expect(page.getByTestId('search-input')).toHaveValue('pikachu')
      await expect(page.getByTestId('result-total')).toHaveText(total)
    }
    await expectPreserved()
    await page.reload()
    await expectPreserved()
  })

  // 回歸：modal 內登入會 router.refresh() 並重新掛載列表，若搜尋字遺失，modal 會找不到該卡而整頁重載
  test('搜尋後在卡片 modal 內登入，modal 與搜尋字都保留', async ({ page }) => {
    await page.goto('/cards?game=PTCG&language=EN')
    await page.getByTestId('card-grid').waitFor()
    const itemHrefs = () =>
      page.getByTestId('card-item').evaluateAll((els) =>
        els.map((el) => (el.closest('a') ?? el.querySelector('a'))?.getAttribute('href') ?? ''),
      )
    const unfiltered = await itemHrefs()

    await page.getByTestId('search-input').fill('pikachu')
    await expect(page).toHaveURL(/q=pikachu/)
    await expect.poll(async () => (await itemHrefs()).some((h) => h && !unfiltered.includes(h))).toBe(true)
    // 必須挑「未搜尋時第一頁沒有」的卡，否則搜尋字遺失也測不出來
    const index = (await itemHrefs()).findIndex((h) => h && !unfiltered.includes(h))
    await page.getByTestId('card-item').nth(index).click()
    await expect(page.getByTestId('card-detail-drawer')).toBeVisible()

    let reloaded = false
    page.on('request', (req) => {
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) reloaded = true
    })
    await page.getByTestId('modal-add-btn').click()
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('密碼', { exact: true }).fill(USER.password)
    await page.getByRole('button', { name: '登入', exact: true }).click()
    await expect(page.getByTestId('login-modal')).not.toBeVisible()
    await page.waitForTimeout(1500)

    expect(reloaded).toBe(false)
    await expect(page.getByTestId('card-detail-drawer')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('card-detail-drawer')).not.toBeVisible()
    await expect(page).toHaveURL(/\/cards\?.*q=pikachu/)
    await expect(page.getByTestId('search-input')).toHaveValue('pikachu')
  })

  test('在第 2 頁輸入新關鍵字只請求第 1 頁', async ({ page }) => {
    await page.goto('/cards?game=PTCG&language=EN&page=2')
    await page.getByTestId('card-grid').waitFor()
    const { apiCalls } = trackRequests(page, '/api/cards', '/cards')

    await page.getByTestId('search-input').fill('pikachu')
    await expect(page).toHaveURL(/q=pikachu/)
    await page.waitForTimeout(SETTLE_MS)

    expect(apiCalls.map((u) => u.searchParams.get('page'))).toEqual(['1'])
    expect(page.url()).not.toContain('page=')
  })

  test('輸入後立刻切語言，兩個條件都保留', async ({ page }) => {
    await page.goto('/cards?game=PTCG')
    await page.getByTestId('card-grid').waitFor()

    // fill 後立即點擊，正常情況下落在 debounce 時間內
    await page.getByTestId('search-input').fill('pikachu')
    await page.getByTestId('language-tab-en').click()

    await expect(page).toHaveURL(/language=EN/)
    await expect(page).toHaveURL(/q=pikachu/)
    await page.waitForTimeout(SETTLE_MS)
    await expect(page).toHaveURL(/language=EN/)
    await expect(page.getByTestId('search-input')).toHaveValue('pikachu')
  })
})

test.describe('搜尋框請求次數 — 登入後入口', () => {
  test.beforeEach(async ({ page }) => {
    await clearUserCardsByEmail(USER.email)
    await clearUserBindersByEmail(USER.email)
    await loginAs(page, USER)
  })

  test.afterAll(async () => {
    await clearUserCardsByEmail(USER.email)
    await clearUserBindersByEmail(USER.email)
  })

  test('/collection 組字中不送出，選字後只送出一次搜尋與一次 RSC', async ({ page }) => {
    const card = await getCardWithImage('PTCG', 'EN')
    await upsertOwnedUserCard(await getUserIdByEmail(USER.email), card.id, 1)
    await page.goto('/collection')
    await page.getByTestId('card-grid').waitFor()
    const { apiCalls, rscCalls } = trackRequests(page, '/api/collection', '/collection')

    await page.getByTestId('collection-search-input').click()
    await composeText(page, ['ㄆ', 'ㄆㄧ', '皮'], '皮卡丘', () => expect(apiCalls).toHaveLength(0))

    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('皮卡丘')
    await page.waitForTimeout(SETTLE_MS)
    expect(apiCalls.map((u) => u.searchParams.get('q'))).toEqual(['皮卡丘'])
    expect(rscCalls).toHaveLength(1)
  })

  test('卡冊選卡 Dialog 組字中不送出，選字後只送出一次', async ({ page }) => {
    const { binder } = await createMultiPageBinder(await getUserIdByEmail(USER.email), { pageCount: 1 })
    await page.goto(`/binders/${binder.id}`)
    await page.getByTestId('binder-spread-view').waitFor()
    await page.getByTestId('empty-slot-add-1-1').hover()
    await page.getByTestId('empty-slot-add-1-1').click()
    const dialog = page.getByTestId('slot-card-picker-dialog')
    await dialog.getByTestId('game-btn-ptcg').click()
    await dialog.getByTestId('card-grid').waitFor()
    const { apiCalls } = trackRequests(page, '/api/cards', '/cards')

    await dialog.getByTestId('search-input').click()
    await composeText(page, ['ㄆ', 'ㄆㄧ', '皮'], '皮卡丘', () => expect(apiCalls).toHaveLength(0))

    await expect.poll(() => apiCalls.length).toBe(1)
    await page.waitForTimeout(SETTLE_MS)
    expect(apiCalls.map((u) => u.searchParams.get('q'))).toEqual(['皮卡丘'])
  })
})
